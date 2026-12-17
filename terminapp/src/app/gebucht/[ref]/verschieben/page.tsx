import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { availableSlots, getEventTypeById, getManageInfo } from '@/lib/booking';
import { formatDateTimeLong, utcToZoned } from '@/lib/time';
import RescheduleWidget from '../../reschedule-widget';

export const metadata: Metadata = { title: 'Termin verschieben' };

export default async function ReschedulePage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const info = /^[a-z0-9]{16}$/.test(ref) ? await getManageInfo(ref) : null;
  if (!info) notFound();
  const b = info.booking;
  const t = await getEventTypeById(b.event_type_id);
  if (!t) notFound();

  return (
    <main className="public">
      <div className="card">
        <div className="host">{b.host_name}</div>
        <h1>{b.event_title} verschieben</h1>
        <p className="meta-line">Bisher: {formatDateTimeLong(new Date(b.start_at), b.host_timezone)}</p>
        {info.canReschedule && !t.archived
          ? <RescheduleWidget days={await availableSlots(t, new Date(), b.id)} refId={b.ref} duration={t.duration}
              currentDay={utcToZoned(new Date(b.start_at), t.host_timezone).day} />
          : <div className="note">{info.blockedReason ?? 'Verschieben ist hier nicht möglich.'} Bitte sag {b.host_name} direkt Bescheid.</div>}
        <p className="small" style={{ marginTop: 16 }}><Link href={`/gebucht/${b.ref}`}>← Zurück zum Termin</Link></p>
      </div>
    </main>
  );
}
