// Upvotes and threaded comments, Hacker News style (no downvotes).
import { requireUser, safeNext } from './auth.js';

const COMMENT_MAX_LENGTH = 5000;
const COMMENT_MIN_INTERVAL = 10;   // seconds between two comments by one user
const COMMENTS_PER_DAY = 100;
// Hot ranking (see hotPosts). Tuned for a site where good posts come slowly:
// votes count for much more than freshness, and prolific blogs get less of
// the free starting point. Only posts that have been upvoted are eligible.
export const HOT_PAGE_SIZE = 30;
export const HOT_MAX_PAGES = 10;
const HOT = {
  recentDays: 7,        // every post this recent is a candidate…
  windowDays: 30,       // …voted or discussed posts stay candidates this long
  minScore: 1,          // minimum upvotes needed to appear on the home page
  base: 1,              // free starting point, divided by √(the blog's posts this week)
  voteWeight: 3,        // one upvote = three times a new post's starting point
  commentWeight: 3,     // one comment counts as much as one upvote
  gravity: 0.8,         // age decay exponent (HN uses 1.8; we used 1.5)
  sameBlogPenalty: 0.4, // each further post from one blog in the ranking is multiplied by this
};

const now = () => Math.floor(Date.now() / 1000);
const wantsJson = (c) => c.req.header('Accept')?.includes('application/json');

// Rendered post pages are edge-cached for anonymous visitors; drop the cached
// copy in this data center so a new comment shows up right away.
function purgePage(c, path) {
  const url = new URL(path, c.req.url).href;
  c.executionCtx.waitUntil(caches.default.delete(new Request(url)).catch(() => {}));
}
const purgePostPage = (c, postId) => purgePage(c, `/p/${postId}`);
export function purgeHot(c) {
  purgePage(c, '/');
  for (let page = 2; page <= HOT_MAX_PAGES; page++) purgePage(c, `/page/${page}`);
}

// Which of `ids` the user has voted for (posts or comments)
export async function votedIds(db, table, column, userId, ids) {
  if (!userId || !ids.length) return new Set();
  const voted = new Set();
  // D1 allows at most 100 bound parameters per query
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results } = await db.prepare(`SELECT ${column} AS id FROM ${table} WHERE user_id = ? AND ${column} IN (${chunk.map(() => '?').join(',')})`)
      .bind(userId, ...chunk).all();
    for (const r of results) voted.add(r.id);
  }
  return voted;
}

// HN-style ranking with gentler decay:
//   (base / √weekPosts + votes × voteWeight + comments × commentWeight) / (hours + 2)^gravity
// Only posts with at least HOT.minScore upvotes are eligible; zero-vote posts
// (even with comments) never rank. weekPosts still counts every post from the
// blog this week, so a blog posting many times a week splits that base point
// across its posts. Votes are never discounted.
export async function hotPosts(db, userId = null) {
  const t = now();
  const { results } = await db.prepare(`
    SELECT p.id, p.url, p.title, p.summary, p.published_at, p.score, p.comment_count,
           b.id AS blog_id, b.num, b.name, b.icon_key, ou.username AS owner_username
    FROM posts p JOIN blogs b ON b.id = p.blog_id
    LEFT JOIN blog_claims bc ON bc.blog_id = b.id AND bc.verified_at IS NOT NULL
    LEFT JOIN users ou ON ou.id = bc.user_id AND ou.banned = 0
    WHERE (p.published_at > ? OR ((p.score > 0 OR p.comment_count > 0) AND p.published_at > ?))
      AND b.removed = 0 AND b.dead_since IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM blocked_blogs bb WHERE bb.user_id = ? AND bb.blog_id = b.id
      )
    LIMIT 3000`).bind(t - HOT.recentDays * 86400, t - HOT.windowDays * 86400, userId ?? -1).all();
  // Posts per blog in the last week (all of them are candidates)
  const weekPosts = new Map();
  for (const p of results) {
    if (t - p.published_at < 7 * 86400) weekPosts.set(p.blog_id, (weekPosts.get(p.blog_id) ?? 0) + 1);
  }
  const eligible = results.filter((p) => p.score >= HOT.minScore);
  const rank = (p) => {
    const points = HOT.base / Math.sqrt(weekPosts.get(p.blog_id) ?? 1) + p.score * HOT.voteWeight + p.comment_count * HOT.commentWeight;
    return points / Math.pow(Math.max(t - p.published_at, 0) / 3600 + 2, HOT.gravity);
  };
  const sorted = eligible.map((p) => ({ p, r: rank(p) })).sort((a, b) => b.r - a.r);
  const seen = new Map();
  for (const x of sorted) {
    const n = seen.get(x.p.blog_id) ?? 0;
    seen.set(x.p.blog_id, n + 1);
    x.r *= HOT.sameBlogPenalty ** n;
  }
  return sorted.sort((a, b) => b.r - a.r).map((x) => x.p);
}

