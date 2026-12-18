// Stufe 6: Buchungen in Kalender schreiben.
// 1. Abo-Adresse (.ics) pro Person – funktioniert mit jedem Kalender, aber nur so aktuell,
//    wie der Kalender sie abruft (Apple: einstellbar, Google: oft nur alle paar Stunden).
// 2. CalDAV (iCloud, Nextcloud …): sofort eintragen und bei Absage wieder löschen.
//    Der Hintergrund gleicht ab: Was bestätigt ist, wird eingetragen; was abgesagt ist, gelöscht.
import { one, query, transaction } from './db';
import { CalendarError, type CaldavSecret } from './calendars';
import { baseUrl, enqueueMail } from './emails';
import { enqueuePush } from './push';
import { buildFeed, buildIcs, type IcsEvent } from './ics';
import { randomToken } from './tokens';
import { decrypt } from './secret';

const RETRY_MIN = 5;
/** So lange darf das Eintragen am Stück scheitern, bevor der Gastgeber gewarnt wird */
export const WRITE_WARN_MIN = 60;
const BATCH = 50;

interface HostRow {
  booking_id: number; ref: string; ical_uid: string | null; start_at: Date; end_at: Date;
  title: string; location: string; name: string; email: string; note: string; hosts: string; host_count: number;
}

const HOST_ROW = `
  b.id AS booking_id, b.ref, b.ical_uid, b.start_at, b.end_at, e.title, e.location, b.name, b.email, b.note,
  (SELECT string_agg(h.name, ' & ' ORDER BY h.name) FROM booking_hosts x JOIN users h ON h.id = x.user_id WHERE x.booking_id = b.id) AS hosts,
  (SELECT count(*)::int FROM booking_hosts x WHERE x.booking_id = b.id) AS host_count`;

/** Der Eintrag im Kalender des Gastgebers. Mit `details = false` ohne Kundendaten. */
export function hostEvent(r: HostRow, userId: number, details: boolean): IcsEvent {
  const lines = details
    ? [`Kunde: ${r.name} <${r.email}>`, ...(r.note ? [`Nachricht: ${r.note}`] : [])]
    : [];
  if (r.host_count > 1) lines.push(`Gastgeber: ${r.hosts}`);
  lines.push(`${baseUrl()}/admin`);
  return {
    // eigene UID je Gastgeber, damit sie sich nicht mit der Datei des Kunden in die Quere kommt
    uid: `${r.ical_uid ?? r.ref}-h${userId}`,
    start: new Date(r.start_at), end: new Date(r.end_at),
    summary: details ? `${r.title}: ${r.name}` : r.title,
    location: r.location, description: lines.join('\n'), invite: false,
  };
}

/* ---------- Abo-Adresse ---------- */

export async function ensureFeedToken(userId: number, renew = false): Promise<string> {
  const row = await one<{ feed_token: string }>(
    `UPDATE users SET feed_token = CASE WHEN $2 OR feed_token IS NULL THEN $3 ELSE feed_token END WHERE id = $1 RETURNING feed_token`,
    [userId, renew, randomToken(24)]);
  return row!.feed_token;
}

export const feedUrl = (token: string) => `${baseUrl()}/feed/${token}.ics`;

/** Inhalt der Abo-Adresse; null bei unbekannter Adresse */
export async function feedFor(token: string, now = new Date()): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const user = await one<{ id: number; name: string; cal_details: boolean }>(
    'SELECT id, name, cal_details FROM users WHERE feed_token = $1 AND active', [token]);
  if (!user) return null;
  const rows = await query<HostRow>(
    `SELECT ${HOST_ROW} FROM bookings b JOIN event_types e ON e.id = b.event_type_id
     WHERE b.status = 'confirmed' AND b.end_at > $2::timestamptz - interval '30 days'
       AND EXISTS (SELECT 1 FROM booking_hosts x WHERE x.booking_id = b.id AND x.user_id = $1)
     ORDER BY b.start_at LIMIT 2000`, [user.id, now]);
  return buildFeed(`Buchungen ${user.name}`, rows.map(r => hostEvent(r, user.id, user.cal_details)), now);
}

/* ---------- CalDAV schreiben ---------- */

export interface DavWriter {
  put(s: CaldavSecret, url: string, ics: string): Promise<void>;
  del(s: CaldavSecret, url: string): Promise<void>;
}

