import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth';
import { listSources, SYNC_MINUTES, upcomingBusy } from '@/lib/calendars';
import { feedUrl } from '@/lib/calwrite';
import { one } from '@/lib/db';
import { secretConfigured } from '@/lib/secret';
import { formatDay, hm, utcToZoned } from '@/lib/time';
import ConfirmButton from '../confirm-button';
import { deleteSourceAction, detailsAction, feedAction, syncNowAction, toggleSourceAction } from './actions';
import CopyButton from '../links/copy-button';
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
  const me = (await one<{ feed_token: string | null; cal_details: boolean }>('SELECT feed_token, cal_details FROM users WHERE id = $1', [user.id]))!;
  const feed = me.feed_token ? feedUrl(me.feed_token) : null;
  const writer = sources.find(s => s.write_bookings);
  const hasCaldav = sources.some(s => s.kind === 'caldav');
  const at = (d: Date) => { const z = utcToZoned(new Date(d), user.timezone); return { day: formatDay(z.day), time: hm(z.minutes) }; };

  return (
    <>
      <h1>Kalender</h1>
      <p className="sub">Termine aus deinen anderen Kalendern blockieren Buchungszeiten. Abgleich alle {SYNC_MINUTES} Minuten. Eingetragen wird nur, wenn du es unten einschaltest.</p>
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
                  <td data-label="Belegt in 30 Tagen:">{s.check_conflicts ? s.upcoming : <span className="muted">–</span>}</td>
                  <td>
                    <Toggle id={s.id} field="check_conflicts" on={s.check_conflicts} label="Konflikte prüfen" />
                    <Toggle id={s.id} field="ignore_all_day" on={s.ignore_all_day} label="Ganztägige ignorieren" />
                    {s.kind === 'caldav' && <Toggle id={s.id} field="write_bookings" on={s.write_bookings} label="Buchungen eintragen" />}
                    {s.kind === 'caldav' && (s.write_bookings || s.written > 0) && (s.write_error
                      ? <div className="small" style={{ color: 'var(--danger)', maxWidth: 260 }}>Eintragen klappt nicht ({ago(s.write_failing_since).replace('vor ', 'seit ').replace('gerade eben', 'gerade')}): {s.write_error}<br /><span className="muted">Neuer Versuch alle 5 Min. Nach 1 Std. bekommst du eine E-Mail.</span></div>
                      : <div className="small muted">{s.write_bookings ? `${s.written} Buchung(en) eingetragen` : `entferne ${s.written} Eintrag/Einträge …`}</div>)}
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

      <div className="card" style={{ marginBottom: 18 }}>
        <h2>Deine Buchungen in deinem Kalender</h2>
        <div className="grid2 even" style={{ gap: 18 }}>
          <div>
            <h3 style={{ margin: '0 0 4px' }}>Direkt eintragen <span className="small muted">(iCloud, Nextcloud …)</span></h3>
            <p className="small" style={{ marginTop: 0 }}>
              {writer ? <>Neue Buchungen erscheinen in <b>„{writer.name}“</b> innerhalb einer Minute, Absagen verschwinden wieder.</>
                : hasCaldav ? <>Schalte oben bei einem iCloud/CalDAV-Kalender <b>„Buchungen eintragen“</b> ein.</>
                : <>Verbinde unten einen iCloud/CalDAV-Kalender und schalte dort „Buchungen eintragen“ ein.</>}
            </p>
            <p className="small muted" style={{ margin: 0 }}>Google lässt sich so (noch) nicht beschreiben – dafür die Abo-Adresse nehmen.</p>
          </div>
          <div>
            <h3 style={{ margin: '0 0 4px' }}>Abo-Adresse <span className="small muted">(jeder Kalender)</span></h3>
            {feed ? <>
              <p className="small" style={{ marginTop: 0, wordBreak: 'break-all' }}><code>{feed}</code> <CopyButton text={feed} /></p>
              <p className="small muted">iPhone/Mac: <a href={feed.replace(/^https?:/, 'webcal:')}>hier tippen</a> oder Einstellungen → Kalender → Accounts → Kalenderabo hinzufügen. Google: Weitere Kalender → „Per URL“. Google aktualisiert Abos nur alle paar Stunden.</p>
              <form action={feedAction}><input type="hidden" name="renew" value="1" />
                <ConfirmButton className="btn ghost sm" message="Neue Adresse erzeugen? Die alte funktioniert dann nicht mehr und muss im Kalender ersetzt werden.">Neue Adresse (alte ungültig)</ConfirmButton></form>
            </> : <>
              <p className="small" style={{ marginTop: 0 }}>Eine geheime Adresse, die du in jedem Kalender abonnieren kannst. Nur lesend, nicht sofort aktuell.</p>
              <form action={feedAction}><button className="btn ghost sm">Abo-Adresse erzeugen</button></form>
            </>}
          </div>
        </div>
        <form action={detailsAction} className="toggle" style={{ marginTop: 14 }}>
          <button className={me.cal_details ? 'switch on' : 'switch'} role="switch" aria-checked={me.cal_details} aria-label="Kundennamen im Kalender zeigen"><span /></button>
          <span className="small">Kundenname, E-Mail und Nachricht im Kalender zeigen</span>
        </form>
        <p className="small muted" style={{ margin: '6px 0 0' }}>Aus: nur Terminart und Uhrzeit. Liegt dein Kalender bei Apple oder Google, landen sonst Kundendaten dort.</p>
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
