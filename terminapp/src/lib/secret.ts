// Verschlüsselung für Kalender-Zugangsdaten (AES-256-GCM, Schlüssel aus APP_SECRET).
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

function key(): Buffer {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 32) throw new Error('APP_SECRET fehlt in der .env (mind. 32 Zeichen). `npm run setup` legt ihn an.');
  return createHash('sha256').update(s).digest();
}

export const secretConfigured = () => (process.env.APP_SECRET ?? '').length >= 32;

export function encrypt(value: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}

export function decrypt<T>(blob: string): T {
  const [v, iv, tag, data] = blob.split('.');
  if (v !== 'v1') throw new Error('Unbekanntes Format');
  const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8')) as T;
}
