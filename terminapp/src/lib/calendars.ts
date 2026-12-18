// Fremde Kalender lesen: Abo-Links (.ics) und CalDAV (z. B. iCloud).
// Abgleich alle 10 Minuten im Hintergrund; gespeichert werden nur belegte Zeiträume.
import { DAVClient } from 'tsdav';
import { one, query, transaction } from './db';
import { baseUrl, enqueueMail } from './emails';
import { mergeIntervals, parseBusy } from './ical';
import { enqueuePush } from './push';
import { decrypt, encrypt } from './secret';
import type { Interval } from './slots';

export const SYNC_MINUTES = 10;
/** Nach so vielen Stunden ohne erfolgreichen Abgleich bekommt der Gastgeber eine Warnung */
export const STALE_HOURS = 6;
const WINDOW_DAYS = 370;
const MAX_BYTES = 15 * 1024 * 1024;

export interface IcsSecret { url: string }
export interface CaldavAccount { serverUrl: string; username: string; password: string }
export interface CaldavSecret extends CaldavAccount { calendarUrl: string }

export interface CalSource {
  id: number; user_id: number; kind: 'ics' | 'caldav'; name: string; host_hint: string;
  check_conflicts: boolean; ignore_all_day: boolean; write_bookings: boolean; write_error: string | null; write_failing_since: Date | null;
  last_try_at: Date | null; last_ok_at: Date | null; last_error: string | null; created_at: Date;
}

export class CalendarError extends Error {}

/* ---------- Abo-Link (.ics) ---------- */