function davFail(status: number, what: string): CalendarError {
  if (status === 401 || status === 403) return new CalendarError(`${what} abgelehnt (${status}). Ist das Passwort noch gültig und darf in diesen Kalender geschrieben werden?`);
  if (status === 404) return new CalendarError(`${what} fehlgeschlagen: Kalender nicht gefunden (404). Wurde er gelöscht?`);
  return new CalendarError(`${what} fehlgeschlagen: Server antwortet mit Fehler ${status}.`);
}

const auth = (s: CaldavSecret) => 'Basic ' + Buffer.from(`${s.username}:${s.password}`).toString('base64');

async function davFetch(url: string, init: RequestInit): Promise<Response> {
  try { return await fetch(url, { ...init, signal: AbortSignal.timeout(20_000), redirect: 'follow' }); }
  catch { throw new CalendarError('Der Kalender-Server ist nicht erreichbar (Zeitüberschreitung).'); }
}

export const davWriter: DavWriter = {
  async put(s, url, ics) {
    const res = await davFetch(url, { method: 'PUT', body: ics, headers: { Authorization: auth(s), 'Content-Type': 'text/calendar; charset=utf-8' } });
    if (!res.ok) throw davFail(res.status, 'Eintragen');
  },
  async del(s, url) {
    const res = await davFetch(url, { method: 'DELETE', headers: { Authorization: auth(s) } });
    if (!res.ok && res.status !== 404 && res.status !== 410) throw davFail(res.status, 'Löschen');
  },
};

export function eventUrl(calendarUrl: string, uid: string): string {
  const base = calendarUrl.endsWith('/') ? calendarUrl : calendarUrl + '/';
  return new URL(encodeURIComponent(uid) + '.ics', base).toString();
}

interface Claimed { id: number; user_id: number; secret: string; write_bookings: boolean; cal_details: boolean }

/** Gleicht alle Kalender ab, in die geschrieben wird (oder aus denen noch etwas gelöscht werden muss). */
export async function processCalWrites(now = new Date(), w: DavWriter = davWriter): Promise<number> {
  const claimed = await query<Claimed>(
    `UPDATE cal_sources s SET write_locked_at = $1 FROM users u
     WHERE u.id = s.user_id AND s.id IN (
       SELECT c.id FROM cal_sources c
       WHERE c.kind = 'caldav'
         AND (c.write_locked_at IS NULL OR c.write_locked_at < $1::timestamptz - interval '5 minutes')
         AND (c.write_retry_at IS NULL OR c.write_retry_at <= $1)
         AND ((c.write_bookings AND EXISTS (
                 SELECT 1 FROM booking_hosts x JOIN bookings b ON b.id = x.booking_id
                 WHERE x.user_id = c.user_id AND b.status = 'confirmed' AND b.end_at > $1
                   AND NOT EXISTS (SELECT 1 FROM cal_events ce WHERE ce.source_id = c.id AND ce.booking_id = b.id)))
           OR EXISTS (
                 SELECT 1 FROM cal_events ce JOIN bookings b ON b.id = ce.booking_id
                 WHERE ce.source_id = c.id AND (b.status <> 'confirmed' OR NOT c.write_bookings)))
       ORDER BY c.id LIMIT 10 FOR UPDATE SKIP LOCKED)
     RETURNING s.id, s.user_id, s.secret, s.write_bookings, u.cal_details`, [now]);

  let done = 0;
  for (const src of claimed) {
    try {
      const secret = decrypt<CaldavSecret>(src.secret);
      const gone = await query<{ booking_id: number; url: string }>(
        `SELECT ce.booking_id, ce.url FROM cal_events ce JOIN bookings b ON b.id = ce.booking_id
         WHERE ce.source_id = $1 AND (b.status <> 'confirmed' OR NOT $2) LIMIT ${BATCH}`, [src.id, src.write_bookings]);
      for (const g of gone) {
        await w.del(secret, g.url);
        await query('DELETE FROM cal_events WHERE source_id = $1 AND booking_id = $2', [src.id, g.booking_id]);
        done++;
      }
      if (src.write_bookings) {
        const todo = await query<HostRow>(
          `SELECT ${HOST_ROW} FROM bookings b JOIN event_types e ON e.id = b.event_type_id
           WHERE b.status = 'confirmed' AND b.end_at > $3
             AND EXISTS (SELECT 1 FROM booking_hosts x WHERE x.booking_id = b.id AND x.user_id = $2)
             AND NOT EXISTS (SELECT 1 FROM cal_events ce WHERE ce.source_id = $1 AND ce.booking_id = b.id)
           ORDER BY b.start_at LIMIT ${BATCH}`, [src.id, src.user_id, now]);
        for (const r of todo) {
          const ev = hostEvent(r, src.user_id, src.cal_details);
          const url = eventUrl(secret.calendarUrl, ev.uid);
          await w.put(secret, url, buildIcs(ev, now));
          await query(
            `INSERT INTO cal_events (source_id, booking_id, url, written_at) VALUES ($1, $2, $3, $4)
             ON CONFLICT (source_id, booking_id) DO UPDATE SET url = EXCLUDED.url, written_at = EXCLUDED.written_at`,
            [src.id, r.booking_id, url, now]);
          done++;
        }
      }
      await query(
        `UPDATE cal_sources SET write_error = NULL, write_retry_at = NULL, write_locked_at = NULL, write_failing_since = NULL, write_notified_at = NULL
         WHERE id = $1`, [src.id]);
    } catch (e) {
      const msg = e instanceof CalendarError ? e.message : `Unerwarteter Fehler: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`;
      if (!(e instanceof CalendarError)) console.error(`[kalender] Schreiben in Quelle ${src.id}:`, e);
      await query(
        `UPDATE cal_sources SET write_error = $2, write_retry_at = $3::timestamptz + make_interval(mins => $4), write_locked_at = NULL,
           write_failing_since = COALESCE(write_failing_since, $3) WHERE id = $1`,
        [src.id, msg, now, RETRY_MIN]);
      await warnWriteFailing(src.id, now);
    }
  }
  return done;
}

