// Kalenderdatei (RFC 5545) für einen Termin

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
// Sonderzeichen maskieren
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

export interface IcsEvent {
  uid: string; start: Date; end: Date; summary: string; location?: string; description?: string;
  /** CANCEL entfernt den Termin wieder aus dem Kalender des Empfängers */
  cancelled?: boolean; sequence?: number;
}

export function buildIcs(e: IcsEvent, now = new Date()): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Termine//DE', 'CALSCALE:GREGORIAN',
    e.cancelled ? 'METHOD:CANCEL' : 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${e.uid}@termine`,
    `SEQUENCE:${e.sequence ?? 0}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(e.start)}`,
    `DTEND:${stamp(e.end)}`,
    `SUMMARY:${esc(e.summary)}`,
    ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
    ...(e.description ? [`DESCRIPTION:${esc(e.description)}`] : []),
    ...(e.cancelled ? ['STATUS:CANCELLED'] : [
      'STATUS:CONFIRMED',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT1H', `DESCRIPTION:${esc(e.summary)}`, 'END:VALARM',
    ]),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
