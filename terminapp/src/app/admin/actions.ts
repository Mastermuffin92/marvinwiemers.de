'use server';
import { parseQuestions } from '@/lib/questions';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { BookingError, cancelBooking } from '@/lib/booking';
import { sendMail } from '@/lib/mail';
import { one, query, transaction } from '@/lib/db';
import { isValidTimeZone, parseRanges } from '@/lib/time';
import { randomToken } from '@/lib/tokens';

type FormState = { error?: string; ok?: string } | null;

function int(form: FormData, name: string, label: string, min: number, max: number): number {
  const raw = String(form.get(name) ?? '').trim();
  const n = Number(raw);
  if (raw === '' || !Number.isInteger(n) || n < min || n > max) throw new Error(`${label}: bitte eine ganze Zahl zwischen ${min} und ${max}.`);
  return n;
}
function text(form: FormData, name: string, label: string, max: number, required = false): string {
  const s = String(form.get(name) ?? '').trim();
  if (required && !s) throw new Error(`${label} fehlt.`);
  if (s.length > max) throw new Error(`${label} ist zu lang (max. ${max} Zeichen).`);
  return s;
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'Unbekannter Fehler');

function slugify(s: string) {
  return s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'termin';
}

/* ---------- Buchungen ---------- */
export async function cancelBookingAction(form: FormData) {
  const user = await requireUser();
  try {
    await cancelBooking(user.id, Number(form.get('id')), String(form.get('reason') ?? '').trim());
  } catch (e) {
    if (!(e instanceof BookingError)) throw e;
  }
  revalidatePath('/admin');
}

/* ---------- Einstellungen ---------- */
export async function saveSettingsAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const publicName = String(form.get('public_name') ?? '').trim().replace(/\s+/g, ' ');
    if (publicName.length > 80) throw new Error('Der Name für Kunden ist zu lang (max. 80 Zeichen).');
    await query(
      `UPDATE users SET reminder_customer_h = $1, reminder_host_h = $2, notify_host = $3,
         cancel_cutoff_h = $4, allow_customer_cancel = $5, allow_customer_reschedule = $6, public_name = $8 WHERE id = $7`,
      [int(form, 'reminder_customer_h', 'Erinnerung Kunde', 0, 168), int(form, 'reminder_host_h', 'Erinnerung für dich', 0, 168),
        form.get('notify_host') === 'on', int(form, 'cancel_cutoff_h', 'Frist', 0, 720),
        form.get('allow_customer_cancel') === 'on', form.get('allow_customer_reschedule') === 'on', user.id, publicName]);
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath('/admin/einstellungen');
  return { ok: 'Gespeichert. Gilt auch für bereits gebuchte Termine.' };
}

export async function testMailAction(_prev: FormState, _form: FormData): Promise<FormState> {
  const user = await requireUser();
  // Direkt senden (nicht über den Ausgang), damit ein Fehler sofort sichtbar ist
  const mail = {
    to: user.email, subject: 'Test-E-Mail deiner Termin-App',
    text: `Hallo ${user.name},\n\nwenn du das liest, funktioniert der E-Mail-Versand.\n\nDiese E-Mail wurde automatisch verschickt.`,
  };
  let status: 'sent' | 'logged' | 'failed', error: string | null = null;
  try {
    status = await sendMail(mail);
  } catch (e) {
    status = 'failed'; error = message(e).slice(0, 500);
  }
  await query(
    `INSERT INTO emails (kind, to_addr, subject, body_text, status, attempts, last_error, sent_at)
     VALUES ('test', $1, $2, $3, $4, 1, $5, CASE WHEN $4 = 'failed' THEN NULL ELSE now() END)`,
    [mail.to, mail.subject, mail.text, status, error]);
  revalidatePath('/admin/einstellungen');
  if (status === 'sent') return { ok: `Verschickt an ${user.email}. Schau in dein Postfach (auch in den Spam-Ordner).` };
  if (status === 'logged') return { ok: 'Kein SMTP eingerichtet: Die E-Mail steht nur im Server-Log.' };
  return { error: `Versand fehlgeschlagen: ${error}` };
}

/* ---------- Terminarten ---------- */
function readEventType(form: FormData) {
  const access = String(form.get('access'));
  if (access !== 'public' && access !== 'link') throw new Error('Ungültiger Zugang.');
  const color = String(form.get('color') ?? '#1f5f55');
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Ungültige Farbe.');
  return {
    title: text(form, 'title', 'Titel', 100, true),
    duration: int(form, 'duration', 'Dauer', 5, 720),
    step: int(form, 'step', 'Raster', 5, 240),
    buffer_before: int(form, 'buffer_before', 'Puffer davor', 0, 480),
    buffer_after: int(form, 'buffer_after', 'Puffer danach', 0, 480),
    min_notice_h: int(form, 'min_notice_h', 'Mindestvorlauf', 0, 720),
    max_days: int(form, 'max_days', 'Maximal im Voraus', 1, 365),
    location: text(form, 'location', 'Ort', 200),
    description: text(form, 'description', 'Beschreibung', 2000),
    color, access,
    host_mode: readHostMode(form),
    questions: JSON.stringify(parseQuestions(String(form.get('questions') ?? '[]'))),
    daily_limit: readDailyLimit(form),
  };
}

function readDailyLimit(form: FormData): number | null {
  const raw = String(form.get('daily_limit') ?? '').trim();
  if (!raw || raw === '0') return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error('Tageslimit: 1 bis 100, leer = unbegrenzt.');
  return n;
}

