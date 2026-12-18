import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../src/lib/time';
import { buildWeek, mondayOf } from '../src/lib/week';

const TZ = 'Europe/Berlin';
const at = (day: string, min: number) => zonedToUtc(day, min, TZ);
const base = { tz: TZ, schedule: [{ weekday: 1, startMin: 540, endMin: 1020 }], overrides: {} };

describe('Wochenansicht', () => {
  it('Montag der Woche', () => {
    expect(mondayOf('2031-03-05')).toBe('2031-03-03'); // Mi
    expect(mondayOf('2031-03-09')).toBe('2031-03-03'); // So
    expect(mondayOf('2031-03-03')).toBe('2031-03-03');
  });

  it('legt Überschneidungen nebeneinander, getrennte Termine voll breit', () => {
    const w = buildWeek({ ...base, monday: '2031-03-03', items: [
      { kind: 'booking', start: at('2031-03-03', 600), end: at('2031-03-03', 660), title: 'A' },
      { kind: 'busy', start: at('2031-03-03', 630), end: at('2031-03-03', 720), title: 'B' },
      { kind: 'booking', start: at('2031-03-03', 690), end: at('2031-03-03', 750), title: 'C' },
      { kind: 'booking', start: at('2031-03-03', 900), end: at('2031-03-03', 960), title: 'D' },
    ] });
    const m = Object.fromEntries(w.days[0].items.map(i => [i.title, [i.lane, i.lanes]]));
    expect(m).toEqual({ A: [0, 2], B: [1, 2], C: [0, 2], D: [0, 1] });
  });

  it('teilt Mehrtägiges auf und schneidet am Tagesrand ab, ganztägig bläht den Bereich nicht auf', () => {
    const w = buildWeek({ ...base, monday: '2031-03-03', items: [
      { kind: 'block', start: at('2031-03-04', 1380), end: at('2031-03-05', 120), title: 'Nacht' },
      { kind: 'block', start: at('2031-03-07', 0), end: at('2031-03-09', 0), title: 'Urlaub' },
    ] });
    expect(w.days[1].items[0]).toMatchObject({ from: 1380, to: 1440, cutStart: false, cutEnd: true });
    expect(w.days[2].items[0]).toMatchObject({ from: 0, to: 120, cutStart: true, cutEnd: false });
    expect(w.days[4].items[0]).toMatchObject({ from: 0, to: 1440 });
    expect(w.days[5].items[0]).toMatchObject({ from: 0, to: 1440 });
    expect(w.days[6].items).toHaveLength(0);
    expect([w.fromMin, w.toMin]).toEqual([0, 1440]); // wegen der Nacht-Teile, nicht wegen des Urlaubs
    const only = buildWeek({ ...base, monday: '2031-03-03', items: [{ kind: 'block', start: at('2031-03-07', 0), end: at('2031-03-08', 0), title: 'U' }] });
    expect([only.fromMin, only.toMin]).toEqual([480, 1080]);
  });

  it('Zeitumstellung: Uhrzeiten bleiben Ortszeit', () => {
    // 30.3.2031: Sommerzeit beginnt
    const w = buildWeek({ ...base, monday: '2031-03-24', items: [
      { kind: 'booking', start: at('2031-03-30', 600), end: at('2031-03-30', 660), title: 'So' },
      { kind: 'booking', start: at('2031-03-24', 600), end: at('2031-03-24', 660), title: 'Mo' },
    ] });
    expect(w.days[6].items[0]).toMatchObject({ from: 600, to: 660 });
    expect(w.days[0].items[0]).toMatchObject({ from: 600, to: 660 });
  });

  it('Ausnahmen ersetzen den Wochenplan', () => {
    const w = buildWeek({ ...base, monday: '2031-03-03', items: [],
      overrides: { '2031-03-03': [], '2031-03-08': [[600, 720]] } });
    expect(w.days[0].open).toEqual([]);
    expect(w.days[5].open).toEqual([[600, 720]]);
  });
});
