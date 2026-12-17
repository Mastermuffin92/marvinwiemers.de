'use server';
import { requireUser } from '@/lib/auth';
import { getBookingByRef } from '@/lib/booking';
import { query } from '@/lib/db';
import { parseSubscription, processPushes, saveSubscription } from '@/lib/push';

export async function subscribeHostAction(raw: unknown): Promise<{ error?: string }> {
  const user = await requireUser();
  try { await saveSubscription({ userId: user.id }, parseSubscription(raw)); return {}; }
  catch (e) { return { error: e instanceof Error ? e.message : 'Fehler' }; }
}

export async function unsubscribeHostAction(endpoint: string) {
  const user = await requireUser();
  await query('DELETE FROM push_subs WHERE user_id = $1 AND endpoint = $2', [user.id, endpoint]);
}

export async function testPushAction(): Promise<{ error?: string; ok?: string }> {
  const user = await requireUser();
  const n = await query(
    `INSERT INTO pushes (sub_id, title, body, url) SELECT id, 'Test-Benachrichtigung', 'Push funktioniert auf diesem Gerät.', '/admin/einstellungen'
     FROM push_subs WHERE user_id = $1 RETURNING id`, [user.id]);
  if (!n.length) return { error: 'Auf keinem Gerät ist Push aktiviert.' };
  await processPushes();
  return { ok: `An ${n.length} Gerät(e) geschickt.` };
}

/** Kunde: Erinnerungen für diese eine Buchung aufs Gerät */
export async function subscribeBookingAction(ref: string, raw: unknown): Promise<{ error?: string }> {
  const b = /^[a-z0-9]{16}$/.test(ref) ? await getBookingByRef(ref) : null;
  if (!b || b.status !== 'confirmed') return { error: 'Termin nicht gefunden.' };
  try { await saveSubscription({ bookingId: b.id }, parseSubscription(raw)); return {}; }
  catch (e) { return { error: e instanceof Error ? e.message : 'Fehler' }; }
}
