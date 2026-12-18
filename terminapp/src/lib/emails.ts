// E-Mail-Texte und das Einstellen in den Ausgang (Tabelle `emails`).
// Die Texte werden beim Einstellen fertig erzeugt; der Hintergrund-Versand
// schickt sie nur noch ab.
import type { PoolClient } from 'pg';
import { buildIcs } from './ics';
import { enqueuePush, type PushMessage } from './push';
import { formatDateTimeLong, formatDay, hm, utcToZoned } from './time';

type Db = Pick<PoolClient, 'query'>;

export type MailKind =
  | 'confirm_customer' | 'new_host'
  | 'reminder_customer' | 'reminder_host'
  | 'cancel_customer' | 'cancel_host'
  | 'reschedule_customer' | 'reschedule_host'
  | 'sync_error' | 'write_error' | 'backup_error' | 'test';

export interface MailBooking {
  id: number; host_id: number; ref: string; start_at: Date; end_at: Date; name: string; email: string; note: string; via: string;
  answers?: { q: string; a: string }[];
  cancel_reason: string; cancelled_by: string | null; ical_uid: string | null; ical_seq: number;
  event_title: string; location: string; host_name: string; host_email: string; host_timezone: string;
  notify_host: boolean; cancel_cutoff_h: number; allow_customer_cancel: boolean; allow_customer_reschedule: boolean;
  /** alle beteiligten Gastgeber (bei „gemeinsam“ mehrere) */
  hosts: { id: number; email: string; notify_host: boolean }[];
}

export async function loadMailBooking(db: Db, id: number): Promise<MailBooking> {
  const r = await db.query(
    `SELECT b.id, b.host_id, b.ref, b.start_at, b.end_at, b.name, b.email, b.note, b.answers, b.via, b.cancel_reason, b.cancelled_by, b.ical_uid, b.ical_seq,
            e.title AS event_title, e.location, u.email AS host_email, u.timezone AS host_timezone,
            (SELECT string_agg(h.name, ' & ' ORDER BY h.name) FROM booking_hosts bh JOIN users h ON h.id = bh.user_id WHERE bh.booking_id = b.id) AS host_name,
            (SELECT COALESCE(json_agg(json_build_object('id', h.id, 'email', h.email, 'notify_host', h.notify_host) ORDER BY h.id), '[]')
               FROM booking_hosts bh JOIN users h ON h.id = bh.user_id WHERE bh.booking_id = b.id AND h.active) AS hosts,
            u.notify_host, u.cancel_cutoff_h, u.allow_customer_cancel, u.allow_customer_reschedule
     FROM bookings b JOIN event_types e ON e.id = b.event_type_id JOIN users u ON u.id = b.host_id WHERE b.id = $1`, [id]);
  if (!r.rows[0]) throw new Error(`Buchung ${id} nicht gefunden`);
  return r.rows[0] as MailBooking;
}

export const baseUrl = () => (process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/+$/, '');
export const manageUrl = (ref: string) => `${baseUrl()}/gebucht/${ref}`;

function when(b: MailBooking) {
  const end = hm(utcToZoned(new Date(b.end_at), b.host_timezone).minutes);
  return `${formatDateTimeLong(new Date(b.start_at), b.host_timezone)} – ${end} Uhr`;
}

function details(b: MailBooking) {
  return [
    `Termin:  ${b.event_title} bei ${b.host_name}`,
    `Wann:    ${when(b)}`,
    ...(b.location ? [`Wo:      ${b.location}`] : []),
  ].join('\n');
}

function customerDetails(b: MailBooking) {
  return [
    `Kunde:   ${b.name} <${b.email}>`,
    `Termin:  ${b.event_title}`,
    `Wann:    ${when(b)}`,
    `Über:    ${b.via}`,
    ...(b.answers ?? []).map(x => `${x.q}: ${x.a}`),
    ...(b.note ? [`Nachricht: ${b.note}`] : []),
  ].join('\n');
}

