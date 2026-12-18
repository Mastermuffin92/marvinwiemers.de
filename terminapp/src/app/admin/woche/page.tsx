import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { listBookingsBetween } from '@/lib/booking';
import { query } from '@/lib/db';
import { addDays, hm, parseDay, utcToZoned, weekdayShort, weekday, zonedToUtc } from '@/lib/time';
import { buildWeek, mondayOf, type WeekInput, type WeekItem } from '@/lib/week';

const HOUR_PX = 44;
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

function rangeLabel(monday: string) {
  const a = parseDay(monday), b = parseDay(addDays(monday, 6));
  if (a.m === b.m) return `${a.d}.–${b.d}. ${MONTHS[b.m - 1]} ${b.y}`;
  return `${a.d}. ${MONTHS[a.m - 1]}${a.y !== b.y ? ' ' + a.y : ''} – ${b.d}. ${MONTHS[b.m - 1]} ${b.y}`;
}
const timeOf = (it: WeekItem) => `${it.cutStart ? '…' : hm(it.from)}–${it.cutEnd ? '…' : hm(it.to)}`;
const ITEM_LABEL = { booking: '', block: 'Blocker', busy: 'Kalender' } as const;

export default async function WeekPage({ searchParams }: { searchParams: Promise<{ w?: string; alle?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const tz = user.timezone;
  const today = utcToZoned(new Date(), tz).day;
  const monday = mondayOf(sp.w && /^\d{4}-\d{2}-\d{2}$/.test(sp.w) && !Number.isNaN(Date.parse(sp.w)) ? sp.w : today);
  const all = user.role === 'admin' && sp.alle === '1';
  const team = (await query<{ n: number }>('SELECT count(*)::int AS n FROM users WHERE active'))[0].n > 1;
  const from = zonedToUtc(monday, 0, tz), to = zonedToUtc(addDays(monday, 7), 0, tz);

  const [bookings, blocks, busy, schedule, ov] = await Promise.all([
    listBookingsBetween(user.id, from, to, all),
    query<{ start: Date; end: Date; title: string }>(
      `SELECT lower(span) AS start, upper(span) AS "end", title FROM blocks WHERE user_id = $1 AND span && tstzrange($2, $3)`, [user.id, from, to]),
    query<{ start: Date; end: Date; name: string }>(
      `SELECT lower(t.span) AS start, upper(t.span) AS "end", s.name FROM busy_times t JOIN cal_sources s ON s.id = t.source_id
       WHERE s.user_id = $1 AND s.check_conflicts AND t.span && tstzrange($2, $3)`, [user.id, from, to]),
    query<{ weekday: number; startMin: number; endMin: number }>(
      'SELECT weekday, start_min AS "startMin", end_min AS "endMin" FROM schedules WHERE user_id = $1', [user.id]),
    query<{ day: string; start_min: number | null; end_min: number | null }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, start_min, end_min FROM date_overrides WHERE user_id = $1 AND day BETWEEN $2::date AND $3::date`,
      [user.id, monday, addDays(monday, 6)]),
  ]);
  const overrides: Record<string, [number, number][]> = {};
  for (const o of ov) {
    overrides[o.day] ??= [];
    if (o.start_min !== null && o.end_min !== null) overrides[o.day].push([o.start_min, o.end_min]);
  }
  const items: WeekInput[] = [
    ...bookings.map(b => ({ kind: 'booking' as const, start: new Date(b.start_at), end: new Date(b.end_at), title: b.name,
      sub: b.event_title + (all || (team && b.host_name.includes('&')) ? ' · ' + b.host_name : ''), color: b.event_color,
      href: `/admin/kunde?e=${encodeURIComponent(b.email)}` })),
    ...blocks.map(b => ({ kind: 'block' as const, start: new Date(b.start), end: new Date(b.end), title: b.title || 'Blocker', href: '/admin/verfuegbarkeit' })),
    ...busy.map(b => ({ kind: 'busy' as const, start: new Date(b.start), end: new Date(b.end), title: 'Belegt', sub: b.name })),
  ];
  const week = buildWeek({ monday, tz, items, schedule, overrides });
  const span = week.toMin - week.fromMin;
  const px = (min: number) => ((Math.min(Math.max(min, week.fromMin), week.toMin) - week.fromMin) / 60) * HOUR_PX;
  const hours = Array.from({ length: span / 60 + 1 }, (_, i) => week.fromMin + i * 60);
  const nowZ = utcToZoned(new Date(), tz);
  const q = (w: string, a = all) => { const p = [w !== mondayOf(today) && `w=${w}`, a && 'alle=1'].filter(Boolean).join('&'); return p ? `/admin/woche?${p}` : '/admin/woche'; };
  const count = bookings.length;

  return (
    <>
      <h1>Woche</h1>
      <p className="sub">{rangeLabel(monday)} · {count === 0 ? 'keine Termine' : count === 1 ? '1 Termin' : `${count} Termine`}</p>
      <nav className="tabs" aria-label="Ansicht">
        <Link href="/admin">Liste</Link>
        <Link href={q(monday)} className="on">Woche</Link>
        {team && user.role === 'admin' && <Link href={q(monday, !all)} style={{ marginLeft: 'auto' }}>{all ? 'Nur meine' : 'Ganzes Team'}</Link>}
      </nav>
      <div className="week-nav">
        <Link className="btn ghost sm" href={q(addDays(monday, -7))} aria-label="Vorherige Woche">‹</Link>
        <Link className="btn ghost sm" href={q(mondayOf(today))} aria-current={monday === mondayOf(today) ? 'true' : undefined}>Diese Woche</Link>
        <Link className="btn ghost sm" href={q(addDays(monday, 7))} aria-label="Nächste Woche">›</Link>
        <span className="week-legend small muted">
          <span><i className="lg booking" /> Buchung</span><span><i className="lg block" /> Blocker</span>
          <span><i className="lg busy" /> aus deinem Kalender</span><span><i className="lg closed" /> keine Arbeitszeit</span>
        </span>
      </div>

      {/* Raster (ab Tablet-Breite) */}
      <div className="card week" style={{ ['--rows' as string]: `${(span / 60) * HOUR_PX}px` }}>
        <div className="week-head">
          <div />
          {week.days.map(d => {
            const { d: dd, m } = parseDay(d.day);
            return <div key={d.day} className={d.day === today ? 'today' : ''}>{weekdayShort(weekday(d.day))} <b>{dd}.{m}.</b></div>;
          })}
        </div>
        <div className="week-body">
          <div className="week-axis">{hours.slice(0, -1).map(h => <span key={h} style={{ top: px(h) }}>{hm(h)}</span>)}</div>
          {week.days.map(d => (
            <div key={d.day} className={`week-col${d.day === today ? ' today' : ''}`}>
              {hours.slice(1, -1).map(h => <i key={h} className="hl" style={{ top: px(h) }} />)}
              {d.open.map(([a, b], i) => <i key={i} className="open" style={{ top: px(a), height: px(b) - px(a) }} />)}
              {d.items.map((it, i) => (
                <ItemBox key={i} it={it} style={{
                  top: px(it.from), height: Math.max(px(it.to) - px(it.from), 18),
                  left: `calc(${(it.lane / it.lanes) * 100}% + 2px)`, width: `calc(${100 / it.lanes}% - 4px)`,
                }} />
              ))}
              {d.day === today && nowZ.minutes >= week.fromMin && nowZ.minutes <= week.toMin && <i className="now" style={{ top: px(nowZ.minutes) }} />}
            </div>
          ))}
        </div>
      </div>

      {/* Liste nach Tagen (Handy) */}
      <div className="week-agenda">
        {week.days.map(d => {
          const { d: dd, m } = parseDay(d.day);
          return (
            <section key={d.day} className={d.day === today ? 'today' : ''}>
              <h2>{weekdayShort(weekday(d.day))}, {dd}.{m}.{d.day === today && <span className="pill grey">heute</span>}</h2>
              {d.items.length === 0
                ? <p className="muted small">{d.open.length ? 'Keine Termine' : 'Keine Arbeitszeit'}</p>
                : <ul>{d.items.map((it, i) => (
                  <li key={i} className={it.kind}>
                    <span className="t">{it.from === 0 && it.to === 1440 ? 'ganztägig' : timeOf(it)}</span>
                    <span className="bar" style={it.color ? { background: it.color } : undefined} />
                    <span>{it.href ? <Link href={it.href}><b>{it.title}</b></Link> : <b>{it.title}</b>}
                      {(it.sub || ITEM_LABEL[it.kind]) && <span className="small muted"> · {it.sub || ITEM_LABEL[it.kind]}</span>}</span>
                  </li>))}</ul>}
            </section>
          );
        })}
      </div>
    </>
  );
}

function ItemBox({ it, style }: { it: WeekItem; style: React.CSSProperties }) {
  const label = `${it.title}${it.sub ? ' · ' + it.sub : ''}, ${timeOf(it)} Uhr`;
  const body = <>
    <b>{it.title}</b>
    <span>{it.from === 0 && it.to === 1440 ? 'ganztägig' : timeOf(it)}{it.sub && ` · ${it.sub}`}</span>
  </>;
  const cls = `wi ${it.kind}`;
  const st = it.color ? { ...style, ['--c' as string]: it.color } : style;
  return it.href
    ? <Link href={it.href} className={cls} style={st} title={label} aria-label={label}>{body}</Link>
    : <div className={cls} style={st} title={label}>{body}</div>;
}
