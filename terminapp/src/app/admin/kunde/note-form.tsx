'use client';
import { useActionState } from 'react';
import ActionForm from '../../action-form';
import { FormStatus } from '../form-status';
import { saveNoteAction } from './actions';

export default function NoteForm({ email, note }: { email: string; note: string }) {
  const [state, action, pending] = useActionState(saveNoteAction, null);
  return (
    <ActionForm action={action}>
      <input type="hidden" name="email" value={email} />
      <div className="field"><label className="f" htmlFor="note">Notiz</label>
        <textarea id="note" name="note" rows={6} maxLength={5000} defaultValue={note}
          placeholder="z. B. kommt mit Begleitung, bevorzugt Vormittage" aria-describedby="note-hint" />
        <p className="hint" id="note-hint">Nur für dich und dein Team, der Kunde sieht sie nie. Leer speichern löscht sie.</p></div>
      <FormStatus state={state} />
      <button className="btn" disabled={pending}>{pending ? 'Speichere …' : 'Speichern'}</button>
    </ActionForm>
  );
}
