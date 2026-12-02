-- Notifications now cover upvotes as well as comments. A notification is
-- about one comment (reply | comment_vote) or one post (post_vote), so both
-- references become optional. The actor is stored explicitly because for
-- votes it is the voter, not the comment's author.
CREATE TABLE notifications_new (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),      -- recipient
  type TEXT NOT NULL,                                 -- reply | blog_comment | comment_vote | post_vote
  actor_id INTEGER REFERENCES users(id),              -- who replied/voted
  post_id INTEGER REFERENCES posts(id),
  comment_id INTEGER REFERENCES comments(id),
  created_at INTEGER NOT NULL,
  read_at INTEGER
);

INSERT INTO notifications_new (id, user_id, type, actor_id, post_id, comment_id, created_at, read_at)
  SELECT n.id, n.user_id, n.type, c.user_id, c.post_id, n.comment_id, n.created_at, n.read_at
  FROM notifications n LEFT JOIN comments c ON c.id = n.comment_id;

DROP TABLE notifications;
ALTER TABLE notifications_new RENAME TO notifications;

CREATE INDEX notifications_user ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread ON notifications (user_id) WHERE read_at IS NULL;
CREATE INDEX notifications_comment ON notifications (comment_id);
CREATE INDEX notifications_post ON notifications (post_id);
-- One notification per voter and target, so unvoting and voting again is safe
CREATE UNIQUE INDEX notifications_post_vote ON notifications (post_id, actor_id) WHERE type = 'post_vote';
CREATE UNIQUE INDEX notifications_comment_vote ON notifications (comment_id, actor_id) WHERE type = 'comment_vote';
