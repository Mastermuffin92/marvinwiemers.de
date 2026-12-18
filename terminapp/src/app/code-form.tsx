'use client';
import { useActionState } from 'react';
import ActionForm from './action-form';
import { enterCodeAction } from './k/actions';

export default function CodeForm() {
  const [state, action, pending] = useActionState(enterCodeAction, null);
  return (
    <ActionForm action={action}>
      {state?.error && <div className="alert err" role="alert">{state.error}</div>}
      <div className="field"><label className="f" htmlFor="code">Dein Code</label>
        <input id="code" name="code" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} required
          placeholder="xxxx-xxxx" className="code-input" /></div>
      <button className="btn primary block" disabled={pending}>{pending ? 'Prüfe …' : 'Weiter'}</button>
    </ActionForm>
  );
}
