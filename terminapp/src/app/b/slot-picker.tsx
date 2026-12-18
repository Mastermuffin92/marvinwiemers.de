'use client';
import { useState } from 'react';
import type { DaySlots } from '@/lib/slots';

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
export const dayParts = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return { wd: WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()], d, m };
};
export const endLabel = (label: string, duration: number) => {
  const [h, m] = label.split(':').map(Number); const t = h * 60 + m + duration;
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/** Tages- und Uhrzeitauswahl. Meldet den gewählten Slot (ISO-Zeit) nach oben. */
export default function SlotPicker({ days, start, onPick, initialDay }: {
  days: DaySlots[]; start: string | null; onPick: (start: string | null, day: string) => void; initialDay?: string;
}) {
  const first = days.find(d => d.day === initialDay && d.slots.length) ?? days.find(d => d.slots.length);
  const [day, setDay] = useState(first?.day ?? days[0]?.day);
  const current = days.find(d => d.day === day);
  return (
    <>
      <div className="days" role="group" aria-label="Tag wählen">
        {days.map(d => {
          const q = dayParts(d.day);
          return (
            <button key={d.day} type="button" className="day" disabled={!d.slots.length} aria-pressed={d.day === day} aria-label={`${q.wd}, ${q.d}.${q.m}.: ${d.slots.length ? `${d.slots.length} Zeiten frei` : 'nichts frei'}`}
              onClick={() => { setDay(d.day); onPick(null, d.day); }}>
              <small>{q.wd} · {MON[q.m - 1]}</small><b>{q.d}</b><small>{d.slots.length ? `${d.slots.length} frei` : 'zu'}</small>
            </button>
          );
        })}
      </div>
      {current && current.slots.length > 0 ? (
        <div className="slots" role="group" aria-label="Uhrzeit wählen">
          {current.slots.map(s => (
            <button key={s.start} type="button" className="slot" aria-pressed={s.start === start} onClick={() => onPick(s.start, current.day)}>{s.label}</button>
          ))}
        </div>
      ) : <p className="muted">An diesem Tag ist nichts frei.</p>}
    </>
  );
}
