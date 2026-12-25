-- One-way messages from the management. Members read and cannot answer.
CREATE TABLE announcements (
  id TEXT PRIMARY KEY,
  audience TEXT NOT NULL CHECK (audience IN ('site', 'all', 'user', 'event')),
  target_id TEXT,
  body TEXT NOT NULL,
  expires_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  withdrawn_at TEXT,
  CHECK ((audience IN ('user', 'event')) = (target_id IS NOT NULL)),
  CHECK ((audience = 'site') = (expires_at IS NOT NULL))
);
CREATE INDEX announcements_by_time ON announcements (created_at);

-- One row per recipient. dedupe_key makes every sender safe to run twice.
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('message', 'promoted', 'event_cancelled', 'event_changed')),
  announcement_id TEXT REFERENCES announcements (id) ON DELETE CASCADE,
  event_id TEXT,
  dedupe_key TEXT NOT NULL UNIQUE,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX notifications_by_user ON notifications (user_id, id);
CREATE INDEX notifications_by_announcement ON notifications (announcement_id);
