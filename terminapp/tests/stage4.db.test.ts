// Stufe 4: Ausnahmen, Blocker, Kunden-Codes, Push-Ausgang.
// Start: TEST_DATABASE_URL=postgres://… npm test   (die Datenbank wird geleert!)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const enabled = !!process.env.TEST_DATABASE_URL;

describe.skipIf(!enabled)('Stufe 4 (Datenbank)', async () => {
  const { pool, query, one } = await import('../src/lib/db');
  const { book, availableSlots, getEventTypeById, cancelBooking } = await import('../src/lib/booking');
  const { createCode, findCode, allowedTypeIds } = await import('../src/lib/codes');
  const { processPushes, saveSubscription } = await import('../src/lib/push');
  const { zonedToUtc } = await import('../src/lib/time');

  const TZ = 'Europe/Berlin';
  const now = new Date('2031-03-03T06:00:00Z'); // Mo
  const at = (min: number, day = '2031-03-05') => zonedToUtc(day, min, TZ);
  let hostId = 0, linkType = 0, otherType = 0;
  const slots = async (day: string, type = linkType) =>
    (await availableSlots((await getEventTypeById(type))!, now)).find(d => d.day === day)!.slots.map(s => s.label);
  const sub = (n: string) => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: 'p', auth: 'a' } });

  beforeAll(async () => {
    await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.query(readFileSync(join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    hostId = (await one<{ id: number }>(`INSERT INTO users (email, name, password_hash) VALUES ('g@example.de', 'Marvin', 'x') RETURNING id`))!.id;
    for (let wd = 1; wd <= 5; wd++) await query('INSERT INTO schedules (user_id, weekday, start_min, end_min) VALUES ($1, $2, 540, 720)', [hostId, wd]);
    const mk = async (slug: string) => (await one<{ id: number }>(
      `INSERT INTO event_types (title, slug, duration, step, buffer_before, buffer_after, min_notice_h, max_days, host_id, access)
       VALUES ($1, $1, 60, 60, 0, 0, 0, 30, $2, 'link') RETURNING id`, [slug, hostId]))!.id;
    linkType = await mk('massage'); otherType = await mk('beratung');
  });
  beforeEach(async () => {
    for (const t of ['pushes', 'push_subs', 'emails', 'bookings', 'access_codes', 'blocks', 'date_overrides']) await query(`DELETE FROM ${t}`);
  });
  afterAll(async () => { await pool.end(); });

  it('Ausnahme ersetzt den Wochenplan, leere Ausnahme sperrt den Tag, Samstag kann geöffnet werden', async () => {
    expect(await slots('2031-03-05')).toEqual(['09:00', '10:00', '11:00']);
    await query(`INSERT INTO date_overrides (user_id, day, start_min, end_min) VALUES ($1, '2031-03-05', 780, 900)`, [hostId]);
    expect(await slots('2031-03-05')).toEqual(['13:00', '14:00']);
    await query(`INSERT INTO date_overrides (user_id, day) VALUES ($1, '2031-03-06')`, [hostId]);
    expect(await slots('2031-03-06')).toEqual([]);
    await query(`INSERT INTO date_overrides (user_id, day, start_min, end_min) VALUES ($1, '2031-03-08', 600, 720)`, [hostId]);
    expect(await slots('2031-03-08')).toEqual(['10:00', '11:00']);
  });

  it('Blocker sperren Zeiten, auch über mehrere Tage, und gelten beim Buchen', async () => {
    await query(`INSERT INTO blocks (user_id, span) VALUES ($1, tstzrange($2, $3))`, [hostId, at(600), at(660)]);
    expect(await slots('2031-03-05')).toEqual(['09:00', '11:00']);
    await query(`INSERT INTO blocks (user_id, span) VALUES ($1, tstzrange($2, $3))`, [hostId, at(0, '2031-03-10'), at(1440, '2031-03-12')]);
    for (const d of ['2031-03-10', '2031-03-11', '2031-03-12']) expect(await slots(d)).toEqual([]);
    expect(await slots('2031-03-13')).toHaveLength(3);
    const code = await createCode(hostId, 'Anna', '', [linkType]);
    await expect(book({ eventTypeId: linkType, codeId: (await findCode(code))!.id, input: { start: at(600), name: 'A', email: 'a@example.de', note: '' }, now }))
      .rejects.toThrow('nicht mehr frei');
  });

  it('Codes: Schreibweise egal, nur freigegebene Terminarten, Sperren wirkt sofort', async () => {
    const code = await createCode(hostId, 'Anna', 'anna@example.de', [linkType]);
    expect(await one('SELECT 1 FROM access_codes WHERE code_hash = $1', [code])).toBeNull(); // nur Hash gespeichert
    const pretty = code.toUpperCase().replace(/(.{4})/, '$1- ');
    const c = (await findCode(pretty))!;
    expect(c.name).toBe('Anna');
    expect(await allowedTypeIds(c.id)).toEqual([linkType]);
    const { ref } = await book({ eventTypeId: linkType, codeId: c.id, input: { start: at(540), name: 'Anna', email: 'anna@example.de', note: '' }, now });
    expect((await one<{ via: string; access_code_id: number }>('SELECT via, access_code_id FROM bookings WHERE ref = $1', [ref]))).toEqual({ via: 'Code · Anna', access_code_id: c.id });
    expect((await one<{ uses: number }>('SELECT uses FROM access_codes'))!.uses).toBe(1);
    // mehrfach nutzbar
    await book({ eventTypeId: linkType, codeId: c.id, input: { start: at(600), name: 'Anna', email: 'anna@example.de', note: '' }, now });
    await expect(book({ eventTypeId: otherType, codeId: c.id, input: { start: at(660), name: 'Anna', email: 'anna@example.de', note: '' }, now }))
      .rejects.toThrow('nicht (mehr) für diese Terminart');
    await query('UPDATE access_codes SET active = false');
    expect(await findCode(code)).toBeNull();
    await expect(book({ eventTypeId: linkType, codeId: c.id, input: { start: at(660), name: 'Anna', email: 'anna@example.de', note: '' }, now }))
      .rejects.toThrow('nicht (mehr)');
    expect(await findCode('falsch123')).toBeNull();
  });

  it('Push: Gastgeber-Geräte bei Buchung, Kunden-Gerät bei Absage; abbestellte Geräte werden entfernt', async () => {
    await saveSubscription({ userId: hostId }, sub('handy'));
    await saveSubscription({ userId: hostId }, sub('laptop'));
    const c = (await findCode(await createCode(hostId, 'Ben', '', [linkType])))!;
    const { ref } = await book({ eventTypeId: linkType, codeId: c.id, input: { start: at(540), name: 'Ben', email: 'ben@example.de', note: '' }, now });
    const b = (await one<{ id: number }>('SELECT id FROM bookings WHERE ref = $1', [ref]))!;
    await saveSubscription({ bookingId: b.id }, sub('ben'));

    const got: { endpoint: string; payload: { title: string; body: string; url: string } }[] = [];
    const send = async (s: { endpoint: string }, payload: string) => {
      if (s.endpoint.endsWith('laptop')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
      got.push({ endpoint: s.endpoint, payload: JSON.parse(payload) });
    };
    expect(await processPushes(send, now)).toBe(1);
    expect(got[0].endpoint).toBe('https://push.example/handy');
    expect(got[0].payload.title).toBe('Neue Buchung: Ben');
    expect(got[0].payload.body).toContain('Mi, 5.3. 09:00 Uhr');
    expect((await query('SELECT endpoint FROM push_subs WHERE user_id IS NOT NULL')).length).toBe(1); // Laptop entfernt

    await cancelBooking(hostId, b.id, 'krank');
    got.length = 0;
    await processPushes(send, now);
    expect(got.map(g => [g.endpoint, g.payload.title])).toEqual([['https://push.example/ben', 'Termin abgesagt']]);
  });

  it('Push: vorübergehende Fehler werden wiederholt', async () => {
    await saveSubscription({ userId: hostId }, sub('wackel'));
    await query(`INSERT INTO pushes (sub_id, title, body) SELECT id, 'T', 'B' FROM push_subs`);
    const fail = async () => { throw Object.assign(new Error('Timeout'), { statusCode: 503 }); };
    expect(await processPushes(fail, now)).toBe(0);
    const p = (await one<{ status: string; attempts: number; next_try_at: Date }>('SELECT status, attempts, next_try_at FROM pushes'))!;
    expect([p.status, p.attempts]).toEqual(['pending', 1]);
    expect(new Date(p.next_try_at).getTime() - now.getTime()).toBe(120_000);
  });
});
