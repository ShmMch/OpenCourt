-- Texts that administrators edit. Every save is a new row: the newest is shown, older ones can be brought back.
CREATE TABLE content_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  section TEXT NOT NULL CHECK (section IN ('faq', 'rules')),
  items TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX content_by_section ON content_versions (section, id DESC);
