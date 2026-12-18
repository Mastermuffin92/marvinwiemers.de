'use client';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import type { DaySlots } from '@/lib/slots';
import { bookAction } from './actions';
import ActionForm from '../action-form';
import SlotPicker, { dayParts, endLabel } from './slot-picker';

export default function BookingWidget({ days, token, slug, duration, privacyUrl, viaCode, prefill }: {
  days: DaySlots[]; token?: string; slug?: string; duration: number; privacyUrl?: string;
  viaCode?: boolean; prefill?: { name: string; email: string };
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(bookAction, null);
  const first = days.find(d => d.slots.length);
  const [day, setDay] = useState(first?.day ?? days[0]?.day);
  const [start, setStart] = useState<string | null>(null);
  // Eingaben bleiben erhalten, auch wenn der Kunde nach einem Fehler einen anderen Slot wählt
  const [fields, setFields] = useState({ name: prefill?.name ?? '', email: prefill?.email ?? '', note: '' });
  const bind = (k: keyof typeof fields) => ({ value: fields[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setFields(f => ({ ...f, [k]: e.target.value })) });

  // Nach einem Fehler (z. B. Slot gerade vergeben) die freien Zeiten neu laden
  useEffect(() => { if (state?.error) router.refresh(); }, [state, router]);

  if (!first) return <div className="note">Gerade sind keine Termine frei. Bitte versuch es später noch einmal oder melde dich direkt.</div>;

  const current = days.find(d => d.day === day);
  const chosen = current?.slots.find(s => s.start === start);
  const p = dayParts(day!);

  return (
    <>
      {state?.error && <div className="alert err" role="alert">{state.error}</div>}
      <SlotPicker days={days} start={start} onPick={(s, d) => { setStart(s); setDay(d); }} />

      {chosen && (
        <ActionForm action={action}>
          <div className="summary"><b>{p.wd}, {p.d}.{p.m}. · {chosen.label} Uhr</b><span className="muted">bis {endLabel(chosen.label, duration)} Uhr</span></div>
          <input type="hidden" name="start" value={chosen.start} />
          {token && <input type="hidden" name="token" value={token} />}
          {slug && <input type="hidden" name="slug" value={slug} />}
          {viaCode && <input type="hidden" name="mode" value="code" />}
          <div className="field"><label className="f" htmlFor="name">Name</label>
            <input id="name" name="name" type="text" autoComplete="name" required maxLength={120} {...bind('name')} /></div>
          <div className="field"><label className="f" htmlFor="email">E-Mail</label>
            <input id="email" name="email" type="email" autoComplete="email" required maxLength={200} {...bind('email')} /></div>
          <div className="field"><label className="f" htmlFor="note">Nachricht (optional)</label>
            <textarea id="note" name="note" rows={2} maxLength={2000} {...bind('note')} /></div>
          <label className="check field">
            <input type="checkbox" name="privacy" required />
            <span>Ich habe die {privacyUrl ? <a href={privacyUrl} target="_blank" rel="noopener noreferrer">Datenschutzhinweise</a> : 'Datenschutzhinweise'} gelesen.</span>
          </label>
          <button className="btn primary block" disabled={pending}>{pending ? 'Buche …' : 'Verbindlich buchen'}</button>
        </ActionForm>
      )}
    </>
  );
}
