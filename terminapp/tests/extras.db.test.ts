// Erweiterungen: Datensicherung, Datenschutztext
// Start: TEST_DATABASE_URL=postgres://… npm test   (die Datenbank wird geleert!)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const enabled = !!process.env.TEST_DATABASE_URL;
const dir = mkdtempSync(join(tmpdir(), 'termin-backup-'));
process.env.BACKUP_DIR = dir;
process.env.BACKUP_KEEP = '3';

describe.skipIf(!enabled)('Erweiterungen (Datenbank)', async () => {
  const { pool, query, one } = await import('../src/lib/db');
  const { runBackup, backupIfDue, listBackups } = await import('../src/lib/backup');
  const { privacyText, ADDRESS_PLACEHOLDER } = await import('../src/lib/privacy');
  const { setSetting, getSetting } = await import('../src/lib/settings');

  beforeAll(async () => {
    await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.query(readFileSync(join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    await query(`INSERT INTO users (email, name, password_hash, public_name) VALUES ('g@example.de', 'Marvin', 'x', 'Praxis Wiemers')`);
  });
  beforeEach(async () => {
    for (const f of readdirSync(dir)) rmSync(join(dir, f));
    await query('DELETE FROM app_settings'); await query('DELETE FROM emails');
  });
  afterAll(async () => { await pool.end(); rmSync(dir, { recursive: true, force: true }); });

  it('Sicherung lässt sich wiederherstellen und enthält die Daten', async () => {
    const f = await runBackup(new Date('2031-03-03T06:00:00Z'));
    expect(f.name).toBe('termin-2031-03-03-0600.dump');
    const list = execFileSync('pg_restore', ['--list', join(dir, f.name)]).toString();
    expect(list).toContain('TABLE DATA public users');
    expect(list).toContain('TABLE DATA public bookings');
  });

  it('behält nur die letzten N Sicherungen', async () => {
    for (let d = 1; d <= 5; d++) await runBackup(new Date(`2031-03-0${d}T06:00:00Z`));
    expect((await listBackups()).map(b => b.name)).toEqual(['termin-2031-03-05-0600.dump', 'termin-2031-03-04-0600.dump', 'termin-2031-03-03-0600.dump']);
  });

  it('täglich: zweiter Lauf am selben Tag sichert nicht noch einmal', async () => {
    expect(await backupIfDue(new Date('2031-02-01T03:00:00Z'))).toBe('done');
    expect(await backupIfDue(new Date('2031-02-01T09:00:00Z'))).toBe('skipped');
    expect(await backupIfDue(new Date('2031-02-02T03:00:00Z'))).toBe('done');
    expect(await getSetting('backup_error')).toBeNull();
  });

  it('Fehler: einmal E-Mail an Admins, Meldung bleibt bis zum nächsten Erfolg', async () => {
    const old = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'postgres://falsch:falsch@127.0.0.1:1/nix';
    try {
      expect(await backupIfDue(new Date('2031-01-01T00:00:00Z'))).toBe('failed');
      expect(await backupIfDue(new Date('2031-01-01T02:00:00Z'))).toBe('failed');
    } finally { process.env.DATABASE_URL = old; }
    expect(await getSetting('backup_error')).toContain('pg_dump');
    expect((await query(`SELECT 1 FROM emails WHERE kind = 'backup_error'`)).length).toBe(1);
    expect(await backupIfDue(new Date('2031-01-01T04:00:00Z'))).toBe('done');
    expect(await getSetting('backup_error')).toBeNull();
  });

  it('Datenschutz: Vorlage aus den Einstellungen, eigener Text hat Vorrang', async () => {
    const d = await privacyText();
    expect(d.custom).toBe(false);
    expect(d.text).toContain('Praxis Wiemers');
    expect(d.text).toContain('g@example.de');
    expect(d.text).toContain('90 Tage');
    expect(d.text).toContain(ADDRESS_PLACEHOLDER);
    await setSetting('privacy_text', '## Eigen\nText');
    expect(await privacyText()).toEqual({ text: '## Eigen\nText', custom: true });
    expect((await one<{ n: number }>('SELECT count(*)::int AS n FROM app_settings'))!.n).toBe(1);
  });
});
