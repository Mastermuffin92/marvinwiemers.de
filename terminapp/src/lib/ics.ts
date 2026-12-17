// Kalenderdatei (RFC 5545) für einen Termin

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
// Sonderzeichen maskieren
/** Zeilen über 75 Byte falten (RFC 5545 3.1), ohne UTF-8-Zeichen zu zerteilen */
export function fold(line: string): string {
  if (Buffer.byteLength(line) <= 75) return line;
  const parts: string[] = [];
  let cur = '', size = 0, limit = 75;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > limit) { parts.push(cur); cur = ''; size = 0; limit = 74; }
    cur += ch; size += n;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

export interface IcsEvent {
  uid: string; start: Date; end: Date; summary: string; location?: string; description?: string;
  /** CANCEL entfernt den Termin wieder aus dem Kalender des Empfängers */
  cancelled?: boolean; sequence?: number;
  /** false: ohne METHOD und ohne Alarm – für Einträge per CalDAV und Abo-Adresse */
  invite?: boolean;
}

/** Endung aller UIDs dieser App – Einträge damit werden beim Lesen fremder Kalender übersprungen */
export const UID_SUFFIX = '@termine';

export const veventLines = (e: IcsEvent, now: Date) => [
  'BEGIN:VEVENT',
  `UID:${e.uid}${UID_SUFFIX}`,
  `SEQUENCE:${e.sequence ?? 0}`,
  `DTSTAMP:${stamp(now)}`,
  `DTSTART:${stamp(e.start)}`,
  `DTEND:${stamp(e.end)}`,
  `SUMMARY:${esc(e.summary)}`,
  ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
  ...(e.description ? [`DESCRIPTION:${esc(e.description)}`] : []),
  ...(e.cancelled ? ['STATUS:CANCELLED'] : [
    'STATUS:CONFIRMED',
    ...(e.invite === false ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT1H', `DESCRIPTION:${esc(e.summary)}`, 'END:VALARM']),
  ]),
  'END:VEVENT',
];

/** Mehrere Termine als ein Kalender (Abo-Adresse) */
export function buildFeed(name: string, events: IcsEvent[], now = new Date()): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Termine//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M',
    ...events.flatMap(e => veventLines({ ...e, invite: false }, now)),
    'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}

export function buildIcs(e: IcsEvent, now = new Date()): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Termine//DE', 'CALSCALE:GREGORIAN',
    // CalDAV-Objekte dürfen keine METHOD haben (RFC 4791)
    ...(e.invite === false ? [] : [e.cancelled ? 'METHOD:CANCEL' : 'METHOD:PUBLISH']),
    ...veventLines(e, now),
    'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}
