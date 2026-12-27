-- free_cancel: she may cancel without losing an entry until registration closes (placed late, or the game was moved).
-- released: the management freed her place (frozen pass, suspension), so she can be placed again.
-- person_key: tells apart people whose name and phone were removed.
ALTER TABLE registrations ADD COLUMN free_cancel INTEGER NOT NULL DEFAULT 0;
ALTER TABLE registrations ADD COLUMN released INTEGER NOT NULL DEFAULT 0;
ALTER TABLE registrations ADD COLUMN person_key TEXT;

-- What deleted accounts paid, without saying who, so that past reports stay right.
CREATE TABLE past_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  amount INTEGER NOT NULL,
  paid_at TEXT NOT NULL
);
