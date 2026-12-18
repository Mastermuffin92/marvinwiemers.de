import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth';
import { one, query } from '@/lib/db';
import { smtpConfigured } from '@/lib/mail';
import { vapidPublicKey } from '@/lib/push';
import PushButton from '../../push-button';
import { formatDay, hm, utcToZoned } from '@/lib/time';
import { retentionDays } from '@/lib/worker';
import { ChangePasswordForm } from '../team/forms';
import { SettingsForm, TestMailForm, type Settings } from './form';
import { BackupNowButton, PrivacyForm } from './admin-forms';
import { backupEnabled, backupKeep, listBackups } from '@/lib/backup';
import { getSetting } from '@/lib/settings';
import { ADDRESS_PLACEHOLDER, privacyText, privacyUrl } from '@/lib/privacy';

export const metadata: Metadata = { title: 'Einstellungen' };

const STATUS: Record<string, [string, string]> = {
  pending: ['wartet', 'grey'], sending: ['wird gesendet', 'grey'], sent: ['verschickt', ''],
  logged: ['nur protokolliert', 'grey'], failed: ['fehlgeschlagen', 'warn'], skipped: ['entfällt', 'grey'],
};
const KIND: Record<string, string> = {
  confirm_customer: 'Bestätigung', new_host: 'Neue Buchung (an dich)', reminder_customer: 'Erinnerung',
  reminder_host: 'Erinnerung (an dich)', cancel_customer: 'Absage', cancel_host: 'Absage (an dich)',
  reschedule_customer: 'Verschiebung', reschedule_host: 'Verschiebung (an dich)', test: 'Test',
  sync_error: 'Kalender-Warnung (an dich)', write_error: 'Kalender-Eintrag gestört (an dich)', backup_error: 'Sicherung fehlgeschlagen (an dich)',
};

