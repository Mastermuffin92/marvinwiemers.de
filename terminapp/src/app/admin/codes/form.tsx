'use client';
import { useActionState } from 'react';
import ActionForm from '../../action-form';
import CopyButton from '../links/copy-button';
import { createCodeAction } from './actions';

export default function CodeCreateForm({ types, baseUrl }: { types: { id: number; title: string }[]; baseUrl: string }) {
  const [state, action, pending] = useActionState(createCodeAction, null);
  return (
    <ActionForm action={action}>
      {state?.error && <div className="alert err" role="alert">{state.error}</div>}
      {state?.code && (
        <div className="alert ok" role="status">
          Code für {state.name}: <b style={{ fontSize: 18, letterSpacing: 1 }}>{state.code}</b> <CopyButton text={`${state.code}`} /><br />
          <span className="small">Einmalig angezeigt – jetzt kopieren. Kunde gibt ihn ein auf <code>{baseUrl}</code></span>
        </div>
      )}
      <div className="row">
        <div className="field"><label className="f" htmlFor="c-name">Für wen</label><input id="c-name" name="name" type="text" required maxLength={80} placeholder="z. B. Anna Schmidt" /></div>
        <div className="field"><label className="f" htmlFor="c-mail">E-Mail (optional, wird beim Buchen vorausgefüllt)</label><input id="c-mail" name="email" type="email" maxLength={200} /></div>
      </div>
      <p className="small" style={{ margin: '4px 0 6px' }}>Darf buchen:</p>
      {types.map(t => <label key={t.id} className="check field"><input type="checkbox" name="type" value={t.id} /><span>{t.title}</span></label>)}
      <button className="btn" disabled={pending}>{pending ? 'Erzeuge …' : 'Code erzeugen'}</button>
    </ActionForm>
  );
}
