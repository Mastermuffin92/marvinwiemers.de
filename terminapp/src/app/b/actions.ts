'use server';
import { redirect } from 'next/navigation';
import { book, BookingError, getEventTypeBySlug, getLinkByToken } from '@/lib/booking';

export type BookState = { error?: string } | null;

export async function bookAction(_prev: BookState, form: FormData): Promise<BookState> {
  const token = String(form.get('token') ?? '');
  const slug = String(form.get('slug') ?? '');
  if (form.get('privacy') !== 'on') return { error: 'Bitte bestätige die Datenschutzhinweise.' };

  let ref: string;
  try {
    // Die Terminart ergibt sich immer aus Link bzw. Adresse, nie aus Formulardaten
    let eventTypeId: number;
    if (token) {
      const link = await getLinkByToken(token);
      if (!link) return { error: 'Diesen Link gibt es nicht.' };
      eventTypeId = link.event_type_id;
    } else {
      const t = await getEventTypeBySlug(slug);
      if (!t || t.access !== 'public') return { error: 'Diese Terminart gibt es nicht.' };
      eventTypeId = t.id;
    }
    ({ ref } = await book({
      eventTypeId, linkToken: token || undefined,
      input: {
        start: new Date(String(form.get('start') ?? '')),
        name: String(form.get('name') ?? ''),
        email: String(form.get('email') ?? ''),
        note: String(form.get('note') ?? ''),
      },
    }));
  } catch (e) {
    if (e instanceof BookingError) return { error: e.message };
    console.error(e);
    return { error: 'Da ist etwas schiefgegangen. Bitte versuch es noch einmal.' };
  }
  redirect(`/gebucht/${ref}`);
}
