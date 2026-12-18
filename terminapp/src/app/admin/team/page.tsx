import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { publicUrl } from '@/lib/url';
import { setRoleAction, toggleActiveAction } from './actions';
import { AddMemberForm, ResetPasswordButton } from './forms';

export const metadata: Metadata = { title: 'Team' };

export default async function TeamPage() {
  const me = await requireUser();
  if (me.role !== 'admin') redirect('/admin');
  const users = await query<{ id: number; name: string; email: string; role: string; active: boolean; upcoming: number; types: number }>(
    `SELECT u.id, u.name, u.email, u.role, u.active,
       (SELECT count(*)::int FROM booking_hosts bh JOIN bookings b ON b.id = bh.booking_id WHERE bh.user_id = u.id AND bh.confirmed AND b.start_at > now()) AS upcoming,
       (SELECT count(*)::int FROM event_type_hosts x JOIN event_types e ON e.id = x.event_type_id WHERE x.user_id = u.id AND NOT e.archived) AS types
     FROM users u ORDER BY u.active DESC, u.name`);
  const loginUrl = `${await publicUrl()}/login`;

  return (
    <>
      <h1>Team</h1>
      <p className="sub">Jede Person hat eigene Verfügbarkeit, Kalender und Buchungen. Gemeinsame Terminarten (reihum oder gemeinsam) stellst du in der Terminart ein.</p>
      <div className="grid2">
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Person</th><th>Rolle</th><th>Kommende Termine</th><th></th></tr></thead>
            <tbody>{users.map(u => (
              <tr key={u.id} style={u.active ? undefined : { opacity: .55 }}>
                <td><b>{u.name}</b>{u.id === me.id && <span className="small muted"> (du)</span>}<br /><span className="small muted">{u.email}</span></td>
                <td>{u.role === 'admin' ? <span className="pill">Admin</span> : <span className="pill grey">Mitglied</span>}{!u.active && <> <span className="pill warn">gesperrt</span></>}</td>
                <td className="small" data-label="Kommende Termine:">{u.upcoming} · {u.types} Terminart(en)</td>
                <td style={{ textAlign: 'right' }}>
                  {u.id !== me.id && <div className="stack" style={{ gap: 6, alignItems: 'flex-end' }}>
                    <ResetPasswordButton id={u.id} name={u.name} loginUrl={loginUrl} />
                    <form action={setRoleAction}><input type="hidden" name="id" value={u.id} />
                      <button className="btn ghost sm">{u.role === 'admin' ? 'Zum Mitglied machen' : 'Zum Admin machen'}</button></form>
                    <form action={toggleActiveAction}><input type="hidden" name="id" value={u.id} />
                      <button className={u.active ? 'btn danger sm' : 'btn ghost sm'}>{u.active ? 'Sperren' : 'Entsperren'}</button></form>
                  </div>}
                </td>
              </tr>
            ))}</tbody>
          </table>
          <p className="small muted" style={{ margin: '10px 0 0' }}>Gesperrte Personen können sich nicht anmelden und werden bei „reihum“/„gemeinsam“ nicht mehr eingeplant. Bestehende Buchungen bleiben.</p>
        </div>
        <div className="card"><h2>Person hinzufügen</h2><AddMemberForm loginUrl={loginUrl} /></div>
      </div>
    </>
  );
}