export function normalizeIcsUrl(input: string): URL {
  let s = input.trim();
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, 'https://');
  let u: URL;
  try { u = new URL(s); } catch { throw new CalendarError('Das ist keine gültige Adresse.'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new CalendarError('Die Adresse muss mit https:// oder webcal:// beginnen.');
  return u;
}

async function readLimited(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { await reader.cancel(); throw new CalendarError('Der Kalender ist zu groß (über 15 MB).'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function fetchIcs(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(normalizeIcsUrl(url), {
      headers: { Accept: 'text/calendar, */*;q=0.5', 'User-Agent': 'Termin-App Kalenderabgleich' },
      signal: AbortSignal.timeout(20_000), redirect: 'follow',
    });
  } catch (e) {
    if (e instanceof CalendarError) throw e;
    throw new CalendarError('Der Kalender ist nicht erreichbar (Zeitüberschreitung oder falsche Adresse).');
  }
  if (res.status === 401 || res.status === 403) throw new CalendarError(`Zugriff verweigert (${res.status}). Ist es der geheime/öffentliche Link?`);
  if (res.status === 404) throw new CalendarError('Unter dieser Adresse gibt es keinen Kalender (404). Wurde der Link zurückgesetzt?');
  if (!res.ok) throw new CalendarError(`Der Kalender-Server antwortet mit Fehler ${res.status}.`);
  const text = await readLimited(res);
  if (!text.includes('BEGIN:VCALENDAR')) throw new CalendarError('Unter dieser Adresse liegt kein Kalender (.ics), sondern z. B. eine Webseite.');
  return text;
}

/* ---------- CalDAV (iCloud & Co.) ---------- */

async function davLogin(a: CaldavAccount) {
  const client = new DAVClient({
    serverUrl: a.serverUrl, credentials: { username: a.username, password: a.password },
    authMethod: 'Basic', defaultAccountType: 'caldav',
  });
  try {
    await client.login();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/401|unauthori[sz]ed|invalid credentials/i.test(msg)) {
      throw new CalendarError('Anmeldung abgelehnt. Bei iCloud brauchst du ein app-spezifisches Passwort (account.apple.com → Anmeldung und Sicherheit).');
    }
    throw new CalendarError(`Verbindung zum Kalender-Server fehlgeschlagen: ${msg.slice(0, 160)}`);
  }
  return client;
}

export async function discoverCalendars(a: CaldavAccount): Promise<{ url: string; name: string }[]> {
  try { new URL(a.serverUrl); } catch { throw new CalendarError('Ungültige Server-Adresse.'); }
  if (!a.username || !a.password) throw new CalendarError('Benutzername und Passwort fehlen.');
  const client = await davLogin(a);
  const cals = await client.fetchCalendars();
  return cals
    .filter(c => !c.components || c.components.includes('VEVENT'))
    .map(c => ({ url: c.url, name: typeof c.displayName === 'string' && c.displayName ? c.displayName : 'Kalender' }));
}

async function fetchCaldav(s: CaldavSecret, from: Date, to: Date): Promise<string[]> {
  const client = await davLogin(s);
  const objects = await client.fetchCalendarObjects({
    calendar: { url: s.calendarUrl },
    timeRange: { start: from.toISOString(), end: to.toISOString() },
  });
  return objects.map(o => String(o.data ?? '')).filter(d => d.includes('BEGIN:VCALENDAR'));
}

/* ---------- Abgleich ---------- */

async function loadBusy(source: CalSource & { secret: string }, timezone: string, from: Date, to: Date): Promise<Interval[]> {
  const opts = { from, to, timezone, ignoreAllDay: source.ignore_all_day };
  const parse = (text: string) => {
    try { return parseBusy(text, opts); }
    catch { throw new CalendarError('Die Kalenderdaten konnten nicht gelesen werden.'); }
  };
  if (source.kind === 'ics') return parse(await fetchIcs(decrypt<IcsSecret>(source.secret).url));
  const parts = await fetchCaldav(decrypt<CaldavSecret>(source.secret), from, to);
  return mergeIntervals(parts.flatMap(parse));
}

/** Gleicht eine Quelle ab. Bei Fehlern bleiben die zuletzt bekannten belegten Zeiten erhalten (sicherer als „alles frei“). */
export async function syncSource(id: number, now = new Date(), force = false): Promise<{ ok: boolean; count?: number; error?: string }> {
  // Quelle „beanspruchen“, damit zwei Prozesse nicht gleichzeitig abgleichen
  const src = await one<CalSource & { secret: string; timezone: string }>(
    `UPDATE cal_sources s SET last_try_at = $2 FROM users u
     WHERE s.id = $1 AND u.id = s.user_id AND ($3 OR s.last_try_at IS NULL OR s.last_try_at < $2::timestamptz - interval '2 minutes')
     RETURNING s.*, u.timezone`, [id, now, force]);
  if (!src) return { ok: false, error: 'läuft bereits' };
  const from = new Date(now.getTime() - 86_400_000), to = new Date(now.getTime() + WINDOW_DAYS * 86_400_000);
  try {
    const busy = await loadBusy(src, src.timezone, from, to);
    await transaction(async c => {
      await c.query('DELETE FROM busy_times WHERE source_id = $1', [id]);
      // In Blöcken einfügen
      for (let i = 0; i < busy.length; i += 500) {
        const chunk = busy.slice(i, i + 500);
        await c.query(
          `INSERT INTO busy_times (source_id, span)
           SELECT $1, tstzrange(s, e, '[)') FROM unnest($2::timestamptz[], $3::timestamptz[]) AS t(s, e)`,
          [id, chunk.map(b => b.start), chunk.map(b => b.end)]);
      }
      await c.query(`UPDATE cal_sources SET last_ok_at = $2, last_error = NULL, error_notified_at = NULL WHERE id = $1`, [id, now]);
    });
    return { ok: true, count: busy.length };
  } catch (e) {
    const msg = e instanceof CalendarError ? e.message : `Unerwarteter Fehler: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`;
    if (!(e instanceof CalendarError)) console.error(`[kalender] Quelle ${id}:`, e);
    await query('UPDATE cal_sources SET last_error = $2 WHERE id = $1', [id, msg]);
    await warnIfStale(id, now);
    return { ok: false, error: msg };
  }
}

/** Einmalige E-Mail an den Gastgeber, wenn ein Kalender seit Stunden nicht abgeglichen werden konnte. */
async function warnIfStale(id: number, now: Date) {
  await transaction(async c => {
    const s = (await c.query(
      `UPDATE cal_sources s SET error_notified_at = $2 FROM users u
       WHERE s.id = $1 AND u.id = s.user_id AND s.error_notified_at IS NULL AND s.check_conflicts
         AND COALESCE(s.last_ok_at, s.created_at) < $2::timestamptz - make_interval(hours => $3)
       RETURNING s.name, s.last_error, u.id AS user_id, u.email, u.name AS user_name`, [id, now, STALE_HOURS])).rows[0];
    if (!s) return;
    await enqueuePush(c, { userId: s.user_id }, { title: 'Kalender-Abgleich gestört', body: `„${s.name}“ blockiert gerade keine Zeiten.`, url: `${baseUrl()}/admin/kalender` });
    await enqueueMail(c, {
      kind: 'sync_error', to: s.email,
      subject: `Kalender „${s.name}“ wird nicht mehr abgeglichen`,
      text: `Hallo ${s.user_name},\n\nder Kalender „${s.name}“ konnte seit über ${STALE_HOURS} Stunden nicht gelesen werden.\nFehler: ${s.last_error}\n\nNeue private Termine aus diesem Kalender blockieren deshalb gerade KEINE Buchungszeiten. Bitte prüfe die Verbindung:\n${baseUrl()}/admin/kalender\n\nDiese E-Mail wurde automatisch verschickt.`,
    }, null);
  });
}

/** Alle fälligen Quellen abgleichen (vom Hintergrund-Prozess aufgerufen). */
export async function syncDueSources(now = new Date()): Promise<number> {
  const due = await query<{ id: number }>(
    `SELECT id FROM cal_sources WHERE last_try_at IS NULL OR last_try_at < $1::timestamptz - make_interval(mins => $2) ORDER BY last_try_at NULLS FIRST LIMIT 20`,
    [now, SYNC_MINUTES]);
  for (const s of due) await syncSource(s.id, now);
  return due.length;
}

/* ---------- Verwaltung ---------- */

export async function addIcsSource(userId: number, name: string, url: string, now = new Date()) {
  const u = normalizeIcsUrl(url);
  // Erst prüfen, dann speichern: ein falscher Link soll gar nicht erst angelegt werden
  const text = await fetchIcs(u.toString());
  try { parseBusy(text, { from: now, to: new Date(now.getTime() + 86_400_000), timezone: 'UTC' }); }
  catch { throw new CalendarError('Die Kalenderdaten konnten nicht gelesen werden.'); }
  const row = await one<{ id: number }>(
    `INSERT INTO cal_sources (user_id, kind, name, host_hint, secret) VALUES ($1, 'ics', $2, $3, $4) RETURNING id`,
    [userId, name, u.hostname, encrypt({ url: u.toString() } satisfies IcsSecret)]);
  return syncSource(row!.id, now, true);
}

export async function addCaldavSources(userId: number, account: CaldavAccount, picked: string[], now = new Date()) {
  const available = await discoverCalendars(account);
  const chosen = available.filter(c => picked.includes(c.url));
  if (!chosen.length) throw new CalendarError('Bitte mindestens einen Kalender auswählen.');
  const host = new URL(account.serverUrl).hostname;
  const results = [];
  for (const c of chosen) {
    const row = await one<{ id: number }>(
      `INSERT INTO cal_sources (user_id, kind, name, host_hint, secret) VALUES ($1, 'caldav', $2, $3, $4) RETURNING id`,
      [userId, c.name, host, encrypt({ ...account, calendarUrl: c.url } satisfies CaldavSecret)]);
    results.push(await syncSource(row!.id, now, true));
  }
  return results;
}

export const listSources = (userId: number) => query<CalSource & { upcoming: number; written: number }>(
  `SELECT s.id, s.user_id, s.kind, s.name, s.host_hint, s.check_conflicts, s.ignore_all_day, s.write_bookings, s.write_error, s.write_failing_since, s.last_try_at,
     (SELECT count(*)::int FROM cal_events ce WHERE ce.source_id = s.id) AS written, s.last_ok_at, s.last_error, s.created_at,
     (SELECT count(*)::int FROM busy_times b WHERE b.source_id = s.id AND b.span && tstzrange(now(), now() + interval '30 days')) AS upcoming
   FROM cal_sources s WHERE s.user_id = $1 ORDER BY s.created_at`, [userId]);

/** Belegte Zeiten aus fremden Kalendern für die Vorschau (ohne Titel – die werden nicht gespeichert) */
export const upcomingBusy = (userId: number, days = 7) => query<{ start: Date; end: Date; source: string }>(
  `SELECT lower(b.span) AS start, upper(b.span) AS "end", s.name AS source FROM busy_times b JOIN cal_sources s ON s.id = b.source_id
   WHERE s.user_id = $1 AND s.check_conflicts AND b.span && tstzrange(now(), now() + make_interval(days => $2))
   ORDER BY lower(b.span) LIMIT 100`, [userId, days]);
