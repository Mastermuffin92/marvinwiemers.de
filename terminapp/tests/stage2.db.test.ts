// Stufe 2: E-Mail-Ausgang, Erinnerungen, Absagen/Verschieben durch Kunden, Löschfrist.
// Start: TEST_DATABASE_URL=postgres://… npm test   (die Datenbank wird geleert!)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const enabled = !!process.env.TEST_DATABASE_URL;

describe.skipIf(!enabled)('Stufe 2 (Datenbank)', async () => {
  const { pool, query, one } = await import('../src/lib/db');
  const { book, cancelBooking, customerCancel, customerReschedule, getManageInfo } = await import('../src/lib/booking');
  const { enqueueDueReminders, processOutbox, cleanup } = await import('../src/lib/worker');
  const { zonedToUtc } = await import('../src/lib/time');

  const TZ = 'Europe/Berlin';
  const now = new Date('2031-03-03T06:00:00Z'); // Mo 7:00
  const at = (min: number, day = '2031-03-05') => zonedToUtc(day, min, TZ); // Mi
  const H = 3_600_000;
  let hostId = 0, typeId = 0;

  const mails = (bookingId?: number) => query<{ kind: string; to_addr: string; subject: string; body_text: string; ics: string | null; status: string }>(
    `SELECT kind, to_addr, subject, body_text, ics, status FROM emails ${bookingId ? 'WHERE booking_id = $1' : ''} ORDER BY id`, bookingId ? [bookingId] : []);
  const idOf = async (ref: string) => (await one<{ id: number }>('SELECT id FROM bookings WHERE ref = $1', [ref]))!.id;

  async function newBooking(start: Date, uses = 1) {
    const token = 'tok' + Math.random().toString(36).slice(2, 12);
    await query(`INSERT INTO private_links (token, event_type_id, label, max_uses, expires_at) VALUES ($1, $2, 'Anna', $3, '2031-12-31')`, [token, typeId, uses]);
    const { ref } = await book({ eventTypeId: typeId, linkToken: token, input: { start, name: 'Anna', email: 'anna@example.de', note: '' }, now });
    return { ref, token, id: await idOf(ref) };
  }

  beforeAll(async () => {
    await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.query(readFileSync(join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    hostId = (await one<{ id: number }>(`INSERT INTO users (email, name, password_hash) VALUES ('g@example.de', 'Marvin', 'x') RETURNING id`))!.id;
    for (let wd = 0; wd <= 6; wd++) await query('INSERT INTO schedules (user_id, weekday, start_min, end_min) VALUES ($1, $2, 540, 1020)', [hostId, wd]);
    typeId = (await one<{ id: number }>(
      `INSERT INTO event_types (title, slug, duration, step, buffer_before, buffer_after, min_notice_h, max_days, host_id, access, location)
       VALUES ('Verifikation', 'v', 60, 30, 30, 30, 6, 14, $1, 'link', 'Büro') RETURNING id`, [hostId]))!.id;
  });
  beforeEach(async () => {
    await query('DELETE FROM emails'); await query('DELETE FROM bookings'); await query('DELETE FROM private_links');
    await query(`UPDATE users SET reminder_customer_h = 24, reminder_host_h = 2, notify_host = true, cancel_cutoff_h = 24,
      allow_customer_cancel = true, allow_customer_reschedule = true`);
  });
  afterAll(async () => { await pool.end(); });

  it('stellt beim Buchen Bestätigung (mit Kalenderdatei) und Info an den Gastgeber in den Ausgang', async () => {
    const b = await newBooking(at(600));
    const m = await mails(b.id);
    expect(m.map(x => [x.kind, x.to_addr])).toEqual([['confirm_customer', 'anna@example.de'], ['new_host', 'g@example.de']]);
    expect(m[0].subject).toContain('Mittwoch, 5. März 2031');
    expect(m[0].body_text).toContain(`/gebucht/${b.ref}`);
    expect(m[0].ics).toContain('DTSTART:20310305T090000Z');
  });

  it('schickt dem Gastgeber nichts, wenn er das abgeschaltet hat', async () => {
    await query('UPDATE users SET notify_host = false');
    const b = await newBooking(at(600));
    expect((await mails(b.id)).map(x => x.kind)).toEqual(['confirm_customer']);
  });

  it('verschickt den Ausgang und wiederholt bei Fehlern mit wachsendem Abstand', async () => {
    await newBooking(at(600));
    const sent: string[] = [];
    let r = await processOutbox(async m => { sent.push(m.to); return 'sent'; }, now);
    expect(r.sent).toBe(2);
    expect(sent).toEqual(['anna@example.de', 'g@example.de']);
    expect((await mails()).every(x => x.status === 'sent')).toBe(true);

    await query('DELETE FROM emails');
    await newBooking(at(780));
    const fail = async () => { throw new Error('SMTP kaputt'); };
    r = await processOutbox(fail, now);
    expect(r.sent).toBe(0);
    const e = (await query<{ status: string; attempts: number; next_try_at: Date; last_error: string }>('SELECT * FROM emails ORDER BY id'))[0];
    expect([e.status, e.attempts, e.last_error]).toEqual(['pending', 1, 'SMTP kaputt']);
    expect(new Date(e.next_try_at).getTime() - now.getTime()).toBe(60_000);
    // sofort nochmal: noch nicht fällig
    expect((await processOutbox(fail, now)).sent + (await processOutbox(fail, now)).failed).toBe(0);
    // 8 Versuche → endgültig fehlgeschlagen
    let t = now.getTime();
    for (let i = 0; i < 7; i++) { t += 300 * 60_000; await processOutbox(fail, new Date(t)); }
    expect((await query<{ status: string }>('SELECT status FROM emails')).map(x => x.status)).toEqual(['failed', 'failed']);
  });

  it('erinnert genau einmal, im richtigen Fenster', async () => {
    const b = await newBooking(at(600)); // Mi 10:00 = 09:00Z
    const start = new Date('2031-03-05T09:00:00Z').getTime();
    expect(await enqueueDueReminders(new Date(start - 25 * H))).toBe(0);
    expect(await enqueueDueReminders(new Date(start - 23 * H))).toBe(1);
    expect(await enqueueDueReminders(new Date(start - 22 * H))).toBe(0);
    expect(await enqueueDueReminders(new Date(start - 1.5 * H))).toBe(1); // Gastgeber, 2 Std. vorher
    expect((await mails(b.id)).map(x => [x.kind, x.to_addr]).slice(2)).toEqual([['reminder_customer', 'anna@example.de'], ['reminder_host', 'g@example.de']]);
  });

  it('erinnert nicht, wenn erst im Erinnerungsfenster gebucht wurde oder abgesagt ist', async () => {
    const b1 = await newBooking(at(600));
    await query(`UPDATE bookings SET created_at = '2031-03-04T20:00:00Z' WHERE id = $1`, [b1.id]); // 13 Std. vorher gebucht
    const b2 = await newBooking(at(780));
    await cancelBooking(hostId, b2.id);
    expect(await enqueueDueReminders(new Date('2031-03-04T21:00:00Z'))).toBe(0);
  });

  it('Absage durch Gastgeber: Kunde bekommt E-Mail mit Grund, offene Erinnerung entfällt', async () => {
    const b = await newBooking(at(600));
    await enqueueDueReminders(new Date('2031-03-04T10:00:00Z'));
    await cancelBooking(hostId, b.id, 'krank');
    const m = await mails(b.id);
    expect(m.find(x => x.kind === 'reminder_customer')!.status).toBe('skipped');
    const c = m.find(x => x.kind === 'cancel_customer')!;
    expect(c.body_text).toContain('Grund: krank');
    expect(c.ics).toContain('METHOD:CANCEL');
  });

  it('Kunde kann bis zur Frist absagen, danach nicht mehr', async () => {
    const b = await newBooking(at(600));
    const late = new Date('2031-03-04T10:00:00Z'); // 23 Std. vorher
    await expect(customerCancel(b.ref, late)).rejects.toThrow('24 Stunden');
    expect((await getManageInfo(b.ref, late))!.canCancel).toBe(false);
    expect((await getManageInfo(b.ref, now))!.canCancel).toBe(true);
    await customerCancel(b.ref, now);
    expect((await one<{ status: string; cancelled_by: string }>('SELECT status, cancelled_by FROM bookings WHERE id = $1', [b.id]))).toEqual({ status: 'cancelled', cancelled_by: 'customer' });
    expect((await mails(b.id)).map(x => x.kind).slice(2)).toEqual(['cancel_customer', 'cancel_host']);
    await expect(customerCancel(b.ref, now)).rejects.toThrow('bereits abgesagt');
  });

  it('Absagen/Verschieben lässt sich abschalten', async () => {
    await query('UPDATE users SET allow_customer_cancel = false, allow_customer_reschedule = false');
    const b = await newBooking(at(600));
    await expect(customerCancel(b.ref, now)).rejects.toThrow('nicht möglich');
    await expect(customerReschedule(b.ref, at(780), now)).rejects.toThrow('nicht möglich');
  });

  it('Verschieben: neue Buchung, alte abgesagt, Link wird nicht erneut verbraucht', async () => {
    const b = await newBooking(at(600));
    // 30 Min. später überlappt mit dem eigenen alten Puffer – muss trotzdem gehen
    const { ref } = await customerReschedule(b.ref, at(630), now);
    expect(ref).not.toBe(b.ref);
    const old = (await one<{ status: string; cancelled_by: string }>('SELECT status, cancelled_by FROM bookings WHERE id = $1', [b.id]))!;
    expect(old).toEqual({ status: 'cancelled', cancelled_by: 'reschedule' });
    const nb = (await one<{ id: number; via: string; name: string; rescheduled_from: number }>('SELECT * FROM bookings WHERE ref = $1', [ref]))!;
    expect([nb.via, nb.name, nb.rescheduled_from]).toEqual(['Link · Anna', 'Anna', b.id]);
    expect((await one<{ used: number }>('SELECT used FROM private_links WHERE token = $1', [b.token]))!.used).toBe(1);
    expect((await mails(nb.id)).map(x => x.kind)).toEqual(['reschedule_customer', 'reschedule_host']);
    expect((await getManageInfo(b.ref, now))!.movedTo).toBe(ref);
    // gleiche Kalender-Kennung, höhere Versionsnummer → Kalender ersetzt den Eintrag
    const ics = (await mails(nb.id))[0].ics!;
    expect(ics).toContain(`UID:${b.ref}@termine`);
    expect(ics).toContain('SEQUENCE:1');
  });

  it('Erinnerung nach Ablauf der Absagefrist bietet kein Absagen an', async () => {
    const b = await newBooking(at(600));
    await enqueueDueReminders(new Date('2031-03-04T10:00:00Z')); // 23 Std. vorher, Frist 24 Std.
    const r = (await mails(b.id)).find(x => x.kind === 'reminder_customer')!;
    expect(r.body_text).toContain('Bitte sag Marvin direkt Bescheid');
    expect(r.body_text).not.toContain('/gebucht/');
    // Bestätigung (lange vorher) bietet es an
    expect((await mails(b.id))[0].body_text).toContain('absagen oder verschieben (bis 24 Stunden vorher)');
  });

  it('Verschieben auf belegte Zeit: alte Buchung bleibt unverändert', async () => {
    const a = await newBooking(at(600));
    await newBooking(at(780)); // 13:00 belegt (12:30–14:30)
    await expect(customerReschedule(a.ref, at(810), now)).rejects.toThrow('nicht mehr frei');
    expect((await one<{ status: string }>('SELECT status FROM bookings WHERE id = $1', [a.id]))!.status).toBe('confirmed');
    expect((await query('SELECT 1 FROM bookings')).length).toBe(2);
  });

  it('löscht Buchungen samt E-Mails nach der Löschfrist', async () => {
    const b = await newBooking(at(600));
    expect((await cleanup(new Date('2031-05-01T00:00:00Z'))).bookings).toBe(0);
    expect((await cleanup(new Date('2031-06-04T00:00:00Z'))).bookings).toBe(1); // > 90 Tage nach dem Termin
    expect(await one('SELECT 1 FROM bookings WHERE id = $1', [b.id])).toBeNull();
    expect((await mails()).length).toBe(0);
  });
});
