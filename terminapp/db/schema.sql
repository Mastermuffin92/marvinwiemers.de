-- Termin-App, Stufe 1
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
