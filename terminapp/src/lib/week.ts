/** Wochenansicht: verteilt Termine, Blocker und fremde Kalendertermine auf Tage und Spalten. Rein rechnerisch, ohne Datenbank. */
import { addDays, utcToZoned, weekday, zonedToUtc } from './time';

export type ItemKind = 'booking' | 'block' | 'busy';
export interface WeekInput {
  kind: ItemKind; start: Date; end: Date; title: string; sub?: string; color?: string; href?: string;
}
export interface WeekItem {
  kind: ItemKind; title: string; sub: string; color?: string; href?: string;
  /** Minuten ab Mitternacht (Ortszeit), am Tag abgeschnitten */
  from: number; to: number;
  /** läuft über den Tag hinaus (davor / danach) */
  cutStart: boolean; cutEnd: boolean;
  /** Spalte bei Überschneidungen: lane von lanes */
  lane: number; lanes: number;
}
export interface WeekDay { day: string; open: [number, number][]; items: WeekItem[] }

/** Montag der Woche, in der `day` liegt. */
export function mondayOf(day: string): string {
  return addDays(day, -((weekday(day) + 6) % 7));
}

export function buildWeek(o: {
  monday: string; tz: string; items: WeekInput[];
  schedule: { weekday: number; startMin: number; endMin: number }[];
  /** Ausnahmen: Tag → Zeiträume (leer = geschlossen) */
  overrides: Record<string, [number, number][]>;
}): { days: WeekDay[]; fromMin: number; toMin: number } {
  const days: WeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(o.monday, i);
    const open = o.overrides[day]
      ?? o.schedule.filter(s => s.weekday === weekday(day)).map(s => [s.startMin, s.endMin] as [number, number]);
    return { day, open: [...open].sort((a, b) => a[0] - b[0]), items: [] };
  });

  for (const d of days) {
    const dayStart = zonedToUtc(d.day, 0, o.tz).getTime(), dayEnd = zonedToUtc(addDays(d.day, 1), 0, o.tz).getTime();
    for (const it of o.items) {
      const s = it.start.getTime(), e = it.end.getTime();
      if (e <= dayStart || s >= dayEnd) continue;
      const from = s <= dayStart ? 0 : utcToZoned(it.start, o.tz).minutes;
      const to = e >= dayEnd ? 1440 : utcToZoned(it.end, o.tz).minutes;
      if (to <= from) continue;
      d.items.push({ kind: it.kind, title: it.title, sub: it.sub ?? '', color: it.color, href: it.href,
        from, to, cutStart: s < dayStart, cutEnd: e > dayEnd, lane: 0, lanes: 1 });
    }
    layoutLanes(d.items);
  }

  // Sichtbarer Bereich: mindestens 8–18 Uhr, erweitert um Arbeitszeiten und Termine
  let fromMin = 8 * 60, toMin = 18 * 60;
  for (const d of days) {
    for (const [a, b] of d.open) { fromMin = Math.min(fromMin, a); toMin = Math.max(toMin, b); }
    // Ganztägiges (z. B. Urlaub) soll den Bereich nicht auf 0–24 Uhr aufblähen
    for (const it of d.items) if (!(it.from === 0 && it.to === 1440)) { fromMin = Math.min(fromMin, it.from); toMin = Math.max(toMin, it.to); }
  }
  return { days, fromMin: Math.floor(fromMin / 60) * 60, toMin: Math.min(1440, Math.ceil(toMin / 60) * 60) };
}

/** Überschneidende Einträge nebeneinander legen: Gruppen von sich überlappenden Einträgen teilen sich die Breite. */
function layoutLanes(items: WeekItem[]) {
  items.sort((a, b) => a.from - b.from || b.to - a.to);
  let group: WeekItem[] = [], groupEnd = -1;
  const flush = () => { const n = Math.max(1, ...group.map(g => g.lane + 1)); group.forEach(g => { g.lanes = n; }); group = []; };
  for (const it of items) {
    if (it.from >= groupEnd) { flush(); groupEnd = -1; }
    const laneEnds: number[] = [];
    for (const g of group) laneEnds[g.lane] = Math.max(laneEnds[g.lane] ?? 0, g.to);
    let lane = 0;
    while (laneEnds[lane] !== undefined && laneEnds[lane] > it.from) lane++;
    it.lane = lane;
    group.push(it);
    groupEnd = Math.max(groupEnd, it.to);
  }
  flush();
}
