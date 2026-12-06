-- Embedded comment widgets. Authentication hands a one-time code from a
-- top-level login popup to the iframe, which exchanges it for a bearer token.
-- Tokens are stored hashed; the widget never relies on a third-party cookie.
CREATE TABLE embed_codes (
  code_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX embed_codes_expiry ON embed_codes (expires_at);

CREATE TABLE embed_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX embed_sessions_user ON embed_sessions (user_id);
CREATE INDEX embed_sessions_expiry ON embed_sessions (expires_at);

-- Normalized article URL used by /embed?url=...; NULL for rows created before
-- this migration until the admin backfill runs.
ALTER TABLE posts ADD COLUMN url_key TEXT;
CREATE INDEX posts_url_key ON posts (url_key);
CREATE INDEX posts_url ON posts (url);
