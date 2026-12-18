// Zusatzfragen, Tageslimit, Kundennotizen.
// Start: TEST_DATABASE_URL=postgres://… npm test   (die Datenbank wird geleert!)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseQuestions, readAnswers } from '../src/lib/questions';

describe('Zusatzfragen (ohne Datenbank)', () => {
  it('prüft Fragen aus dem Admin-Formular', () => {
    expect(() => parseQuestions('[{"label":"","kind":"text"}]')).toThrow('keinen Text');
    expect(() => parseQuestions('[{"label":"Farbe","kind":"choice","options":["rot"]}]')).toThrow('mindestens zwei');
    expect(() => parseQuestions('[{"label":"X","kind":"datei"}]')).toThrow('unbekannte Art');
    const q = parseQuestions('[{"id":"a","label":"  Telefon  ","kind":"text","required":true,"options":["x"]},{"id":"a","label":"Farbe","kind":"choice","options":["rot"," rot ","blau",""]}]');
    expect(q[0]).toEqual({ id: 'a', label: 'Telefon', kind: 'text', required: true, options: [] });
    expect(q[1].id).not.toBe('a'); // doppelte Kennung wird ersetzt
    expect(q[1].options).toEqual(['rot', 'blau']);
  });

  it('liest Antworten und prüft Pflichtfelder', () => {
    const q = parseQuestions(JSON.stringify([
      { id: 't', label: 'Telefon', kind: 'text', required: true },
      { id: 'c', label: 'Farbe', kind: 'choice', options: ['rot', 'blau'] },
      { id: 'h', label: 'Ausweis dabei', kind: 'check', required: true },
      { id: 'o', label: 'Sonst', kind: 'long' },
    ]));
    const f = (m: Record<string, string>) => (n: string) => m[n] ?? null;
    expect(() => readAnswers(q, f({ q_h: 'on' }))).toThrow('Telefon');
    expect(() => readAnswers(q, f({ q_t: '1', q_h: '' }))).toThrow('Ausweis');
    expect(() => readAnswers(q, f({ q_t: '1', q_h: 'on', q_c: 'grün' }))).toThrow('eine der Antworten');
    expect(readAnswers(q, f({ q_t: ' 0170 ', q_h: 'on', q_c: 'blau' }))).toEqual([
      { q: 'Telefon', a: '0170' }, { q: 'Farbe', a: 'blau' }, { q: 'Ausweis dabei', a: 'Ja' },
    ]);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)('Fragen, Tageslimit, Notizen (Datenbank)', async () => {
  const { pool, query, one } = await import('../src/lib/db');
  const { book, availableSlots, getEventTypeById, customerReschedule, listCustomerBookings } = await import('../src/lib/booking');
  const { loadMailBooking, render } = await import('../src/lib/emails');
  const { saveNote, getNote, notesFor, canSeeCustomer } = await import('../src/lib/customers');
  const { cleanup } = await import('../src/lib/worker');
  const { zonedToUtc } = await import('../src/lib/time');

  const TZ = 'Europe/Berlin';
  const now = new Date('2031-03-03T06:00:00Z'); // Mo
  const at = (min: number, day = '2031-03-05') => zonedToUtc(day, min, TZ);
  let hostId = 0, otherId = 0, typeId = 0;
  const slots = async (day: string) =>
    (await availableSlots((await getEventTypeById(typeId))!, now)).find(d => d.day === day)!.slots.map(s => s.label);
  const input = (start: Date, email = 'anna@example.de', fields: Record<string, string> = { q_tel: '0170', q_ok: 'on' }) =>
    ({ start, name: 'Anna', email, note: '', fields });

  beforeAll(async () => {
    await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.query(readFileSync(join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    hostId = (await one<{ id: number }>(`INSERT INTO users (email, name, password_hash, role) VALUES ('g@example.de', 'Marvin', 'x', 'member') RETURNING id`))!.id;
    otherId = (await one<{ id: number }>(`INSERT INTO users (email, name, password_hash, role) VALUES ('o@example.de', 'Olga', 'x', 'member') RETURNING id`))!.id;
    for (let wd = 1; wd <= 5; wd++) await query('INSERT INTO schedules (user_id, weekday, start_min, end_min) VALUES ($1, $2, 540, 720)', [hostId, wd]);
    const questions = JSON.stringify([
      { id: 'tel', label: 'Telefon', kind: 'text', required: true, options: [] },
      { id: 'ok', label: 'Ausweis dabei', kind: 'check', required: true, options: [] },
    ]);
    typeId = (await one<{ id: number }>(
      `INSERT INTO event_types (title, slug, duration, step, buffer_before, buffer_after, min_notice_h, max_days, host_id, access, questions)
       VALUES ('Massage', 'massage', 60, 60, 0, 0, 0, 30, $1, 'public', $2) RETURNING id`, [hostId, questions]))!.id;
  });
  beforeEach(async () => {
    for (const t of ['emails', 'pushes', 'bookings', 'customer_notes']) await query(`DELETE FROM ${t}`);
    await query('UPDATE event_types SET daily_limit = NULL');
  });
  afterAll(async () => { await pool.end(); });

  it('Antworten werden gespeichert, stehen in der Gastgeber-E-Mail und bleiben beim Verschieben', async () => {
    await expect(book({ eventTypeId: typeId, input: input(at(540), 'a@example.de', { q_ok: 'on' }), now })).rejects.toThrow('Telefon');
    expect(await query('SELECT 1 FROM bookings')).toHaveLength(0);
    const { ref } = await book({ eventTypeId: typeId, input: input(at(540)), now });
    const b = (await one<{ id: number; answers: unknown }>('SELECT id, answers FROM bookings WHERE ref = $1', [ref]))!;
    expect(b.answers).toEqual([{ q: 'Telefon', a: '0170' }, { q: 'Ausweis dabei', a: 'Ja' }]);
    const mail = render('new_host', await loadMailBooking(pool, b.id))!;
    expect(mail.text).toContain('Telefon: 0170');
    expect(mail.text).toContain('Ausweis dabei: Ja');
    // Frage später geändert: alte Antwort bleibt mit altem Text
    await query(`UPDATE event_types SET questions = '[]'`);
    const moved = await customerReschedule(ref, at(660), now);
    expect((await one<{ answers: unknown }>('SELECT answers FROM bookings WHERE ref = $1', [moved.ref]))!.answers)
      .toEqual([{ q: 'Telefon', a: '0170' }, { q: 'Ausweis dabei', a: 'Ja' }]);
    await query(`UPDATE event_types SET questions = $1 WHERE id = $2`, [JSON.stringify([
      { id: 'tel', label: 'Telefon', kind: 'text', required: true, options: [] },
      { id: 'ok', label: 'Ausweis dabei', kind: 'check', required: true, options: [] }]), typeId]);
  });

  it('Tageslimit: voller Tag verschwindet und lässt sich nicht buchen, Verschieben am selben Tag geht', async () => {
    await query('UPDATE event_types SET daily_limit = 2');
    const first = await book({ eventTypeId: typeId, input: input(at(540)), now });
    expect(await slots('2031-03-05')).toEqual(['10:00', '11:00']);
    await book({ eventTypeId: typeId, input: input(at(600), 'b@example.de'), now });
    expect(await slots('2031-03-05')).toEqual([]);
    expect(await slots('2031-03-06')).toHaveLength(3);
    await expect(book({ eventTypeId: typeId, input: input(at(660), 'c@example.de'), now })).rejects.toThrow('kein Termin mehr frei');
    // Eigener Termin zählt beim Verschieben nicht mit
    const own = (await one<{ id: number }>('SELECT id FROM bookings WHERE ref = $1', [first.ref]))!.id;
    const t = (await getEventTypeById(typeId))!;
    expect((await availableSlots(t, now, own)).find(d => d.day === '2031-03-05')!.slots.map(s => s.label)).toEqual(['09:00', '11:00']);
    await customerReschedule(first.ref, at(660), now);
    expect(await query(`SELECT 1 FROM bookings WHERE status = 'confirmed'`)).toHaveLength(2);
    // Gleichzeitige Buchungen am selben Tag überschreiten das Limit nicht
    await query('DELETE FROM bookings');
    await query('UPDATE event_types SET daily_limit = 1');
    const res = await Promise.allSettled([540, 600, 660].map((m, i) => book({ eventTypeId: typeId, input: input(at(m, '2031-03-07'), `p${i}@example.de`), now })));
    expect(res.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('Kundennotizen: Groß-/Kleinschreibung egal, nur sichtbar für Beteiligte, aufgeräumt mit den Buchungen', async () => {
    await book({ eventTypeId: typeId, input: input(at(540), 'Anna@Example.de'), now });
    expect(await canSeeCustomer('anna@example.de', hostId, false)).toBe(true);
    expect(await canSeeCustomer('anna@example.de', otherId, false)).toBe(false);
    expect(await canSeeCustomer('anna@example.de', otherId, true)).toBe(true);
    await saveNote(' ANNA@example.de ', 'kommt mit Hund', hostId);
    expect((await getNote('anna@example.de'))!.note).toBe('kommt mit Hund');
    expect((await getNote('anna@example.de'))!.updated_by_name).toBe('Marvin');
    expect((await notesFor(['Anna@Example.de', 'x@example.de'])).get('anna@example.de')).toBe('kommt mit Hund');
    expect(await listCustomerBookings('ANNA@example.de', hostId)).toHaveLength(1);
    expect(await listCustomerBookings('anna@example.de', otherId)).toHaveLength(0);
    await saveNote('anna@example.de', '  ', hostId);
    expect(await getNote('anna@example.de')).toBeNull();
    await saveNote('anna@example.de', 'neu', hostId);
    await query(`UPDATE bookings SET start_at = start_at - interval '400 days', end_at = end_at - interval '400 days'`);
    await cleanup(now);
    expect(await query('SELECT 1 FROM bookings')).toHaveLength(0);
    expect(await getNote('anna@example.de')).toBeNull();
  });
});
