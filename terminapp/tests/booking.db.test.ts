// Prüft die Buchungslogik gegen eine echte PostgreSQL-Datenbank.
// Start: TEST_DATABASE_URL=postgres://… npm test   (die Datenbank wird geleert!)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const enabled = !!process.env.TEST_DATABASE_URL;

describe.skipIf(!enabled)('Buchen (Datenbank)', async () => {
  const { pool, query, one } = await import('../src/lib/db');
  const { book, availableSlots, getEventTypeById } = await import('../src/lib/booking');
  const { zonedToUtc } = await import('../src/lib/time');

  const TZ = 'Europe/Berlin';
  const now = new Date('2031-03-03T06:00:00Z'); // Montag, 7:00 Uhr Ortszeit
  const at = (min: number) => zonedToUtc('2031-03-04', min, TZ); // Dienstag
  let hostId = 0, typeId = 0;
  const input = (start: Date, name = 'Test') => ({ start, name, email: 'kunde@example.de', note: '' });

  async function link(opts: { uses?: number; expires?: string; revoked?: boolean; type?: number } = {}) {
    const token = 'tok' + Math.random().toString(36).slice(2, 12);
    await query(
      `INSERT INTO private_links (token, event_type_id, label, max_uses, expires_at, revoked_at) VALUES ($1, $2, 'Test', $3, $4, $5)`,
      [token, opts.type ?? typeId, opts.uses ?? 1, opts.expires ?? '2031-12-31T00:00:00Z', opts.revoked ? new Date() : null]);
    return token;
  }

  beforeAll(async () => {
    await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.query(readFileSync(join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    hostId = (await one<{ id: number }>(`INSERT INTO users (email, name, password_hash) VALUES ('g@example.de', 'Gastgeber', 'x') RETURNING id`))!.id;
    for (let wd = 0; wd <= 6; wd++) await query('INSERT INTO schedules (user_id, weekday, start_min, end_min) VALUES ($1, $2, 540, 1020)', [hostId, wd]);
    typeId = (await one<{ id: number }>(
      `INSERT INTO event_types (title, slug, duration, step, buffer_before, buffer_after, min_notice_h, max_days, host_id, access)
       VALUES ('Test', 'test', 60, 30, 30, 15, 6, 14, $1, 'link') RETURNING id`, [hostId]))!.id;
  });
  beforeEach(async () => { await query('DELETE FROM bookings'); await query('DELETE FROM private_links'); });
  afterAll(async () => { await pool.end(); });

  it('bucht über einen gültigen Link und verbraucht ihn', async () => {
    const t = await link();
    await book({ eventTypeId: typeId, linkToken: t, input: input(at(600)), now });
    await expect(book({ eventTypeId: typeId, linkToken: t, input: input(at(780)), now })).rejects.toThrow('schon benutzt');
  });

  it('lehnt abgelaufene und zurückgezogene Links ab', async () => {
    await expect(book({ eventTypeId: typeId, linkToken: await link({ expires: '2031-03-01T00:00:00Z' }), input: input(at(600)), now })).rejects.toThrow('abgelaufen');
    await expect(book({ eventTypeId: typeId, linkToken: await link({ revoked: true }), input: input(at(600)), now })).rejects.toThrow('zurückgezogen');
  });

  it('lässt Link-Terminarten nicht ohne Link buchen', async () => {
    await expect(book({ eventTypeId: typeId, input: input(at(600)), now })).rejects.toThrow('persönlichen Link');
  });

  it('hält Puffer zwischen zwei Buchungen ein', async () => {
    // 10:00–11:00 belegt mit Puffer 9:30–11:15. Neuer Termin braucht selbst 30 Min. davor.
    await book({ eventTypeId: typeId, linkToken: await link(), input: input(at(600)), now });
    await expect(book({ eventTypeId: typeId, linkToken: await link(), input: input(at(690)), now })).rejects.toThrow('nicht mehr frei');
    await book({ eventTypeId: typeId, linkToken: await link(), input: input(at(720)), now }); // 12:00 passt (11:15 + 30 Min. = 11:45)
    const t = (await getEventTypeById(typeId))!;
    const day = (await availableSlots(t, now)).find(d => d.day === '2031-03-04')!;
    expect(day.slots.map(s => s.label)).not.toContain('11:00');
    expect(day.slots.map(s => s.label)).toContain('14:00');
  });

  it('lässt bei gleichzeitigen Anfragen genau eine Buchung durch', async () => {
    const tokens = await Promise.all(Array.from({ length: 8 }, () => link()));
    const results = await Promise.allSettled(tokens.map((t, i) => book({ eventTypeId: typeId, linkToken: t, input: input(at(600), 'K' + i), now })));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const count = await one<{ n: number }>(`SELECT count(*)::int AS n FROM bookings WHERE status = 'confirmed'`);
    expect(count!.n).toBe(1);
    // Die abgelehnten Links bleiben unverbraucht
    const used = await one<{ n: number }>('SELECT sum(used)::int AS n FROM private_links');
    expect(used!.n).toBe(1);
  });

  it('nutzt einen Link mit mehreren Buchungen bis zum Limit', async () => {
    const t = await link({ uses: 2 });
    await book({ eventTypeId: typeId, linkToken: t, input: input(at(600)), now });
    await book({ eventTypeId: typeId, linkToken: t, input: input(at(840)), now });
    await expect(book({ eventTypeId: typeId, linkToken: t, input: input(at(960 - 60)), now })).rejects.toThrow('schon benutzt');
  });

  it('prüft Eingaben', async () => {
    await expect(book({ eventTypeId: typeId, linkToken: await link(), input: { ...input(at(600)), email: 'kaputt' }, now })).rejects.toThrow('E-Mail');
    await expect(book({ eventTypeId: typeId, linkToken: await link(), input: { ...input(at(600)), name: ' ' }, now })).rejects.toThrow('Namen');
    await expect(book({ eventTypeId: typeId, linkToken: await link(), input: input(at(610)), now })).rejects.toThrow('nicht mehr frei');
  });
});
