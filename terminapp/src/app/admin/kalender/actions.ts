'use server';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { addCaldavSources, addIcsSource, CalendarError, discoverCalendars, syncSource } from '@/lib/calendars';
import { ensureFeedToken, removeWrittenEvents, rewriteAll } from '@/lib/calwrite';
import { one, query } from '@/lib/db';
import { secretConfigured } from '@/lib/secret';

export type State = { error?: string; ok?: string } | null;
export type DiscoverState = { error?: string; calendars?: { url: string; name: string }[] } | null;

const msg = (e: unknown) => e instanceof CalendarError ? e.message : 'Da ist etwas schiefgegangen. Details stehen im Server-Log.';
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const needSecret = () => { if (!secretConfigured()) throw new CalendarError('APP_SECRET fehlt in der .env. Führe einmal `npm run setup` aus und starte die App neu.'); };
const found = (n?: number) => n === undefined ? '' : n === 1 ? ' 1 belegter Zeitraum gefunden.' : ` ${n} belegte Zeiträume gefunden.`;

export async function addIcsAction(_p: State, form: FormData): Promise<State> {
  const user = await requireUser();
  try {
    needSecret();
    const name = str(form, 'name') || 'Kalender';
    if (name.length > 80) throw new CalendarError('Name ist zu lang.');
    const r = await addIcsSource(user.id, name, str(form, 'url'));
    revalidatePath('/admin/kalender');
    return r.ok ? { ok: `„${name}“ verbunden.${found(r.count)}` } : { error: r.error };
  } catch (e) {
    if (!(e instanceof CalendarError)) console.error(e);
    return { error: msg(e) };
  }
}

const account = (form: FormData) => ({ serverUrl: str(form, 'serverUrl'), username: str(form, 'username'), password: str(form, 'password') });

export async function discoverCaldavAction(_p: DiscoverState, form: FormData): Promise<DiscoverState> {
  await requireUser();
  try {
    needSecret();
    const calendars = await discoverCalendars(account(form));
    if (!calendars.length) return { error: 'Anmeldung hat geklappt, aber es wurden keine Kalender gefunden.' };
    return { calendars };
  } catch (e) {
    if (!(e instanceof CalendarError)) console.error(e);
    return { error: msg(e) };
  }
}

export async function addCaldavAction(_p: State, form: FormData): Promise<State> {
  const user = await requireUser();
  try {
    needSecret();
    const results = await addCaldavSources(user.id, account(form), form.getAll('cal').map(String));
    revalidatePath('/admin/kalender');
    const bad = results.filter(r => !r.ok);
    if (bad.length) return { error: `Verbunden, aber beim ersten Abgleich gab es Fehler: ${bad[0].error}` };
    return { ok: `${results.length} Kalender verbunden.${found(results.reduce((a, r) => a + (r.count ?? 0), 0))}` };
  } catch (e) {
    if (!(e instanceof CalendarError)) console.error(e);
    return { error: msg(e) };
  }
}

async function own(form: FormData) {
  const user = await requireUser();
  const id = Number(form.get('id'));
  const row = await one<{ id: number }>('SELECT id FROM cal_sources WHERE id = $1 AND user_id = $2', [id, user.id]);
  return row?.id ?? null;
}

export async function toggleSourceAction(form: FormData) {
  const id = await own(form);
  if (!id) return;
  const field = str(form, 'field');
  if (field === 'check_conflicts') await query('UPDATE cal_sources SET check_conflicts = NOT check_conflicts WHERE id = $1', [id]);
  if (field === 'write_bookings') {
    // Nur ein Kalender bekommt die Buchungen; die anderen werden dabei abgeschaltet (Einträge dort werden entfernt)
    const user = await requireUser();
    await query(
      `UPDATE cal_sources SET write_bookings = (id = $1 AND NOT write_bookings), write_retry_at = NULL
       WHERE user_id = $2 AND kind = 'caldav' AND (id = $1 OR write_bookings)`, [id, user.id]);
  }
  if (field === 'ignore_all_day') {
    await query('UPDATE cal_sources SET ignore_all_day = NOT ignore_all_day WHERE id = $1', [id]);
    await syncSource(id, new Date(), true);
  }
  revalidatePath('/admin/kalender');
}

export async function syncNowAction(form: FormData) {
  const id = await own(form);
  if (id) await syncSource(id, new Date(), true);
  revalidatePath('/admin/kalender');
}

export async function deleteSourceAction(form: FormData) {
  const id = await own(form);
  if (id) {
    await removeWrittenEvents(id);
    await query('DELETE FROM cal_sources WHERE id = $1', [id]);
  }
  revalidatePath('/admin/kalender');
}

export async function feedAction(form: FormData) {
  const user = await requireUser();
  await ensureFeedToken(user.id, form.get('renew') === '1');
  revalidatePath('/admin/kalender');
}

export async function detailsAction() {
  const user = await requireUser();
  await query('UPDATE users SET cal_details = NOT cal_details WHERE id = $1', [user.id]);
  await rewriteAll(user.id);
  revalidatePath('/admin/kalender');
}
