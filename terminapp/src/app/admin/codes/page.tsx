import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { formatDay, utcToZoned } from '@/lib/time';
import { publicUrl } from '@/lib/url';
import ConfirmButton from '../confirm-button';
import { deleteCodeAction, toggleCodeAction } from './actions';
import CodeCreateForm from './form';

export const metadata: Metadata = { title: 'Kunden-Codes' };

export default async function CodesPage() {
  const user = await requireUser();
  const types = await query<{ id: number; title: string; duration: number; access: string; host_mode: string }>('SELECT id, title, duration, access, host_mode FROM event_types WHERE can_manage_type(id, $1) AND NOT archived ORDER BY title', [user.id]);
  const codes = await query<{ id: number; name: string; email: string; active: boolean; uses: number; last_used_at: Date | null; types: string[] }>(
    `SELECT a.id, a.name, a.email, a.active, a.uses, a.last_used_at,
       COALESCE(array_agg(e.title ORDER BY e.title) FILTER (WHERE e.id IS NOT NULL), '{}') AS types
     FROM access_codes a LEFT JOIN access_code_types x ON x.code_id = a.id LEFT JOIN event_types e ON e.id = x.event_type_id
     WHERE a.user_id = $1 GROUP BY a.id ORDER BY a.active DESC, a.created_at DESC`, [user.id]);
  const base = await publicUrl();

  return (
    <>
      <h1>Kunden-Codes</h1>
      <p className="sub">Ein Code pro Stammkunde, beliebig oft nutzbar. Der Kunde gibt ihn auf der Startseite ein und sieht nur die Terminarten, die du freigibst. Für Einmal-Termine sind <b>Private Links</b> praktischer.</p>
      <div className="grid2">
        <div className="card table-wrap">
          {codes.length === 0 ? <p className="muted" style={{ margin: 0 }}>Noch keine Codes.</p> : (
            <table>
              <thead><tr><th>Kunde</th><th>Terminarten</th><th>Genutzt</th><th></th></tr></thead>
              <tbody>{codes.map(c => (
                <tr key={c.id} style={c.active ? undefined : { opacity: .55 }}>
                  <td><b>{c.name}</b>{c.email && <><br /><span className="small muted">{c.email}</span></>}</td>
                  <td className="small">{c.types.join(', ') || '–'}</td>
                  <td className="small" data-label="Genutzt:">{c.uses}×{c.last_used_at && <><br /><span className="muted">zuletzt {formatDay(utcToZoned(new Date(c.last_used_at), user.timezone).day)}</span></>}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <form action={toggleCodeAction} style={{ display: 'inline' }}><input type="hidden" name="id" value={c.id} />
                      <button className="btn ghost sm">{c.active ? 'Sperren' : 'Entsperren'}</button></form>{' '}
                    <form action={deleteCodeAction} style={{ display: 'inline' }}><input type="hidden" name="id" value={c.id} />
                      <ConfirmButton className="btn danger sm" message={`Code von ${c.name} löschen?`}>Löschen</ConfirmButton></form>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
        <div className="card"><h2>Neuer Code</h2>
          {types.length ? <CodeCreateForm types={types} baseUrl={base} /> : <p className="muted">Lege zuerst eine Terminart an.</p>}
        </div>
      </div>
    </>
  );
}
