'use client';
import { useActionState, useState } from 'react';
import ActionForm from '../../action-form';
import { FormStatus } from '../form-status';
import { addCaldavAction, addIcsAction, discoverCaldavAction } from './actions';

export function IcsForm() {
  const [state, action, pending] = useActionState(addIcsAction, null);
  return (
    <ActionForm action={action}>
      <FormStatus state={state} />
      <div className="field"><label className="f" htmlFor="ics-name">Name (nur für dich)</label>
        <input id="ics-name" name="name" type="text" maxLength={80} placeholder="z. B. Privat (Google)" /></div>
      <div className="field"><label className="f" htmlFor="ics-url">Abo-Link (.ics oder webcal://)</label>
        <input id="ics-url" name="url" type="url" required placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" /></div>
      <details className="help field">
        <summary>Wo finde ich den Link?</summary>
        <p><b>Google:</b> Google Kalender im Browser → Zahnrad → Einstellungen → links deinen Kalender wählen → „Kalender integrieren“ → <b>„Geheime Adresse im iCal-Format“</b> kopieren.</p>
        <p><b>Outlook / Microsoft 365:</b> Outlook im Browser → Einstellungen → Kalender → Freigegebene Kalender → „Kalender veröffentlichen“ → Kalender und <b>„Kann sehen, wann ich beschäftigt bin“</b> wählen → Veröffentlichen → ICS-Link kopieren. Outlook aktualisiert veröffentlichte Kalender teils mit Verzögerung.</p>
        <p><b>iCloud:</b> besser rechts über „iCloud / CalDAV“ verbinden – dann muss der Kalender nicht öffentlich sein.</p>
        <p className="muted">Der Link ist wie ein Passwort: Wer ihn hat, kann den Kalender lesen. Er wird hier verschlüsselt gespeichert. Übernommen werden nur Beginn und Ende von Terminen, keine Titel.</p>
      </details>
      <button className="btn" disabled={pending}>{pending ? 'Prüfe Link …' : 'Kalender verbinden'}</button>
    </ActionForm>
  );
}

export function CaldavForm() {
  const [found, discover, discovering] = useActionState(discoverCaldavAction, null);
  const [saved, save, saving] = useActionState(addCaldavAction, null);
  const [acc, setAcc] = useState({ serverUrl: 'https://caldav.icloud.com', username: '', password: '' });
  const bind = (k: keyof typeof acc) => ({ value: acc[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setAcc(a => ({ ...a, [k]: e.target.value })) });
  const fields = (
    <>
      <input type="hidden" name="serverUrl" value={acc.serverUrl} />
      <input type="hidden" name="username" value={acc.username} />
      <input type="hidden" name="password" value={acc.password} />
    </>
  );
  return (
    <>
      <ActionForm action={discover}>
        {found?.error && <div className="alert err" role="alert">{found.error}</div>}
        <div className="field"><label className="f" htmlFor="dav-server">Server</label>
          <input id="dav-server" type="url" required {...bind('serverUrl')} /></div>
        <div className="field"><label className="f" htmlFor="dav-user">Benutzername (bei iCloud: Apple-ID-E-Mail)</label>
          <input id="dav-user" type="text" autoComplete="off" required {...bind('username')} /></div>
        <div className="field"><label className="f" htmlFor="dav-pass">App-spezifisches Passwort</label>
          <input id="dav-pass" type="password" autoComplete="new-password" required {...bind('password')} placeholder="xxxx-xxxx-xxxx-xxxx" /></div>
        {fields}
        <details className="help field">
          <summary>Wie bekomme ich ein app-spezifisches Passwort?</summary>
          <p>Auf <b>account.apple.com</b> anmelden → „Anmeldung und Sicherheit“ → „App-spezifische Passwörter“ → neues Passwort erstellen (z. B. „Termin-App“). Dein normales Apple-Passwort funktioniert hier nicht. Du kannst das App-Passwort dort jederzeit wieder widerrufen.</p>
        </details>
        <button className="btn ghost" disabled={discovering}>{discovering ? 'Verbinde …' : 'Kalender suchen'}</button>
      </ActionForm>

      {found?.calendars && (
        <ActionForm action={save} className="pick">
          <FormStatus state={saved} />
          <p className="small" style={{ marginTop: 14 }}>Welche Kalender sollen Zeiten blockieren?</p>
          {found.calendars.map(c => (
            <label key={c.url} className="check field"><input type="checkbox" name="cal" value={c.url} defaultChecked /><span>{c.name}</span></label>
          ))}
          {fields}
          <button className="btn" disabled={saving}>{saving ? 'Verbinde …' : 'Ausgewählte verbinden'}</button>
        </ActionForm>
      )}
    </>
  );
}
