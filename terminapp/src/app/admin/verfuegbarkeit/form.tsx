'use client';
import { useActionState } from 'react';
import { saveScheduleAction } from '../actions';
import { FormStatus } from '../form-status';
import ActionForm from '../../action-form';

const ORDER = [1, 2, 3, 4, 5, 6, 0];
const NAMES = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const ZONES = ['Europe/Berlin', 'Europe/Vienna', 'Europe/Zurich', 'Europe/London', 'Europe/Lisbon', 'Atlantic/Canary', 'America/New_York'];

export default function ScheduleForm({ byDay, timezone }: { byDay: Record<number, string>; timezone: string }) {
  const [state, action, pending] = useActionState(saveScheduleAction, null);
  const zones = ZONES.includes(timezone) ? ZONES : [timezone, ...ZONES];
  return (
    <ActionForm action={action}>
      <FormStatus state={state} />
      {ORDER.map(wd => (
        <div key={wd} className="row" style={{ alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
          <label htmlFor={'wd' + wd} style={{ flex: '0 0 110px' }}>{NAMES[wd]}</label>
          <input id={'wd' + wd} name={'wd' + wd} type="text" defaultValue={byDay[wd]} placeholder="nicht buchbar" />
        </div>
      ))}
      <div className="field" style={{ marginTop: 14 }}>
        <label className="f" htmlFor="timezone">Zeitzone</label>
        <select id="timezone" name="timezone" defaultValue={timezone}>{zones.map(z => <option key={z}>{z}</option>)}</select>
      </div>
      <button className="btn" disabled={pending}>{pending ? 'Speichere …' : 'Speichern'}</button>
    </ActionForm>
  );
}
