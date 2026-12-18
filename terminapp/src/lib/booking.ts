import type { PoolClient } from 'pg';
import { one, pool, query, transaction } from './db';
import { enqueueFor } from './emails';
import { computeSlots, type DaySlots, type Interval, type Overrides, type ScheduleRange, type SlotRules } from './slots';
import { addDays, hm, utcToZoned } from './time';
import { randomToken } from './tokens';
import { QuestionError, readAnswers, type Answer, type Question } from './questions';

export interface EventType {
  id: number; title: string; slug: string; duration: number; step: number;
  buffer_before: number; buffer_after: number; min_notice_h: number; max_days: number;
  location: string; description: string; color: string; access: 'public' | 'link';
  host_id: number; archived: boolean; host_mode: 'single' | 'round_robin' | 'collective';
  questions: Question[]; daily_limit: number | null;
}
/** host_name: bei Teams die Namen aller Gastgeber; host_timezone: Zeitzone des Verantwortlichen (für die Anzeige) */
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

const ET_SELECT = `SELECT e.*, u.timezone AS host_timezone,
  CASE WHEN e.host_mode = 'single' THEN u.name ELSE
    (SELECT string_agg(h.name, CASE e.host_mode WHEN 'collective' THEN ' & ' ELSE ' oder ' END ORDER BY h.name)
     FROM event_type_hosts x JOIN users h ON h.id = x.user_id WHERE x.event_type_id = e.id AND h.active) END AS host_name
  FROM event_types e JOIN users u ON u.id = e.host_id`;

export const getEventTypeBySlug = (slug: string) =>
  one<EventTypeWithHost>(`${ET_SELECT} WHERE e.slug = $1 AND NOT e.archived`, [slug]);
export const getEventTypeById = (id: number) =>
  one<EventTypeWithHost>(`${ET_SELECT} WHERE e.id = $1`, [id]);
export const getLinkByToken = (token: string) =>
  one<PrivateLink>('SELECT * FROM private_links WHERE token = $1', [token]);

type Db = Pick<PoolClient, 'query'>;

