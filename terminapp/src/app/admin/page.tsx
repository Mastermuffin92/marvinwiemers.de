import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { listBookings } from '@/lib/booking';
import { formatDay, hm, utcToZoned } from '@/lib/time';
import { cancelBookingAction } from './actions';

const FILTERS = { upcoming: 'Kommende', past: 'Vergangene', cancelled: 'Abgesagte' } as const;
type Filter = keyof typeof FILTERS;

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const f: Filter = sp.f && sp.f in FILTERS ? (sp.f as Filter) : 'upcoming';
  const rows = await listBookings(user.id, f);
  const at = (d: Date) => { const z = utcToZoned(new Date(d), user.timezone); return { day: formatDay(z.day), time: hm(z.minutes) }; };

  return (
    <>
      <h1>Buchungen</h1>
      <p className="sub">Absagen gibt den Slot sofort wieder frei, der Kunde bekommt automatisch eine E-Mail.</p>
      <nav className="tabs" aria-label="Filter">
        {(Object.keys(FILTERS) as Filter[]).map(k =>
          <Link key={k} href={k === 'upcoming' ? '/admin' : `/admin?f=${k}`} className={k === f ? 'on' : ''}>{FILTERS[k]}</Link>)}
      </nav>
      <div className="card table-wrap">
        {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>
          {f === 'upcoming' ? <>Noch keine kommenden Termine. Erzeuge unter <Link href="/admin/links">Private Links</Link> einen Link und schick ihn an deinen ersten Kunden.</> : 'Nichts gefunden.'}
        </p> : (
          <table>
            <thead><tr><th>Wann</th><th>Terminart</th><th>Kunde</th><th>Gebucht über</th><th></th></tr></thead>
            <tbody>
              {rows.map(b => {
                const s = at(b.start_at), e = at(b.end_at);
                return (
                  <tr key={b.id}>
                    <td><b>{s.day}</b> {s.time}–{e.time}</td>
                    <td><span className="dot" style={{ background: b.event_color }} />{b.event_title}</td>
                    <td>{b.name}<br /><a className="small" href={`mailto:${b.email}`}>{b.email}</a>
                      {b.note && <div className="small muted" style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>„{b.note}“</div>}</td>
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
