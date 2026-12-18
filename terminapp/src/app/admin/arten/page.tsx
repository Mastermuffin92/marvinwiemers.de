import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import type { EventType } from '@/lib/booking';
import { query } from '@/lib/db';

export default async function TypesPage() {
  const user = await requireUser();
  const types = await query<EventType & { links: number }>(
    `SELECT e.*, (SELECT count(*)::int FROM private_links l WHERE l.event_type_id = e.id AND l.revoked_at IS NULL AND l.used < l.max_uses AND l.expires_at > now()) AS links
     FROM event_types e WHERE can_manage_type(e.id, $1) AND NOT e.archived ORDER BY e.created_at`, [user.id]);
  return (
    <>
      <h1>Terminarten</h1>
      <p className="sub">Jede Terminart hat eigene Dauer, Puffer und Regeln.</p>
      {types.length === 0 ? (
        <div className="card"><p style={{ marginTop: 0 }}>Noch keine Terminart. Lege eine an, damit Kunden etwas buchen können.</p>
          <Link className="btn" href="/admin/arten/neu">Erste Terminart anlegen</Link></div>
      ) : (
        <ul className="card type-list">
          {types.map(t => (
            <li key={t.id}><Link href={`/admin/arten/${t.id}`}>
              <span className="dot" style={{ background: t.color }} aria-hidden />
              <span className="type-title">{t.title}</span>
              <span className="type-meta">
                {t.duration} Min. · Puffer {t.buffer_before}/{t.buffer_after}
                {t.host_mode === 'round_robin' && ' · reihum'}{t.host_mode === 'collective' && ' · gemeinsam'}
              </span>
              {t.access === 'link'
                ? <span className="pill grey">Privater Link · {t.links} gültig</span>
                : <span className="pill grey">Öffentlich</span>}
            </Link></li>
          ))}
        </ul>
      )}
      {types.length > 0 && <p style={{ marginTop: 16 }}><Link className="btn ghost" href="/admin/arten/neu">Neue Terminart</Link></p>}
    </>
  );
}
