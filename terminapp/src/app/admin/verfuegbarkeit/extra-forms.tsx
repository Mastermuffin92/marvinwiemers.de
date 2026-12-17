'use client';
import { useActionState, useState } from 'react';
import ActionForm from '../../action-form';
import { FormStatus } from '../form-status';
import { addBlockAction, saveOverrideAction } from './actions';

export function OverrideForm({ today }: { today: string }) {
  const [state, action, pending] = useActionState(saveOverrideAction, null);
  const [closed, setClosed] = useState(true);
  return (
    <ActionForm action={action}>
      <FormStatus state={state} />
      <div className="row">
        <div className="field"><label className="f" htmlFor="ov-day">Tag</label><input id="ov-day" name="day" type="date" min={today} required /></div>
        <div className="field"><label className="f" htmlFor="ov-ranges">Zeiten an diesem Tag</label>
          <input id="ov-ranges" name="ranges" type="text" placeholder="z. B. 10:00-14:00" disabled={closed} /></div>
      </div>
      <label className="check field"><input type="checkbox" name="closed" checked={closed} onChange={e => setClosed(e.target.checked)} /><span>Ganzer Tag nicht buchbar (frei, Feiertag …)</span></label>
      <button className="btn ghost" disabled={pending}>{pending ? 'Speichere …' : 'Ausnahme speichern'}</button>
    </ActionForm>
  );
}

export function BlockForm({ today }: { today: string }) {
  const [state, action, pending] = useActionState(addBlockAction, null);
  const [allDay, setAllDay] = useState(true);
  return (
    <ActionForm action={action}>
      <FormStatus state={state} />
      <div className="field"><label className="f" htmlFor="bl-title">Bezeichnung (nur für dich)</label>
        <input id="bl-title" name="title" type="text" maxLength={100} placeholder="z. B. Urlaub" /></div>
      <div className="row">
        <div className="field"><label className="f" htmlFor="bl-from">Von</label><input id="bl-from" name="from_day" type="date" min={today} required /></div>
        {!allDay && <div className="field"><label className="f" htmlFor="bl-ft">Uhrzeit</label><input id="bl-ft" name="from_time" type="time" required /></div>}
        <div className="field"><label className="f" htmlFor="bl-to">Bis</label><input id="bl-to" name="to_day" type="date" min={today} /></div>
        {!allDay && <div className="field"><label className="f" htmlFor="bl-tt">Uhrzeit</label><input id="bl-tt" name="to_time" type="time" required /></div>}
      </div>
      <label className="check field"><input type="checkbox" name="all_day" checked={allDay} onChange={e => setAllDay(e.target.checked)} /><span>Ganztägig (bis einschließlich „Bis“-Tag)</span></label>
      <button className="btn ghost" disabled={pending}>{pending ? 'Speichere …' : 'Blocker anlegen'}</button>
    </ActionForm>
  );
}
