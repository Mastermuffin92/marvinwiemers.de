'use client';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import type { DaySlots } from '@/lib/slots';
import { bookAction } from './actions';
import ActionForm from '../action-form';

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const dayParts = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return { wd: WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()], d, m };
};

export default function BookingWidget({ days, token, slug, duration, privacyUrl }: {
  days: DaySlots[]; token?: string; slug?: string; duration: number; privacyUrl?: string;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(bookAction, null);
  const first = days.find(d => d.slots.length);
  const [day, setDay] = useState(first?.day ?? days[0]?.day);
  const [start, setStart] = useState<string | null>(null);
  // Eingaben bleiben erhalten, auch wenn der Kunde nach einem Fehler einen anderen Slot wählt
  const [fields, setFields] = useState({ name: '', email: '', note: '' });
  const bind = (k: keyof typeof fields) => ({ value: fields[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setFields(f => ({ ...f, [k]: e.target.value })) });

  // Nach einem Fehler (z. B. Slot gerade vergeben) die freien Zeiten neu laden
  useEffect(() => { if (state?.error) router.refresh(); }, [state, router]);

  if (!first) return <div className="note">Gerade sind keine Termine frei. Bitte versuch es später noch einmal oder melde dich direkt.</div>;

  const current = days.find(d => d.day === day);
  const chosen = current?.slots.find(s => s.start === start);
  const p = dayParts(day!);
  const endLabel = chosen ? (() => {
    const [h, m] = chosen.label.split(':').map(Number); const t = h * 60 + m + duration;
    return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  })() : '';

  return (
    <>
      {state?.error && <div className="alert err" role="alert">{state.error}</div>}
      <div className="days" role="group" aria-label="Tag wählen">
        {days.map(d => {
          const q = dayParts(d.day);
          return (
            <button key={d.day} type="button" className="day" disabled={!d.slots.length} aria-pressed={d.day === day}
              onClick={() => { setDay(d.day); setStart(null); }}>
              <small>{q.wd}</small><b>{q.d}.{q.m}.</b><small>{d.slots.length ? `${d.slots.length} frei` : '–'}</small>
            </button>
          );
        })}
      </div>
      {current && current.slots.length > 0 ? (
        <div className="slots" role="group" aria-label="Uhrzeit wählen">
          {current.slots.map(s => (
            <button key={s.start} type="button" className="slot" aria-pressed={s.start === start} onClick={() => setStart(s.start)}>{s.label}</button>
          ))}
        </div>
      ) : <p className="muted">An diesem Tag ist nichts frei.</p>}

      {chosen && (
        <ActionForm action={action}>
          <div className="summary"><b>{p.wd}, {p.d}.{p.m}.</b> · {chosen.label} – {endLabel} Uhr</div>
          <input type="hidden" name="start" value={chosen.start} />
          {token && <input type="hidden" name="token" value={token} />}
          {slug && <input type="hidden" name="slug" value={slug} />}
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
          <button className="btn block" disabled={pending}>{pending ? 'Buche …' : 'Verbindlich buchen'}</button>
        </ActionForm>
      )}
    </>
  );
}
