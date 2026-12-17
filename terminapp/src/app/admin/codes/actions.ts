'use server';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { createCode, formatCode } from '@/lib/codes';
import { query } from '@/lib/db';

export type State = { error?: string; code?: string; name?: string } | null;

export async function createCodeAction(_p: State, form: FormData): Promise<State> {
  const user = await requireUser();
  const name = String(form.get('name') ?? '').trim();
  const email = String(form.get('email') ?? '').trim();
  const types = form.getAll('type').map(Number).filter(Number.isInteger);
  if (!name || name.length > 80) return { error: 'Bitte einen Namen angeben (max. 80 Zeichen).' };
  if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)) return { error: 'Die E-Mail-Adresse sieht nicht gültig aus.' };
  if (!types.length) return { error: 'Bitte mindestens eine Terminart auswählen.' };
  const code = await createCode(user.id, name, email, types);
  revalidatePath('/admin/codes');
  return { code: formatCode(code), name };
}

export async function toggleCodeAction(form: FormData) {
  const user = await requireUser();
  await query('UPDATE access_codes SET active = NOT active WHERE id = $1 AND user_id = $2', [Number(form.get('id')), user.id]);
  revalidatePath('/admin/codes');
}

export async function deleteCodeAction(form: FormData) {
  const user = await requireUser();
  await query('DELETE FROM access_codes WHERE id = $1 AND user_id = $2', [Number(form.get('id')), user.id]);
  revalidatePath('/admin/codes');
}
