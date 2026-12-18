import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getManageInfo } from '@/lib/booking';
import { formatDateTimeLong, hm, utcToZoned } from '@/lib/time';
import { vapidPublicKey } from '@/lib/push';
import PushButton from '../../push-button';
import CancelForm from '../cancel-form';

export const metadata: Metadata = { title: 'Dein Termin' };

export default async function BookedPage({ params, searchParams }: {
  params: Promise<{ ref: string }>; searchParams: Promise<{ verschoben?: string }>;
}) {
  const { ref } = await params;
  const sp = await searchParams;
  const info = /^[a-z0-9]{16}$/.test(ref) ? await getManageInfo(ref) : null;
  if (!info) notFound();
  const b = info.booking;
  const cancelled = b.status === 'cancelled';

  const title = cancelled
    ? (b.cancelled_by === 'reschedule' ? 'Termin verschoben' : 'Termin abgesagt')
    : (sp.verschoben ? 'Termin verschoben' : 'Termin gebucht');

  const dateText = new Intl.DateTimeFormat('de-DE', { timeZone: b.host_timezone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(b.start_at));
  const timeText = `${hm(utcToZoned(new Date(b.start_at), b.host_timezone).minutes)} – ${hm(utcToZoned(new Date(b.end_at), b.host_timezone).minutes)} Uhr`;
  const changeNote = info.blockedReason
    ? `${info.blockedReason} Bitte sag ${b.host_name} direkt Bescheid.`
    : info.canCancel || info.canReschedule
      ? (info.cutoffH > 0 ? `Möglich bis ${info.cutoffH} Stunden vor dem Termin.` : '')
      : `Du kannst nicht? Bitte sag ${b.host_name} direkt Bescheid.`;

  return (
    <main className="public">
      <div className="card">
        <div className="host">{b.event_title} bei {b.host_name}</div>
        <h1>{title}</h1>
        {!cancelled && <p className="meta-line">Die Bestätigung kommt per E-Mail. Über diese Seite kannst du den Termin später verwalten.</p>}

        <div className={cancelled ? 'when cancelled' : 'when'}>
          <span className="when-date">{dateText}</span>
          <span className="when-time">{timeText}</span>
          {b.location && <span className="muted">{b.location}</span>}
        </div>

        {cancelled && b.cancelled_by === 'reschedule' && info.movedTo && (
          <p>Dieser Termin wurde verlegt. <Link href={`/gebucht/${info.movedTo}`}>Zum neuen Termin</Link></p>
        )}
        {cancelled && b.cancelled_by === 'host' && (
          <p className="muted">{b.host_name} hat den Termin abgesagt.{b.cancel_reason && <><br />Grund: {b.cancel_reason}</>}<br />Für einen neuen Termin melde dich einfach direkt.</p>
        )}
        {cancelled && b.cancelled_by === 'customer' && <p className="muted">Du hast den Termin abgesagt. Einen neuen buchst du wieder über deinen Link.</p>}

        {!cancelled && <>
          <section className="section">
            <h2 className="step">Nicht vergessen</h2>
            <div className="stack" style={{ gap: 8 }}>
              <a className="btn ghost block" href={`/gebucht/${b.ref}/termin.ics`}>In meinen Kalender eintragen</a>
              <PushButton vapidKey={vapidPublicKey()} mode="booking" refId={b.ref} />
            </div>
          </section>
          <section className="section">
            <h2 className="step">Etwas ändern?</h2>
            <div className="stack" style={{ gap: 8 }}>
              {info.canReschedule && <Link className="btn ghost block" href={`/gebucht/${b.ref}/verschieben`}>Termin verschieben</Link>}
              {info.canCancel && <CancelForm refId={b.ref} label={`Termin am ${formatDateTimeLong(new Date(b.start_at), b.host_timezone)}`} />}
            </div>
            {changeNote && <p className="small muted" style={{ margin: '12px 0 0' }}>{changeNote}</p>}
          </section>
        </>}
      </div>
    </main>
  );
}
