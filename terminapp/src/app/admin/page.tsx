import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { listBookings } from '@/lib/booking';
import { query } from '@/lib/db';
import { formatDay, hm, utcToZoned } from '@/lib/time';
import { notesFor, normEmail } from '@/lib/customers';
import { cancelBookingAction } from './actions';
import Answers from './answers';

const short = (t: string) => (t.length > 80 ? t.slice(0, 80).trimEnd() + ' …' : t);

const FILTERS = { upcoming: 'Kommende', past: 'Vergangene', cancelled: 'Abgesagte' } as const;
type Filter = keyof typeof FILTERS;

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ f?: string; alle?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const f: Filter = sp.f && sp.f in FILTERS ? (sp.f as Filter) : 'upcoming';
  const all = user.role === 'admin' && sp.alle === '1';
  const rows = await listBookings(user.id, f, all);
  const notes = await notesFor(rows.map(b => b.email));
  const team = (await query<{ n: number }>('SELECT count(*)::int AS n FROM users WHERE active'))[0].n > 1;
  const href = (k: Filter, a = all) => { const q = [k !== 'upcoming' && `f=${k}`, a && 'alle=1'].filter(Boolean).join('&'); return q ? `/admin?${q}` : '/admin'; };
  const at = (d: Date) => { const z = utcToZoned(new Date(d), user.timezone); return { day: formatDay(z.day), time: hm(z.minutes) }; };

  return (
    <>
      <h1>Buchungen</h1>
      <p className="sub">Absagen gibt den Slot sofort wieder frei, der Kunde bekommt automatisch eine E-Mail.</p>
      <nav className="tabs" aria-label="Filter">
        {(Object.keys(FILTERS) as Filter[]).map(k =>
          <Link key={k} href={href(k)} className={k === f ? 'on' : ''}>{FILTERS[k]}</Link>)}
        <Link href={all ? '/admin/woche?alle=1' : '/admin/woche'}>Woche</Link>
        {team && user.role === 'admin' && <Link href={href(f, !all)} style={{ marginLeft: 'auto' }}>{all ? 'Nur meine' : 'Ganzes Team'}</Link>}
      </nav>
      <div className="card table-wrap">
        {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>
          {f === 'upcoming' ? <>Noch keine kommenden Termine. Erzeuge unter <Link href="/admin/links">Private Links</Link> einen Link und schick ihn an deinen ersten Kunden.</> : 'Nichts gefunden.'}
        </p> : (
          <table>
            <thead><tr><th>Wann</th><th>Terminart</th>{team && <th>Gastgeber</th>}<th>Kunde</th><th>Gebucht über</th><th></th></tr></thead>
            <tbody>
              {rows.map(b => {
                const s = at(b.start_at), e = at(b.end_at);
                return (
                  <tr key={b.id}>
                    <td><b>{s.day}</b> {s.time}–{e.time}</td>
                    <td><span className="dot" style={{ background: b.event_color }} />{b.event_title}</td>
                    {team && <td className="small">{b.host_name}</td>}
                    <td><Link href={`/admin/kunde?e=${encodeURIComponent(b.email)}`}><b>{b.name}</b></Link><br />
                      <a className="small" href={`mailto:${b.email}`}>{b.email}</a>
                      {notes.has(normEmail(b.email)) && <div className="small note-line" title={notes.get(normEmail(b.email))}>
                        <span className="pill grey">Notiz</span> {short(notes.get(normEmail(b.email))!)}</div>}
                      <Answers b={b} inline /></td>
                    <td><span className="pill grey">{b.via}</span></td>
                    <td style={{ textAlign: 'right' }}>
                      {b.status === 'confirmed' && f === 'upcoming' && (
                        <details className="cancel">
                          <summary className="btn danger sm">Absagen</summary>
                          <form action={cancelBookingAction}>
                            <input type="hidden" name="id" value={b.id} />
                            <label className="f" htmlFor={`r${b.id}`}>Grund für {b.name} (optional)</label>
                            <input id={`r${b.id}`} name="reason" type="text" maxLength={500} placeholder="z. B. krank" />
                            <button className="btn danger sm">Absagen &amp; Kunde informieren</button>
                          </form>
                        </details>
                      )}
                      {b.status === 'cancelled' && <>
                        <span className="pill warn">{b.cancelled_by === 'customer' ? 'vom Kunden abgesagt' : 'abgesagt'}</span>
                        {b.cancel_reason && <div className="small muted">{b.cancel_reason}</div>}
                      </>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
