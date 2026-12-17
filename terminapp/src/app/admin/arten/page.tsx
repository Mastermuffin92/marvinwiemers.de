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
      <div className="types">
        {types.map(t => (
          <Link key={t.id} href={`/admin/arten/${t.id}`} className="type" style={{ '--c': t.color } as React.CSSProperties}>
            <h3>{t.title}</h3>
            <div className="meta">
              <span className="pill grey">{t.duration} Min.</span>
              <span className="pill grey">Puffer {t.buffer_before}/{t.buffer_after}</span>
              {t.access === 'link' ? <span className="pill">Nur privater Link · {t.links} gültig</span> : <span className="pill grey">Öffentlich</span>}
            </div>
          </Link>
        ))}
      </div>
      <p style={{ marginTop: 16 }}><Link className="btn ghost" href="/admin/arten/neu">+ Neue Terminart</Link></p>
    </>
  );
}
