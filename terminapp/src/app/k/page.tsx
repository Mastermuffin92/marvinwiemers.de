import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { allowedTypeIds, codeFromCookie } from '@/lib/codes';
import { query } from '@/lib/db';
import { leaveCodeAction } from './actions';

export const metadata: Metadata = { title: 'Termin buchen' };

export default async function CodeHome() {
  const code = await codeFromCookie();
  if (!code) redirect('/');
  const ids = await allowedTypeIds(code.id);
  const types = await query<{ slug: string; title: string; duration: number; location: string; color: string; host_name: string }>(
    `SELECT e.slug, e.title, e.duration, e.location, e.color, CASE WHEN e.host_mode = 'single' THEN u.name ELSE 'Team' END AS host_name FROM event_types e JOIN users u ON u.id = e.host_id
     WHERE e.id = ANY($1) AND NOT e.archived ORDER BY e.title`, [ids]);
  return (
    <main className="public">
      <div className="card">
        <h1>Hallo {code.name}</h1>
        <p className="meta-line">Was möchtest du buchen?</p>
        {types.length === 0 ? <div className="note">Für deinen Code ist gerade keine Terminart freigegeben.</div> : (
          <div className="stack" style={{ gap: 10 }}>
            {types.map(t => (
              <Link key={t.slug} href={`/k/${t.slug}`} className="type" style={{ ['--c' as string]: t.color }}>
                <h3>{t.title}</h3><span className="small muted">{t.duration} Min.{t.location ? ` · ${t.location}` : ''} · {t.host_name}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
      <form action={leaveCodeAction} className="foot"><button className="linklike">Anderen Code eingeben</button></form>
    </main>
  );
}
