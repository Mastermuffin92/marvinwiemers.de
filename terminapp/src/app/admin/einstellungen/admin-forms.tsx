'use client';
import { useActionState } from 'react';
import ActionForm from '../../action-form';
import { FormStatus } from '../form-status';
import { backupNowAction, savePrivacyAction } from './admin-actions';

export function PrivacyForm({ text, custom, placeholderLeft }: { text: string; custom: boolean; placeholderLeft: boolean }) {
  const [state, action, pending] = useActionState(savePrivacyAction, null);
  return (
    <ActionForm action={action}>
      {placeholderLeft && <div className="alert err">Im Text steht noch „[Anschrift ergänzen]“. Kunden sehen das so – bitte deine Anschrift eintragen und speichern.</div>}
      <p className="small muted" style={{ marginTop: 0 }}>
        {custom ? 'Dein eigener Text ist aktiv.' : 'Die Vorlage ist aktiv. Sie passt sich an deine Einstellungen an (Name, E-Mail, Löschfrist).'}
        {' '}Format: „## Überschrift“, Leerzeile = neuer Absatz. Die Vorlage ist keine Rechtsberatung.
      </p>
      <div className="field"><label className="f" htmlFor="privacy_text">Text</label>
        <textarea id="privacy_text" name="privacy_text" rows={14} defaultValue={text} key={text} /></div>
      <FormStatus state={state} />
      <div className="row" style={{ alignItems: 'center' }}>
        <button className="btn" style={{ flex: '0 0 auto' }} disabled={pending}>{pending ? 'Speichere …' : 'Speichern'}</button>
        {custom && <button className="btn ghost" style={{ flex: '0 0 auto' }} name="reset" value="1" disabled={pending}
          onClick={e => { if (!confirm('Eigenen Text verwerfen und wieder die Vorlage anzeigen?')) e.preventDefault(); }}>Vorlage wiederherstellen</button>}
        <a className="small" href="/datenschutz" target="_blank" style={{ flex: '0 0 auto' }}>Ansehen wie Kunden</a>
      </div>
    </ActionForm>
  );
}

export function BackupNowButton() {
  const [state, action, pending] = useActionState(backupNowAction, null);
  return (
    <ActionForm action={() => action()}>
      <FormStatus state={state} />
      <button className="btn ghost" disabled={pending}>{pending ? 'Sichere …' : 'Jetzt sichern'}</button>
    </ActionForm>
  );
}