const postWithOwner = (db, postId) => db.prepare(`
  SELECT p.id, p.blog_id, p.score, p.comment_count,
         CASE WHEN o.id IS NOT NULL THEN bc.user_id END AS owner_id
  FROM posts p
  LEFT JOIN blog_claims bc ON bc.blog_id = p.blog_id AND bc.verified_at IS NOT NULL
  LEFT JOIN users o ON o.id = bc.user_id AND o.banned = 0
  WHERE p.id = ?`).bind(postId).first();

// Shared by the normal pages and the embedded comment widget, so validation,
// rate limits and notifications stay in one place.
export async function createComment(db, { postId, parentId = null, user, body }) {
  const text = String(body ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) return { error: '评论不能为空。' };
  if (text.length > COMMENT_MAX_LENGTH) return { error: `评论最多 ${COMMENT_MAX_LENGTH} 个字。` };
  const post = await postWithOwner(db, postId);
  if (!post) return { error: 'Not found', status: 404 };
  let parent = null;
  if (parentId) {
    parent = await db.prepare('SELECT user_id, deleted FROM comments WHERE id = ? AND post_id = ?').bind(parentId, postId).first();
    if (!parent) return { error: '要回复的评论不存在。' };
  }
  const t = now();
  const recent = await db.prepare('SELECT MAX(created_at) AS last, COUNT(*) AS n FROM comments WHERE user_id = ? AND created_at > ?')
    .bind(user.id, t - 86400).first();
  if (recent.last && t - recent.last < COMMENT_MIN_INTERVAL) return { error: '评论太快了，请稍等几秒再发。' };
  if (recent.n >= COMMENTS_PER_DAY) return { error: '今天的评论数已达上限。' };

  const [{ results: [inserted] }] = await db.batch([
    db.prepare('INSERT INTO comments (post_id, parent_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .bind(postId, parentId, user.id, text, t),
    db.prepare('UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?').bind(postId),
  ]);
  // Tell the parent comment's author about the reply, and the blog's verified
  // owner about any new comment (not when either is the commenter themself).
  const notices = [];
  if (parent && !parent.deleted && parent.user_id !== user.id) notices.push([parent.user_id, 'reply']);
  if (post.owner_id && post.owner_id !== user.id && !notices.some(([uid]) => uid === post.owner_id)) {
    notices.push([post.owner_id, 'blog_comment']);
  }
  if (notices.length) {
    await db.batch(notices.map(([uid, type]) => db.prepare(
      'INSERT INTO notifications (user_id, type, comment_id, created_at) VALUES (?, ?, ?, ?)'
    ).bind(uid, type, inserted.id, t)));
  }
  return { id: inserted.id, postId };
}

export async function votePost(db, { postId, user }) {
  const post = await postWithOwner(db, postId);
  if (!post) return { error: 'Not found', status: 404 };
  const existing = await db.prepare('SELECT 1 FROM votes WHERE user_id = ? AND post_id = ?').bind(user.id, postId).first();
  const t = now();
  await db.batch(existing
    ? [
        db.prepare('DELETE FROM votes WHERE user_id = ? AND post_id = ?').bind(user.id, postId),
        db.prepare('UPDATE posts SET score = MAX(score - 1, 0) WHERE id = ?').bind(postId),
        // Taking the vote back also takes back the owner's notification
        db.prepare("DELETE FROM notifications WHERE type = 'post_vote' AND post_id = ? AND actor_id = ?").bind(postId, user.id),
      ]
    : [
        db.prepare('INSERT OR IGNORE INTO votes (user_id, post_id, created_at) VALUES (?, ?, ?)').bind(user.id, postId, t),
        db.prepare('UPDATE posts SET score = score + 1 WHERE id = ?').bind(postId),
        ...(post.owner_id && post.owner_id !== user.id
          ? [db.prepare("INSERT OR IGNORE INTO notifications (user_id, type, actor_id, post_id, created_at) VALUES (?, 'post_vote', ?, ?, ?)")
              .bind(post.owner_id, user.id, postId, t)]
          : []),
      ]);
  const { score } = await db.prepare('SELECT score FROM posts WHERE id = ?').bind(postId).first();
  return { voted: !existing, score, postId };
}

export async function voteComment(db, { commentId, user }) {
  const comment = await db.prepare('SELECT id, user_id, post_id FROM comments WHERE id = ? AND deleted = 0').bind(commentId).first();
  if (!comment) return { error: 'Not found', status: 404 };
  if (comment.user_id === user.id) return { error: '不能给自己的评论投票', status: 400 };

  const existing = await db.prepare('SELECT 1 FROM comment_votes WHERE user_id = ? AND comment_id = ?').bind(user.id, commentId).first();
  const delta = existing ? -1 : 1;
  const t = now();
  await db.batch([
    existing
      ? db.prepare('DELETE FROM comment_votes WHERE user_id = ? AND comment_id = ?').bind(user.id, commentId)
      : db.prepare('INSERT OR IGNORE INTO comment_votes (user_id, comment_id, created_at) VALUES (?, ?, ?)').bind(user.id, commentId, t),
    db.prepare('UPDATE comments SET score = MAX(score + ?, 0) WHERE id = ?').bind(delta, commentId),
    db.prepare('UPDATE users SET karma = MAX(karma + ?, 0) WHERE id = ?').bind(delta, comment.user_id),
    // Tell the comment's author, and take the notification back on unvote
    existing
      ? db.prepare("DELETE FROM notifications WHERE type = 'comment_vote' AND comment_id = ? AND actor_id = ?").bind(commentId, user.id)
      : db.prepare("INSERT OR IGNORE INTO notifications (user_id, type, actor_id, post_id, comment_id, created_at) VALUES (?, 'comment_vote', ?, ?, ?, ?)")
          .bind(comment.user_id, user.id, comment.post_id, commentId, t),
  ]);
  const { score } = await db.prepare('SELECT score FROM comments WHERE id = ?').bind(commentId).first();
  return { voted: !existing, score, postId: comment.post_id };
}

// Authors, admins, and the blog's verified owner can delete a comment.
export async function deleteComment(db, { commentId, user }) {
  const comment = await db.prepare(`
    SELECT c.id, c.user_id, c.post_id,
           EXISTS (
             SELECT 1 FROM blog_claims bc
             WHERE bc.blog_id = p.blog_id AND bc.user_id = ? AND bc.verified_at IS NOT NULL
           ) AS is_owner
    FROM comments c JOIN posts p ON p.id = c.post_id
    WHERE c.id = ? AND c.deleted = 0`).bind(user.id, commentId).first();
  if (!comment) return { error: 'Not found', status: 404 };
  if (user.id !== comment.user_id && !user.is_admin && !comment.is_owner) return { error: 'Forbidden', status: 403 };
  await db.batch([
    db.prepare('UPDATE comments SET deleted = 1 WHERE id = ?').bind(comment.id),
    db.prepare('DELETE FROM notifications WHERE comment_id = ?').bind(comment.id),
    db.prepare('UPDATE posts SET comment_count = MAX(comment_count - 1, 0) WHERE id = ?').bind(comment.post_id),
  ]);
  return { id: comment.id, postId: comment.post_id };
}

export function registerDiscussRoutes(app) {
  // Toggle an upvote on a post
  app.post('/vote', async (c) => {
    const form = await c.req.parseBody();
    const postId = parseInt(form.post_id, 10);
    const next = safeNext(form.next);
    const blocked = requireUser(c, next);
    if (blocked) return blocked;
    const user = c.get('user');
    const result = await votePost(c.env.DB, { postId, user });
    if (result.error) return result.status === 404 ? c.text('Not found', 404) : c.text(result.error, result.status ?? 400);
    purgePostPage(c, postId);
    purgeHot(c);
    purgePage(c, `/u/${user.username}/upvoted`);
    if (wantsJson(c)) return c.json({ voted: result.voted, score: result.score });
    return c.redirect(next, 303);
  });

  // Toggle an upvote on a comment; the author's karma follows
  app.post('/comment-vote', async (c) => {
    const form = await c.req.parseBody();
    const commentId = parseInt(form.comment_id, 10);
    const next = safeNext(form.next);
    const blocked = requireUser(c, next);
    if (blocked) return blocked;
    const user = c.get('user');
    const result = await voteComment(c.env.DB, { commentId, user });
    if (result.error) {
      if (wantsJson(c)) return c.json({ error: result.error }, result.status ?? 400);
      if (result.status === 404) return c.text('Not found', 404);
      return c.redirect(next, 303);
    }
    purgePostPage(c, result.postId);
    purgePage(c, '/discussions');
    if (next.startsWith('/discussions')) purgePage(c, next.split('#')[0]);
    if (wantsJson(c)) return c.json({ voted: result.voted, score: result.score });
    return c.redirect(next, 303);
  });

  // Toggle following a blog (by its public number)
  app.post('/follow', async (c) => {
    const form = await c.req.parseBody();
    const num = parseInt(form.num, 10);
    const next = safeNext(form.next);
    const blocked = requireUser(c, next);
    if (blocked) return blocked;
    const user = c.get('user');
    const db = c.env.DB;
    const blog = await db.prepare('SELECT id FROM blogs WHERE num = ? AND removed = 0').bind(num).first();
    if (!blog) return c.text('Not found', 404);
    const existing = await db.prepare('SELECT 1 FROM follows WHERE user_id = ? AND blog_id = ?').bind(user.id, blog.id).first();
    await (existing
      ? db.prepare('DELETE FROM follows WHERE user_id = ? AND blog_id = ?').bind(user.id, blog.id)
      : db.prepare('INSERT OR IGNORE INTO follows (user_id, blog_id, created_at) VALUES (?, ?, ?)').bind(user.id, blog.id, now())
    ).run();
    // Follower counts show on the blog page and the directory
    for (const path of [`/b/${num}`, `/b/${num}/followers`, `/u/${user.username}/following`, '/blogs', '/blogs/active', '/blogs?sort=followers', '/blogs/active?sort=followers']) purgePage(c, path);
    if (wantsJson(c)) {
      const { n } = await db.prepare('SELECT COUNT(*) AS n FROM follows WHERE blog_id = ?').bind(blog.id).first();
      return c.json({ following: !existing, followers: n });
    }
    return c.redirect(next, 303);
  });

  // Toggle whether a blog is hidden from the user's latest and hot timelines.
  app.post('/block', async (c) => {
    const form = await c.req.parseBody();
    const numText = typeof form.num === 'string' ? form.num : '';
    const num = /^\d+$/.test(numText) ? Number(numText) : NaN;
    const next = safeNext(form.next);
    const blocked = requireUser(c, next);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(num)) return c.text('Invalid blog', 400);

    const user = c.get('user');
    const db = c.env.DB;
    const blog = await db.prepare('SELECT id, name, removed FROM blogs WHERE num = ?').bind(num).first();
    if (!blog) return c.text('Not found', 404);

    const existing = await db.prepare('SELECT 1 FROM blocked_blogs WHERE user_id = ? AND blog_id = ?')
      .bind(user.id, blog.id).first();
    if (existing) {
      await db.prepare('DELETE FROM blocked_blogs WHERE user_id = ? AND blog_id = ?')
        .bind(user.id, blog.id).run();
    } else {
      if (blog.removed) return c.text('Not found', 404);
      await db.prepare('INSERT INTO blocked_blogs (user_id, blog_id, created_at) VALUES (?, ?, ?)')
        .bind(user.id, blog.id, now()).run();
    }

    return c.redirect(next, 303);
  });

  app.post('/comment', async (c) => {
    const form = await c.req.parseBody();
    const postId = parseInt(form.post_id, 10);
    const parentId = form.parent_id ? parseInt(form.parent_id, 10) : null;
    const body = String(form.body ?? '').replace(/\r\n/g, '\n').trim();
    const back = `/p/${postId}`;
    const blocked = requireUser(c, back);
    if (blocked) return blocked;
    const user = c.get('user');
    const error = (message) => c.redirect(`${back}?error=${encodeURIComponent(message)}#comment-form`, 303);

    const result = await createComment(c.env.DB, { postId, parentId, user, body });
    if (result.error) return result.status === 404 ? c.text('Not found', 404) : error(result.error);
    purgePostPage(c, postId);
    purgeHot(c);
    purgePage(c, '/discussions');
    purgePage(c, `/u/${user.username}`);
    return c.redirect(`${back}#c${result.id}`, 303);
  });

  // Authors, admins, and the blog's verified owner can delete a comment;
  // replies stay visible under "[已删除]". The body is kept so a moderator can
  // restore the comment (the views never render it once deleted).
  app.post('/comment/:id{[0-9]+}/delete', async (c) => {
    const user = c.get('user');
    if (!user) return c.text('Forbidden', 403);
    const result = await deleteComment(c.env.DB, { commentId: parseInt(c.req.param('id'), 10), user });
    if (result.error) return c.text(result.error, result.status ?? 400);
    purgePostPage(c, result.postId);
    purgeHot(c);
    purgePage(c, '/discussions');
    return c.redirect(`/p/${result.postId}`, 303);
  });
}
