import { createHash, randomBytes } from 'node:crypto';

// Ohne leicht verwechselbare Zeichen (0/o, 1/l/i)
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function randomToken(length = 12): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
