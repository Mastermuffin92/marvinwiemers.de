import { addDays, daysBetween, hm, utcToZoned, weekday, zonedToUtc } from './time';

export interface SlotRules {
  duration: number;      // Minuten
  step: number;          // Abstand der Startzeiten in Minuten
  bufferBefore: number;  // Minuten
  bufferAfter: number;   // Minuten
  minNoticeH: number;    // Mindestvorlauf in Stunden
  maxDays: number;       // höchstens so viele Tage im Voraus
}

export interface ScheduleRange { weekday: number; startMin: number; endMin: number }
/** Ausnahmen je Tag (YYYY-MM-DD): ersetzen den Wochenplan; leere Liste = Tag gesperrt */
export type Overrides = Record<string, [number, number][]>;
export interface Interval { start: Date; end: Date }

export interface Slot { start: string; label: string }
export interface DaySlots { day: string; slots: Slot[] }

/** Zeitraum, den eine Buchung inklusive Puffer belegt. */
export function blockedInterval(start: Date, rules: Pick<SlotRules, 'duration' | 'bufferBefore' | 'bufferAfter'>): Interval {
  return {
    start: new Date(start.getTime() - rules.bufferBefore * 60_000),
    end: new Date(start.getTime() + (rules.duration + rules.bufferAfter) * 60_000),
  };
}

const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;

/**
 * Freie Startzeiten für die Tage ab `fromDay` (Zeitzone des Gastgebers).
 * Ein Slot ist frei, wenn der Termin vollständig in einem Zeitraum des Wochenplans liegt
 * und Termin + Puffer keinen belegten Zeitraum schneiden. `busy` enthält bereits
 * die belegten Zeiträume bestehender Buchungen inklusive deren Puffer.
 */
export function computeSlots(opts: {
  rules: SlotRules;
  timezone: string;
  schedule: ScheduleRange[];
  overrides?: Overrides;
  busy: Interval[];
  now: Date;
  fromDay: string;
  days: number;
}): DaySlots[] {
  const { rules, timezone, schedule, busy, now } = opts;
  const today = utcToZoned(now, timezone).day;
  const earliest = now.getTime() + rules.minNoticeH * 3_600_000;
  const result: DaySlots[] = [];

  for (let i = 0; i < opts.days; i++) {
    const day = addDays(opts.fromDay, i);
    const slots: Slot[] = [];
    const ahead = daysBetween(today, day);
    if (ahead >= 0 && ahead <= rules.maxDays) {
      const ranges = (opts.overrides?.[day]
        ? opts.overrides[day].map(([startMin, endMin]) => ({ startMin, endMin }))
        : schedule.filter(r => r.weekday === weekday(day))).sort((a, b) => a.startMin - b.startMin);
      for (const r of ranges) {
        for (let t = r.startMin; t + rules.duration <= r.endMin; t += rules.step) {
          const start = zonedToUtc(day, t, timezone);
          if (start.getTime() < earliest) continue;
          // Bei Zeitumstellung existieren manche Uhrzeiten nicht: dann überspringen
          if (utcToZoned(start, timezone).minutes !== t) continue;
          const need = blockedInterval(start, rules);
          if (busy.some(b => overlaps(need, b))) continue;
          slots.push({ start: start.toISOString(), label: hm(t) });
        }
      }
    }
    result.push({ day, slots });
  }
  return result;
}

/** Prüft, ob genau dieser Startzeitpunkt frei ist (gleiche Regeln wie oben). */
export function isSlotFree(opts: Omit<Parameters<typeof computeSlots>[0], 'fromDay' | 'days'> & { start: Date }): boolean {
  const day = utcToZoned(opts.start, opts.timezone).day;
  const [d] = computeSlots({ ...opts, fromDay: day, days: 1 });
  return d.slots.some(s => s.start === opts.start.toISOString());
}
