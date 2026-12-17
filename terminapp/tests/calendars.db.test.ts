// Stufe 3: fremde Kalender blockieren Zeiten. Ein lokaler Mini-Server spielt den Kalender-Anbieter.
// Start: TEST_DATABASE_URL=postgres://… npm test   (die Datenbank wird geleert!)
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const enabled = !!process.env.TEST_DATABASE_URL;
process.env.APP_SECRET ??= 'test-geheimnis-test-geheimnis-test-geheimnis';

describe.skipIf(!enabled)('Kalender-Abgleich (Datenbank)', async () => {
  const { pool, query, one } = await import('../src/lib/db');
  const { book, availableSlots, getEventTypeById } = await import('../src/lib/booking');
  const { addIcsSource, syncSource, syncDueSources } = await import('../src/lib/calendars');
  const { zonedToUtc } = await import('../src/lib/time');

  const TZ = 'Europe/Berlin';
  const now = new Date('2031-03-03T06:00:00Z'); // Mo 7:00
  const at = (min: number) => zonedToUtc('2031-03-05', min, TZ); // Mi
  let hostId = 0, typeId = 0, server: Server, base = '';
  let feed = { status: 200, body: '' };

  // Privater Termin Mi 12:00–13:00 Berlin (11:00Z), dazu ein „freier“ Termin, der nicht blockieren darf
  const ICS = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:x\r\nDTSTART:20310305T110000Z\r\nDTEND:20310305T120000Z\r\nSUMMARY:Zahnarzt\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:y\r\nDTSTART:20310305T140000Z\r\nDTEND:20310305T150000Z\r\nTRANSP:TRANSPARENT\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

  const slotsWed = async () => {
    const t = (await getEventTypeById(typeId))!;
    return (await availableSlots(t, now)).find(d => d.day === '2031-03-05')!.slots.map(s => s.label);
  };

  beforeAll(async () => {
    server = createServer((_req, res) => { res.writeHead(feed.status, { 'Content-Type': 'text/calendar' }); res.end(feed.body); });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.query(readFileSync(join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    hostId = (await one<{ id: number }>(`INSERT INTO users (email, name, password_hash) VALUES ('g@example.de', 'Marvin', 'x') RETURNING id`))!.id;
    for (let wd = 0; wd <= 6; wd++) await query('INSERT INTO schedules (user_id, weekday, start_min, end_min) VALUES ($1, $2, 540, 1020)', [hostId, wd]);
    typeId = (await one<{ id: number }>(
      `INSERT INTO event_types (title, slug, duration, step, buffer_before, buffer_after, min_notice_h, max_days, host_id, access)
       VALUES ('Test', 'test', 60, 30, 30, 30, 6, 14, $1, 'public') RETURNING id`, [hostId]))!.id;
  });
  beforeEach(async () => { feed = { status: 200, body: ICS }; await query('DELETE FROM cal_sources'); await query('DELETE FROM emails'); await query('DELETE FROM bookings'); });
  afterAll(async () => { server.close(); await pool.end(); });

  it('privater Termin blockiert Slots inklusive Puffer, freie Termine nicht', async () => {
    expect(await slotsWed()).toContain('11:00');
    const r = await addIcsSource(hostId, 'Privat', `${base}/privat.ics`, now);
    expect(r).toEqual({ ok: true, count: 1 });
    const s = await slotsWed();
    // 12–13 belegt: Slot braucht 30 Min. davor/danach → 10:30 (bis 11:30+0:30=12:00) geht, 11:00 nicht, 13:30 geht
    expect(s).toContain('10:30');
    expect(s).not.toContain('11:00');
    expect(s).not.toContain('13:00');
    expect(s).toContain('13:30');
    expect(s).toContain('15:00'); // der „freie“ Termin 15–16 blockiert nicht
    await expect(book({ eventTypeId: typeId, input: { start: at(660), name: 'A', email: 'a@example.de', note: '' }, now })).rejects.toThrow('nicht mehr frei');
  });

  it('speichert Link verschlüsselt und keine Titel', async () => {
    await addIcsSource(hostId, 'Privat', `${base}/geheim-123.ics`, now);
    const row = (await one<{ secret: string; host_hint: string }>('SELECT secret, host_hint FROM cal_sources'))!;
    expect(row.secret).not.toContain('geheim-123');
    expect(row.host_hint).toBe('127.0.0.1');
    const cols = (await query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_name = 'busy_times'`)).map(c => c.column_name);
    expect(cols.sort()).toEqual(['source_id', 'span']);
  });

  it('„Konflikte prüfen“ aus gibt die Zeiten wieder frei', async () => {
    await addIcsSource(hostId, 'Privat', `${base}/p.ics`, now);
    await query('UPDATE cal_sources SET check_conflicts = false');
    expect(await slotsWed()).toContain('11:00');
  });

  it('lehnt Links ab, hinter denen kein Kalender liegt, und speichert sie nicht', async () => {
    feed = { status: 200, body: '<html>Bitte anmelden</html>' };
    await expect(addIcsSource(hostId, 'X', `${base}/x`, now)).rejects.toThrow('kein Kalender');
    feed = { status: 404, body: '' };
    await expect(addIcsSource(hostId, 'X', `${base}/x`, now)).rejects.toThrow('404');
    await expect(addIcsSource(hostId, 'X', 'ftp://example.de/x.ics', now)).rejects.toThrow('https://');
    expect(await query('SELECT 1 FROM cal_sources')).toEqual([]);
  });

  it('bei Fehlern bleiben bekannte Zeiten blockiert; nach 6 Std. genau eine Warn-E-Mail', async () => {
    await addIcsSource(hostId, 'Privat', `${base}/p.ics`, now);
    const id = (await one<{ id: number }>('SELECT id FROM cal_sources'))!.id;
    feed = { status: 500, body: '' };
    const t1 = new Date(now.getTime() + 15 * 60_000);
    expect((await syncSource(id, t1)).error).toContain('500');
    expect(await slotsWed()).not.toContain('11:00'); // weiterhin blockiert
    expect((await query('SELECT 1 FROM emails')).length).toBe(0);
    // 7 Stunden später, mehrere Fehlversuche
    for (const h of [7, 7.5, 8]) await syncDueSources(new Date(now.getTime() + h * 3_600_000));
    const mails = await query<{ kind: string; to_addr: string; body_text: string }>('SELECT kind, to_addr, body_text FROM emails');
    expect(mails.map(m => [m.kind, m.to_addr])).toEqual([['sync_error', 'g@example.de']]);
    expect(mails[0].body_text).toContain('KEINE Buchungszeiten');
    // wieder ok → Fehler weg, nächste Störung meldet sich erneut
    feed = { status: 200, body: ICS };
    expect((await syncSource(id, new Date(now.getTime() + 9 * 3_600_000))).ok).toBe(true);
    expect((await one<{ last_error: string | null; error_notified_at: Date | null }>('SELECT last_error, error_notified_at FROM cal_sources'))).toEqual({ last_error: null, error_notified_at: null });
  });

  it('Abgleich ersetzt alte Zeiten (abgesagter privater Termin gibt Slot frei)', async () => {
    await addIcsSource(hostId, 'Privat', `${base}/p.ics`, now);
    feed = { status: 200, body: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n' };
    const id = (await one<{ id: number }>('SELECT id FROM cal_sources'))!.id;
    expect(await syncSource(id, new Date(now.getTime() + 11 * 60_000))).toEqual({ ok: true, count: 0 });
    expect(await slotsWed()).toContain('11:00');
  });
});
