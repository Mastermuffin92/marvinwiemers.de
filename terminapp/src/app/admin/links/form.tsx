'use client';
import { useActionState } from 'react';
import { createLinkAction } from '../actions';
import { FormStatus } from '../form-status';
import ActionForm from '../../action-form';
import { typeMeta } from '@/lib/labels';

export default function NewLinkForm({ types }: { types: { id: number; title: string; access: string; duration: number; host_mode: string }[] }) {
  const [state, action, pending] = useActionState(createLinkAction, null);
  return (
    <ActionForm action={action}>
      <FormStatus state={state} />
      <div className="field"><label className="f" htmlFor="label">Für wen? (siehst nur du)</label>
        <input id="label" name="label" type="text" required maxLength={80} placeholder="z. B. Tom" /></div>
      <div className="field"><label className="f" htmlFor="event_type_id">Terminart</label>
        <select id="event_type_id" name="event_type_id">
          {types.map(t => <option key={t.id} value={t.id}>{t.title} ({typeMeta(t)})</option>)}
        </select></div>
      <div className="row">
        <div className="field"><label className="f" htmlFor="max_uses">Buchungen</label>
          <input id="max_uses" name="max_uses" type="number" defaultValue={1} min={1} max={100} required /></div>
        <div className="field"><label className="f" htmlFor="days">Gültig (Tage)</label>
          <input id="days" name="days" type="number" defaultValue={14} min={1} max={365} required /></div>
      </div>
      <button className="btn block" disabled={pending}>{pending ? 'Erzeuge …' : 'Link erzeugen'}</button>
    </ActionForm>
  );
}
