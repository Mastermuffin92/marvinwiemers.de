// Einstellungen, die für die ganze App gelten (nicht pro Person)
import { one, query } from './db';

export async function getSetting(key: string): Promise<string | null> {
  return (await one<{ value: string }>('SELECT value FROM app_settings WHERE key = $1', [key]))?.value ?? null;
}

export async function setSetting(key: string, value: string | null) {
  if (value === null) { await query('DELETE FROM app_settings WHERE key = $1', [key]); return; }
  await query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, value]);
}
