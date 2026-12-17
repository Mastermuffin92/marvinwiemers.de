import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import type { EventType } from '@/lib/booking';
import { one, query } from '@/lib/db';
import { publicUrl } from '@/lib/url';
import { archiveEventTypeAction } from '../../actions';
import ConfirmButton from '../../confirm-button';
import EventTypeForm from './form';

export default async function EditTypePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ neu?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const isNew = id === 'neu';
  let t: EventType | null = null;
  if (!isNew) {
    if (!/^\d+$/.test(id)) notFound();
    t = await one<EventType>('SELECT * FROM event_types WHERE id = $1 AND can_manage_type(id, $2) AND NOT archived', [Number(id), user.id]);
    if (!t) notFound();
  }
  const base = await publicUrl();
  const team = await query<{ id: number; name: string }>('SELECT id, name FROM users WHERE active ORDER BY name');
  const hostIds = t ? (await query<{ user_id: number }>('SELECT user_id FROM event_type_hosts WHERE event_type_id = $1', [t.id])).map(r => r.user_id) : [];

  return (
    <>
      <p className="small"><Link href="/admin/arten">‹ Alle Terminarten</Link></p>
      <h1>{isNew ? 'Neue Terminart' : t!.title}</h1>
      <p className="sub">{isNew ? 'Lege fest, wie dieser Termin gebucht werden kann.' : 'Änderungen gelten sofort für alle neuen Buchungen.'}</p>
      {(await searchParams).neu && <div className="alert ok">Terminart angelegt. Jetzt unter <Link href="/admin/links">Private Links</Link> einen Link erzeugen.</div>}
      <div className="grid2">
        <div className="card"><EventTypeForm type={t} team={team} hostIds={hostIds} me={user.id} /></div>
        {t && (
          <div className="stack">
            <div className="card">
              <h2>Wie kommt man dran?</h2>
              {t.access === 'link'
                ? <p className="small" style={{ margin: 0 }}>Nur über <Link href="/admin/links">private Links</Link>. Es gibt <b>keine</b> öffentliche Adresse – wer sie errät, landet auf „nicht gefunden“.</p>
                : <p className="small" style={{ margin: 0 }}>Jeder mit dieser Adresse kann buchen:<br /><code>{base}/t/{t.slug}</code></p>}
            </div>
            <div className="card">
              <h2>Terminart entfernen</h2>
              <p className="small muted">Bestehende Buchungen bleiben erhalten. Links zu dieser Terminart funktionieren danach nicht mehr.</p>
              <form action={archiveEventTypeAction}>
                <input type="hidden" name="id" value={t.id} />
                <ConfirmButton className="btn danger sm" message={`„${t.title}“ entfernen? Links dazu werden ungültig.`}>Entfernen</ConfirmButton>
              </form>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
