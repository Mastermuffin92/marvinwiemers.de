import { requireUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { formatRanges } from '@/lib/time';
import ScheduleForm from './form';

export default async function AvailabilityPage() {
  const user = await requireUser();
  const rows = await query<{ weekday: number; start_min: number; end_min: number }>(
    'SELECT weekday, start_min, end_min FROM schedules WHERE user_id = $1 ORDER BY start_min', [user.id]);
  const byDay: Record<number, string> = {};
  for (let wd = 0; wd <= 6; wd++) {
    byDay[wd] = formatRanges(rows.filter(r => r.weekday === wd).map(r => [r.start_min, r.end_min] as [number, number]));
  }
  return (
    <>
      <h1>Verfügbarkeit</h1>
      <p className="sub">Nur in diesen Zeiten entstehen freie Slots – abzüglich bestehender Buchungen samt Puffer.</p>
      <div className="grid2">
        <div className="card"><ScheduleForm byDay={byDay} timezone={user.timezone} /></div>
        <div className="note">
          <b>So trägst du Zeiten ein:</b> <code>09:00-12:00, 13:00-17:00</code><br />
          Leer lassen = an diesem Tag nicht buchbar.<br /><br />
          Einzelne freie Tage, Blocker und das Auslesen deiner anderen Kalender kommen in den nächsten Stufen.
        </div>
      </div>
    </>
  );
}
