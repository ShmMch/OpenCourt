-- People who would like a sport that has no games yet. Kept only to measure demand and to update them.
CREATE TABLE interests (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL CHECK (topic IN ('football')),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  UNIQUE (topic, phone, name)
);
