// Kunden-Codes: Kunde tippt einen Code ein und sieht die Terminarten, die du ihm freigegeben hast.
import { cookies } from 'next/headers';
import { one, query, transaction } from './db';
import { randomToken, sha256 } from './tokens';

export const CODE_COOKIE = 'termin_code';

/** Groß/klein, Leerzeichen und Bindestriche egal */
export const normalizeCode = (s: string) => s.toLowerCase().replace(/[\s-]/g, '');
export const formatCode = (c: string) => c.replace(/(.{4})(?=.)/g, '$1-');

export interface AccessCode { id: number; user_id: number; name: string; email: string; active: boolean; uses: number; last_used_at: Date | null; created_at: Date }

export async function findCode(raw: string): Promise<AccessCode | null> {
  const c = normalizeCode(raw);
  if (!/^[a-z0-9]{6,20}$/.test(c)) return null;
  return one<AccessCode>('SELECT * FROM access_codes WHERE code_hash = $1 AND active', [sha256(c)]);
}

/** Code aus dem Cookie des Kunden (oder null) */
export async function codeFromCookie(): Promise<AccessCode | null> {
  const v = (await cookies()).get(CODE_COOKIE)?.value;
  return v ? findCode(v) : null;
}

export const allowedTypeIds = async (codeId: number) =>
  (await query<{ event_type_id: number }>('SELECT event_type_id FROM access_code_types WHERE code_id = $1', [codeId])).map(r => r.event_type_id);

export async function createCode(userId: number, name: string, email: string, typeIds: number[]): Promise<string> {
  const code = randomToken(8);
  await transaction(async c => {
    const id = (await c.query(
      'INSERT INTO access_codes (user_id, code_hash, name, email) VALUES ($1, $2, $3, $4) RETURNING id',
      [userId, sha256(code), name, email])).rows[0].id;
    for (const t of typeIds) {
      // nur eigene Terminarten
      await c.query(
        `INSERT INTO access_code_types (code_id, event_type_id) SELECT $1, id FROM event_types WHERE id = $2 AND can_manage_type(id, $3)`, [id, t, userId]);
    }
  });
  return code;
}
