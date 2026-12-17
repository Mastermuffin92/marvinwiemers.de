'use server';
import bcrypt from 'bcryptjs';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { one, query, transaction } from '@/lib/db';
import { randomToken } from '@/lib/tokens';

export type State = { error?: string; ok?: string; password?: string; who?: string } | null;

async function requireAdmin() {
  const u = await requireUser();
  if (u.role !== 'admin') redirect('/admin');
  return u;
}

export async function addMemberAction(_p: State, form: FormData): Promise<State> {
  const admin = await requireAdmin();
  const name = String(form.get('name') ?? '').trim(), email = String(form.get('email') ?? '').trim().toLowerCase();
  const role = form.get('role') === 'admin' ? 'admin' : 'member';
  if (!name || name.length > 80) return { error: 'Bitte einen Namen angeben.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Bitte eine gültige E-Mail-Adresse angeben.' };
  if (await one('SELECT 1 FROM users WHERE lower(email) = $1', [email])) return { error: 'Diese E-Mail-Adresse gibt es schon.' };
  const password = randomToken(12);
  await transaction(async c => {
    const id = (await c.query(
      'INSERT INTO users (email, name, password_hash, role, timezone) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [email, name, await bcrypt.hash(password, 12), role, admin.timezone])).rows[0].id;
    // Startwert: Mo–Fr 9–17 Uhr, kann die Person selbst ändern
    for (let wd = 1; wd <= 5; wd++) await c.query('INSERT INTO schedules (user_id, weekday, start_min, end_min) VALUES ($1, $2, 540, 1020)', [id, wd]);
  });
  revalidatePath('/admin/team');
  return { password, who: `${name} (${email})` };
}

export async function resetPasswordAction(_p: State, form: FormData): Promise<State> {
  await requireAdmin();
  const id = Number(form.get('id'));
  const u = await one<{ name: string; email: string }>('SELECT name, email FROM users WHERE id = $1', [id]);
  if (!u) return { error: 'Nicht gefunden.' };
  const password = randomToken(12);
  await query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, await bcrypt.hash(password, 12)]);
  await query('DELETE FROM sessions WHERE user_id = $1', [id]);
  return { password, who: `${u.name} (${u.email})` };
}

export async function toggleActiveAction(form: FormData) {
  const admin = await requireAdmin();
  const id = Number(form.get('id'));
  if (id === admin.id) return; // sich selbst nicht aussperren
  await query('UPDATE users SET active = NOT active WHERE id = $1', [id]);
  await query('DELETE FROM sessions WHERE user_id = $1 AND NOT (SELECT active FROM users WHERE id = $1)', [id]);
  revalidatePath('/admin/team');
}

export async function setRoleAction(form: FormData) {
  const admin = await requireAdmin();
  const id = Number(form.get('id'));
  if (id === admin.id) return; // eigene Admin-Rechte nicht versehentlich entziehen
  await query(`UPDATE users SET role = CASE role WHEN 'admin' THEN 'member' ELSE 'admin' END WHERE id = $1`, [id]);
  revalidatePath('/admin/team');
}

/** Eigenes Passwort ändern (alle) */
export async function changePasswordAction(_p: State, form: FormData): Promise<State> {
  const user = await requireUser();
  const cur = String(form.get('current') ?? ''), next = String(form.get('next') ?? '');
  const row = await one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  if (!row || !(await bcrypt.compare(cur, row.password_hash))) return { error: 'Das aktuelle Passwort stimmt nicht.' };
  if (next.length < 10) return { error: 'Das neue Passwort muss mindestens 10 Zeichen haben.' };
  await query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.id, await bcrypt.hash(next, 12)]);
  return { ok: 'Passwort geändert.' };
}
