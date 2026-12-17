import type { PoolClient } from 'pg';
import { one, pool, query, transaction } from './db';
import { computeSlots, isSlotFree, type DaySlots, type Interval, type ScheduleRange, type SlotRules } from './slots';
import { utcToZoned } from './time';
import { randomToken } from './tokens';

export interface EventType {
  id: number; title: string; slug: string; duration: number; step: number;
  buffer_before: number; buffer_after: number; min_notice_h: number; max_days: number;
  location: string; description: string; color: string; access: 'public' | 'link';
  host_id: number; archived: boolean;
}
export interface EventTypeWithHost extends EventType { host_name: string; host_timezone: string }

export interface PrivateLink {
  id: number; token: string; event_type_id: number; label: string;
  max_uses: number; used: number; expires_at: Date; revoked_at: Date | null; created_at: Date;
}

export const rulesOf = (t: EventType): SlotRules => ({
  duration: t.duration, step: t.step, bufferBefore: t.buffer_before,
  bufferAfter: t.buffer_after, minNoticeH: t.min_notice_h, maxDays: t.max_days,
});

/** Warum ist dieser Link nicht (mehr) gültig? null = gültig. */
export function linkProblem(l: PrivateLink | null, now = new Date()): string | null {
  if (!l || l.revoked_at) return 'Diesen Link gibt es nicht oder er wurde zurückgezogen.';
  if (l.used >= l.max_uses) return 'Dieser Link wurde schon benutzt.';
  if (new Date(l.expires_at) < now) return 'Dieser Link ist abgelaufen.';
  return null;
}

const ET_SELECT = `SELECT e.*, u.name AS host_name, u.timezone AS host_timezone
  FROM event_types e JOIN users u ON u.id = e.host_id`;

export const getEventTypeBySlug = (slug: string) =>
  one<EventTypeWithHost>(`${ET_SELECT} WHERE e.slug = $1 AND NOT e.archived`, [slug]);
export const getEventTypeById = (id: number) =>
  one<EventTypeWithHost>(`${ET_SELECT} WHERE e.id = $1`, [id]);
export const getLinkByToken = (token: string) =>
  one<PrivateLink>('SELECT * FROM private_links WHERE token = $1', [token]);

type Db = Pick<PoolClient, 'query'>;

async function loadAvailabilityInput(db: Db, hostId: number, from: Date, to: Date) {
  const schedule = (await db.query(
    'SELECT weekday, start_min AS "startMin", end_min AS "endMin" FROM schedules WHERE user_id = $1', [hostId])).rows as ScheduleRange[];
  // Belegte Zeiträume (inkl. Puffer) aller bestätigten Buchungen des Gastgebers – über alle Terminarten
  const busy = (await db.query(
    `SELECT lower(blocked) AS start, upper(blocked) AS "end" FROM bookings
     WHERE host_id = $1 AND status = 'confirmed' AND blocked && tstzrange($2, $3)`, [hostId, from, to])).rows as Interval[];
  return { schedule, busy };
}

/** Freie Slots einer Terminart für die nächsten Tage (bis zur maximalen Vorausbuchung, höchstens 60 Tage). */
export async function availableSlots(t: EventTypeWithHost, now = new Date()): Promise<DaySlots[]> {
  const days = Math.min(t.max_days + 1, 60);
  const from = new Date(now.getTime() - 86_400_000), to = new Date(now.getTime() + (days + 1) * 86_400_000);
  const { schedule, busy } = await loadAvailabilityInput(pool, t.host_id, from, to);
  return computeSlots({
    rules: rulesOf(t), timezone: t.host_timezone, schedule, busy, now,
    fromDay: utcToZoned(now, t.host_timezone).day, days,
  });
}

export class BookingError extends Error {}

export interface BookingInput { start: Date; name: string; email: string; note: string }

