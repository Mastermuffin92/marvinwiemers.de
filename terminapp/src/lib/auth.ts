import bcrypt from 'bcryptjs';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { one, query } from './db';
import { randomToken, sha256 } from './tokens';

const COOKIE = 'termin_session';
const SESSION_DAYS = 30;

export interface User { id: number; email: string; name: string; role: 'admin' | 'member'; timezone: string }

// Einfache Begrenzung von Login-Versuchen (pro Server-Prozess).
const attempts = new Map<string, { count: number; until: number }>();
const MAX_ATTEMPTS = 5, WINDOW_MS = 15 * 60_000;
let dummyHash: string | undefined;

async function clientKey(email: string) {
  const h = await headers();
  const ip = h.get('x-forwarded-for')?.split(',')[0].trim() || h.get('x-real-ip') || 'lokal';
  return ip + '|' + email.toLowerCase();
}

export async function login(email: string, password: string): Promise<string | null> {
  const key = await clientKey(email);
  const a = attempts.get(key);
  if (a && a.until > Date.now() && a.count >= MAX_ATTEMPTS) return 'Zu viele Versuche. Bitte in 15 Minuten erneut probieren.';

  const user = await one<{ id: number; password_hash: string }>('SELECT id, password_hash FROM users WHERE lower(email) = lower($1)', [email.trim()]);
  // Auch bei unbekannter E-Mail einen Hash prüfen, damit die Antwortzeit nichts verrät
  dummyHash ??= await bcrypt.hash('kein-passwort', 12);
  const ok = await bcrypt.compare(password, user ? user.password_hash : dummyHash);
  if (!user || !ok) {
    const cur = a && a.until > Date.now() ? a : { count: 0, until: Date.now() + WINDOW_MS };
    cur.count++; attempts.set(key, cur);
    return 'E-Mail oder Passwort falsch.';
  }
  attempts.delete(key);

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
     WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)]);
}

/** Für Seiten und Server Actions im Gastgeber-Bereich: ohne Anmeldung → Login. */
export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect('/login');
  return u;
}
