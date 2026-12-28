-- Blog posts written in the administration area. The posts that ship with the site stay in js/content.js.
CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  tag TEXT NOT NULL,
  lede TEXT NOT NULL,
  body TEXT NOT NULL,
  published_at TEXT, -- first publication; it decides the order
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'published')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX posts_by_state ON posts (state, published_at DESC);
