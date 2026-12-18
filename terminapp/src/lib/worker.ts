// Hintergrund-Arbeit: Erinnerungen fällig stellen, Ausgang abarbeiten, alte Daten löschen.
// Alle Schritte sind so gebaut, dass auch zwei laufende Server-Instanzen nichts doppelt tun
// (atomare UPDATEs bzw. FOR UPDATE SKIP LOCKED).
import { query, transaction } from './db';
import { syncDueSources } from './calendars';
import { enqueueFor } from './emails';
import { sendMail, type SendFn } from './mail';
import { processPushes } from './push';
import { processCalWrites } from './calwrite';
import { backupIfDue } from './backup';

const MAX_ATTEMPTS = 8;

/** Erinnerungen für Termine, die jetzt im Erinnerungsfenster liegen, in den Ausgang stellen. */
export async function enqueueDueReminders(now = new Date()): Promise<number> {
  let count = 0;
  // Nur Termine, die VOR dem Erinnerungsfenster gebucht wurden – wer 3 Stunden vorher bucht,
  // hat gerade erst die Bestätigung bekommen und braucht keine zusätzliche Erinnerung.
  await transaction(async c => {
    // Kunde: Einstellung des Verantwortlichen der Buchung
    const rows = (await c.query(
      `UPDATE bookings b SET reminded_customer_at = $1 FROM users u
       WHERE u.id = b.host_id AND b.status = 'confirmed' AND b.reminded_customer_at IS NULL AND u.reminder_customer_h > 0
         AND b.start_at > $1 AND b.start_at <= $1::timestamptz + make_interval(hours => u.reminder_customer_h)
         AND b.created_at <= b.start_at - make_interval(hours => u.reminder_customer_h)
       RETURNING b.id`, [now])).rows as { id: number }[];
    for (const r of rows) await enqueueFor(c, r.id, ['reminder_customer'], {}, now);
    count += rows.length;
  });
  await transaction(async c => {
    // Gastgeber: jeder Beteiligte nach seiner eigenen Einstellung
    const rows = (await c.query(
      `UPDATE booking_hosts bh SET reminded_at = $1 FROM bookings b, users u
       WHERE b.id = bh.booking_id AND u.id = bh.user_id AND bh.confirmed AND bh.reminded_at IS NULL AND u.reminder_host_h > 0 AND u.active
         AND b.start_at > $1 AND b.start_at <= $1::timestamptz + make_interval(hours => u.reminder_host_h)
         AND b.created_at <= b.start_at - make_interval(hours => u.reminder_host_h)
       RETURNING bh.booking_id, bh.user_id`, [now])).rows as { booking_id: number; user_id: number }[];
    for (const r of rows) await enqueueFor(c, r.booking_id, ['reminder_host'], { onlyHost: r.user_id }, now);
    count += rows.length;
  });
  return count;
}

/** Wartende E-Mails verschicken. Fehler → später erneut (1, 2, 4 … Minuten), nach 8 Versuchen `failed`. */
export async function processOutbox(send: SendFn = sendMail, now = new Date(), batch = 20): Promise<{ sent: number; failed: number }> {
  // Hängengebliebene Versuche (Server während des Versands abgestürzt) wieder freigeben
  await query(`UPDATE emails SET status = 'pending' WHERE status = 'sending' AND locked_at < $1::timestamptz - interval '10 minutes'`, [now]);
  const jobs = await query<{ id: number; to_addr: string; subject: string; body_text: string; ics: string | null; attempts: number }>(
    `UPDATE emails SET status = 'sending', locked_at = $1, attempts = attempts + 1
     WHERE id IN (SELECT id FROM emails WHERE status = 'pending' AND next_try_at <= $1 ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED)
     RETURNING id, to_addr, subject, body_text, ics, attempts`, [now, batch]);
  let sent = 0, failed = 0;
  jobs.sort((a, b) => a.id - b.id); // RETURNING liefert keine feste Reihenfolge
  for (const j of jobs) {
    try {
      const result = await send({ to: j.to_addr, subject: j.subject, text: j.body_text, ics: j.ics });
      await query(`UPDATE emails SET status = $2, sent_at = $3, last_error = NULL WHERE id = $1`, [j.id, result, now]);
      sent++;
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      const final = j.attempts >= MAX_ATTEMPTS;
      await query(
        `UPDATE emails SET status = $2, last_error = $3, next_try_at = $4::timestamptz + make_interval(mins => $5) WHERE id = $1`,
        [j.id, final ? 'failed' : 'pending', msg, now, 2 ** (j.attempts - 1)]);
      if (final) { failed++; console.error(`[mail] endgültig fehlgeschlagen (#${j.id} an ${j.to_addr}): ${msg}`); }
    }
  }
  return { sent, failed };
}

export const retentionDays = () => {
  const n = Number(process.env.RETENTION_DAYS || 90);
  return Number.isInteger(n) && n >= 1 ? n : 90;
};

/** Datensparsamkeit: Buchungen (samt E-Mails) X Tage nach dem Termin löschen, verschickte E-Mails nach 30 Tagen. */
export async function cleanup(now = new Date()): Promise<{ bookings: number; emails: number }> {
  const days = retentionDays();
  const b = await query(
    `DELETE FROM bookings WHERE end_at < $1::timestamptz - make_interval(days => $2) RETURNING id`, [now, days]);
  const e = await query(
    `DELETE FROM emails WHERE created_at < $1::timestamptz - make_interval(days => LEAST($2, 30)) AND status IN ('sent', 'logged', 'skipped', 'failed') RETURNING id`, [now, days]);
  // Notizen zu Kunden, von denen keine Buchung mehr gespeichert ist
  await query(`DELETE FROM customer_notes n WHERE NOT EXISTS (SELECT 1 FROM bookings b WHERE lower(b.email) = n.email)`);
  await query(`DELETE FROM sessions WHERE expires_at < $1`, [now]);
  await query(`DELETE FROM pushes WHERE created_at < $1::timestamptz - interval '30 days' AND status IN ('sent', 'failed')`, [now]);
  return { bookings: b.length, emails: e.length };
}

/* ---------- Schleife ---------- */
const g = globalThis as unknown as { __terminWorker?: NodeJS.Timeout };

export function startWorker(intervalMs = 30_000) {
  if (g.__terminWorker || !process.env.DATABASE_URL) return;
  let running = false, lastCleanup = 0;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await syncDueSources();
      await enqueueDueReminders();
      await processOutbox();
      await processPushes();
      await processCalWrites();
      if (Date.now() - lastCleanup > 3_600_000) {
        lastCleanup = Date.now();
        const r = await cleanup();
        if (r.bookings) console.log(`[aufräumen] ${r.bookings} alte Buchung(en) gelöscht`);
        await backupIfDue();
      }
    } catch (e) {
      console.error('[worker]', e);
    } finally {
      running = false;
    }
  };
  g.__terminWorker = setInterval(tick, intervalMs);
  g.__terminWorker.unref?.();
  setTimeout(tick, 2_000).unref?.();
  console.log('[worker] gestartet: Kalenderabgleich, E-Mails, Erinnerungen, Aufräumen');
}
