'use client';
import { useActionState } from 'react';
import ActionForm from '../../action-form';
import { FormStatus } from '../form-status';
import CopyButton from '../links/copy-button';
import { addMemberAction, changePasswordAction, resetPasswordAction, type State } from './actions';

function NewPassword({ state, loginUrl }: { state: State; loginUrl: string }) {
  if (!state?.password) return null;
  return (
    <div className="alert ok" role="status">
      Zugang für {state.who}: Passwort <b style={{ letterSpacing: 1 }}>{state.password}</b> <CopyButton text={state.password} /><br />
      <span className="small">Einmalig angezeigt. Anmeldung unter <code>{loginUrl}</code> – danach unter Einstellungen ein eigenes Passwort setzen.</span>
    </div>
  );
}

export function AddMemberForm({ loginUrl }: { loginUrl: string }) {
  const [state, action, pending] = useActionState(addMemberAction, null);
  return (
    <ActionForm action={action}>
      {state?.error && <div className="alert err" role="alert">{state.error}</div>}
      <NewPassword state={state} loginUrl={loginUrl} />
      {/* key: nach erfolgreichem Anlegen werden die Felder geleert, bei Fehlern bleiben sie stehen */}
      <div key={state?.password ?? 'form'}>
      <div className="field"><label className="f" htmlFor="m-name">Name</label><input id="m-name" name="name" type="text" required maxLength={80} /></div>
      <div className="field"><label className="f" htmlFor="m-mail">E-Mail (zum Anmelden)</label><input id="m-mail" name="email" type="email" required /></div>
      <div className="field"><label className="f" htmlFor="m-role">Rolle</label>
        <select id="m-role" name="role" defaultValue="member">
          <option value="member">Mitglied – eigene Zeiten, Kalender und Buchungen</option>
          <option value="admin">Admin – zusätzlich Team und alle Terminarten</option>
        </select></div>
      </div>
      <button className="btn" disabled={pending}>{pending ? 'Lege an …' : 'Person hinzufügen'}</button>
    </ActionForm>
  );
}

export function ResetPasswordButton({ id, name, loginUrl }: { id: number; name: string; loginUrl: string }) {
  const [state, action, pending] = useActionState(resetPasswordAction, null);
  return (
    <ActionForm action={data => { if (confirm(`Neues Passwort für ${name} erzeugen? Das alte gilt dann nicht mehr.`)) action(data); }}>
      <input type="hidden" name="id" value={id} />
      <button className="btn ghost sm" disabled={pending}>Neues Passwort</button>
      {state?.error && <div className="alert err">{state.error}</div>}
      <NewPassword state={state} loginUrl={loginUrl} />
    </ActionForm>
  );
}

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(changePasswordAction, null);
  return (
    <ActionForm action={action}>
      <FormStatus state={state} />
      <div className="field"><label className="f" htmlFor="pw-cur">Aktuelles Passwort</label><input id="pw-cur" name="current" type="password" autoComplete="current-password" required /></div>
      <div className="field"><label className="f" htmlFor="pw-new">Neues Passwort (mind. 10 Zeichen)</label><input id="pw-new" name="next" type="password" autoComplete="new-password" minLength={10} required /></div>
      <button className="btn ghost" disabled={pending}>{pending ? 'Speichere …' : 'Passwort ändern'}</button>
    </ActionForm>
  );
}
