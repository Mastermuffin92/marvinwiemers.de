import { getBookingByRef } from '@/lib/booking';

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
// Sonderzeichen nach RFC 5545 maskieren
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

export async function GET(_req: Request, { params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const b = /^[a-z0-9]{16}$/.test(ref) ? await getBookingByRef(ref) : null;
  if (!b || b.status !== 'confirmed') return new Response('Nicht gefunden', { status: 404 });
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Termine//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${b.ref}@termine`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(new Date(b.start_at))}`,
    `DTEND:${stamp(new Date(b.end_at))}`,
    `SUMMARY:${esc(`${b.event_title} bei ${b.host_name}`)}`,
    ...(b.location ? [`LOCATION:${esc(b.location)}`] : []),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT1H', `DESCRIPTION:${esc(b.event_title)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
  return new Response(ics, {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="termin.ics"' },
  });
}