export default async function SettingsPage() {
  const user = await requireUser();
  const s = (await one<Settings>(
    `SELECT public_name, name, reminder_customer_h, reminder_host_h, notify_host, cancel_cutoff_h, allow_customer_cancel, allow_customer_reschedule
     FROM users WHERE id = $1`, [user.id]))!;
  // Nur E-Mails zu eigenen Buchungen bzw. an die eigene Adresse
  const mails = await query<{ id: number; kind: string; to_addr: string; subject: string; status: string; attempts: number; last_error: string | null; created_at: Date }>(
    `SELECT m.id, m.kind, m.to_addr, m.subject, m.status, m.attempts, m.last_error, m.created_at
     FROM emails m LEFT JOIN bookings b ON b.id = m.booking_id
     WHERE EXISTS (SELECT 1 FROM booking_hosts x WHERE x.booking_id = b.id AND x.user_id = $1) OR (m.booking_id IS NULL AND m.to_addr = $2)
     ORDER BY m.id DESC LIMIT 30`, [user.id, user.email]);
  const isAdmin = user.role === 'admin';
  const privacy = isAdmin ? await privacyText() : null;
  const backups = isAdmin ? await listBackups() : [];
  const backupError = isAdmin ? await getSetting('backup_error') : null;
  const kb = (n: number) => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
  const at = (d: Date) => { const z = utcToZoned(new Date(d), user.timezone); return `${formatDay(z.day)} ${hm(z.minutes)}`; };

  return (
    <>
      <h1>Einstellungen</h1>
      <p className="sub">E-Mails, Erinnerungen und was Kunden selbst ändern dürfen.</p>
      <div className="grid2">
        <div className="card"><SettingsForm s={s} /></div>
        <div className="stack">
          <div className="card">
            <h2>E-Mail-Versand</h2>
            {smtpConfigured()
              ? <p className="small"><span className="pill">aktiv</span> E-Mails gehen über den eingerichteten SMTP-Server raus.</p>
              : <p className="small"><span className="pill warn">nicht eingerichtet</span> Ohne SMTP-Zugang werden E-Mails nur ins Server-Log geschrieben. Trag <code>SMTP_HOST</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code> und <code>MAIL_FROM</code> in die <code>.env</code> ein.</p>}
            <TestMailForm />
          </div>
          <div className="card">
            <h2>Push aufs Handy</h2>
            <p className="small muted">Bei neuen Buchungen, Absagen, Verschiebungen, vor Terminen und bei Kalender-Störungen. Auf jedem Gerät einzeln aktivieren.</p>
            <PushButton vapidKey={vapidPublicKey()} mode="host" />
          </div>
          <div className="card">
            <h2>Mein Passwort</h2>
            <ChangePasswordForm />
          </div>
          <div className="card">
            <h2>Datenschutz</h2>
            <p className="small" style={{ margin: 0 }}>Buchungen werden <b>{retentionDays()} Tage</b> nach dem Termin automatisch gelöscht, samt der E-Mails dazu. Einstellbar über <code>RETENTION_DAYS</code>.</p>
          </div>
        </div>
      </div>

      {isAdmin && privacy && <>
        <h2 style={{ marginTop: 32 }}>Für die ganze App <span className="muted small" style={{ fontFamily: 'var(--sans)', fontWeight: 400 }}>(nur Admins)</span></h2>
        <div className="grid2">
          <div className="card">
            <h2>Datenschutzhinweise für Kunden</h2>
            {process.env.PRIVACY_URL
              ? <p className="small">Beim Buchen wird auf <code>{privacyUrl()}</code> verlinkt (aus der <code>.env</code>). Der Text hier ist dann nur unter <code>/datenschutz</code> erreichbar.</p>
              : null}
            <PrivacyForm text={privacy.text} custom={privacy.custom} placeholderLeft={privacy.text.includes(ADDRESS_PLACEHOLDER)} />
          </div>
          <div className="card">
            <h2>Datensicherung</h2>
            {!backupEnabled() ? <p className="small"><span className="pill warn">aus</span> In der <code>.env</code> steht <code>BACKUP=off</code>.</p> : <>
              <p className="small" style={{ marginTop: 0 }}>Einmal täglich automatisch, die letzten {backupKeep()} bleiben erhalten. Sie liegen auf demselben Server – lade ab und zu eine herunter und bewahre sie woanders auf.</p>
              {backupError && <div className="alert err">Letzte Sicherung fehlgeschlagen: {backupError}</div>}
              {backups.length === 0
                ? <p className="small muted">Noch keine Sicherung vorhanden.</p>
                : <ul className="plain-list" style={{ marginBottom: 16 }}>
                    {backups.slice(0, 5).map(b => <li key={b.name}>
                      <span className="small">{at(b.created)} <span className="muted">· {kb(b.size)}</span></span>
                      <a className="btn ghost sm" href={`/admin/sicherung/${b.name}`} download>Herunterladen</a>
                    </li>)}
                  </ul>}
              <BackupNowButton />
              <p className="small muted" style={{ marginBottom: 0 }}>Die Datei enthält alle Kundendaten – nur sicher aufbewahren.</p>
            </>}
          </div>
        </div>
      </>}

      <details className="log" style={{ marginTop: 24 }}>
      <summary><h2 style={{ display: 'inline', margin: 0 }}>Letzte E-Mails</h2> <span className="muted small">({mails.length}) – anzeigen</span></summary>
      <div className="card table-wrap" style={{ marginTop: 16 }}>
        {mails.length === 0 ? <p className="muted" style={{ margin: 0 }}>Noch keine E-Mails.</p> : (
          <table>
            <thead><tr><th>Wann</th><th>Art</th><th>An</th><th>Betreff</th><th>Status</th></tr></thead>
            <tbody>{mails.map(m => {
              const [label, cls] = STATUS[m.status] ?? [m.status, 'grey'];
              return (
                <tr key={m.id}>
                  <td className="small">{at(m.created_at)}</td>
                  <td className="small">{KIND[m.kind] ?? m.kind}</td>
                  <td className="small">{m.to_addr}</td>
                  <td className="small">{m.subject}</td>
                  <td><span className={`pill ${cls}`}>{label}</span>
                    {m.last_error && m.status !== 'sent' && <div className="small muted" title={m.last_error}>Versuch {m.attempts}: {m.last_error.slice(0, 60)}</div>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>
      </details>
    </>
  );
}
