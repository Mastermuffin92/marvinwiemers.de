import { one, query } from './db';
import type { BookingView } from './booking';

/** Kunden werden über die E-Mail-Adresse erkannt – ohne Groß-/Kleinschreibung. */
export const normEmail = (e: string) => e.trim().toLowerCase();
export const MAX_NOTE = 5000;

export interface CustomerNote { email: string; note: string; updated_at: Date; updated_by_name: string | null }

export const getNote = (email: string) => one<CustomerNote>(
  `SELECT n.email, n.note, n.updated_at, u.name AS updated_by_name FROM customer_notes n
   LEFT JOIN users u ON u.id = n.updated_by WHERE n.email = $1`, [normEmail(email)]);

/** Leerer Text löscht die Notiz. */
export async function saveNote(email: string, note: string, userId: number) {
  const text = note.trim();
  if (text.length > MAX_NOTE) throw new Error(`Die Notiz ist zu lang (max. ${MAX_NOTE} Zeichen).`);
  if (!text) { await query('DELETE FROM customer_notes WHERE email = $1', [normEmail(email)]); return; }
  await query(
    `INSERT INTO customer_notes (email, note, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO UPDATE SET note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [normEmail(email), text, userId]);
}

/** Notizen zu mehreren Kunden auf einmal (für Listen). */
export async function notesFor(emails: string[]): Promise<Map<string, string>> {
  if (!emails.length) return new Map();
  const rows = await query<{ email: string; note: string }>(
    'SELECT email, note FROM customer_notes WHERE email = ANY($1)', [[...new Set(emails.map(normEmail))]]);
  return new Map(rows.map(r => [r.email, r.note]));
}

/**
 * Darf jemand diesen Kunden sehen? Admins immer, sonst nur, wer selbst schon einen Termin mit ihm hatte.
 * (Notizen gehören dem Team, aber niemand soll fremde Kunden per Adresse durchsuchen können.)
 */
export async function canSeeCustomer(email: string, userId: number, isAdmin: boolean) {
  if (isAdmin) return true;
  return Boolean(await one(
    `SELECT 1 FROM bookings b JOIN booking_hosts x ON x.booking_id = b.id
     WHERE lower(b.email) = $1 AND x.user_id = $2 LIMIT 1`, [normEmail(email), userId]));
}

