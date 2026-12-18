import { privacyUrl } from '@/lib/privacy';
import { tzLabel } from '@/lib/time';
import { notFound } from 'next/navigation';
import { availableSlots, getEventTypeBySlug } from '@/lib/booking';
import BookingWidget from '../../b/booking-widget';
import EventHeader from '../../b/event-header';

export default async function PublicBookingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const t = await getEventTypeBySlug(slug);
  // Terminarten, die nur per Link buchbar sind, haben keine öffentliche Adresse
  if (!t || t.access !== 'public') notFound();
  const days = await availableSlots(t);
  return (
    <main className="public">
      <div className="card">
        <EventHeader t={t} />
        <BookingWidget days={days} slug={slug} duration={t.duration} questions={t.questions} privacyUrl={privacyUrl()} />
      </div>
      <p className="foot">Alle Uhrzeiten in {tzLabel(t.host_timezone)}</p>
    </main>
  );
}
