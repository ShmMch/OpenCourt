-- Games, registrations and passes. All times are UTC in ISO 8601 text with milliseconds, so text comparison is time comparison.

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  place TEXT NOT NULL DEFAULT '',
  map_url TEXT,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity BETWEEN 2 AND 60),
  min_players INTEGER NOT NULL,
  fixed_quota INTEGER NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0),
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'published', 'cancelled')),
  flex_opens_at TEXT NOT NULL,
  opens_at TEXT NOT NULL,
  free_cancel_until TEXT NOT NULL,
  closes_at TEXT NOT NULL,
  auto_promote INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (fixed_quota BETWEEN 0 AND capacity),
  CHECK (flex_opens_at <= opens_at AND opens_at < closes_at AND closes_at <= starts_at AND starts_at < ends_at)
);
CREATE INDEX events_by_start ON events (starts_at);

CREATE TABLE passes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('fixed', 'flex')),
  entries INTEGER NOT NULL CHECK (entries > 0),
  price INTEGER NOT NULL,
  paid_at TEXT,
  starts_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'frozen', 'ended')),
  frozen_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX passes_by_user ON passes (user_id);
CREATE INDEX passes_by_kind ON passes (kind, status, created_at);

-- seq is the fair order of the queue. A guest has no user_id and proves ownership with a token.
CREATE TABLE registrations (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  event_id TEXT NOT NULL REFERENCES events (id),
  user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  phone TEXT,
  track TEXT NOT NULL CHECK (track IN ('single', 'flex', 'fixed')),
  pass_id TEXT REFERENCES passes (id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed', 'waiting', 'cancelled')),
  token_hash TEXT UNIQUE,
  consent_at TEXT,
  promoted_at TEXT,
  cancelled_at TEXT,
  attendance TEXT CHECK (attendance IN ('present', 'absent')),
  paid INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX registrations_queue ON registrations (event_id, status, seq);
CREATE INDEX registrations_by_user ON registrations (user_id, event_id);
CREATE UNIQUE INDEX registrations_one_per_user ON registrations (event_id, user_id) WHERE status <> 'cancelled';
CREATE UNIQUE INDEX registrations_one_per_person ON registrations (event_id, phone, name) WHERE status <> 'cancelled';

-- The balance of a pass is the sum of its rows, so it can always be explained.
CREATE TABLE pass_entries (
  id TEXT PRIMARY KEY,
  pass_id TEXT NOT NULL REFERENCES passes (id) ON DELETE CASCADE,
  registration_id TEXT,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('bought', 'used', 'returned', 'corrected')),
  note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (registration_id, reason)
);
CREATE INDEX pass_entries_by_pass ON pass_entries (pass_id, created_at);