/** Einmalige E-Mail und Push, wenn das Eintragen seit über einer Stunde scheitert. */
async function warnWriteFailing(id: number, now: Date) {
  await transaction(async c => {
    const s = (await c.query(
      `UPDATE cal_sources s SET write_notified_at = $2 FROM users u
       WHERE s.id = $1 AND u.id = s.user_id AND u.active AND s.write_notified_at IS NULL
         AND s.write_failing_since <= $2::timestamptz - make_interval(mins => $3)
       RETURNING s.name, s.write_error, s.write_bookings, u.id AS user_id, u.email, u.name AS user_name`, [id, now, WRITE_WARN_MIN])).rows[0];
    if (!s) return;
    const what = s.write_bookings ? 'Neue Buchungen und Absagen landen gerade NICHT in diesem Kalender' : 'Alte Einträge konnten aus diesem Kalender nicht entfernt werden';
    await enqueuePush(c, { userId: s.user_id }, { title: 'Kalender-Eintrag gestört', body: `„${s.name}“: ${what.toLowerCase()}.`, url: `${baseUrl()}/admin/kalender` });
    await enqueueMail(c, {
      kind: 'write_error', to: s.email,
      subject: `Buchungen werden nicht mehr in „${s.name}“ eingetragen`,
      text: `Hallo ${s.user_name},\n\nseit über ${WRITE_WARN_MIN} Minuten klappt das Eintragen in deinen Kalender „${s.name}“ nicht.\nFehler: ${s.write_error}\n\n${what}. In der Termin-App selbst ist alles aktuell, und es wird alle ${RETRY_MIN} Minuten neu versucht.\n\nBitte prüfe die Verbindung (bei iCloud z. B. ein neues app-spezifisches Passwort):\n${baseUrl()}/admin/kalender\n\nDiese E-Mail wurde automatisch verschickt.`,
    }, null);
  });
}

/** Vor dem Entfernen eines Kalenders: eingetragene Buchungen dort löschen (so gut es geht). */
export async function removeWrittenEvents(sourceId: number, w: DavWriter = davWriter): Promise<void> {
  const src = await one<{ secret: string }>(`SELECT secret FROM cal_sources WHERE id = $1 AND kind = 'caldav'`, [sourceId]);
  if (!src) return;
  const secret = decrypt<CaldavSecret>(src.secret);
  for (const e of await query<{ url: string }>('SELECT url FROM cal_events WHERE source_id = $1', [sourceId])) {
    try { await w.del(secret, e.url); } catch { /* Kalender evtl. schon weg – dann bleibt nichts zu tun */ }
  }
}

/** Nach Änderung von „Kundennamen zeigen“: bestehende Einträge neu schreiben lassen. */
export async function rewriteAll(userId: number) {
  await query(
    `DELETE FROM cal_events ce USING bookings b, cal_sources s
     WHERE b.id = ce.booking_id AND s.id = ce.source_id AND s.user_id = $1 AND b.status = 'confirmed' AND s.write_bookings`, [userId]);
  await query('UPDATE cal_sources SET write_retry_at = NULL WHERE user_id = $1', [userId]);
}
