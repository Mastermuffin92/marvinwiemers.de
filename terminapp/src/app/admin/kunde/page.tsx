import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { listCustomerBookings } from '@/lib/booking';
import { canSeeCustomer, getNote } from '@/lib/customers';
import { formatDay, hm, utcToZoned } from '@/lib/time';
import NoteForm from './note-form';
import Answers from '../answers';

export default async function CustomerPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const user = await requireUser();
  const email = String((await searchParams).e ?? '').trim();
  if (!email || !(await canSeeCustomer(email, user.id, user.role === 'admin'))) notFound();
  const rows = await listCustomerBookings(email, user.id, user.role === 'admin');
  const note = await getNote(email);
  const at = (d: Date) => { const z = utcToZoned(new Date(d), user.timezone); return { day: formatDay(z.day), time: hm(z.minutes) }; };
  const now = Date.now();
  const done = rows.filter(b => b.status === 'confirmed' && new Date(b.end_at).getTime() < now).length;
  const cancelled = rows.filter(b => b.status === 'cancelled').length;

  return (
    <>
      <p className="small"><Link href="/admin">‹ Buchungen</Link></p>
      <h1>{rows[0]?.name ?? email}</h1>
      <p className="sub"><a href={`mailto:${email}`}>{email}</a> · {rows.length} {rows.length === 1 ? 'Buchung' : 'Buchungen'}
        {done > 0 && <> · {done} stattgefunden</>}{cancelled > 0 && <> · {cancelled} abgesagt</>}</p>
      <div className="grid2">
        <div className="card table-wrap">
          <h2>Termine</h2>
          {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>Keine Termine, die du sehen darfst.</p> : (
            <table>
              <thead><tr><th>Wann</th><th>Terminart</th><th>Angaben</th><th></th></tr></thead>
              <tbody>
                {rows.map(b => {
                  const s = at(b.start_at), e = at(b.end_at);
                  const past = new Date(b.end_at).getTime() < now;
                  return (
                    <tr key={b.id}>
                      <td><b>{s.day}</b> {s.time}–{e.time}</td>
                      <td><span className="dot" style={{ background: b.event_color }} />{b.event_title}</td>
                      <td><Answers b={b} empty /></td>
                      <td style={{ textAlign: 'right' }}>
                        {b.status === 'cancelled'
                          ? <span className="pill warn">{b.cancelled_by === 'customer' ? 'vom Kunden abgesagt' : 'abgesagt'}</span>
                          : <span className="pill grey">{past ? 'vorbei' : 'kommt'}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="card">
          <h2>Interne Notiz</h2>
          <NoteForm email={email} note={note?.note ?? ''} />
          {note && <p className="hint">Zuletzt geändert {formatDay(utcToZoned(new Date(note.updated_at), user.timezone).day)}
            {note.updated_by_name && <> von {note.updated_by_name}</>}.</p>}
        </div>
      </div>
    </>
  );
}
