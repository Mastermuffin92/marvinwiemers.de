// Tägliche Datensicherung mit pg_dump (Format „custom“, komprimiert).
// Wiederherstellen: pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" <datei>
import { spawn } from 'node:child_process';
import { mkdir, readdir, rename, stat, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pool, query } from './db';
import { baseUrl, enqueueMail } from './emails';
import { getSetting, setSetting } from './settings';

export const backupDir = () => resolve(process.env.BACKUP_DIR || 'backups');
export const backupKeep = () => {
  const n = Number(process.env.BACKUP_KEEP || 14);
  return Number.isInteger(n) && n >= 1 ? n : 14;
};
export const backupEnabled = () => process.env.BACKUP !== 'off';

/** Erlaubte Dateinamen – schützt den Download vor Pfadtricks */
export const BACKUP_NAME = /^termin-\d{4}-\d{2}-\d{2}-\d{4}\.dump$/;

export interface BackupFile { name: string; size: number; created: Date }

export async function listBackups(): Promise<BackupFile[]> {
  let names: string[];
  try { names = await readdir(backupDir()); } catch { return []; }
  const files = await Promise.all(names.filter(n => BACKUP_NAME.test(n)).map(async name => {
    const s = await stat(join(backupDir(), name));
    return { name, size: s.size, created: nameTime(name) };
  }));
  // Nach dem Zeitstempel im Namen – die Dateizeit kann sich beim Kopieren ändern
  return files.sort((a, b) => b.name.localeCompare(a.name));
}

/** Zeitpunkt aus dem Dateinamen (UTC) */
export function nameTime(name: string): Date {
  const m = name.match(/(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})/)!;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
}

const stampOf = (d: Date) => d.toISOString().slice(0, 16).replace('T', '-').replace(':', '');

function pgDump(out: string): Promise<void> {
  return new Promise((ok, fail) => {
    const url = process.env.DATABASE_URL;
    if (!url) return fail(new Error('DATABASE_URL fehlt.'));
    const p = spawn('pg_dump', ['--format=custom', '--no-owner', '--file', out, '--dbname', url], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', d => { err += d; });
    p.on('error', e => fail(new Error((e as NodeJS.ErrnoException).code === 'ENOENT'
      ? 'pg_dump ist auf dem Server nicht installiert (Paket postgresql-client).' : e.message)));
    p.on('close', code => code === 0 ? ok() : fail(new Error(`pg_dump ist fehlgeschlagen: ${err.trim().slice(0, 300) || `Code ${code}`}`)));
  });
}

/** Sichert jetzt und löscht ältere Sicherungen über die Aufbewahrungszahl hinaus. */
export async function runBackup(now = new Date()): Promise<BackupFile> {
  const dir = backupDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const name = `termin-${stampOf(now)}.dump`;
  const part = join(dir, name + '.part');
  try {
    await pgDump(part);
    await rename(part, join(dir, name));
  } catch (e) {
    await unlink(part).catch(() => {});
    throw e;
  }
  const all = await listBackups();
  for (const old of all.slice(backupKeep())) await unlink(join(dir, old.name)).catch(() => {});
  const s = await stat(join(dir, name));
  return { name, size: s.size, created: nameTime(name) };
}

/** Vom Hintergrund aufgerufen: einmal pro Tag sichern. Fehler werden gemerkt und einmal per E-Mail gemeldet. */
export async function backupIfDue(now = new Date()): Promise<'done' | 'skipped' | 'failed'> {
  if (!backupEnabled()) return 'skipped';
  const latest = (await listBackups())[0];
  if (latest && now.getTime() - nameTime(latest.name).getTime() < 23 * 3_600_000) return 'skipped';
  const lastTry = await getSetting('backup_last_try');
  if (lastTry && now.getTime() - new Date(lastTry).getTime() < 3_600_000) return 'skipped';
  await setSetting('backup_last_try', now.toISOString());
  try {
    const f = await runBackup(now);
    await setSetting('backup_error', null);
    console.log(`[sicherung] ${f.name} (${Math.round(f.size / 1024)} KB)`);
    return 'done';
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const before = await getSetting('backup_error');
    await setSetting('backup_error', msg);
    console.error('[sicherung]', msg);
    if (!before) await warnAdmins(msg);
    return 'failed';
  }
}

async function warnAdmins(msg: string) {
  const admins = await query<{ email: string; name: string }>(`SELECT email, name FROM users WHERE role = 'admin' AND active`);
  for (const a of admins) {
    await enqueueMail(pool, {
      kind: 'backup_error', to: a.email, subject: 'Datensicherung der Termin-App fehlgeschlagen',
      text: `Hallo ${a.name},\n\ndie tägliche Datensicherung hat nicht geklappt.\nFehler: ${msg}\n\nBis das behoben ist, gibt es keine neue Sicherung deiner Buchungen. Details und „Jetzt sichern“:\n${baseUrl()}/admin/einstellungen\n\nDiese E-Mail wurde automatisch verschickt.`,
    }, null);
  }
}
