// Legt die Tabellen an und erstellt beim ersten Start den Admin-Zugang.
// Aufruf: npm run setup   (liest .env)
import { readFileSync, existsSync, appendFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

// Schlüssel für verschlüsselte Kalender-Zugangsdaten einmalig erzeugen.
// Nicht ändern, sonst sind gespeicherte Kalender-Zugänge unlesbar und müssen neu verbunden werden.
if (!process.env.APP_SECRET && existsSync(join(root, '.env'))) {
  const secret = randomBytes(32).toString('hex');
  appendFileSync(join(root, '.env'), `\n# Automatisch erzeugt – nicht ändern oder weitergeben\nAPP_SECRET=${secret}\n`);
  process.env.APP_SECRET = secret;
  console.log('✓ APP_SECRET in .env angelegt.');
}

// Schlüssel für Push-Benachrichtigungen (VAPID) einmalig erzeugen
if (!process.env.VAPID_PRIVATE_KEY && existsSync(join(root, '.env'))) {
  const webpush = await import('web-push');
  const k = webpush.generateVAPIDKeys();
  appendFileSync(join(root, '.env'), `\n# Push-Benachrichtigungen – automatisch erzeugt, nicht ändern (sonst müssen alle Geräte Push neu aktivieren)\nVAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}\n`);
  process.env.VAPID_PUBLIC_KEY = k.publicKey; process.env.VAPID_PRIVATE_KEY = k.privateKey;
  console.log('✓ Push-Schlüssel in .env angelegt.');
}

const { DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME = 'Admin', ADMIN_TIMEZONE = 'Europe/Berlin' } = process.env;
if (!DATABASE_URL) { console.error('DATABASE_URL fehlt (siehe .env.example).'); process.exit(1); }

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
try {
  await client.query(readFileSync(join(root, 'db', 'schema.sql'), 'utf8'));
  console.log('✓ Tabellen sind aktuell.');

  const { rows } = await client.query('SELECT count(*)::int AS n FROM users');
  if (rows[0].n === 0) {
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
      console.error('Noch kein Zugang vorhanden: ADMIN_EMAIL und ADMIN_PASSWORD in .env setzen und erneut starten.');
      process.exit(1);
    }
    if (ADMIN_PASSWORD.length < 10) { console.error('ADMIN_PASSWORD muss mindestens 10 Zeichen haben.'); process.exit(1); }
    const hash = await bcrypt.hash(ADMIN_PASSWORD, 12);
    const u = await client.query(
      'INSERT INTO users (email, name, password_hash, role, timezone) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [ADMIN_EMAIL, ADMIN_NAME, hash, 'admin', ADMIN_TIMEZONE]);
    const id = u.rows[0].id;
    // Startwerte: Mo–Fr 9–17 Uhr und eine Terminart, beides später in der App änderbar
    for (const wd of [1, 2, 3, 4, 5]) {
      await client.query('INSERT INTO schedules (user_id, weekday, start_min, end_min) VALUES ($1, $2, 540, 1020)', [id, wd]);
    }
    await client.query(
      `INSERT INTO event_types (title, slug, duration, step, buffer_before, buffer_after, min_notice_h, max_days, location, host_id, access)
       VALUES ('Verifikationstermin', 'verifikationstermin', 60, 30, 60, 30, 6, 14, 'Persönlich', $1, 'link')`, [id]);
    console.log(`✓ Zugang für ${ADMIN_EMAIL} angelegt (Mo–Fr 9–17 Uhr, Terminart „Verifikationstermin“).`);
  }
} finally {
  await client.end();
}
