'use client';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import type { DaySlots } from '@/lib/slots';
import ActionForm from '../action-form';
import SlotPicker, { dayParts, endLabel } from '../b/slot-picker';
import { customerRescheduleAction } from './actions';

export default function RescheduleWidget({ days, refId, duration, currentDay }: { days: DaySlots[]; refId: string; duration: number; currentDay: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(customerRescheduleAction, null);
  const [start, setStart] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  useEffect(() => { if (state?.error) router.refresh(); }, [state, router]);

  if (!days.some(d => d.slots.length)) return <div className="note">Gerade sind keine anderen Termine frei. Dein bisheriger Termin bleibt bestehen.</div>;
  const chosen = days.find(d => d.day === day)?.slots.find(s => s.start === start);
  const p = day ? dayParts(day) : null;

  return (
    <>
      {state?.error && <div className="alert err" role="alert">{state.error}</div>}
      <SlotPicker days={days} initialDay={currentDay} start={start} onPick={(s, d) => { setStart(s); setDay(d); }} />
      {chosen && p && (
        <ActionForm action={action}>
          <div className="summary">Neu: <b>{p.wd}, {p.d}.{p.m}.</b> · {chosen.label} – {endLabel(chosen.label, duration)} Uhr</div>
          <input type="hidden" name="ref" value={refId} />
          <input type="hidden" name="start" value={chosen.start} />
          <button className="btn block" disabled={pending}>{pending ? 'Verschiebe …' : 'Auf diese Zeit verschieben'}</button>
        </ActionForm>
      )}
    </>
  );
}