function readHostMode(form: FormData): 'single' | 'round_robin' | 'collective' {
  const m = String(form.get('host_mode') ?? 'single');
  if (m !== 'single' && m !== 'round_robin' && m !== 'collective') throw new Error('Ungültige Gastgeber-Einstellung.');
  return m;
}

/** Gastgeber der Terminart speichern. Bei „ein Gastgeber“ ist das nur der Verantwortliche. */
async function saveHosts(typeId: number, mode: string, form: FormData) {
  const ids = form.getAll('hosts').map(Number).filter(Number.isInteger);
  if (mode !== 'single' && !ids.length) throw new Error('Bitte mindestens einen Gastgeber auswählen.');
  await transaction(async c => {
    const owner = (await c.query('SELECT host_id FROM event_types WHERE id = $1', [typeId])).rows[0].host_id as number;
    await c.query('DELETE FROM event_type_hosts WHERE event_type_id = $1', [typeId]);
    await c.query(
      `INSERT INTO event_type_hosts (event_type_id, user_id) SELECT $1, id FROM users WHERE active AND id = ANY($2)`,
      [typeId, mode === 'single' ? [owner] : ids]);
  });
}

export async function saveEventTypeAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = Number(form.get('id') || 0);
  let target: number;
  try {
    const v = readEventType(form);
    if (id) {
      const res = await query(
        `UPDATE event_types SET title=$1, duration=$2, step=$3, buffer_before=$4, buffer_after=$5, min_notice_h=$6,
         max_days=$7, location=$8, description=$9, color=$10, access=$11, host_mode=$14, questions=$15, daily_limit=$16
         WHERE id=$12 AND can_manage_type(id, $13) RETURNING id`,
        [v.title, v.duration, v.step, v.buffer_before, v.buffer_after, v.min_notice_h, v.max_days, v.location, v.description, v.color, v.access, id, user.id, v.host_mode, v.questions, v.daily_limit]);
      if (!res.length) throw new Error('Terminart nicht gefunden.');
      target = id;
      await saveHosts(id, v.host_mode, form);
    } else {
      let slug = slugify(v.title);
      if (await one('SELECT 1 FROM event_types WHERE slug = $1', [slug])) slug += '-' + randomToken(4);
      const row = await one<{ id: number }>(
        `INSERT INTO event_types (title, slug, duration, step, buffer_before, buffer_after, min_notice_h, max_days, location, description, color, access, host_id, host_mode, questions, daily_limit)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
        [v.title, slug, v.duration, v.step, v.buffer_before, v.buffer_after, v.min_notice_h, v.max_days, v.location, v.description, v.color, v.access, user.id, v.host_mode, v.questions, v.daily_limit]);
      target = row!.id;
      await saveHosts(target, v.host_mode, form);
    }
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath('/admin/arten');
  if (!id) redirect(`/admin/arten/${target}?neu=1`);
  return { ok: 'Gespeichert.' };
}

export async function archiveEventTypeAction(form: FormData) {
  const user = await requireUser();
  await query('UPDATE event_types SET archived = true WHERE id = $1 AND can_manage_type(id, $2)', [Number(form.get('id')), user.id]);
  revalidatePath('/admin/arten');
  redirect('/admin/arten');
}

/* ---------- Verfügbarkeit ---------- */
export async function saveScheduleAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const tz = String(form.get('timezone') ?? '');
    if (!isValidTimeZone(tz)) throw new Error('Unbekannte Zeitzone.');
    const rows: [number, number, number][] = [];
    for (let wd = 0; wd <= 6; wd++) {
      try {
        for (const [a, b] of parseRanges(String(form.get('wd' + wd) ?? ''))) rows.push([wd, a, b]);
      } catch (e) {
        const names = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
        throw new Error(`${names[wd]}: ${message(e)}`);
      }
    }
    await transaction(async c => {
      await c.query('UPDATE users SET timezone = $1 WHERE id = $2', [tz, user.id]);
      await c.query('DELETE FROM schedules WHERE user_id = $1', [user.id]);
      for (const [wd, a, b] of rows) {
        await c.query('INSERT INTO schedules (user_id, weekday, start_min, end_min) VALUES ($1,$2,$3,$4)', [user.id, wd, a, b]);
      }
    });
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath('/admin/verfuegbarkeit');
  return { ok: 'Gespeichert. Die freien Zeiten sind sofort aktualisiert.' };
}

/* ---------- Private Links ---------- */
export async function createLinkAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  let token: string;
  try {
    const typeId = Number(form.get('event_type_id'));
    const t = await one('SELECT 1 FROM event_types WHERE id = $1 AND can_manage_type(id, $2) AND NOT archived', [typeId, user.id]);
    if (!t) throw new Error('Bitte eine Terminart wählen.');
    const label = text(form, 'label', 'Für wen', 80, true);
    const uses = int(form, 'max_uses', 'Nutzungen', 1, 100);
    const days = int(form, 'days', 'Gültigkeit', 1, 365);
    token = randomToken(12);
    await query(
      `INSERT INTO private_links (token, event_type_id, label, max_uses, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(days => $5))`, [token, typeId, label, uses, days]);
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath('/admin/links');
  redirect(`/admin/links?neu=${token}`);
}

export async function revokeLinkAction(form: FormData) {
  const user = await requireUser();
  await query(
    `UPDATE private_links l SET revoked_at = now() FROM event_types e
     WHERE l.id = $1 AND e.id = l.event_type_id AND can_manage_type(e.id, $2) AND l.revoked_at IS NULL`,
    [Number(form.get('id')), user.id]);
  revalidatePath('/admin/links');
}
