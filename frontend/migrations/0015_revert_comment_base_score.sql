-- Revert the HN-style base comment score. Comments go back to raw upvote
-- counts, matching article scores; 0014 had added one point to every comment.
UPDATE comments SET score = MAX(score - 1, 0);