function selfServiceLine(b: MailBooking, now: Date) {
  // Frist schon vorbei (z. B. bei der Erinnerung)? Dann nicht anbieten, was die Seite ablehnen würde.
  if (now.getTime() > new Date(b.start_at).getTime() - b.cancel_cutoff_h * 3_600_000) {
    return `Du kannst nicht? Bitte sag ${b.host_name} direkt Bescheid.`;
  }
  const can = [b.allow_customer_cancel && 'absagen', b.allow_customer_reschedule && 'verschieben'].filter(Boolean).join(' oder ');
  if (!can) return `Du kannst nicht? Bitte sag ${b.host_name} direkt Bescheid.`;
  const cutoff = b.cancel_cutoff_h > 0 ? ` (bis ${b.cancel_cutoff_h} Stunden vorher)` : '';
  return `Du kannst nicht? Hier kannst du den Termin ${can}${cutoff}:\n${manageUrl(b.ref)}`;
}

const sign = 'Diese E-Mail wurde automatisch verschickt.';

const ics = (b: MailBooking, cancelled = false) => buildIcs({
  uid: b.ical_uid ?? b.ref, start: new Date(b.start_at), end: new Date(b.end_at),
  summary: `${b.event_title} bei ${b.host_name}`, location: b.location, cancelled, sequence: b.ical_seq + (cancelled ? 1 : 0),
});

export interface Mail { kind: MailKind; to: string; subject: string; text: string; ics?: string }

/** Erzeugt die E-Mail einer bestimmten Art. `null`, wenn sie nach den Einstellungen nicht verschickt wird. */
export function render(kind: MailKind, b: MailBooking, extra: { oldStart?: Date } = {}, now = new Date()): Mail | null {
  const hi = `Hallo ${b.name},`;
  const reason = b.cancel_reason ? `\nGrund: ${b.cancel_reason}\n` : '';
  switch (kind) {
    case 'confirm_customer':
      return {
        kind, to: b.email, subject: `Termin bestätigt: ${when(b)}`, ics: ics(b),
        text: `${hi}\n\ndein Termin ist gebucht.\n\n${details(b)}\n\nDie Kalenderdatei hängt an.\n\n${selfServiceLine(b, now)}\n\n${sign}`,
      };
    case 'reschedule_customer':
      return {
        kind, to: b.email, subject: `Termin verschoben: ${when(b)}`, ics: ics(b),
        text: `${hi}\n\ndein Termin wurde verschoben${extra.oldStart ? ` (vorher: ${formatDateTimeLong(extra.oldStart, b.host_timezone)})` : ''}.\n\n${details(b)}\n\nDie aktualisierte Kalenderdatei hängt an. Falls dein Kalender danach zwei Einträge zeigt, lösch bitte den alten.\n\n${selfServiceLine(b, now)}\n\n${sign}`,
      };
    case 'reminder_customer':
      return {
        kind, to: b.email, subject: `Erinnerung: ${b.event_title} am ${when(b)}`,
        text: `${hi}\n\nkurze Erinnerung an deinen Termin.\n\n${details(b)}\n\n${selfServiceLine(b, now)}\n\n${sign}`,
      };
    case 'cancel_customer':
      return {
        kind, to: b.email, subject: `Termin abgesagt: ${when(b)}`, ics: ics(b, true),
        text: b.cancelled_by === 'customer'
          ? `${hi}\n\ndu hast deinen Termin abgesagt.\n\n${details(b)}\n\n${sign}`
          : `${hi}\n\n${b.host_name} musste deinen Termin leider absagen.\n${reason}\n${details(b)}\n\nBei Fragen antworte einfach auf diese E-Mail oder melde dich direkt bei ${b.host_name}.\n\n${sign}`,
      };
    case 'new_host':
      if (!b.notify_host) return null;
      return { kind, to: b.host_email, subject: `Neue Buchung: ${b.name}, ${when(b)}`, ics: ics(b), text: `Neue Buchung:\n\n${customerDetails(b)}\n\n${baseUrl()}/admin\n\n${sign}` };
    case 'reschedule_host':
      if (!b.notify_host) return null;
      return { kind, to: b.host_email, subject: `Verschoben: ${b.name}, jetzt ${when(b)}`, ics: ics(b),
        text: `${b.name} hat den Termin verschoben${extra.oldStart ? ` (vorher: ${formatDateTimeLong(extra.oldStart, b.host_timezone)})` : ''}.\n\n${customerDetails(b)}\n\n${baseUrl()}/admin\n\n${sign}` };
    case 'cancel_host':
      if (!b.notify_host) return null;
      return { kind, to: b.host_email, subject: `Abgesagt: ${b.name}, ${when(b)}`, ics: ics(b, true),
        text: `${b.name} hat den Termin abgesagt. Der Slot ist wieder frei.\n\n${customerDetails(b)}\n\n${sign}` };
    case 'reminder_host':
      return { kind, to: b.host_email, subject: `Gleich: ${b.event_title} mit ${b.name}, ${when(b)}`,
        text: `Erinnerung an deinen Termin.\n\n${customerDetails(b)}\n\n${sign}` };
    case 'sync_error':
    case 'write_error':
    case 'backup_error':
    case 'test':
      return null;
  }
}