function validateInput(i: BookingInput) {
  const name = i.name.trim(), email = i.email.trim(), note = i.note.trim();
  if (!name || name.length > 120) throw new BookingError('Bitte gib deinen Namen an.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new BookingError('Bitte gib eine gültige E-Mail-Adresse an.');
  if (note.length > 2000) throw new BookingError('Die Nachricht ist zu lang.');
  if (Number.isNaN(i.start.getTime())) throw new BookingError('Bitte wähle eine Uhrzeit.');
  return { name, email, note };
}

/**
 * Bucht einen Termin. Läuft komplett in einer Transaktion:
 * Link sperren und prüfen → Slot erneut prüfen → Buchung anlegen → Link-Nutzung hochzählen.
 * Die Datenbank-Regel `no_overlap` fängt zusätzlich gleichzeitige Buchungen ab.
 */
export async function book(opts: { eventTypeId: number; linkToken?: string; input: BookingInput; now?: Date }): Promise<{ ref: string }> {
  const now = opts.now ?? new Date();
  const clean = validateInput(opts.input);

  try {
    return await transaction(async c => {
      let link: PrivateLink | null = null;
      if (opts.linkToken) {
        link = (await c.query('SELECT * FROM private_links WHERE token = $1 FOR UPDATE', [opts.linkToken])).rows[0] ?? null;
        const problem = linkProblem(link, now);
        if (problem) throw new BookingError(problem);
        if (link!.event_type_id !== opts.eventTypeId) throw new BookingError('Dieser Link gilt nicht für diese Terminart.');
      }

      const t = (await c.query(
        `SELECT e.*, u.timezone AS host_timezone FROM event_types e JOIN users u ON u.id = e.host_id WHERE e.id = $1 AND NOT e.archived`,
        [opts.eventTypeId])).rows[0] as (EventType & { host_timezone: string }) | undefined;
      if (!t) throw new BookingError('Diese Terminart gibt es nicht mehr.');
      if (t.access === 'link' && !link) throw new BookingError('Für diese Terminart brauchst du einen persönlichen Link.');

      const rules = rulesOf(t);
      const start = opts.input.start;
      const { schedule, busy } = await loadAvailabilityInput(c, t.host_id,
        new Date(start.getTime() - 86_400_000), new Date(start.getTime() + 86_400_000));
      if (!isSlotFree({ rules, timezone: t.host_timezone, schedule, busy, now, start })) {
        throw new BookingError('Diese Uhrzeit ist leider nicht mehr frei. Bitte wähle eine andere.');
      }

      const end = new Date(start.getTime() + t.duration * 60_000);
      const blockedFrom = new Date(start.getTime() - t.buffer_before * 60_000);
      const blockedTo = new Date(end.getTime() + t.buffer_after * 60_000);
      const ref = randomToken(16);
      await c.query(
        `INSERT INTO bookings (ref, event_type_id, host_id, start_at, end_at, blocked, name, email, note, via, private_link_id)
         VALUES ($1, $2, $3, $4, $5, tstzrange($6, $7, '[)'), $8, $9, $10, $11, $12)`,
        [ref, t.id, t.host_id, start, end, blockedFrom, blockedTo, clean.name, clean.email, clean.note,
          link ? 'Link · ' + link.label : 'öffentlich', link?.id ?? null]);
      if (link) await c.query('UPDATE private_links SET used = used + 1 WHERE id = $1', [link.id]);
      return { ref };
    });
  } catch (e: unknown) {
    if ((e as { code?: string }).code === '23P01') {
      throw new BookingError('Diese Uhrzeit wurde gerade von jemand anderem gebucht. Bitte wähle eine andere.');
    }
    throw e;
  }
}

export interface BookingView {
  id: number; ref: string; start_at: Date; end_at: Date; status: 'confirmed' | 'cancelled';
  name: string; email: string; note: string; via: string; created_at: Date;
  event_title: string; event_color: string; location: string; host_name: string; host_timezone: string;
}

const BOOKING_SELECT = `SELECT b.id, b.ref, b.start_at, b.end_at, b.status, b.name, b.email, b.note, b.via, b.created_at,
  e.title AS event_title, e.color AS event_color, e.location, u.name AS host_name, u.timezone AS host_timezone
  FROM bookings b JOIN event_types e ON e.id = b.event_type_id JOIN users u ON u.id = b.host_id`;

export const getBookingByRef = (ref: string) => one<BookingView>(`${BOOKING_SELECT} WHERE b.ref = $1`, [ref]);

export function listBookings(hostId: number, filter: 'upcoming' | 'past' | 'cancelled') {
  const where = {
    upcoming: `b.status = 'confirmed' AND b.end_at >= now() ORDER BY b.start_at`,
    past: `b.status = 'confirmed' AND b.end_at < now() ORDER BY b.start_at DESC`,
    cancelled: `b.status = 'cancelled' ORDER BY b.start_at DESC`,
  }[filter];
  return query<BookingView>(`${BOOKING_SELECT} WHERE b.host_id = $1 AND ${where} LIMIT 500`, [hostId]);
}

export async function cancelBooking(hostId: number, bookingId: number) {
  await query(`UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1 AND host_id = $2 AND status = 'confirmed'`, [bookingId, hostId]);
}
