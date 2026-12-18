import bcrypt from 'bcryptjs';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { one, query } from './db';
import { clearFailures, isLimited, recordFailure } from './ratelimit';
import { randomToken, sha256 } from './tokens';

const COOKIE = 'termin_session';
const SESSION_DAYS = 30;

export interface User { id: number; email: string; name: string; role: 'admin' | 'member'; timezone: string }

let dummyHash: string | undefined;

export async function clientKey(email: string) {
  const h = await headers();
  // X-Real-IP setzt der vorgeschaltete Webserver selbst (siehe deploy/install.sh), X-Forwarded-For kann der Client mitschicken
  const ip = h.get('x-real-ip') || h.get('x-forwarded-for')?.split(',')[0].trim() || 'lokal';
  return ip + '|' + email.toLowerCase();
}

export async function login(email: string, password: string): Promise<string | null> {
  const key = await clientKey(email);
  if (isLimited(key)) return 'Zu viele Versuche. Bitte in 15 Minuten erneut probieren.';

  const user = await one<{ id: number; password_hash: string }>('SELECT id, password_hash FROM users WHERE lower(email) = lower($1) AND active', [email.trim()]);
  // Auch bei unbekannter E-Mail einen Hash prüfen, damit die Antwortzeit nichts verrät
  dummyHash ??= await bcrypt.hash('kein-passwort', 12);
  const ok = await bcrypt.compare(password, user ? user.password_hash : dummyHash);
  if (!user || !ok) {
    recordFailure(key);
    return 'E-Mail oder Passwort falsch.';
  }
  clearFailures(key);

  const token = randomToken(40);
  await query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))', [sha256(token), user.id, SESSION_DAYS]);
  await query('DELETE FROM sessions WHERE expires_at < now()');
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_DAYS * 86400,
  });
  return null;
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
  jar.delete(COOKIE);
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  return one<User>(
    `SELECT u.id, u.email, u.name, u.role, u.timezone FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`, [sha256(token)]);
}

/** Für Seiten und Server Actions im Gastgeber-Bereich: ohne Anmeldung → Login. */
export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect('/login');
  return u;
}
