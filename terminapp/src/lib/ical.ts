// Liest Kalenderdaten (iCalendar/.ics) und liefert nur die belegten Zeiträume.
// Titel, Orte und Teilnehmer werden bewusst nicht übernommen (Datensparsamkeit).
import { UID_SUFFIX } from './ics';
import ICAL from 'ical.js';
import { isValidTimeZone, zonedToUtc } from './time';
import type { Interval } from './slots';

// Häufige Windows-Zeitzonennamen (Outlook) ohne mitgelieferte Definition
const WINDOWS_TZ: Record<string, string> = {
  'W. Europe Standard Time': 'Europe/Berlin', 'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw', 'Romance Standard Time': 'Europe/Paris',
  'GMT Standard Time': 'Europe/London', 'UTC': 'UTC', 'Coordinated Universal Time': 'UTC',
};

export interface ParseOptions {
  from: Date; to: Date;
  /** Zeitzone für Zeiten ohne Zeitzonenangabe und für ganztägige Termine */
  timezone: string;
  /** Ganztägige Termine (z. B. Geburtstage) nicht als belegt werten */
  ignoreAllDay?: boolean;
}

const MAX_OCCURRENCES = 20_000;

function toDate(t: ICAL.Time, fallbackTz: string): Date {
  const day = `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
  if (t.isDate) return zonedToUtc(day, 0, fallbackTz);
  const zone = t.zone?.tzid;
  if (zone && zone !== 'floating') return new Date(t.toUnixTime() * 1000);
  // Zeitzone ohne mitgelieferte Definition → bekannter Name oder Zeitzone des Gastgebers
  const tzid = (t as unknown as { timezone?: string }).timezone; // TZID-Text, falls die Zeitzone unbekannt ist
  const named = tzid ? (WINDOWS_TZ[tzid] ?? tzid) : '';
  const tz = named && isValidTimeZone(named) ? named : fallbackTz;
  return zonedToUtc(day, t.hour * 60 + t.minute, tz);
}

function isBusy(ve: ICAL.Component): boolean {
  const status = String(ve.getFirstPropertyValue('status') ?? '').toUpperCase();
  if (status === 'CANCELLED') return false;
  const transp = String(ve.getFirstPropertyValue('transp') ?? '').toUpperCase();
  return transp !== 'TRANSPARENT';
}

/** Belegte Zeiträume im Fenster [from, to). Wirft bei ungültigen Daten. */
export function parseBusy(icsText: string, o: ParseOptions): Interval[] {
  const root = new ICAL.Component(ICAL.parse(icsText));
  const cals = root.name === 'vcalendar' ? [root] : root.getAllSubcomponents('vcalendar');
  if (!cals.length) throw new Error('Keine Kalenderdaten gefunden.');

  const out: Interval[] = [];
  const add = (start: Date, end: Date, allDay: boolean) => {
    if (allDay && o.ignoreAllDay) return;
    if (!(end > start)) end = new Date(start.getTime() + (allDay ? 86_400_000 : 0));
    if (end <= o.from || start >= o.to || !(end > start)) return;
    out.push({ start, end });
  };
  const windowEnd = ICAL.Time.fromJSDate(new Date(o.to.getTime() + 2 * 86_400_000), true);

  for (const cal of cals) {
    for (const tz of cal.getAllSubcomponents('vtimezone')) {
      try { ICAL.TimezoneService.register(tz); } catch { /* fehlerhafte Zeitzone ignorieren */ }
    }
    const masters = new Map<string, ICAL.Event>();
    const exceptions: ICAL.Component[] = [];
    for (const ve of cal.getAllSubcomponents('vevent')) {
      // Eigene Einträge (Buchungen, die diese App eingetragen hat) blockieren nicht zusätzlich –
      // sonst würde z. B. eine abgesagte Buchung bis zum nächsten Abgleich weiter blockieren.
      if (String(ve.getFirstPropertyValue('uid') ?? '').endsWith(UID_SUFFIX)) continue;
      if (ve.hasProperty('recurrence-id')) exceptions.push(ve);
      else masters.set(String(ve.getFirstPropertyValue('uid') ?? Math.random()), new ICAL.Event(ve));
    }
    for (const ex of exceptions) {
      const m = masters.get(String(ex.getFirstPropertyValue('uid')));
      if (m) m.relateException(ex);
      else masters.set('ex-' + Math.random(), new ICAL.Event(ex)); // Ausnahme ohne Serie: wie Einzeltermin
    }

    for (const ev of masters.values()) {
      if (!ev.startDate) continue;
      if (!ev.isRecurring()) {
        if (!isBusy(ev.component)) continue;
        const end = ev.endDate ?? ev.startDate;
        add(toDate(ev.startDate, o.timezone), toDate(end, o.timezone), ev.startDate.isDate);
        continue;
      }
      const it = ev.iterator();
      for (let i = 0, next = it.next(); next && i < MAX_OCCURRENCES; i++, next = it.next()) {
        if (next.compare(windowEnd) > 0) break;
        const occ = ev.getOccurrenceDetails(next);
        if (!isBusy(occ.item.component)) continue;
        add(toDate(occ.startDate, o.timezone), toDate(occ.endDate, o.timezone), occ.startDate.isDate);
      }
    }
  }
  return mergeIntervals(out);
}

/** Überlappende/angrenzende Zeiträume zusammenfassen (spart Speicher, ändert nichts an der Belegung). */
export function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = [...list].sort((a, b) => +a.start - +b.start);
  const res: Interval[] = [];
  for (const iv of sorted) {
    const last = res[res.length - 1];
    if (last && iv.start <= last.end) { if (iv.end > last.end) last.end = iv.end; }
    else res.push({ start: new Date(iv.start), end: new Date(iv.end) });
  }
  return res;
}
