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
  const whenText = `${formatDateTimeLong(new Date(b.start_at), b.host_timezone)} – ${hm(utcToZoned(new Date(b.end_at), b.host_timezone).minutes)} Uhr`;

  const title = cancelled
    ? (b.cancelled_by === 'reschedule' ? 'Termin verschoben' : 'Termin abgesagt')
    : (sp.verschoben ? 'Termin verschoben' : 'Termin gebucht');

  return (
    <main className="public">
      <div className="card center">
        <div className={cancelled ? 'done-mark warn' : 'done-mark'} aria-hidden>{cancelled ? '!' : '✓'}</div>
        <h1>{title}</h1>
        <div className="summary" style={{ textAlign: 'left' }}>
          <b>{b.event_title}</b> bei {b.host_name}<br />
          {cancelled ? <s>{whenText}</s> : whenText}
          {b.location && <><br />{b.location}</>}
        </div>

        {cancelled && b.cancelled_by === 'reschedule' && info.movedTo && (
          <p>Dieser Termin wurde verlegt. <Link href={`/gebucht/${info.movedTo}`}>Zum neuen Termin</Link></p>
        )}
        {cancelled && b.cancelled_by === 'host' && (
          <p className="small muted">{b.host_name} hat den Termin abgesagt.{b.cancel_reason && <><br />Grund: {b.cancel_reason}</>}</p>
        )}
        {cancelled && b.cancelled_by === 'customer' && <p className="small muted">Du hast den Termin abgesagt.</p>}

        {!cancelled && <>
          <p className="small muted">Eine Bestätigung kommt per E-Mail. Speicher dir diese Seite – hier kannst du den Termin später verwalten.</p>
          <a className="btn ghost block" href={`/gebucht/${b.ref}/termin.ics`}>In meinen Kalender (.ics)</a>
          <div style={{ marginTop: 8 }}><PushButton vapidKey={vapidPublicKey()} mode="booking" refId={b.ref} /></div>
          <div className="stack" style={{ marginTop: 16, gap: 8 }}>
            {info.canReschedule && <Link className="btn ghost block" href={`/gebucht/${b.ref}/verschieben`}>Termin verschieben</Link>}
            {info.canCancel && <CancelForm refId={b.ref} label={`Termin am ${formatDateTimeLong(new Date(b.start_at), b.host_timezone)}`} />}
          </div>
          <p className="small muted" style={{ marginTop: 14 }}>
            {info.blockedReason ?? (info.canCancel || info.canReschedule
              ? (info.cutoffH > 0 ? `Möglich bis ${info.cutoffH} Stunden vor dem Termin.` : '')
              : `Du kannst nicht? Bitte sag ${b.host_name} direkt Bescheid.`)}
            {info.blockedReason && ` Bitte sag ${b.host_name} direkt Bescheid.`}
          </p>
        </>}
      </div>
    </main>
  );
}
