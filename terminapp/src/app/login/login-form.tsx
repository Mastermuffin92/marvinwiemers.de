'use client';
import { useActionState } from 'react';
import { loginAction } from './actions';
import ActionForm from '../action-form';

export default function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, null);
  return (
    <ActionForm action={action}>
      {state?.error && <div className="alert err" role="alert">{state.error}</div>}
      <div className="field"><label className="f" htmlFor="email">E-Mail</label>
        <input id="email" name="email" type="email" autoComplete="username" required /></div>
      <div className="field"><label className="f" htmlFor="password">Passwort</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required /></div>
      <button className="btn block" disabled={pending}>{pending ? 'Prüfe …' : 'Anmelden'}</button>
    </ActionForm>
  );
}
