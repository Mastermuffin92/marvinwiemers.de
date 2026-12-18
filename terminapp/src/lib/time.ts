// Zeitzonen-Hilfen ohne externe Bibliothek.
// Ein "Tag" ist immer ein String JJJJ-MM-TT in der Zeitzone des Gastgebers,
// Uhrzeiten sind Minuten ab Mitternacht.

const fmtCache = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

function parts(date: Date, tz: string) {
  const p: Record<string, number> = {};
  for (const { type, value } of formatter(tz).formatToParts(date)) {
    if (type !== 'literal') p[type] = Number(value);
  }
  return p as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Abstand der Zeitzone zu UTC in Millisekunden zum Zeitpunkt `date`. */
export function tzOffsetMs(date: Date, tz: string): number {
  const p = parts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function isValidTimeZone(tz: string): boolean {
  try { formatter(tz); return true; } catch { return false; }
}

export function parseDay(day: string): { y: number; m: number; d: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) throw new Error('Ungültiges Datum: ' + day);
  return { y: +match[1], m: +match[2], d: +match[3] };
}

/** Lokale Wanduhrzeit (Tag + Minuten) in der Zeitzone `tz` → UTC-Zeitpunkt. */
export function zonedToUtc(day: string, minutes: number, tz: string): Date {
  const { y, m, d } = parseDay(day);
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  const off1 = tzOffsetMs(new Date(guess), tz);
  let t = guess - off1;
  const off2 = tzOffsetMs(new Date(t), tz);
  if (off2 !== off1) t = guess - off2;
  return new Date(t);
}

/** UTC-Zeitpunkt → Tag und Minuten in der Zeitzone `tz`. */
export function utcToZoned(date: Date, tz: string): { day: string; minutes: number } {
  const p = parts(date, tz);
  return { day: `${p.year}-${pad(p.month)}-${pad(p.day)}`, minutes: p.hour * 60 + p.minute };
}

export function addDays(day: string, n: number): string {
  const { y, m, d } = parseDay(day);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Wochentag eines Kalendertags (0 = Sonntag). */
export function weekday(day: string): number {
  const { y, m, d } = parseDay(day);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysBetween(a: string, b: string): number {
  const pa = parseDay(a), pb = parseDay(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 864e5);
}

export const pad = (n: number) => String(n).padStart(2, '0');
export const hm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

/** "09:00-12:00, 13:00-17:00" → [[540, 720], [780, 1020]]; wirft bei Fehlern. */
export function parseRanges(input: string): [number, number][] {
  const out: [number, number][] = [];
  for (const raw of input.split(',').map(s => s.trim()).filter(Boolean)) {
    const m = /^(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})$/.exec(raw);
    if (!m) throw new Error(`„${raw}“ verstehe ich nicht. Format: 09:00-12:00`);
    const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
    if (+m[2] > 59 || +m[4] > 59 || a > 1440 || b > 1440) throw new Error(`„${raw}“ ist keine gültige Uhrzeit.`);
    if (b <= a) throw new Error(`„${raw}“: Ende muss nach dem Start liegen.`);
    out.push([a, b]);
  }
  out.sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < out.length; i++) {
    if (out[i][0] < out[i - 1][1]) throw new Error('Zeiträume dürfen sich nicht überschneiden.');
  }
  return out;
}

export const formatRanges = (r: [number, number][]) => r.map(([a, b]) => `${hm(a)}-${hm(b)}`).join(', ');

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WDL = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const weekdayShort = (i: number) => WD[i];
export const weekdayLong = (i: number) => WDL[i];

/** "Fr, 18.12." */
export function formatDay(day: string): string {
  const { m, d } = parseDay(day);
  return `${WD[weekday(day)]}, ${d}.${m}.`;
}

/** "Freitag, 18. Dezember 2026, 09:00 Uhr" in der Zeitzone tz */
export function formatDateTimeLong(date: Date, tz: string): string {
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date) + ' Uhr';
}

/** Zeitzone verständlich, z. B. „deutscher Zeit“ statt „Europe/Berlin“ */
export function tzLabel(tz: string): string {
  const named: Record<string, string> = { 'Europe/Berlin': 'deutscher Zeit', 'Europe/Vienna': 'österreichischer Zeit', 'Europe/Zurich': 'Schweizer Zeit' };
  return named[tz] ?? `der Zeitzone ${tz.replace(/_/g, ' ')}`;
}
