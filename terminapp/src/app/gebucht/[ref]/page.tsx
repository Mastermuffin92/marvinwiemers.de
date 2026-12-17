import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getBookingByRef } from '@/lib/booking';
import { formatDateTimeLong, hm, utcToZoned } from '@/lib/time';

export const metadata: Metadata = { title: 'Termin gebucht' };

export default async function BookedPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const b = /^[a-z0-9]{16}$/.test(ref) ? await getBookingByRef(ref) : null;
  if (!b) notFound();
  const cancelled = b.status === 'cancelled';
  return (
    <main className="public">
      <div className="card center">
        <div className={cancelled ? 'done-mark warn' : 'done-mark'} aria-hidden>{cancelled ? '!' : '✓'}</div>
        <h1>{cancelled ? 'Termin abgesagt' : 'Termin gebucht'}</h1>
        <div className="summary" style={{ textAlign: 'left' }}>
          <b>{b.event_title}</b> bei {b.host_name}<br />
          {formatDateTimeLong(new Date(b.start_at), b.host_timezone)} – {hm(utcToZoned(new Date(b.end_at), b.host_timezone).minutes)} Uhr
          {b.location && <><br />{b.location}</>}
        </div>
        {!cancelled && <>
          <p className="small muted">Speicher dir diese Seite oder trag den Termin direkt in deinen Kalender ein.</p>
          <a className="btn ghost block" href={`/gebucht/${b.ref}/termin.ics`}>In meinen Kalender (.ics)</a>
          <p className="small muted" style={{ marginTop: 16 }}>Du kannst nicht? Bitte sag {b.host_name} direkt Bescheid.</p>
        </>}
      </div>
    </main>
  );
}
