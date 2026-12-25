-- A draft with publish_at is published by the scheduled job once that time has passed.
ALTER TABLE events ADD COLUMN publish_at TEXT;
