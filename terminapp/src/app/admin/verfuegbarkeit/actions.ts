'use server';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { query, transaction } from '@/lib/db';
import { parseRanges, zonedToUtc } from '@/lib/time';

export type State = { error?: string; ok?: string } | null;
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
const minutes = (s: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Unbekannter Fehler');

export async function saveOverrideAction(_p: State, form: FormData): Promise<State> {
  const user = await requireUser();
  try {
    const day = String(form.get('day') ?? '');
    if (!isDay(day)) throw new Error('Bitte ein Datum wählen.');
    const ranges = form.get('closed') === 'on' ? [] : parseRanges(String(form.get('ranges') ?? ''));
    if (form.get('closed') !== 'on' && !ranges.length) throw new Error('Zeiten eintragen oder „Ganzer Tag nicht buchbar“ anhaken.');
    await transaction(async c => {
      await c.query('DELETE FROM date_overrides WHERE user_id = $1 AND day = $2', [user.id, day]);
      if (!ranges.length) await c.query('INSERT INTO date_overrides (user_id, day) VALUES ($1, $2)', [user.id, day]);
      for (const [a, b] of ranges) await c.query('INSERT INTO date_overrides (user_id, day, start_min, end_min) VALUES ($1,$2,$3,$4)', [user.id, day, a, b]);
    });
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath('/admin/verfuegbarkeit');
  return { ok: 'Ausnahme gespeichert.' };
}

export async function deleteOverrideAction(form: FormData) {
  const user = await requireUser();
  await query('DELETE FROM date_overrides WHERE user_id = $1 AND day = $2', [user.id, String(form.get('day'))]);
  revalidatePath('/admin/verfuegbarkeit');
}

export async function addBlockAction(_p: State, form: FormData): Promise<State> {
  const user = await requireUser();
  try {
    const fromDay = String(form.get('from_day') ?? ''), toDay = String(form.get('to_day') ?? '') || fromDay;
    if (!isDay(fromDay) || !isDay(toDay)) throw new Error('Bitte Datum wählen.');
    const allDay = form.get('all_day') === 'on';
    const a = allDay ? 0 : minutes(String(form.get('from_time') ?? ''));
    const b = allDay ? 1440 : minutes(String(form.get('to_time') ?? ''));
    if (a === null || b === null) throw new Error('Bitte Uhrzeiten angeben oder „ganztägig“ anhaken.');
    const start = zonedToUtc(fromDay, a, user.timezone), end = zonedToUtc(toDay, b, user.timezone);
    if (end <= start) throw new Error('Das Ende muss nach dem Beginn liegen.');
    if (end.getTime() - start.getTime() > 366 * 86_400_000) throw new Error('Ein Blocker darf höchstens ein Jahr lang sein.');
    const title = String(form.get('title') ?? '').trim().slice(0, 100);
    await query(`INSERT INTO blocks (user_id, span, title) VALUES ($1, tstzrange($2, $3, '[)'), $4)`, [user.id, start, end, title]);
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath('/admin/verfuegbarkeit');
  return { ok: 'Blocker angelegt. Die Zeit ist sofort nicht mehr buchbar.' };
}

export async function deleteBlockAction(form: FormData) {
  const user = await requireUser();
  await query('DELETE FROM blocks WHERE user_id = $1 AND id = $2', [user.id, Number(form.get('id'))]);
  revalidatePath('/admin/verfuegbarkeit');
}
