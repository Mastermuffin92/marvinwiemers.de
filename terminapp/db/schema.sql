-- Termin-App (Stufe 1 + 2)
-- Alle Zeitpunkte in UTC (timestamptz). Wochenpläne in Minuten ab Mitternacht,
-- bezogen auf die Zeitzone des Gastgebers.

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS users (
  id            serial PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'member')),
  timezone      text NOT NULL DEFAULT 'Europe/Berlin',
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id    int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

-- Wochenplan: mehrere Zeiträume pro Wochentag (0 = Sonntag)
CREATE TABLE IF NOT EXISTS schedules (
  id        serial PRIMARY KEY,
  user_id   int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weekday   int NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_min int NOT NULL CHECK (start_min BETWEEN 0 AND 1440),
  end_min   int NOT NULL CHECK (end_min BETWEEN 0 AND 1440),
  CHECK (end_min > start_min)
);

CREATE TABLE IF NOT EXISTS event_types (
  id            serial PRIMARY KEY,
  title         text NOT NULL,
  slug          text NOT NULL UNIQUE,
  duration      int  NOT NULL CHECK (duration BETWEEN 5 AND 720),
  step          int  NOT NULL CHECK (step BETWEEN 5 AND 240),
  buffer_before int  NOT NULL DEFAULT 0 CHECK (buffer_before BETWEEN 0 AND 480),
  buffer_after  int  NOT NULL DEFAULT 0 CHECK (buffer_after BETWEEN 0 AND 480),
  min_notice_h  int  NOT NULL DEFAULT 12 CHECK (min_notice_h BETWEEN 0 AND 720),
  max_days      int  NOT NULL DEFAULT 14 CHECK (max_days BETWEEN 1 AND 365),
  location      text NOT NULL DEFAULT '',
  description   text NOT NULL DEFAULT '',
  color         text NOT NULL DEFAULT '#1f5f55',
  access        text NOT NULL DEFAULT 'link' CHECK (access IN ('public', 'link')),
  host_id       int  NOT NULL REFERENCES users(id),
  archived      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS private_links (
  id            serial PRIMARY KEY,
  token         text NOT NULL UNIQUE,
  event_type_id int  NOT NULL REFERENCES event_types(id) ON DELETE CASCADE,
  label         text NOT NULL,
  max_uses      int  NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
  used          int  NOT NULL DEFAULT 0,
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (used <= max_uses)
);

CREATE TABLE IF NOT EXISTS bookings (
  id                serial PRIMARY KEY,
  -- zufällige Kennung für die Bestätigungsseite (nicht erratbar)
  ref               text NOT NULL UNIQUE,
  event_type_id     int  NOT NULL REFERENCES event_types(id),
  host_id           int  NOT NULL REFERENCES users(id),
  start_at          timestamptz NOT NULL,
  end_at            timestamptz NOT NULL,
  -- Termin inklusive Puffer: dieser Zeitraum ist für den Gastgeber blockiert
  blocked           tstzrange NOT NULL,
  status            text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  name              text NOT NULL,
  email             text NOT NULL,
  note              text NOT NULL DEFAULT '',
  via               text NOT NULL,
  private_link_id   int REFERENCES private_links(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  cancelled_at      timestamptz,
  CHECK (end_at > start_at),
  -- Die Datenbank selbst verhindert überlappende Buchungen eines Gastgebers,
  -- auch wenn zwei Anfragen gleichzeitig ankommen.
  CONSTRAINT no_overlap EXCLUDE USING gist (host_id WITH =, blocked WITH &&) WHERE (status = 'confirmed')
);

CREATE INDEX IF NOT EXISTS bookings_host_start ON bookings (host_id, start_at);

-- ---------- Stufe 2: E-Mails, Erinnerungen, Absagen durch Kunden ----------
-- Nachträglich ergänzte Spalten: ADD COLUMN IF NOT EXISTS, damit `npm run setup`
-- auch eine bestehende Datenbank aus Stufe 1 aktualisiert.

-- Einstellungen pro Gastgeber (0 = aus)
ALTER TABLE users ADD COLUMN IF NOT EXISTS reminder_customer_h int NOT NULL DEFAULT 24 CHECK (reminder_customer_h BETWEEN 0 AND 168);
ALTER TABLE users ADD COLUMN IF NOT EXISTS reminder_host_h     int NOT NULL DEFAULT 2  CHECK (reminder_host_h BETWEEN 0 AND 168);
ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_host         boolean NOT NULL DEFAULT true;
-- Kunden dürfen bis so viele Stunden vor Beginn selbst absagen/verschieben
ALTER TABLE users ADD COLUMN IF NOT EXISTS cancel_cutoff_h     int NOT NULL DEFAULT 24 CHECK (cancel_cutoff_h BETWEEN 0 AND 720);
ALTER TABLE users ADD COLUMN IF NOT EXISTS allow_customer_cancel     boolean NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS allow_customer_reschedule boolean NOT NULL DEFAULT true;

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reminded_customer_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reminded_host_at     timestamptz;
-- host | customer | reschedule
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancelled_by  text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancel_reason text NOT NULL DEFAULT '';
-- Beim Verschieben zeigt die neue Buchung auf die alte
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS rescheduled_from int REFERENCES bookings(id) ON DELETE SET NULL;
-- Kalender-Kennung bleibt beim Verschieben gleich, damit Kalender den Eintrag ersetzen statt verdoppeln
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS ical_uid text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS ical_seq int NOT NULL DEFAULT 0;

-- Ausgang: jede E-Mail wird zuerst hier gespeichert (in derselben Transaktion wie
-- die Buchung) und dann im Hintergrund verschickt – mit Wiederholungen bei Fehlern.
CREATE TABLE IF NOT EXISTS emails (
  id          serial PRIMARY KEY,
  booking_id  int REFERENCES bookings(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  to_addr     text NOT NULL,
  subject     text NOT NULL,
  body_text   text NOT NULL,
  ics         text,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'logged', 'failed', 'skipped')),
  attempts    int  NOT NULL DEFAULT 0,
  last_error  text,
  next_try_at timestamptz NOT NULL DEFAULT now(),
  locked_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);
CREATE INDEX IF NOT EXISTS emails_due ON emails (next_try_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS bookings_rescheduled_from ON bookings (rescheduled_from);

-- ---------- Stufe 3: andere Kalender lesen ----------
-- Eine Quelle = ein Kalender (Abo-Link oder ein Kalender eines CalDAV-Kontos, z. B. iCloud).
-- Zugangsdaten (auch der geheime Abo-Link) liegen nur verschlüsselt vor.
CREATE TABLE IF NOT EXISTS cal_sources (
  id              serial PRIMARY KEY,
  user_id         int  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('ics', 'caldav')),
  name            text NOT NULL,
  -- nur zur Anzeige, z. B. „calendar.google.com“
  host_hint       text NOT NULL DEFAULT '',
  secret          text NOT NULL,
  check_conflicts boolean NOT NULL DEFAULT true,
  ignore_all_day  boolean NOT NULL DEFAULT false,
  last_try_at     timestamptz,
  last_ok_at      timestamptz,
  last_error      text,
  error_notified_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Belegte Zeiten aus fremden Kalendern – nur Start und Ende, keine Titel
CREATE TABLE IF NOT EXISTS busy_times (
  source_id int NOT NULL REFERENCES cal_sources(id) ON DELETE CASCADE,
  span      tstzrange NOT NULL
);
CREATE INDEX IF NOT EXISTS busy_times_span ON busy_times USING gist (source_id, span);

-- ---------- Stufe 4: Ausnahmen, Blocker, Codes, Push ----------
-- Ausnahme für einen einzelnen Tag: ersetzt den Wochenplan an diesem Tag.
-- Eine Zeile ohne Zeiten (start_min NULL) = ganzer Tag nicht buchbar.
CREATE TABLE IF NOT EXISTS date_overrides (
  id        serial PRIMARY KEY,
  user_id   int  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day       date NOT NULL,
  start_min int CHECK (start_min BETWEEN 0 AND 1440),
  end_min   int CHECK (end_min BETWEEN 0 AND 1440),
  CHECK ((start_min IS NULL AND end_min IS NULL) OR end_min > start_min)
);
CREATE INDEX IF NOT EXISTS date_overrides_user_day ON date_overrides (user_id, day);

-- Blocker: beliebiger Zeitraum, in dem nichts gebucht werden kann (z. B. Urlaub, Arzttermin)
CREATE TABLE IF NOT EXISTS blocks (
  id         serial PRIMARY KEY,
  user_id    int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  span       tstzrange NOT NULL,
  title      text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS blocks_span ON blocks USING gist (user_id, span);

-- Kunden-Codes: ein Code pro Kunde, mehrfach nutzbar, gilt für ausgewählte Terminarten.
-- Gespeichert wird nur der Hash – der Code wird beim Anlegen einmal angezeigt.
CREATE TABLE IF NOT EXISTS access_codes (
  id           serial PRIMARY KEY,
  user_id      int  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash    text NOT NULL UNIQUE,
  name         text NOT NULL,
  email        text NOT NULL DEFAULT '',
  active       boolean NOT NULL DEFAULT true,
  uses         int  NOT NULL DEFAULT 0,
  last_used_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS access_code_types (
  code_id       int NOT NULL REFERENCES access_codes(id) ON DELETE CASCADE,
  event_type_id int NOT NULL REFERENCES event_types(id) ON DELETE CASCADE,
  PRIMARY KEY (code_id, event_type_id)
);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS access_code_id int REFERENCES access_codes(id) ON DELETE SET NULL;

-- Push-Benachrichtigungen (Web Push). Ein Abo gehört entweder einem Gastgeber
-- (alle seine Benachrichtigungen) oder einer Buchung (Erinnerungen für den Kunden).
CREATE TABLE IF NOT EXISTS push_subs (
  id         serial PRIMARY KEY,
  user_id    int REFERENCES users(id) ON DELETE CASCADE,
  booking_id int REFERENCES bookings(id) ON DELETE CASCADE,
  endpoint   text NOT NULL,
  p256dh     text NOT NULL,
  auth       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((user_id IS NULL) <> (booking_id IS NULL)),
  UNIQUE (endpoint, user_id, booking_id)
);
CREATE TABLE IF NOT EXISTS pushes (
  id          serial PRIMARY KEY,
  sub_id      int NOT NULL REFERENCES push_subs(id) ON DELETE CASCADE,
  title       text NOT NULL,
  body        text NOT NULL,
  url         text NOT NULL DEFAULT '/',
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempts    int  NOT NULL DEFAULT 0,
  last_error  text,
  next_try_at timestamptz NOT NULL DEFAULT now(),
  locked_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);
CREATE INDEX IF NOT EXISTS pushes_due ON pushes (next_try_at) WHERE status = 'pending';

-- ---------- Stufe 5: mehrere Gastgeber ----------
ALTER TABLE users ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

-- single = ein Gastgeber (host_id); round_robin = reihum, wer frei ist; collective = alle gemeinsam
ALTER TABLE event_types ADD COLUMN IF NOT EXISTS host_mode text NOT NULL DEFAULT 'single'
  CHECK (host_mode IN ('single', 'round_robin', 'collective'));
CREATE TABLE IF NOT EXISTS event_type_hosts (
  event_type_id int NOT NULL REFERENCES event_types(id) ON DELETE CASCADE,
  user_id       int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (event_type_id, user_id)
);
INSERT INTO event_type_hosts (event_type_id, user_id) SELECT id, host_id FROM event_types ON CONFLICT DO NOTHING;

-- Wer durch eine Buchung blockiert ist (bei „gemeinsam“ mehrere Personen).
-- Die Regel bh_no_overlap verhindert Überschneidungen pro Person – auch bei gleichzeitigen Anfragen.
CREATE TABLE IF NOT EXISTS booking_hosts (
  booking_id  int NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  user_id     int NOT NULL REFERENCES users(id),
  blocked     tstzrange NOT NULL,
  confirmed   boolean NOT NULL DEFAULT true,
  reminded_at timestamptz,
  PRIMARY KEY (booking_id, user_id),
  CONSTRAINT bh_no_overlap EXCLUDE USING gist (user_id WITH =, blocked WITH &&) WHERE (confirmed)
);
INSERT INTO booking_hosts (booking_id, user_id, blocked, confirmed, reminded_at)
  SELECT id, host_id, blocked, status = 'confirmed', reminded_host_at FROM bookings ON CONFLICT DO NOTHING;

-- Absagen einer Buchung gibt automatisch alle beteiligten Gastgeber frei
CREATE OR REPLACE FUNCTION sync_booking_hosts() RETURNS trigger AS $$
BEGIN
  UPDATE booking_hosts SET confirmed = (NEW.status = 'confirmed') WHERE booking_id = NEW.id;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS bookings_status_sync ON bookings;
CREATE TRIGGER bookings_status_sync AFTER UPDATE OF status ON bookings
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION sync_booking_hosts();

-- Darf jemand eine Terminart verwalten? Admins alle, sonst Verantwortliche und Mitgastgeber.
CREATE OR REPLACE FUNCTION can_manage_type(type_id int, uid int) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM users WHERE id = uid AND role = 'admin' AND active)
      OR EXISTS (SELECT 1 FROM event_types WHERE id = type_id AND host_id = uid)
      OR EXISTS (SELECT 1 FROM event_type_hosts WHERE event_type_id = type_id AND user_id = uid)
$$ LANGUAGE sql STABLE;

-- ---------- Stufe 6: Buchungen in Kalender schreiben ----------
-- Abo-Adresse (.ics) mit den eigenen Buchungen; Kundennamen darin optional
ALTER TABLE users ADD COLUMN IF NOT EXISTS feed_token text UNIQUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS cal_details boolean NOT NULL DEFAULT true;
-- Höchstens ein CalDAV-Kalender pro Person bekommt die Buchungen eingetragen
ALTER TABLE cal_sources ADD COLUMN IF NOT EXISTS write_bookings boolean NOT NULL DEFAULT false;
ALTER TABLE cal_sources ADD COLUMN IF NOT EXISTS write_error text;
ALTER TABLE cal_sources ADD COLUMN IF NOT EXISTS write_retry_at timestamptz;
ALTER TABLE cal_sources ADD COLUMN IF NOT EXISTS write_locked_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS cal_sources_one_writer ON cal_sources (user_id) WHERE write_bookings;
-- Welche Buchung liegt in welchem Kalender (zum späteren Löschen bei Absage)
CREATE TABLE IF NOT EXISTS cal_events (
  source_id  int  NOT NULL REFERENCES cal_sources(id) ON DELETE CASCADE,
  booking_id int  NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  url        text NOT NULL,
  written_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_id, booking_id)
);
-- Warnung, wenn das Eintragen länger scheitert (einmal pro Störung)
ALTER TABLE cal_sources ADD COLUMN IF NOT EXISTS write_failing_since timestamptz;
ALTER TABLE cal_sources ADD COLUMN IF NOT EXISTS write_notified_at timestamptz;

-- Name, den Kunden auf der Startseite und nach Code-Eingabe sehen (leer = eigener Name)
ALTER TABLE users ADD COLUMN IF NOT EXISTS public_name text NOT NULL DEFAULT '';

-- ---------- Einstellungen für die ganze App (z. B. Datenschutztext, Sicherungs-Status) ----------
CREATE TABLE IF NOT EXISTS app_settings (
  key        text PRIMARY KEY,
  value      text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Zusatzfragen pro Terminart, Antworten pro Buchung (mit Fragetext gespeichert)
ALTER TABLE event_types ADD COLUMN IF NOT EXISTS questions jsonb NOT NULL DEFAULT '[]';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS answers jsonb NOT NULL DEFAULT '[]';
-- Höchstens so viele Buchungen dieser Terminart pro Tag (NULL = unbegrenzt)
ALTER TABLE event_types ADD COLUMN IF NOT EXISTS daily_limit int CHECK (daily_limit BETWEEN 1 AND 100);
-- Interne Notizen zu Kunden, über die E-Mail-Adresse (klein geschrieben) zugeordnet
CREATE TABLE IF NOT EXISTS customer_notes (
  email      text PRIMARY KEY,
  note       text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by int REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS bookings_email_idx ON bookings (lower(email));