async function loadAvailabilityInput(db: Db, hostId: number, from: Date, to: Date, excludeBookingId = 0) {
  const schedule = (await db.query(
    'SELECT weekday, start_min AS "startMin", end_min AS "endMin" FROM schedules WHERE user_id = $1', [hostId])).rows as ScheduleRange[];
  // Belegte Zeiträume: bestätigte Buchungen (inkl. Puffer, über alle Terminarten) + fremde Kalender
  const busy = (await db.query(
    `SELECT lower(blocked) AS start, upper(blocked) AS "end" FROM booking_hosts
     WHERE user_id = $1 AND confirmed AND blocked && tstzrange($2, $3) AND booking_id <> $4
     UNION ALL
     -- Termine aus verbundenen Kalendern (nur Quellen mit „Konflikte prüfen“)
     SELECT lower(t.span), upper(t.span) FROM busy_times t JOIN cal_sources s ON s.id = t.source_id
     WHERE s.user_id = $1 AND s.check_conflicts AND t.span && tstzrange($2, $3)
     UNION ALL
     -- Blocker (Urlaub, Arzttermin …)
     SELECT lower(span), upper(span) FROM blocks WHERE user_id = $1 AND span && tstzrange($2, $3)`, [hostId, from, to, excludeBookingId])).rows as Interval[];
  // Ausnahmen für einzelne Tage (Tage großzügig gewählt, Zeitzonen-Rand egal)
  const ov = (await db.query(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, start_min, end_min FROM date_overrides
     WHERE user_id = $1 AND day BETWEEN ($2::timestamptz - interval '2 days')::date AND ($3::timestamptz + interval '2 days')::date`,
    [hostId, from, to])).rows as { day: string; start_min: number | null; end_min: number | null }[];
  const overrides: Overrides = {};
  for (const o of ov) {
    overrides[o.day] ??= [];
    if (o.start_min !== null && o.end_min !== null) overrides[o.day].push([o.start_min, o.end_min]);
  }
  return { schedule, busy, overrides };
}

interface Host { id: number; timezone: string }

/** Gastgeber einer Terminart: bei „single“ der Verantwortliche, sonst alle aktiven Mitgastgeber. */
async function hostsOf(db: Db, t: EventType): Promise<Host[]> {
  if (t.host_mode === 'single') {
    return (await db.query('SELECT id, timezone FROM users WHERE id = $1', [t.host_id])).rows as Host[];
  }
  return (await db.query(
    `SELECT u.id, u.timezone FROM event_type_hosts x JOIN users u ON u.id = x.user_id
     WHERE x.event_type_id = $1 AND u.active ORDER BY u.id`, [t.id])).rows as Host[];
}

/** Freie Startzeiten (ISO) eines Gastgebers in seiner eigenen Zeitzone und mit seinem eigenen Plan. */
async function freeStarts(db: Db, t: EventType, h: Host, now: Date, days: number, excludeBookingId: number): Promise<Set<string>> {
  const from = new Date(now.getTime() - 2 * 86_400_000), to = new Date(now.getTime() + (days + 2) * 86_400_000);
  const { schedule, busy, overrides } = await loadAvailabilityInput(db, h.id, from, to, excludeBookingId);
  const res = computeSlots({ rules: rulesOf(t), timezone: h.timezone, schedule, overrides, busy, now,
    fromDay: utcToZoned(now, h.timezone).day, days: days + 1 });
  return new Set(res.flatMap(d => d.slots.map(s => s.start)));
}

/** Kombiniert die Gastgeber: reihum = mindestens einer frei, gemeinsam = alle frei. */
async function combinedStarts(db: Db, t: EventType, now: Date, days: number, excludeBookingId = 0) {
  const hosts = await hostsOf(db, t);
  // Nacheinander: innerhalb einer Transaktion darf ein Client nur eine Abfrage gleichzeitig ausführen
  const perHost: Set<string>[] = [];
  for (const h of hosts) perHost.push(await freeStarts(db, t, h, now, days, excludeBookingId));
  if (!perHost.length) return { hosts, perHost, starts: new Set<string>() };
  const starts = t.host_mode === 'collective'
    ? new Set([...perHost[0]].filter(s => perHost.every(set => set.has(s))))
    : new Set(perHost.flatMap(set => [...set]));
  return { hosts, perHost, starts };
}

/** Freie Slots einer Terminart für die nächsten Tage (bis zur maximalen Vorausbuchung, höchstens 60 Tage). */
export async function availableSlots(t: EventTypeWithHost, now = new Date(), excludeBookingId = 0): Promise<DaySlots[]> {
  const days = Math.min(t.max_days + 1, 60);
  const { starts } = await combinedStarts(pool, t, now, days, excludeBookingId);
  // Anzeige in der Zeitzone des Verantwortlichen
  const tz = t.host_timezone, first = utcToZoned(now, tz).day;
  const out: DaySlots[] = Array.from({ length: days }, (_, i) => ({ day: addDays(first, i), slots: [] }));
  const full = t.daily_limit ? await fullDays(pool, t, tz, now, excludeBookingId) : new Set<string>();
  for (const iso of [...starts].sort()) {
    const z = utcToZoned(new Date(iso), tz);
    if (full.has(z.day)) continue;
    out.find(d => d.day === z.day)?.slots.push({ start: iso, label: hm(z.minutes) });
  }
  return out;
}

/** Tage (YYYY-MM-DD in der Zeitzone tz), an denen das Tageslimit der Terminart erreicht ist. */
async function fullDays(db: Db, t: EventType, tz: string, from: Date, excludeBookingId = 0, day?: Date): Promise<Set<string>> {
  const rows = (await db.query(
    `SELECT to_char(start_at AT TIME ZONE $2, 'YYYY-MM-DD') AS day FROM bookings
     WHERE event_type_id = $1 AND status = 'confirmed' AND id <> $4
       AND ($5::timestamptz IS NULL AND start_at >= $3::timestamptz - interval '1 day'
            OR (start_at AT TIME ZONE $2)::date = ($5::timestamptz AT TIME ZONE $2)::date)
     GROUP BY 1 HAVING count(*) >= $6`,
    [t.id, tz, from, excludeBookingId, day ?? null, t.daily_limit])).rows as { day: string }[];
  return new Set(rows.map(r => r.day));
}

export class BookingError extends Error {}

/** fields: Antworten auf Zusatzfragen aus dem Formular (`q_<id>` → Wert) */
export interface BookingInput { start: Date; name: string; email: string; note: string; fields?: Record<string, string> }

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
export async function book(opts: { eventTypeId: number; linkToken?: string; codeId?: number; input: BookingInput; now?: Date }): Promise<{ ref: string }> {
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
      let code: { id: number; name: string } | null = null;
      if (opts.codeId) {
        code = (await c.query(
          `SELECT a.id, a.name FROM access_codes a JOIN access_code_types x ON x.code_id = a.id
           WHERE a.id = $1 AND a.active AND x.event_type_id = $2 FOR UPDATE OF a`, [opts.codeId, opts.eventTypeId])).rows[0] ?? null;
        if (!code) throw new BookingError('Dein Code gilt nicht (mehr) für diese Terminart.');
      }
      if (t.access === 'link' && !link && !code) throw new BookingError('Für diese Terminart brauchst du einen persönlichen Link.');
      let answers: Answer[];
      try { answers = readAnswers(t.questions ?? [], n => opts.input.fields?.[n] ?? null); }
      catch (e) { throw e instanceof QuestionError ? new BookingError(e.message) : e; }

      const { id } = await insertBooking(c, t, opts.input.start, now, {
        ...clean, answers, via: link ? 'Link · ' + link.label : code ? 'Code · ' + code.name : 'öffentlich', linkId: link?.id ?? null,
      });
      if (link) await c.query('UPDATE private_links SET used = used + 1 WHERE id = $1', [link.id]);
      if (code) {
        await c.query('UPDATE access_codes SET uses = uses + 1, last_used_at = $2 WHERE id = $1', [code.id, now]);
        await c.query('UPDATE bookings SET access_code_id = $2 WHERE id = $1', [id, code.id]);
      }
      // E-Mails landen in derselben Transaktion im Ausgang: keine Buchung ohne Bestätigung und umgekehrt
      await enqueueFor(c, id, ['confirm_customer', 'new_host']);
      return { ref: (await c.query('SELECT ref FROM bookings WHERE id = $1', [id])).rows[0].ref as string };
    });
  } catch (e: unknown) {
    throw friendlyOverlap(e);
  }
}

function friendlyOverlap(e: unknown) {
  if ((e as { code?: string }).code === '23P01') {
    return new BookingError('Diese Uhrzeit wurde gerade von jemand anderem gebucht. Bitte wähle eine andere.');
  }
  return e;
}

/** Prüft den Slot erneut, wählt die Gastgeber und legt die Buchung an (innerhalb einer laufenden Transaktion). */
async function insertBooking(c: Db, t: EventType & { host_timezone: string }, start: Date, now: Date,
  d: { name: string; email: string; note: string; answers: Answer[]; via: string; linkId: number | null;
    rescheduledFrom?: number; icalUid?: string; icalSeq?: number }) {
  const iso = start.toISOString();
  // Fenster: vom Tag vor dem Termin, damit Mindestvorlauf/„max. Tage“ gleich geprüft werden wie bei der Anzeige
  const days = Math.max(1, Math.ceil((start.getTime() - now.getTime()) / 86_400_000) + 2);
  const { hosts, perHost } = await combinedStarts(c, t, now, Math.min(days, 400));
  const free = hosts.filter((_, i) => perHost[i].has(iso));
  let chosen: Host[];
  if (t.host_mode === 'collective') chosen = free.length === hosts.length && hosts.length ? hosts : [];
  else if (t.host_mode === 'single') chosen = free;
  else chosen = free.length ? [await fairestHost(c, t, free, start)] : [];
  if (!chosen.length) throw new BookingError('Diese Uhrzeit ist leider nicht mehr frei. Bitte wähle eine andere.');
  if (t.daily_limit) {
    // Sperre je Terminart, damit zwei gleichzeitige Buchungen das Limit nicht gemeinsam überschreiten
    await c.query('SELECT pg_advisory_xact_lock(7301, $1)', [t.id]);
    if ((await fullDays(c, t, t.host_timezone, now, 0, start)).size) {
      throw new BookingError('An diesem Tag ist leider kein Termin mehr frei. Bitte wähle einen anderen Tag.');
    }
  }

  const end = new Date(start.getTime() + t.duration * 60_000);
  const blockedFrom = new Date(start.getTime() - t.buffer_before * 60_000);
  const blockedTo = new Date(end.getTime() + t.buffer_after * 60_000);
  const row = (await c.query(
    `INSERT INTO bookings (ref, event_type_id, host_id, start_at, end_at, blocked, name, email, note, via, private_link_id, rescheduled_from, ical_uid, ical_seq, answers)
     VALUES ($1, $2, $3, $4, $5, tstzrange($6, $7, '[)'), $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
    [randomToken(16), t.id, chosen[0].id, start, end, blockedFrom, blockedTo, d.name, d.email, d.note, d.via, d.linkId,
      d.rescheduledFrom ?? null, d.icalUid ?? null, d.icalSeq ?? 0, JSON.stringify(d.answers)])).rows[0];
  for (const h of chosen) {
    await c.query(`INSERT INTO booking_hosts (booking_id, user_id, blocked) VALUES ($1, $2, tstzrange($3, $4, '[)'))`,
      [row.id, h.id, blockedFrom, blockedTo]);
  }
  return { id: row.id as number };
}

/** Reihum: wer in den 30 Tagen um den Termin herum am wenigsten Buchungen dieser Art hat; bei Gleichstand die kleinere ID. */
async function fairestHost(c: Db, t: EventType, free: Host[], start: Date): Promise<Host> {
  const counts = (await c.query(
    `SELECT bh.user_id, count(*)::int AS n FROM booking_hosts bh JOIN bookings b ON b.id = bh.booking_id
     WHERE bh.confirmed AND b.event_type_id = $1 AND bh.user_id = ANY($2)
       AND b.start_at BETWEEN $3::timestamptz - interval '30 days' AND $3::timestamptz + interval '30 days'
     GROUP BY bh.user_id`, [t.id, free.map(h => h.id), start])).rows as { user_id: number; n: number }[];
  const n = (id: number) => counts.find(x => x.user_id === id)?.n ?? 0;
  return [...free].sort((a, b) => n(a.id) - n(b.id) || a.id - b.id)[0];
}

export interface BookingView {
  id: number; ref: string; start_at: Date; end_at: Date; status: 'confirmed' | 'cancelled';
  name: string; email: string; note: string; answers: Answer[]; via: string; created_at: Date;
  cancelled_by: 'host' | 'customer' | 'reschedule' | null; cancel_reason: string; event_type_id: number;
  ical_uid: string | null; ical_seq: number;
  event_title: string; event_color: string; location: string; host_name: string; host_timezone: string;
}

const BOOKING_SELECT = `SELECT b.id, b.ref, b.start_at, b.end_at, b.status, b.name, b.email, b.note, b.answers, b.via, b.created_at,
  b.cancelled_by, b.cancel_reason, b.event_type_id, b.ical_uid, b.ical_seq,
  e.title AS event_title, e.color AS event_color, e.location, u.timezone AS host_timezone,
  (SELECT string_agg(h.name, ' & ' ORDER BY h.name) FROM booking_hosts bh JOIN users h ON h.id = bh.user_id WHERE bh.booking_id = b.id) AS host_name
  FROM bookings b JOIN event_types e ON e.id = b.event_type_id JOIN users u ON u.id = b.host_id`;

export const getBookingByRef = (ref: string) => one<BookingView>(`${BOOKING_SELECT} WHERE b.ref = $1`, [ref]);

/** Buchungen, an denen jemand beteiligt ist – Admins können mit `all` die des ganzen Teams sehen. */
export function listBookings(hostId: number, filter: 'upcoming' | 'past' | 'cancelled', all = false) {
  const where = {
    upcoming: `b.status = 'confirmed' AND b.end_at >= now() ORDER BY b.start_at`,
    past: `b.status = 'confirmed' AND b.end_at < now() ORDER BY b.start_at DESC`,
    // Verschobene Termine tauchen hier nicht auf – es gibt ja die neue Buchung
    cancelled: `b.status = 'cancelled' AND b.cancelled_by IS DISTINCT FROM 'reschedule' ORDER BY b.start_at DESC`,
  }[filter];
  const mine = all ? '($1::int IS NOT NULL)' : 'EXISTS (SELECT 1 FROM booking_hosts x WHERE x.booking_id = b.id AND x.user_id = $1)';
  return query<BookingView>(`${BOOKING_SELECT} WHERE ${mine} AND ${where} LIMIT 500`, [hostId]);
}

/** Alle Buchungen eines Kunden (über die E-Mail), neueste zuerst. Ohne `all` nur die, an denen hostId beteiligt ist. */
export function listCustomerBookings(email: string, hostId: number, all = false) {
  const mine = all ? '($2::int IS NOT NULL)' : 'EXISTS (SELECT 1 FROM booking_hosts x WHERE x.booking_id = b.id AND x.user_id = $2)';
  return query<BookingView & { cancelled_by: string | null }>(
    `${BOOKING_SELECT} WHERE lower(b.email) = lower($1) AND ${mine}
       AND b.cancelled_by IS DISTINCT FROM 'reschedule' ORDER BY b.start_at DESC LIMIT 200`, [email.trim(), hostId]);
}

/** Bestätigte Buchungen in einem Zeitraum (für die Kalenderansicht). */
export function listBookingsBetween(hostId: number, from: Date, to: Date, all = false) {
  const mine = all ? '($1::int IS NOT NULL)' : 'EXISTS (SELECT 1 FROM booking_hosts x WHERE x.booking_id = b.id AND x.user_id = $1)';
  return query<BookingView>(
    `${BOOKING_SELECT} WHERE ${mine} AND b.status = 'confirmed' AND b.start_at < $3 AND b.end_at > $2 ORDER BY b.start_at`, [hostId, from, to]);
}

/** Offene Erinnerungen einer abgesagten Buchung nicht mehr verschicken */
const SKIP_REMINDERS = `UPDATE emails SET status = 'skipped' WHERE booking_id = $1 AND status = 'pending' AND kind LIKE 'reminder_%'`;

/** Absage durch den Gastgeber. Der Kunde bekommt eine E-Mail (mit optionalem Grund). */
export async function cancelBooking(hostId: number, bookingId: number, reason = '') {
  if (reason.length > 500) throw new BookingError('Der Grund ist zu lang (max. 500 Zeichen).');
  await transaction(async c => {
    const r = await c.query(
      `UPDATE bookings SET status = 'cancelled', cancelled_at = now(), cancelled_by = 'host', cancel_reason = $3
       WHERE id = $1 AND status = 'confirmed'
         AND (EXISTS (SELECT 1 FROM booking_hosts x WHERE x.booking_id = $1 AND x.user_id = $2)
              OR EXISTS (SELECT 1 FROM users WHERE id = $2 AND role = 'admin' AND active))
       RETURNING id, end_at`, [bookingId, hostId, reason.trim()]);
    if (!r.rows[0]) return;
    await c.query(SKIP_REMINDERS, [bookingId]);
    // Für vergangene Termine keine Absage-E-Mail mehr
    if (new Date(r.rows[0].end_at) > new Date()) await enqueueFor(c, bookingId, ['cancel_customer']);
  });
}

/* ---------- Selbstverwaltung durch den Kunden (über die geheime Buchungsadresse) ---------- */

export interface ManageInfo {
  booking: BookingView;
  canCancel: boolean; canReschedule: boolean;
  /** Warum gerade nichts geht (z. B. Frist vorbei) – null, wenn alles erlaubt ist */
  blockedReason: string | null;
  cutoffH: number;
  /** Bei verschobenen Terminen: Kennung der neuen Buchung */
  movedTo: string | null;
}

export async function getManageInfo(ref: string, now = new Date()): Promise<ManageInfo | null> {
  const b = await getBookingByRef(ref);
  if (!b) return null;
  const s = (await one<{ cancel_cutoff_h: number; allow_customer_cancel: boolean; allow_customer_reschedule: boolean }>(
    `SELECT u.cancel_cutoff_h, u.allow_customer_cancel, u.allow_customer_reschedule
     FROM bookings b JOIN users u ON u.id = b.host_id WHERE b.id = $1`, [b.id]))!;
  const movedTo = b.cancelled_by === 'reschedule'
    ? (await one<{ ref: string }>('SELECT ref FROM bookings WHERE rescheduled_from = $1', [b.id]))?.ref ?? null : null;
  const deadline = new Date(b.start_at).getTime() - s.cancel_cutoff_h * 3_600_000;
  let blockedReason: string | null = null;
  if (b.status !== 'confirmed') blockedReason = 'Der Termin ist bereits abgesagt.';
  else if (new Date(b.start_at) <= now) blockedReason = 'Der Termin hat schon begonnen.';
  else if (now.getTime() > deadline) blockedReason = `Absagen und Verschieben geht nur bis ${s.cancel_cutoff_h} Stunden vor dem Termin.`;
  return {
    booking: b, cutoffH: s.cancel_cutoff_h, movedTo, blockedReason,
    canCancel: !blockedReason && s.allow_customer_cancel,
    canReschedule: !blockedReason && s.allow_customer_reschedule,
  };
}

/** Sperrt die Buchung und prüft, ob der Kunde sie noch ändern darf. */
async function lockForCustomer(c: Db, ref: string, now: Date, action: 'cancel' | 'reschedule') {
  const b = (await c.query(
    `SELECT b.*, u.cancel_cutoff_h, u.allow_customer_cancel, u.allow_customer_reschedule
     FROM bookings b JOIN users u ON u.id = b.host_id WHERE b.ref = $1 FOR UPDATE OF b`, [ref])).rows[0];
  if (!b) throw new BookingError('Diesen Termin gibt es nicht.');
  if (b.status !== 'confirmed') throw new BookingError('Der Termin ist bereits abgesagt.');
  if (action === 'cancel' && !b.allow_customer_cancel) throw new BookingError('Absagen ist hier nicht möglich. Bitte melde dich direkt.');
  if (action === 'reschedule' && !b.allow_customer_reschedule) throw new BookingError('Verschieben ist hier nicht möglich. Bitte melde dich direkt.');
  if (new Date(b.start_at).getTime() - b.cancel_cutoff_h * 3_600_000 < now.getTime()) {
    throw new BookingError(`Das geht nur bis ${b.cancel_cutoff_h} Stunden vor dem Termin. Bitte melde dich direkt.`);
  }
  return b as { id: number; ref: string; event_type_id: number; start_at: Date; name: string; email: string; note: string; answers: Answer[]; via: string;
    private_link_id: number | null; ical_uid: string | null; ical_seq: number };
}

export async function customerCancel(ref: string, now = new Date()) {
  await transaction(async c => {
    const b = await lockForCustomer(c, ref, now, 'cancel');
    await c.query(`UPDATE bookings SET status = 'cancelled', cancelled_at = $2, cancelled_by = 'customer' WHERE id = $1`, [b.id, now]);
    await c.query(SKIP_REMINDERS, [b.id]);
    await enqueueFor(c, b.id, ['cancel_customer', 'cancel_host']);
  });
}

/**
 * Verschieben = alte Buchung absagen + neue anlegen, in EINER Transaktion.
 * Ist der neue Slot nicht frei, bleibt die alte Buchung unverändert bestehen.
 * Ein privater Link wird dabei nicht erneut verbraucht.
 */
export async function customerReschedule(ref: string, newStart: Date, now = new Date()): Promise<{ ref: string }> {
  if (Number.isNaN(newStart.getTime())) throw new BookingError('Bitte wähle eine Uhrzeit.');
  try {
    return await transaction(async c => {
      const b = await lockForCustomer(c, ref, now, 'reschedule');
      if (new Date(b.start_at).getTime() === newStart.getTime()) throw new BookingError('Das ist die gleiche Uhrzeit wie bisher.');
      const t = (await c.query(
        `SELECT e.*, u.timezone AS host_timezone FROM event_types e JOIN users u ON u.id = e.host_id WHERE e.id = $1`,
        [b.event_type_id])).rows[0] as EventType & { host_timezone: string };
      if (t.archived) throw new BookingError('Diese Terminart wird nicht mehr angeboten. Bitte melde dich direkt.');
      await c.query(`UPDATE bookings SET status = 'cancelled', cancelled_at = $2, cancelled_by = 'reschedule' WHERE id = $1`, [b.id, now]);
      await c.query(SKIP_REMINDERS, [b.id]);
      const { id } = await insertBooking(c, t, newStart, now, {
        name: b.name, email: b.email, note: b.note, answers: b.answers, via: b.via, linkId: b.private_link_id, rescheduledFrom: b.id,
        icalUid: b.ical_uid ?? b.ref, icalSeq: b.ical_seq + 1,
      });
      await enqueueFor(c, id, ['reschedule_customer', 'reschedule_host'], { oldStart: new Date(b.start_at) });
      return { ref: (await c.query('SELECT ref FROM bookings WHERE id = $1', [id])).rows[0].ref as string };
    });
  } catch (e) {
    throw friendlyOverlap(e);
  }
}
