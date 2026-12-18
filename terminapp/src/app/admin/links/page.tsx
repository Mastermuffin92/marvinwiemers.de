import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { linkProblem, type PrivateLink } from '@/lib/booking';
import { query } from '@/lib/db';
import { formatDay, utcToZoned } from '@/lib/time';
import { publicUrl } from '@/lib/url';
import { revokeLinkAction } from '../actions';
import ConfirmButton from '../confirm-button';
import CopyButton from './copy-button';
import NewLinkForm from './form';

export default async function LinksPage({ searchParams }: { searchParams: Promise<{ neu?: string; alle?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const base = await publicUrl();
  const types = await query<{ id: number; title: string; access: string; duration: number; host_mode: string }>(
    'SELECT id, title, access, duration, host_mode FROM event_types WHERE can_manage_type(id, $1) AND NOT archived ORDER BY created_at', [user.id]);
  const links = await query<PrivateLink & { event_title: string }>(
    `SELECT l.*, e.title AS event_title FROM private_links l JOIN event_types e ON e.id = l.event_type_id
     WHERE can_manage_type(e.id, $1) ORDER BY l.created_at DESC LIMIT 300`, [user.id]);
  const now = new Date();
  const shown = sp.alle ? links : links.filter(l => !linkProblem(l, now));
  const hidden = links.length - shown.length;
  const created = sp.neu ? links.find(l => l.token === sp.neu) : undefined;
  const url = (token: string) => `${base}/b/${token}`;
  const status = (l: PrivateLink) => {
    if (l.revoked_at) return <span className="pill warn">zurückgezogen</span>;
    if (l.used >= l.max_uses) return <span className="pill grey">verbraucht</span>;
    if (new Date(l.expires_at) < now) return <span className="pill warn">abgelaufen</span>;
    return <span className="pill">gültig</span>;
  };

  return (
    <>
      <h1>Private Links</h1>
      <p className="sub">Ein Link pro Person. Nach der eingestellten Zahl an Buchungen oder nach Ablauf ist er ungültig.</p>
      {created && (
        <div className="alert ok">
          <b>Link für {created.label} erstellt.</b> Schick ihn per WhatsApp oder E-Mail:
          <div className="row" style={{ marginTop: 8, alignItems: 'center' }}>
            <code style={{ flex: 1, padding: '8px 10px', background: 'var(--surface)' }}>{url(created.token)}</code>
            <CopyButton text={url(created.token)} primary />
          </div>
        </div>
      )}
      <div className="grid2">
        <div className="card table-wrap">
          {shown.length === 0 ? <p className="muted" style={{ margin: 0 }}>Keine gültigen Links. Erzeuge rechts einen neuen.</p> : (
            <table>
              <thead><tr><th>Für</th><th>Terminart</th><th>Genutzt</th><th>Gültig bis</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {shown.map(l => (
                  <tr key={l.id}>
                    <td><b>{l.label}</b></td>
                    <td>{l.event_title}</td>
                    <td data-label="Buchungen">{l.used} / {l.max_uses}</td>
                    <td data-label="gültig bis">{formatDay(utcToZoned(new Date(l.expires_at), user.timezone).day)}</td>
                    <td>{status(l)}</td>
                    <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                      {!linkProblem(l, now) && <>
                        <CopyButton text={url(l.token)} />{' '}
                        <form action={revokeLinkAction} style={{ display: 'inline' }}>
                          <input type="hidden" name="id" value={l.id} />
                          <ConfirmButton className="btn danger sm" message={`Link für ${l.label} zurückziehen? Er funktioniert dann sofort nicht mehr.`}>Zurückziehen</ConfirmButton>
                        </form>
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {hidden > 0 && <p className="small" style={{ margin: '12px 0 0' }}><Link href="/admin/links?alle=1">{hidden} benutzte oder abgelaufene Links anzeigen</Link></p>}
          {sp.alle && <p className="small" style={{ margin: '12px 0 0' }}><Link href="/admin/links">Nur gültige anzeigen</Link></p>}
        </div>
        <div className="card">
          <h2>Neuer Link</h2>
          {types.length === 0
            ? <p className="small muted">Lege zuerst eine <Link href="/admin/arten/neu">Terminart</Link> an.</p>
            : <NewLinkForm key={sp.neu ?? ''} types={types} />}
        </div>
      </div>
    </>
  );
}
