// Stufe 5: mehrere Gastgeber – reihum und gemeinsam.
// Start: TEST_DATABASE_URL=postgres://… npm test   (die Datenbank wird geleert!)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const enabled = !!process.env.TEST_DATABASE_URL;

describe.skipIf(!enabled)('Team (Datenbank)', async () => {
  const { pool, query, one } = await import('../src/lib/db');
  const { book, availableSlots, getEventTypeById, cancelBooking, listBookings } = await import('../src/lib/booking');
  const { enqueueDueReminders } = await import('../src/lib/worker');
  const { zonedToUtc } = await import('../src/lib/time');

  const TZ = 'Europe/Berlin';
  const now = new Date('2031-03-03T06:00:00Z'); // Mo
  const DAY = '2031-03-05';
  const at = (min: number) => zonedToUtc(DAY, min, TZ);
  let marvin = 0, lisa = 0, tom = 0;
  const input = (start: Date, name = 'Kunde') => ({ start, name, email: 'k@example.de', note: '' });

  async function user(name: string, tz: string, from: number, to: number) {
    const id = (await one<{ id: number }>(`INSERT INTO users (email, name, password_hash, timezone) VALUES ($1, $2, 'x', $3) RETURNING id`,
      [name.toLowerCase() + '@example.de', name, tz]))!.id;
    for (let wd = 1; wd <= 5; wd++) await query('INSERT INTO schedules (user_id, weekday, start_min, end_min) VALUES ($1, $2, $3, $4)', [id, wd, from, to]);
    return id;
  }
  async function type(slug: string, mode: string, hosts: number[], owner = marvin) {
    const id = (await one<{ id: number }>(
      `INSERT INTO event_types (title, slug, duration, step, buffer_before, buffer_after, min_notice_h, max_days, host_id, access, host_mode)
       VALUES ($1, $1, 60, 60, 0, 0, 0, 30, $2, 'public', $3) RETURNING id`, [slug, owner, mode]))!.id;
    for (const h of hosts) await query('INSERT INTO event_type_hosts VALUES ($1, $2)', [id, h]);
    return id;
  }
  const slots = async (id: number) => (await availableSlots((await getEventTypeById(id))!, now)).find(d => d.day === DAY)!.slots.map(s => s.label);
  const hostsOf = async (ref: string) => (await query<{ name: string }>(
    `SELECT u.name FROM booking_hosts bh JOIN bookings b ON b.id = bh.booking_id JOIN users u ON u.id = bh.user_id WHERE b.ref = $1 ORDER BY u.name`, [ref])).map(r => r.name);

  beforeAll(async () => {
    await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.query(readFileSync(join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    marvin = await user('Marvin', TZ, 540, 720);           // 9–12 Uhr Berlin
    lisa = await user('Lisa', 'Europe/London', 540, 780);   // 9–13 Uhr London = 10–14 Uhr Berlin
    tom = await user('Tom', TZ, 540, 1020);
  });
  beforeEach(async () => {
    for (const t of ['emails', 'bookings', 'event_types']) await query(`DELETE FROM ${t}`);
    await query('UPDATE users SET active = true');
  });
  afterAll(async () => { await pool.end(); });

  it('gemeinsam: nur Zeiten, in denen alle frei sind – über Zeitzonen hinweg', async () => {
    const t = await type('gemeinsam', 'collective', [marvin, lisa]);
    expect(await slots(t)).toEqual(['10:00', '11:00']);
    const { ref } = await book({ eventTypeId: t, input: input(at(600)), now });
    expect(await hostsOf(ref)).toEqual(['Lisa', 'Marvin']);
    // beide sind jetzt blockiert – auch für ihre eigenen Einzeltermine
    // Lisas eigene Terminart wird in ihrer Zeitzone (London) angezeigt: 9 Uhr London = 10 Uhr Berlin ist belegt
    const solo = await type('lisa-solo', 'single', [lisa], lisa);
    expect(await slots(solo)).toEqual(['10:00', '11:00', '12:00']);
    // Absage gibt beide frei (Trigger)
    const id = (await one<{ id: number }>('SELECT id FROM bookings WHERE ref = $1', [ref]))!.id;
    await cancelBooking(lisa, id);
    expect(await slots(solo)).toEqual(['09:00', '10:00', '11:00', '12:00']);
    expect(await slots(t)).toEqual(['10:00', '11:00']);
  });

  it('gemeinsam: von 6 gleichzeitigen Anfragen kommt genau eine durch', async () => {
    const t = await type('gemeinsam2', 'collective', [marvin, lisa, tom]);
    const res = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => book({ eventTypeId: t, input: input(at(660), 'K' + i), now })));
    expect(res.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect((await query('SELECT 1 FROM booking_hosts WHERE confirmed')).length).toBe(3);
  });

  it('reihum: Slot frei, solange einer frei ist; Buchung geht an den Freien bzw. gleichmäßig verteilt', async () => {
    const t = await type('reihum', 'round_robin', [marvin, tom]);
    const solo = await type('marvin-solo', 'single', [marvin]);
    await book({ eventTypeId: solo, input: input(at(540)), now }); // Marvin 9–10 belegt
    expect(await slots(t)).toContain('09:00');
    const r1 = await book({ eventTypeId: t, input: input(at(540)), now });
    expect(await hostsOf(r1.ref)).toEqual(['Tom']);
    expect(await slots(t)).not.toContain('09:00');
    // 10 Uhr: beide frei → wer weniger Termine dieser Art hat (Marvin: 0, Tom: 1)
    const r2 = await book({ eventTypeId: t, input: input(at(600)), now });
    expect(await hostsOf(r2.ref)).toEqual(['Marvin']);
    // nach 12 Uhr hat nur Tom Zeit
    expect(await slots(t)).toEqual(expect.arrayContaining(['13:00', '16:00']));
  });

  it('gesperrte Personen werden nicht mehr eingeplant', async () => {
    const t = await type('reihum2', 'round_robin', [marvin, tom]);
    await query('UPDATE users SET active = false WHERE id = $1', [tom]);
    expect(await slots(t)).toEqual(['09:00', '10:00', '11:00']);
  });

  it('E-Mails, Erinnerungen und Buchungsliste für jeden beteiligten Gastgeber', async () => {
    const t = await type('gemeinsam3', 'collective', [marvin, tom]);
    const { ref } = await book({ eventTypeId: t, input: input(at(600)), now });
    const mails = await query<{ kind: string; to_addr: string; body_text: string }>(`SELECT kind, to_addr, body_text FROM emails ORDER BY id`);
    expect(mails.map(m => [m.kind, m.to_addr])).toEqual([
      ['confirm_customer', 'k@example.de'], ['new_host', 'marvin@example.de'], ['new_host', 'tom@example.de']]);
    expect(mails[0].body_text).toContain('bei Marvin & Tom');
    await query(`UPDATE users SET reminder_customer_h = 0, reminder_host_h = CASE WHEN id = $1 THEN 2 ELSE 5 END`, [marvin]);
    expect(await enqueueDueReminders(new Date(at(600).getTime() - 4 * 3_600_000))).toBe(1); // Tom (5 Std.)
    expect(await enqueueDueReminders(new Date(at(600).getTime() - 1 * 3_600_000))).toBe(1); // Marvin (2 Std.)
    const rem = await query<{ to_addr: string }>(`SELECT to_addr FROM emails WHERE kind = 'reminder_host' ORDER BY id`);
    expect(rem.map(r => r.to_addr)).toEqual(['tom@example.de', 'marvin@example.de']);
    expect((await listBookings(tom, 'upcoming')).map(b => b.ref)).toEqual([ref]);
    expect(await listBookings(lisa, 'upcoming')).toEqual([]);
    await query(`UPDATE users SET role = 'member' WHERE id = $1`, [lisa]);
    await expect(cancelBooking(lisa, (await one<{ id: number }>('SELECT id FROM bookings'))!.id)).resolves.toBeUndefined();
    expect((await one<{ status: string }>('SELECT status FROM bookings'))!.status).toBe('confirmed'); // Lisa ist nicht beteiligt
  });
});
