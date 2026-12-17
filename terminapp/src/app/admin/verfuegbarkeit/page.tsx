import { requireUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { formatDay, formatRanges, hm, utcToZoned } from '@/lib/time';
import ConfirmButton from '../confirm-button';
import { deleteBlockAction, deleteOverrideAction } from './actions';
import { BlockForm, OverrideForm } from './extra-forms';
import ScheduleForm from './form';

export default async function AvailabilityPage() {
  const user = await requireUser();
  const rows = await query<{ weekday: number; start_min: number; end_min: number }>(
    'SELECT weekday, start_min, end_min FROM schedules WHERE user_id = $1 ORDER BY start_min', [user.id]);
  const byDay: Record<number, string> = {};
  for (let wd = 0; wd <= 6; wd++) {
    byDay[wd] = formatRanges(rows.filter(r => r.weekday === wd).map(r => [r.start_min, r.end_min] as [number, number]));
  }
  const today = utcToZoned(new Date(), user.timezone).day;
  const ovRows = await query<{ day: string; start_min: number | null; end_min: number | null }>(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, start_min, end_min FROM date_overrides
     WHERE user_id = $1 AND day >= $2::date ORDER BY day, start_min`, [user.id, today]);
  const overrides = new Map<string, [number, number][]>();
  for (const o of ovRows) {
    if (!overrides.has(o.day)) overrides.set(o.day, []);
    if (o.start_min !== null) overrides.get(o.day)!.push([o.start_min, o.end_min!]);
  }
  const blocks = await query<{ id: number; start: Date; end: Date; title: string }>(
    `SELECT id, lower(span) AS start, upper(span) AS "end", title FROM blocks WHERE user_id = $1 AND upper(span) > now() ORDER BY lower(span)`, [user.id]);
  const at = (d: Date) => { const z = utcToZoned(new Date(d), user.timezone); return `${formatDay(z.day)} ${hm(z.minutes)}`; };

  return (
    <>
      <h1>Verfügbarkeit</h1>
      <p className="sub">Nur in diesen Zeiten entstehen freie Slots – abzüglich Buchungen samt Puffer, Blockern und Terminen aus deinen Kalendern.</p>
      <div className="grid2">
        <div className="card"><h2>Wochenplan</h2><ScheduleForm byDay={byDay} timezone={user.timezone} /></div>
        <div className="note">
          <b>So trägst du Zeiten ein:</b> <code>09:00-12:00, 13:00-17:00</code><br />
          Leer lassen = an diesem Tag nicht buchbar.<br /><br />
          <b>Ausnahmen</b> ersetzen den Wochenplan an einem einzelnen Tag (z. B. Samstag ausnahmsweise 10–14 Uhr oder Feiertag frei).<br /><br />
          <b>Blocker</b> sperren einen beliebigen Zeitraum, auch über mehrere Tage (z. B. Urlaub).
        </div>
      </div>

      <div className="grid2 even" style={{ marginTop: 18 }}>
        <div className="card">
          <h2>Ausnahmen für einzelne Tage</h2>
          <OverrideForm today={today} />
          {overrides.size > 0 && <ul className="plain-list">
            {[...overrides].map(([day, r]) => (
              <li key={day}><span><b>{formatDay(day)}</b> {r.length ? formatRanges(r) : <span className="pill warn">nicht buchbar</span>}</span>
                <form action={deleteOverrideAction}><input type="hidden" name="day" value={day} /><button className="btn danger sm">Entfernen</button></form></li>
            ))}
          </ul>}
        </div>
        <div className="card">
          <h2>Blocker</h2>
          <BlockForm today={today} />
          {blocks.length > 0 && <ul className="plain-list">
            {blocks.map(b => (
              <li key={b.id}><span><b>{b.title || 'Blocker'}</b><br /><span className="small muted">{at(b.start)} – {at(b.end)}</span></span>
                <form action={deleteBlockAction}><input type="hidden" name="id" value={b.id} />
                  <ConfirmButton className="btn danger sm" message="Blocker entfernen? Die Zeit wird wieder buchbar.">Entfernen</ConfirmButton></form></li>
            ))}
          </ul>}
        </div>
      </div>
    </>
  );
}
