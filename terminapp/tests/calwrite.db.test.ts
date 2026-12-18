// Stufe 6: Buchungen in Kalender schreiben (CalDAV mit nachgebautem Server) und Abo-Adresse.
// Start: TEST_DATABASE_URL=postgres://… npm test   (die Datenbank wird geleert!)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const enabled = !!process.env.TEST_DATABASE_URL;
process.env.APP_SECRET ??= 'test-geheimnis-test-geheimnis-test-geheimnis';

describe.skipIf(!enabled)('Stufe 6 (Datenbank)', async () => {
  const { pool, query, one } = await import('../src/lib/db');
  const { book, cancelBooking, customerReschedule } = await import('../src/lib/booking');
  const { processCalWrites, feedFor, ensureFeedToken, rewriteAll, removeWrittenEvents } = await import('../src/lib/calwrite');
  const { encrypt } = await import('../src/lib/secret');
  const { zonedToUtc } = await import('../src/lib/time');

  const now = new Date('2031-03-03T06:00:00Z');
  const at = (min: number) => zonedToUtc('2031-03-05', min, 'Europe/Berlin');
  let host = 0, typeId = 0, src = 0;

  // Nachgebauter CalDAV-Server: merkt sich, was eingetragen ist
  const store = new Map<string, string>();
  let fail: number | null = null;
  const fake = {
    async put(_s: unknown, url: string, ics: string) { if (fail) throw new (await import('../src/lib/calendars')).CalendarError(`Fehler ${fail}`); store.set(url, ics); },
    async del(_s: unknown, url: string) { if (fail) throw new Error('weg'); store.delete(url); },
  };
  const input = (start: Date) => ({ start, name: 'Anna Kunde', email: 'anna@example.de', note: 'Bitte klingeln' });

  beforeAll(async () => {
    await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.query(readFileSync(join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    host = (await one<{ id: number }>(`INSERT INTO users (email, name, password_hash) VALUES ('g@example.de', 'Marvin', 'x') RETURNING id`))!.id;
    for (let wd = 1; wd <= 5; wd++) await query('INSERT INTO schedules (user_id, weekday, start_min, end_min) VALUES ($1, $2, 540, 720)', [host, wd]);
    typeId = (await one<{ id: number }>(
      `INSERT INTO event_types (title, slug, duration, step, buffer_before, buffer_after, min_notice_h, max_days, host_id, access, location)
       VALUES ('Massage', 'massage', 60, 60, 0, 0, 0, 30, $1, 'public', 'Praxis') RETURNING id`, [host]))!.id;
    await query('INSERT INTO event_type_hosts VALUES ($1, $2)', [typeId, host]);
    src = (await one<{ id: number }>(
      `INSERT INTO cal_sources (user_id, kind, name, host_hint, secret, last_try_at) VALUES ($1, 'caldav', 'Privat', 'caldav.icloud.com', $2, now()) RETURNING id`,
      [host, encrypt({ serverUrl: 'https://dav.example', username: 'u', password: 'p', calendarUrl: 'https://dav.example/cal/privat' })]))!.id;
  });
  beforeEach(async () => {
    store.clear(); fail = null;
    for (const t of ['cal_events', 'emails', 'pushes', 'push_subs', 'bookings']) await query(`DELETE FROM ${t}`);
    await query('UPDATE cal_sources SET write_bookings = false, write_error = NULL, write_retry_at = NULL, write_locked_at = NULL, write_failing_since = NULL, write_notified_at = NULL');
    await query('UPDATE users SET cal_details = true');
  });
  afterAll(async () => { await pool.end(); });

  it('schreibt erst nach dem Einschalten, mit Kundendaten und ohne METHOD/Alarm', async () => {
    await book({ eventTypeId: typeId, input: input(at(600)), now });
    expect(await processCalWrites(now, fake)).toBe(0);
    await query('UPDATE cal_sources SET write_bookings = true WHERE id = $1', [src]);
    expect(await processCalWrites(now, fake)).toBe(1);
    const [[url, ics]] = [...store];
    expect(url).toMatch(/^https:\/\/dav\.example\/cal\/privat\/.+-h\d+%40termine\.ics$|^https:\/\/dav\.example\/cal\/privat\/.+-h\d+\.ics$/);
    expect(ics).toContain('SUMMARY:Massage: Anna Kunde');
    expect(ics).toContain('Bitte klingeln');
    expect(ics).toContain('LOCATION:Praxis');
    expect(ics).not.toContain('METHOD:');
    expect(ics).not.toContain('VALARM');
    expect(await processCalWrites(now, fake)).toBe(0); // nichts doppelt
  });

  it('Absage und Verschieben: alter Eintrag weg, neuer da', async () => {
    await query('UPDATE cal_sources SET write_bookings = true WHERE id = $1', [src]);
    const a = await book({ eventTypeId: typeId, input: input(at(600)), now });
    const b = await book({ eventTypeId: typeId, input: input(at(660)), now });
    await processCalWrites(now, fake);
    expect(store.size).toBe(2);
    const idA = (await one<{ id: number }>('SELECT id FROM bookings WHERE ref = $1', [a.ref]))!.id;
    await cancelBooking(host, idA);
    expect(await processCalWrites(now, fake)).toBe(1);
    expect(store.size).toBe(1);
    await customerReschedule(b.ref, at(540), now);
    await processCalWrites(now, fake);
    expect(store.size).toBe(1);
    expect([...store.values()][0]).toContain('DTSTART:20310305T080000Z');
  });

  it('Fehler: Meldung gespeichert, Wiederholung erst nach 5 Minuten, dann klappt es', async () => {
    await query('UPDATE cal_sources SET write_bookings = true WHERE id = $1', [src]);
    await book({ eventTypeId: typeId, input: input(at(600)), now });
    fail = 401;
    await processCalWrites(now, fake);
    expect((await one<{ write_error: string }>('SELECT write_error FROM cal_sources WHERE id = $1', [src]))!.write_error).toContain('401');
    fail = null;
    expect(await processCalWrites(new Date(now.getTime() + 60_000), fake)).toBe(0);
    expect(await processCalWrites(new Date(now.getTime() + 6 * 60_000), fake)).toBe(1);
    expect((await one<{ write_error: string | null }>('SELECT write_error FROM cal_sources WHERE id = $1', [src]))!.write_error).toBeNull();
  });

  it('Warnung erst nach einer Stunde Störung, nur einmal, und wieder nach erneuter Störung', async () => {
    await query('UPDATE cal_sources SET write_bookings = true WHERE id = $1', [src]);
    await book({ eventTypeId: typeId, input: input(at(600)), now });
    await query('DELETE FROM emails'); await query('DELETE FROM pushes');
    await query(`INSERT INTO push_subs (user_id, endpoint, p256dh, auth) VALUES ($1, 'https://push.example/1', 'p', 'a')`, [host]);
    const min = (m: number) => new Date(now.getTime() + m * 60_000);
    const warnings = async () => (await query<{ to_addr: string }>(`SELECT to_addr FROM emails WHERE kind = 'write_error'`)).length;
    fail = 401;
    for (let m = 0; m <= 55; m += 5) await processCalWrites(min(m), fake);
    expect(await warnings()).toBe(0);
    await processCalWrites(min(60), fake);
    expect(await warnings()).toBe(1);
    for (let m = 65; m <= 180; m += 5) await processCalWrites(min(m), fake);
    expect(await warnings()).toBe(1);
    fail = null;
    await processCalWrites(min(185), fake);
    expect((await one<{ f: Date | null }>('SELECT write_failing_since AS f FROM cal_sources WHERE id = $1', [src]))!.f).toBeNull();
    // neue Störung: wieder erst nach einer Stunde
    await book({ eventTypeId: typeId, input: input(at(660)), now });
    fail = 503;
    for (let m = 190; m <= 245; m += 5) await processCalWrites(min(m), fake);
    expect(await warnings()).toBe(1);
    await processCalWrites(min(250), fake);
    expect(await warnings()).toBe(2);
    const mail = (await one<{ subject: string; body_text: string }>(`SELECT subject, body_text FROM emails WHERE kind = 'write_error' ORDER BY id DESC LIMIT 1`))!;
    expect(mail.subject).toContain('Privat');
    expect(mail.body_text).toContain('503');
    expect((await query<{ title: string }>(`SELECT title FROM pushes WHERE title LIKE 'Kalender%'`)).map(p => p.title)).toEqual(['Kalender-Eintrag gestört', 'Kalender-Eintrag gestört']);
  });

  it('Ausschalten entfernt Einträge; ohne Kundendaten nur Terminart', async () => {
    await query('UPDATE cal_sources SET write_bookings = true WHERE id = $1', [src]);
    await book({ eventTypeId: typeId, input: input(at(600)), now });
    await processCalWrites(now, fake);
    await query('UPDATE users SET cal_details = false'); await rewriteAll(host);
    await processCalWrites(now, fake);
    expect(store.size).toBe(1);
    const ics = [...store.values()][0];
    expect(ics).toContain('SUMMARY:Massage\r\n');
    expect(ics).not.toContain('Anna');
    await query('UPDATE cal_sources SET write_bookings = false WHERE id = $1', [src]);
    await processCalWrites(now, fake);
    expect(store.size).toBe(0);
    expect((await one<{ n: number }>('SELECT count(*)::int AS n FROM cal_events'))!.n).toBe(0);
  });

  it('Entfernen des Kalenders löscht vorher die Einträge', async () => {
    await query('UPDATE cal_sources SET write_bookings = true WHERE id = $1', [src]);
    await book({ eventTypeId: typeId, input: input(at(600)), now });
    await processCalWrites(now, fake);
    await removeWrittenEvents(src, fake);
    expect(store.size).toBe(0);
  });

  it('Abo-Adresse: nur bestätigte Buchungen, neue Adresse macht alte ungültig', async () => {
    const t1 = await ensureFeedToken(host);
    expect(await ensureFeedToken(host)).toBe(t1);
    const a = await book({ eventTypeId: typeId, input: input(at(600)), now });
    await book({ eventTypeId: typeId, input: input(at(660)), now });
    await cancelBooking(host, (await one<{ id: number }>('SELECT id FROM bookings WHERE ref = $1', [a.ref]))!.id);
    const feed = (await feedFor(t1, now))!;
    expect(feed.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(feed).toContain('X-WR-CALNAME:Buchungen Marvin');
    expect(feed).toContain('SUMMARY:Massage: Anna Kunde');
    const t2 = await ensureFeedToken(host, true);
    expect(t2).not.toBe(t1);
    expect(await feedFor(t1, now)).toBeNull();
    expect(await feedFor('../../etc', now)).toBeNull();
  });
});