export async function enqueueMail(db: Db, mail: Mail, bookingId: number | null) {
  await db.query(
    `INSERT INTO emails (booking_id, kind, to_addr, subject, body_text, ics) VALUES ($1, $2, $3, $4, $5, $6)`,
    [bookingId, mail.kind, mail.to, mail.subject, mail.text, mail.ics ?? null]);
}

/** Lädt die Buchung, erzeugt die genannten E-Mails und stellt sie in den Ausgang. */
/** Kurzfassung für Push-Benachrichtigungen. Wer bekommt was: Gastgeber-Geräte bzw. Geräte, die der Kunde für diese Buchung angemeldet hat. */
function pushFor(kind: MailKind, b: MailBooking): { to: 'host' | 'customer'; msg: PushMessage } | null {
  const z = utcToZoned(new Date(b.start_at), b.host_timezone);
  const short = `${formatDay(z.day)} ${hm(z.minutes)} Uhr`;
  const admin = `${baseUrl()}/admin`, manage = manageUrl(b.ref);
  switch (kind) {
    case 'new_host': return { to: 'host', msg: { title: `Neue Buchung: ${b.name}`, body: `${b.event_title} · ${short}`, url: admin } };
    case 'reschedule_host': return { to: 'host', msg: { title: `Verschoben: ${b.name}`, body: `Jetzt ${short} · ${b.event_title}`, url: admin } };
    case 'cancel_host': return { to: 'host', msg: { title: `Abgesagt: ${b.name}`, body: `${short} ist wieder frei`, url: admin } };
    case 'reminder_host': return { to: 'host', msg: { title: `Gleich: ${b.event_title}`, body: `mit ${b.name} · ${short}`, url: admin } };
    case 'reminder_customer': return { to: 'customer', msg: { title: `Erinnerung: ${b.event_title}`, body: `${short} bei ${b.host_name}${b.location ? ' · ' + b.location : ''}`, url: manage } };
    case 'cancel_customer':
      return b.cancelled_by === 'host' ? { to: 'customer', msg: { title: 'Termin abgesagt', body: `${b.host_name} musste ${short} absagen.`, url: manage } } : null;
    default: return null;
  }
}

const HOST_KINDS: MailKind[] = ['new_host', 'reschedule_host', 'cancel_host', 'reminder_host'];

/**
 * Stellt E-Mails (und Pushes) zu einer Buchung in den Ausgang.
 * Gastgeber-Nachrichten gehen an alle beteiligten Gastgeber – oder mit `onlyHost` nur an einen (Erinnerungen).
 */
export async function enqueueFor(db: Db, bookingId: number, kinds: MailKind[], extra: { oldStart?: Date; onlyHost?: number } = {}, now = new Date()) {
  const b = await loadMailBooking(db, bookingId);
  for (const k of kinds) {
    const recipients = HOST_KINDS.includes(k)
      ? b.hosts.filter(h => !extra.onlyHost || h.id === extra.onlyHost).map(h => ({ ...b, host_id: h.id, host_email: h.email, notify_host: h.notify_host }))
      : [b];
    for (const r of recipients) {
      const m = render(k, r, extra, now);
      if (m) await enqueueMail(db, m, bookingId);
      const p = pushFor(k, r);
      if (p) await enqueuePush(db, p.to === 'host' ? { userId: r.host_id } : { bookingId }, p.msg);
    }
  }
}
