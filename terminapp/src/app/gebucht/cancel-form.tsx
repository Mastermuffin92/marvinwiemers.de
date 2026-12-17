'use client';
import { useActionState } from 'react';
import ActionForm from '../action-form';
import { customerCancelAction } from './actions';

export default function CancelForm({ refId, label }: { refId: string; label: string }) {
  const [state, action, pending] = useActionState(customerCancelAction, null);
  return (
    <ActionForm action={data => { if (confirm(`${label} wirklich absagen?`)) action(data); }}>
      {state?.error && <div className="alert err" role="alert">{state.error}</div>}
      <input type="hidden" name="ref" value={refId} />
      <button className="btn danger block" disabled={pending}>{pending ? 'Sage ab …' : 'Termin absagen'}</button>
    </ActionForm>
  );
}
