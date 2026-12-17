import { describe, expect, it } from 'vitest';
import { blockedInterval, computeSlots, isSlotFree, type SlotRules } from '../src/lib/slots';
import { parseRanges, utcToZoned, zonedToUtc } from '../src/lib/time';

const TZ = 'Europe/Berlin';
const rules: SlotRules = { duration: 60, step: 30, bufferBefore: 15, bufferAfter: 15, minNoticeH: 0, maxDays: 30 };
// Montag, 7.12.2026, 9–13 Uhr
const schedule = [{ weekday: 1, startMin: 540, endMin: 780 }];
const now = new Date('2026-12-01T08:00:00Z');
const labels = (busy: { start: Date; end: Date }[], r = rules) =>
  computeSlots({ rules: r, timezone: TZ, schedule, busy, now, fromDay: '2026-12-07', days: 1 })[0].slots.map(s => s.label);

describe('Zeitzonen', () => {
  it('rechnet Winterzeit korrekt (UTC+1)', () => {
    expect(zonedToUtc('2026-12-07', 540, TZ).toISOString()).toBe('2026-12-07T08:00:00.000Z');
  });
  it('rechnet Sommerzeit korrekt (UTC+2)', () => {
    expect(zonedToUtc('2026-07-06', 540, TZ).toISOString()).toBe('2026-07-06T07:00:00.000Z');
  });
  it('rechnet zurück', () => {
    expect(utcToZoned(new Date('2026-07-06T07:00:00Z'), TZ)).toEqual({ day: '2026-07-06', minutes: 540 });
  });
});

describe('Slots', () => {
  it('liefert Startzeiten im Raster, Termin muss ins Zeitfenster passen', () => {
    expect(labels([])).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00']);
  });

  it('blockiert Termin + Puffer davor und danach einer bestehenden Buchung', () => {
    // Buchung 10:00–11:00 mit je 15 Min. Puffer → belegt 9:45–11:15
    const busy = [blockedInterval(zonedToUtc('2026-12-07', 600, TZ), rules)];
    // neuer Termin braucht selbst 15 Min. davor/danach → Abstand mind. 30 Min.
    expect(labels(busy)).toEqual(['11:30', '12:00']);
  });

  it('beachtet private Termine aus anderen Kalendern', () => {
    const busy = [{ start: zonedToUtc('2026-12-07', 720, TZ), end: zonedToUtc('2026-12-07', 780, TZ) }];
    expect(labels(busy)).toEqual(['09:00', '09:30', '10:00', '10:30']);
  });

  it('beachtet den Mindestvorlauf', () => {
    const lateNow = new Date('2026-12-07T08:10:00Z'); // 9:10 Uhr Ortszeit
    const s = computeSlots({ rules: { ...rules, minNoticeH: 1 }, timezone: TZ, schedule, busy: [], now: lateNow, fromDay: '2026-12-07', days: 1 });
    expect(s[0].slots[0].label).toBe('10:30');
  });

  it('zeigt nichts jenseits der maximalen Vorausbuchung', () => {
    const s = computeSlots({ rules: { ...rules, maxDays: 3 }, timezone: TZ, schedule, busy: [], now, fromDay: '2026-12-07', days: 1 });
    expect(s[0].slots).toEqual([]);
  });

  it('prüft einen einzelnen Slot', () => {
    const start = zonedToUtc('2026-12-07', 600, TZ);
    expect(isSlotFree({ rules, timezone: TZ, schedule, busy: [], now, start })).toBe(true);
    expect(isSlotFree({ rules, timezone: TZ, schedule, busy: [], now, start: zonedToUtc('2026-12-07', 610, TZ) })).toBe(false);
  });

  it('überspringt Uhrzeiten, die es bei der Zeitumstellung nicht gibt', () => {
    // 29.3.2026 (Sonntag): 2:00–3:00 Uhr gibt es nicht
    const s = computeSlots({ rules: { ...rules, duration: 30, step: 30, bufferBefore: 0, bufferAfter: 0 }, timezone: TZ,
      schedule: [{ weekday: 0, startMin: 60, endMin: 240 }], busy: [], now: new Date('2026-03-01T00:00:00Z'), fromDay: '2026-03-29', days: 1 });
    expect(s[0].slots.map(x => x.label)).toEqual(['01:00', '01:30', '03:00', '03:30']);
  });
});

describe('Zeiträume eingeben', () => {
  it('versteht mehrere Zeiträume', () => {
    expect(parseRanges('13:00-17:00, 9:00-12:00')).toEqual([[540, 720], [780, 1020]]);
  });
  it('lehnt Unsinn ab', () => {
    expect(() => parseRanges('9-12')).toThrow();
    expect(() => parseRanges('12:00-09:00')).toThrow();
    expect(() => parseRanges('09:00-12:00, 11:00-13:00')).toThrow();
  });
});

describe('Ausnahmen für einzelne Tage', () => {
  const run = (overrides: Record<string, [number, number][]>, day = '2026-12-07') =>
    computeSlots({ rules, timezone: TZ, schedule, overrides, busy: [], now, fromDay: day, days: 1 })[0].slots.map(s => s.label);
  it('ersetzen den Wochenplan an diesem Tag', () => {
    expect(run({ '2026-12-07': [[840, 960]] })).toEqual(['14:00', '14:30', '15:00']);
  });
  it('leere Ausnahme sperrt den Tag', () => {
    expect(run({ '2026-12-07': [] })).toEqual([]);
  });
  it('öffnen auch Tage, die laut Wochenplan zu sind (Samstag)', () => {
    expect(run({ '2026-12-12': [[600, 720]] }, '2026-12-12')).toEqual(['10:00', '10:30', '11:00']);
  });
  it('andere Tage bleiben unverändert', () => {
    expect(run({ '2026-12-08': [] })).toHaveLength(7);
  });
});
