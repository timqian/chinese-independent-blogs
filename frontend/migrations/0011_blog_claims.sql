-- Blog ownership claims. A pending claim holds the token the owner publishes
-- in DNS or in the blog's <head>; a verified claim links the blog to one user.
CREATE TABLE blog_claims (
  blog_id TEXT NOT NULL REFERENCES blogs(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  token TEXT NOT NULL,
  method TEXT,                    -- dns | meta | github
  created_at INTEGER NOT NULL,
  last_checked_at INTEGER,
  verified_at INTEGER,
  PRIMARY KEY (blog_id, user_id)
);

-- One verified owner per blog; pending claims from other users may coexist
-- until someone verifies (then they are removed).
CREATE UNIQUE INDEX blog_claims_owner ON blog_claims (blog_id) WHERE verified_at IS NOT NULL;
CREATE INDEX blog_claims_user ON blog_claims (user_id);
