import { privacyUrl } from '@/lib/privacy';
import { tzLabel } from '@/lib/time';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { availableSlots, getEventTypeBySlug } from '@/lib/booking';
import { allowedTypeIds, codeFromCookie } from '@/lib/codes';
import BookingWidget from '../../b/booking-widget';
import EventHeader from '../../b/event-header';

export const metadata: Metadata = { title: 'Termin buchen' };

export default async function CodeBookingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const code = await codeFromCookie();
  if (!code) redirect('/');
  const t = await getEventTypeBySlug(slug);
  if (!t || !(await allowedTypeIds(code.id)).includes(t.id)) notFound();
  const days = await availableSlots(t);
  return (
    <main className="public">
      <div className="card">
        <EventHeader t={t} />
        <BookingWidget days={days} slug={t.slug} viaCode duration={t.duration} questions={t.questions} privacyUrl={privacyUrl()}
          prefill={{ name: code.name, email: code.email }} />
      </div>
      <p className="foot"><Link href="/k">← Andere Terminart</Link> · Alle Uhrzeiten in {tzLabel(t.host_timezone)}</p>
    </main>
  );
}
