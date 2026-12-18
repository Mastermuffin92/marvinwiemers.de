import { privacyUrl } from '@/lib/privacy';
import { tzLabel } from '@/lib/time';
import type { Metadata } from 'next';
import { availableSlots, getEventTypeById, getLinkByToken, linkProblem } from '@/lib/booking';
import BookingWidget from '../booking-widget';
import EventHeader from '../event-header';

export const metadata: Metadata = { title: 'Termin buchen' };

export default async function LinkBookingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = /^[a-z0-9]{6,40}$/.test(token) ? await getLinkByToken(token) : null;
  const problem = linkProblem(link);
  const t = link && !problem ? await getEventTypeById(link.event_type_id) : null;

  if (problem || !t || t.archived) {
    return (
      <main className="public">
        <div className="card">
          <div className="host">Termine</div>
          <h1>Link nicht gültig</h1>
          <p className="meta-line">{problem ?? 'Diese Terminart gibt es nicht mehr.'} Bitte frag nach einem neuen Link.</p>
        </div>
      </main>
    );
  }

  const days = await availableSlots(t);
  return (
    <main className="public">
      <div className="card">
        <EventHeader t={t} />
        {link!.max_uses > 1 && <p className="small muted" style={{ marginTop: -8 }}>Mit diesem Link kannst du noch {link!.max_uses - link!.used}× buchen.</p>}
        <BookingWidget days={days} token={token} duration={t.duration} questions={t.questions} privacyUrl={privacyUrl()} />
      </div>
      <p className="foot">Alle Uhrzeiten in {tzLabel(t.host_timezone)}</p>
    </main>
  );
}
