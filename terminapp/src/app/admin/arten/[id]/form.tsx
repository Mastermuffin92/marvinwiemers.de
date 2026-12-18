'use client';
import { useActionState, useState } from 'react';
import type { EventType } from '@/lib/booking';
import { saveEventTypeAction } from '../../actions';
import { FormStatus } from '../../form-status';
import ActionForm from '../../../action-form';
import QuestionsEditor from './questions-editor';

const DEFAULTS = {
  title: '', duration: 60, step: 30, buffer_before: 0, buffer_after: 15, min_notice_h: 12, max_days: 14,
  location: 'Persönlich', description: '', color: '#1f5f55', access: 'link', host_mode: 'single',
  questions: [], daily_limit: null as number | null,
};

function Num({ name, label, unit, hint, value, step = 5, min = 0, max }: {
  name: string; label: string; unit: string; hint?: string; value: number; step?: number; min?: number; max: number;
}) {
  return (
    <div className="field">
      <label className="f" htmlFor={name}>{label}</label>
      <div className="unit-input">
        <input id={name} name={name} type="number" defaultValue={value} step={step} min={min} max={max} required aria-describedby={hint ? `${name}-hint` : undefined} />
        <span aria-hidden>{unit}</span>
      </div>
      {hint && <p className="hint" id={`${name}-hint`}>{hint}</p>}
    </div>
  );
}

export default function EventTypeForm({ type, team, hostIds, me }: {
  type: EventType | null; team: { id: number; name: string }[]; hostIds: number[]; me: number;
}) {
  const [state, action, pending] = useActionState(saveEventTypeAction, null);
  const v = type ?? DEFAULTS;
  const [mode, setMode] = useState<string>(v.host_mode);
  return (
    <ActionForm action={action}>
      <FormStatus state={state} />
      {type && <input type="hidden" name="id" value={type.id} />}
      <fieldset className="group">
        <legend>Was wird gebucht</legend>
        <div className="field"><label className="f" htmlFor="title">Titel</label>
          <input id="title" name="title" type="text" defaultValue={v.title} required maxLength={100} placeholder="z. B. Verifikationstermin" /></div>
        <div className="row">
          <div className="field"><label className="f" htmlFor="location">Ort</label>
            <input id="location" name="location" type="text" defaultValue={v.location} maxLength={200} placeholder="z. B. Musterstraße 1, Berlin" /></div>
          <div className="field" style={{ flex: '0 0 72px', minWidth: 72 }}><label className="f" htmlFor="color">Farbe</label>
            <input id="color" name="color" type="color" defaultValue={v.color} className="color-input" /></div>
        </div>
        <div className="field"><label className="f" htmlFor="description">Hinweis für Kunden (optional)</label>
          <textarea id="description" name="description" rows={3} defaultValue={v.description} maxLength={2000} placeholder="Steht auf der Buchungsseite, z. B. was mitzubringen ist." /></div>
      </fieldset>

      <fieldset className="group">
        <legend>Zeiten</legend>
        <div className="row">
          <Num name="duration" label="Dauer" unit="Min." value={v.duration} step={5} min={5} max={720} />
          <Num name="step" label="Startzeiten alle" unit="Min." value={v.step} step={5} min={5} max={240} />
        </div>
        <div className="row">
          <Num name="buffer_before" label="Puffer davor" unit="Min." value={v.buffer_before} max={480} />
          <Num name="buffer_after" label="Puffer danach" unit="Min." value={v.buffer_after} max={480} />
        </div>
        <div className="row">
          <Num name="min_notice_h" label="Frühestens buchbar in" unit="Std." value={v.min_notice_h} step={1} max={720}
            hint="12 = nicht für die nächsten 12 Stunden" />
          <Num name="max_days" label="Spätestens buchbar in" unit="Tagen" value={v.max_days} step={1} min={1} max={365}
            hint="so weit im Voraus sind Tage sichtbar" />
        </div>
        <div className="field"><label className="f" htmlFor="daily_limit">Höchstens pro Tag</label>
          <div className="unit-input">
            <input id="daily_limit" name="daily_limit" type="number" min={1} max={100} step={1} defaultValue={v.daily_limit ?? ''}
              placeholder="unbegrenzt" aria-describedby="daily_limit-hint" />
            <span aria-hidden>Termine</span>
          </div>
          <p className="hint" id="daily_limit-hint">Ist die Zahl erreicht, verschwindet der Tag für Kunden. Leer = unbegrenzt.</p></div>
      </fieldset>

      <fieldset className="group">
        <legend>Zusatzfragen beim Buchen</legend>
        <QuestionsEditor initial={type?.questions ?? []} />
      </fieldset>

      <fieldset className="group">
        <legend>Wer bucht, wer führt durch</legend>
      <div className="field"><label className="f" htmlFor="access">Wer darf buchen?</label>
        <select id="access" name="access" defaultValue={v.access}>
          <option value="link">Nur mit privatem Link</option>
          <option value="public">Jeder mit der öffentlichen Adresse</option>
        </select></div>
      {team.length > 1 && <>
        <div className="field"><label className="f" htmlFor="host_mode">Wer führt den Termin durch?</label>
          <select id="host_mode" name="host_mode" value={mode} onChange={e => setMode(e.target.value)}>
            <option value="single">Nur der Verantwortliche</option>
            <option value="round_robin">Reihum: wer frei ist (gleichmäßig verteilt)</option>
            <option value="collective">Gemeinsam: alle Ausgewählten müssen frei sein</option>
          </select></div>
        {mode !== 'single' && <div className="field">
          {team.map(u => <label key={u.id} className="check" style={{ marginBottom: 6 }}>
            <input type="checkbox" name="hosts" value={u.id} defaultChecked={type ? hostIds.includes(u.id) : u.id === me} /><span>{u.name}</span></label>)}
        </div>}
      </>}
      {team.length <= 1 && <input type="hidden" name="host_mode" value="single" />}
      </fieldset>
      <button className="btn" disabled={pending}>{pending ? 'Speichere …' : type ? 'Speichern' : 'Terminart anlegen'}</button>
    </ActionForm>
  );
}
