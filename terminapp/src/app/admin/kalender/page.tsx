import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth';
import { listSources, SYNC_MINUTES, upcomingBusy } from '@/lib/calendars';
import { secretConfigured } from '@/lib/secret';
import { formatDay, hm, utcToZoned } from '@/lib/time';
import ConfirmButton from '../confirm-button';
import { deleteSourceAction, syncNowAction, toggleSourceAction } from './actions';
import { CaldavForm, IcsForm } from './forms';

export const metadata: Metadata = { title: 'Kalender' };

function ago(d: Date | null) {
  if (!d) return 'noch nie';
  const min = Math.round((Date.now() - new Date(d).getTime()) / 60_000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  if (min < 48 * 60) return `vor ${Math.round(min / 60)} Std.`;
  return `vor ${Math.round(min / 1440)} Tagen`;
}

function Toggle({ id, field, on, label }: { id: number; field: string; on: boolean; label: string }) {
  return (
    <form action={toggleSourceAction} className="toggle">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="field" value={field} />
      <button className={on ? 'switch on' : 'switch'} role="switch" aria-checked={on} aria-label={label}><span /></button>
      <span className="small">{label}</span>
    </form>
  );
}

export default async function CalendarsPage() {
  const user = await requireUser();
  const sources = await listSources(user.id);
  const busy = await upcomingBusy(user.id, 7);
  const at = (d: Date) => { const z = utcToZoned(new Date(d), user.timezone); return { day: formatDay(z.day), time: hm(z.minutes) }; };

  return (
    <>
      <h1>Kalender</h1>
      <p className="sub">Termine aus deinen anderen Kalendern blockieren Buchungszeiten. Abgleich alle {SYNC_MINUTES} Minuten, nur lesend – in deine Kalender wird nichts eingetragen.</p>
      {!secretConfigured() && <div className="alert err">APP_SECRET fehlt in der <code>.env</code>. Führe einmal <code>npm run setup</code> aus und starte die App neu, sonst können keine Kalender gespeichert werden.</div>}

      <div className="card table-wrap" style={{ marginBottom: 18 }}>
        {sources.length === 0 ? <p className="muted" style={{ margin: 0 }}>Noch kein Kalender verbunden. Unten kannst du Google, Outlook, iCloud oder jeden anderen Kalender hinzufügen.</p> : (
          <table>
            <thead><tr><th>Kalender</th><th>Abgleich</th><th>Belegt (30 Tage)</th><th>Einstellungen</th><th></th></tr></thead>
            <tbody>{sources.map(s => {
              const stale = s.last_error && (!s.last_ok_at || Date.now() - new Date(s.last_ok_at).getTime() > 3_600_000);
              return (
                <tr key={s.id}>
                  <td><b>{s.name}</b><br /><span className="small muted">{s.kind === 'ics' ? 'Abo-Link' : 'CalDAV'} · {s.host_hint}</span></td>
                  <td>
                    {s.last_error
                      ? <><span className={`pill ${stale ? 'warn' : 'grey'}`}>{stale ? 'Fehler' : 'letzter Versuch fehlgeschlagen'}</span><div className="small muted" style={{ maxWidth: 260 }}>{s.last_error}</div></>
                      : <span className="pill">ok</span>}
                    <div className="small muted">zuletzt erfolgreich: {ago(s.last_ok_at)}</div>
                  </td>
                  <td>{s.check_conflicts ? s.upcoming : <span className="muted">–</span>}</td>
                  <td>
                    <Toggle id={s.id} field="check_conflicts" on={s.check_conflicts} label="Konflikte prüfen" />
                    <Toggle id={s.id} field="ignore_all_day" on={s.ignore_all_day} label="Ganztägige ignorieren" />
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <form action={syncNowAction} style={{ display: 'inline' }}><input type="hidden" name="id" value={s.id} />
                      <button className="btn ghost sm">Jetzt abgleichen</button></form>{' '}
                    <form action={deleteSourceAction} style={{ display: 'inline' }}><input type="hidden" name="id" value={s.id} />
                      <ConfirmButton className="btn danger sm" message={`„${s.name}“ entfernen? Termine daraus blockieren dann nichts mehr.`}>Entfernen</ConfirmButton></form>
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>

      {sources.length > 0 && (
        <div className="card" style={{ marginBottom: 18 }}>
          <h2>In den nächsten 7 Tagen blockiert</h2>
          {busy.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Keine Termine aus deinen Kalendern.</p> : (
            <ul className="busy-list">
              {busy.map((b, i) => {
                const s = at(b.start), e = at(b.end);
                return <li key={i}><b>{s.day}</b> {s.time} – {e.day !== s.day ? `${e.day} ` : ''}{e.time} <span className="small muted">· {b.source}</span></li>;
              })}
            </ul>
          )}
          <p className="small muted" style={{ margin: '10px 0 0' }}>Titel werden nicht gespeichert – hier steht nur, wann du belegt bist.</p>
        </div>
      )}

      <div className="grid2 even">
        <div className="card"><h2>Abo-Link hinzufügen</h2><p className="small muted">Google, Outlook und alle Kalender mit .ics-Link</p><IcsForm /></div>
        <div className="card"><h2>iCloud / CalDAV</h2><p className="small muted">Apple iCloud, Nextcloud, Posteo, mailbox.org …</p><CaldavForm /></div>
      </div>
    </>
  );
}
