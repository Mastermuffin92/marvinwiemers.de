import { getBookingByRef } from '@/lib/booking';
import { buildIcs } from '@/lib/ics';

export async function GET(_req: Request, { params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const b = /^[a-z0-9]{16}$/.test(ref) ? await getBookingByRef(ref) : null;
  if (!b || b.status !== 'confirmed') return new Response('Nicht gefunden', { status: 404 });
  const ics = buildIcs({
    uid: b.ical_uid ?? b.ref, sequence: b.ical_seq, start: new Date(b.start_at), end: new Date(b.end_at),
    summary: `${b.event_title} bei ${b.host_name}`, location: b.location,
  });
  return new Response(ics, {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="termin.ics"' },
  });
}
