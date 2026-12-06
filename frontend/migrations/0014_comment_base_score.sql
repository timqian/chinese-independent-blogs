-- Comments start at 1, like Hacker News' submitter upvote. New comments set
-- score = 1 explicitly (see createComment); this shifts existing comments once.
-- Voting still adds/removes one point, and the score never drops below 1.
UPDATE comments SET score = score + 1;
