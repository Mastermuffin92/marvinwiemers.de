'use server';
import { redirect } from 'next/navigation';
import { BookingError, customerCancel, customerReschedule } from '@/lib/booking';

export type State = { error?: string } | null;
const validRef = (r: string) => /^[a-z0-9]{16}$/.test(r);

export async function customerCancelAction(_prev: State, form: FormData): Promise<State> {
  const ref = String(form.get('ref') ?? '');
  if (!validRef(ref)) return { error: 'Diesen Termin gibt es nicht.' };
  try {
    await customerCancel(ref);
  } catch (e) {
    if (e instanceof BookingError) return { error: e.message };
    console.error(e);
    return { error: 'Da ist etwas schiefgegangen. Bitte versuch es noch einmal.' };
  }
  redirect(`/gebucht/${ref}`);
}

export async function customerRescheduleAction(_prev: State, form: FormData): Promise<State> {
  const ref = String(form.get('ref') ?? '');
  if (!validRef(ref)) return { error: 'Diesen Termin gibt es nicht.' };
  let newRef: string;
  try {
    ({ ref: newRef } = await customerReschedule(ref, new Date(String(form.get('start') ?? ''))));
  } catch (e) {
    if (e instanceof BookingError) return { error: e.message };
    console.error(e);
    return { error: 'Da ist etwas schiefgegangen. Bitte versuch es noch einmal.' };
  }
  redirect(`/gebucht/${newRef}?verschoben=1`);
}
