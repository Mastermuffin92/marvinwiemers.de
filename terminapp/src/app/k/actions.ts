'use server';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { CODE_COOKIE, findCode, normalizeCode } from '@/lib/codes';
import { clearFailures, isLimited, recordFailure } from '@/lib/ratelimit';

export type State = { error?: string } | null;

export async function enterCodeAction(_p: State, form: FormData): Promise<State> {
  const h = await headers();
  const key = 'code|' + (h.get('x-forwarded-for')?.split(',')[0].trim() || h.get('x-real-ip') || 'lokal');
  if (isLimited(key, 10)) return { error: 'Zu viele Versuche. Bitte in 15 Minuten erneut probieren.' };
  const raw = String(form.get('code') ?? '');
  const code = await findCode(raw);
  if (!code) { recordFailure(key); return { error: 'Diesen Code kenne ich nicht. Bitte prüf die Schreibweise.' }; }
  clearFailures(key);
  (await cookies()).set(CODE_COOKIE, normalizeCode(raw), {
    httpOnly: true, sameSite: 'lax', path: '/', secure: process.env.NODE_ENV === 'production', maxAge: 30 * 86400,
  });
  redirect('/k');
}

export async function leaveCodeAction() {
  (await cookies()).delete(CODE_COOKIE);
  redirect('/');
}
