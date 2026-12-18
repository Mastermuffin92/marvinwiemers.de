import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { allowedTypeIds, codeFromCookie } from '@/lib/codes';
import { one, query } from '@/lib/db';
import { leaveCodeAction } from './actions';

export const metadata: Metadata = { title: 'Termin buchen' };

export default async function CodeHome() {
  const code = await codeFromCookie();
  if (!code) redirect('/');
  const ids = await allowedTypeIds(code.id);
  const owner = await one<{ name: string }>("SELECT COALESCE(NULLIF(public_name, ''), name) AS name FROM users WHERE id = $1", [code.user_id]);
  const types = await query<{ slug: string; title: string; duration: number; location: string; color: string; host_name: string }>(
    `SELECT e.slug, e.title, e.duration, e.location, e.color, CASE WHEN e.host_mode = 'single' THEN u.name ELSE 'Team' END AS host_name FROM event_types e JOIN users u ON u.id = e.host_id
     WHERE e.id = ANY($1) AND NOT e.archived ORDER BY e.title`, [ids]);
  return (
    <main className="public">
      <div className="card">
        {owner && <div className="host">Termine bei {owner.name}</div>}
        <h1>Hallo {code.name}</h1>
        <p className="meta-line">Was möchtest du buchen?</p>
        {types.length === 0 ? <div className="note">Für deinen Code ist gerade keine Terminart freigegeben.</div> : (
          <ul className="pick-list">
            {types.map(t => (
              <li key={t.slug}><Link href={`/k/${t.slug}`}>
                <span><b>{t.title}</b><span className="muted">{t.duration} Minuten{t.location ? ` · ${t.location}` : ''} · {t.host_name}</span></span>
                <span aria-hidden="true" className="arrow">→</span>
              </Link></li>
            ))}
          </ul>
        )}
      </div>
      <form action={leaveCodeAction} className="foot"><button className="linklike">Anderen Code eingeben</button></form>
    </main>
  );
}
