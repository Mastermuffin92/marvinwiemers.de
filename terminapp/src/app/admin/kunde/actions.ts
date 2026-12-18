'use server';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { canSeeCustomer, saveNote } from '@/lib/customers';

type FormState = { error?: string; ok?: string } | null;

export async function saveNoteAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const email = String(form.get('email') ?? '');
  if (!(await canSeeCustomer(email, user.id, user.role === 'admin'))) return { error: 'Diesen Kunden gibt es nicht.' };
  try {
    await saveNote(email, String(form.get('note') ?? ''), user.id);
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Unbekannter Fehler' };
  }
  revalidatePath('/admin', 'layout');
  return { ok: String(form.get('note') ?? '').trim() ? 'Notiz gespeichert.' : 'Notiz gelöscht.' };
}
