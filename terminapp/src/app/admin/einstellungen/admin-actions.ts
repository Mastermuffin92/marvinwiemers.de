'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { runBackup } from '@/lib/backup';
import { setSetting } from '@/lib/settings';

export type AdminState = { error?: string; ok?: string } | null;

async function requireAdmin() {
  const u = await requireUser();
  if (u.role !== 'admin') redirect('/admin');
  return u;
}

export async function savePrivacyAction(_p: AdminState, form: FormData): Promise<AdminState> {
  await requireAdmin();
  const text = String(form.get('privacy_text') ?? '').replace(/\r/g, '').trim();
  if (text.length > 20_000) return { error: 'Der Text ist zu lang (max. 20.000 Zeichen).' };
  // Leer oder „Vorlage“ = automatisch erzeugten Text verwenden
  await setSetting('privacy_text', form.get('reset') === '1' || !text ? null : text);
  revalidatePath('/admin/einstellungen');
  revalidatePath('/datenschutz');
  return { ok: form.get('reset') === '1' ? 'Vorlage wiederhergestellt.' : 'Gespeichert. Kunden sehen den neuen Text sofort.' };
}

export async function backupNowAction(_p: AdminState): Promise<AdminState> {
  await requireAdmin();
  try {
    const f = await runBackup();
    await setSetting('backup_error', null);
    revalidatePath('/admin/einstellungen');
    return { ok: `Gesichert: ${f.name} (${Math.max(1, Math.round(f.size / 1024))} KB).` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await setSetting('backup_error', msg);
    revalidatePath('/admin/einstellungen');
    return { error: msg };
  }
}
