// Web-Push-Benachrichtigungen. Wie E-Mails: erst in die Tabelle `pushes`, dann im Hintergrund senden.
import type { PoolClient } from 'pg';
import * as webpush from 'web-push';
import { query } from './db';

type Db = Pick<PoolClient, 'query'>;

export const vapidPublicKey = () => process.env.VAPID_PUBLIC_KEY ?? '';
export const pushConfigured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

export interface PushMessage { title: string; body: string; url: string }
export interface SubscriptionJson { endpoint: string; keys: { p256dh: string; auth: string } }

export function parseSubscription(raw: unknown): SubscriptionJson {
  const s = raw as SubscriptionJson;
  if (!s || typeof s.endpoint !== 'string' || !/^https:\/\//.test(s.endpoint) || s.endpoint.length > 1000
    || typeof s.keys?.p256dh !== 'string' || typeof s.keys?.auth !== 'string') throw new Error('Ungültiges Push-Abo.');
  return s;
}

export async function saveSubscription(owner: { userId: number } | { bookingId: number }, s: SubscriptionJson) {
  const userId = 'userId' in owner ? owner.userId : null, bookingId = 'bookingId' in owner ? owner.bookingId : null;
  await query(
    `INSERT INTO push_subs (user_id, booking_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint, user_id, booking_id) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
    [userId, bookingId, s.endpoint, s.keys.p256dh, s.keys.auth]);
}

/** Push an alle Geräte eines Gastgebers bzw. alle Geräte, die für eine Buchung angemeldet sind. */
export async function enqueuePush(db: Db, target: { userId: number } | { bookingId: number }, m: PushMessage) {
  const [col, id] = 'userId' in target ? ['user_id', target.userId] : ['booking_id', target.bookingId];
  await db.query(
    `INSERT INTO pushes (sub_id, title, body, url) SELECT id, $2, $3, $4 FROM push_subs WHERE ${col} = $1`,
    [id, m.title.slice(0, 120), m.body.slice(0, 300), m.url]);
}

export type PushSendFn = (sub: { endpoint: string; p256dh: string; auth: string }, payload: string) => Promise<void>;

const webpushSend: PushSendFn = async (sub, payload) => {
  await webpush.sendNotification(
    { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload,
    {
      TTL: 6 * 3600, timeout: 15_000,
      vapidDetails: {
        subject: process.env.VAPID_SUBJECT
          || (process.env.PUBLIC_URL?.startsWith('https://') ? process.env.PUBLIC_URL : `mailto:${process.env.ADMIN_EMAIL || 'admin@example.invalid'}`),
        publicKey: process.env.VAPID_PUBLIC_KEY!, privateKey: process.env.VAPID_PRIVATE_KEY!,
      },
    });
};

/** Wartende Pushes senden. Abgelaufene Abos (404/410) werden gelöscht. */
export async function processPushes(send: PushSendFn = webpushSend, now = new Date()): Promise<number> {
  if (send === webpushSend && !pushConfigured()) return 0;
  await query(`UPDATE pushes SET status = 'pending' WHERE status = 'sending' AND locked_at < $1::timestamptz - interval '10 minutes'`, [now]);
  const jobs = await query<{ id: number; sub_id: number; title: string; body: string; url: string; attempts: number; endpoint: string; p256dh: string; auth: string }>(
    `WITH j AS (
       UPDATE pushes SET status = 'sending', locked_at = $1, attempts = attempts + 1
       WHERE id IN (SELECT id FROM pushes WHERE status = 'pending' AND next_try_at <= $1 ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED)
       RETURNING id, sub_id, title, body, url, attempts)
     SELECT j.*, s.endpoint, s.p256dh, s.auth FROM j JOIN push_subs s ON s.id = j.sub_id ORDER BY j.id`, [now]);
  let sent = 0;
  for (const j of jobs) {
    try {
      await send(j, JSON.stringify({ title: j.title, body: j.body, url: j.url }));
      await query(`UPDATE pushes SET status = 'sent', sent_at = $2, last_error = NULL WHERE id = $1`, [j.id, now]);
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        // Gerät hat Push abbestellt oder App gelöscht → Abo entfernen (löscht auch diesen Eintrag)
        await query('DELETE FROM push_subs WHERE id = $1', [j.sub_id]);
        continue;
      }
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      await query(
        `UPDATE pushes SET status = $2, last_error = $3, next_try_at = $4::timestamptz + make_interval(mins => $5) WHERE id = $1`,
        [j.id, j.attempts >= 5 ? 'failed' : 'pending', msg, now, 2 ** j.attempts]);
    }
  }
  return sent;
}
