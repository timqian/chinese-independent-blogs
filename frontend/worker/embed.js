// Embedded comments for other blogs. The widget runs in an iframe on
// indi.blog, so its own pages can be framed, but authentication uses a bearer
// token obtained from a login popup rather than a third-party cookie.
import { randomToken, sha256 } from './auth.js';
import { createComment, deleteComment, voteComment, votePost, votedIds } from './discuss.js';
import { commentsSection, embedHelpPage, embedNotFoundPage, embedPage, handoffPage } from './views.js';
import { urlCandidates, urlKey } from './url.js';

const CODE_TTL = 60;                 // seconds a handoff code is valid
const TOKEN_DAYS = 30;               // embed login lifetime
const now = () => Math.floor(Date.now() / 1000);
const siteUrl = (c) => c.env.SITE_URL || new URL(c.req.url).origin;

function bearerToken(c) {
  const header = c.req.header('Authorization') ?? '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

async function embedUser(c) {
  const token = bearerToken(c);
  if (!token) return null;
  return c.env.DB.prepare(`
    SELECT u.* FROM embed_sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.banned = 0`)
    .bind(await sha256(token), now()).first();
}

const postById = (db, id) => db.prepare(`
  SELECT p.id, p.url, p.title, p.summary, p.published_at, p.score, p.comment_count,
         p.blog_id, b.num, b.name, b.url AS blog_url, b.icon_key, b.removed
  FROM posts p JOIN blogs b ON b.id = p.blog_id
  WHERE p.id = ?`).bind(id).first();

const ownerFor = (db, blogId) => db.prepare(`
  SELECT bc.user_id FROM blog_claims bc JOIN users u ON u.id = bc.user_id
  WHERE bc.blog_id = ? AND bc.verified_at IS NOT NULL AND u.banned = 0`).bind(blogId).first();

const commentsFor = (db, postId) => db.prepare(`
  SELECT c.id, c.parent_id, c.user_id, c.body, c.score, c.deleted, c.created_at, u.username, u.avatar_url
  FROM comments c JOIN users u ON u.id = c.user_id
  WHERE c.post_id = ? ORDER BY c.score DESC, c.created_at ASC`).bind(postId).all();

async function sectionData(db, post, user) {
  const [{ results: comments }, owner] = await Promise.all([commentsFor(db, post.id), ownerFor(db, post.blog_id)]);
  const userId = user?.id ?? null;
  const [voted, commentVoted] = await Promise.all([
    votedIds(db, 'votes', 'post_id', userId, [post.id]),
    votedIds(db, 'comment_votes', 'comment_id', userId, comments.map((c) => c.id)),
  ]);
  return { comments, ownerId: owner?.user_id ?? null, voted, commentVoted };
}

async function sectionJson(db, post, user) {
  const data = await sectionData(db, post, user);
  const html = String(commentsSection({
    post, comments: data.comments, user, voted: data.commentVoted,
    now: now(), ownerId: data.ownerId, embed: true,
  }));
  return {
    html,
    post: { score: post.score, voted: data.voted.has(post.id) },
    commentCount: post.comment_count,
    user: user ? { username: user.username } : null,
  };
}

async function renderEmbed(c, post, theme, user = null, error = '') {
  const data = await sectionData(c.env.DB, post, user);
  const blog = {
    id: post.blog_id, num: post.num, name: post.name,
    icon: post.icon_key ? `/icons/${post.icon_key}` : undefined,
    ownerId: data.ownerId,
  };
  c.header('Cache-Control', 'no-store');
  return c.html(embedPage({
    site: siteUrl(c), post, blog, comments: data.comments, user,
    voted: data.voted, commentVoted: data.commentVoted, now: now(), error, theme,
  }));
}

function purge(c, path) {
  c.executionCtx.waitUntil(caches.default.delete(new Request(new URL(path, c.req.url).href)).catch(() => {}));
}

function purgePost(c, postId, username) {
  purge(c, `/p/${postId}`);
  if (username) purge(c, `/u/${username}`);
}

async function resolvePost(db, rawUrl) {
  const key = urlKey(rawUrl);
  if (!key) return null;
  const select = `
    SELECT p.id, p.url, p.title, p.summary, p.published_at, p.score, p.comment_count,
           p.blog_id, b.num, b.name, b.url AS blog_url, b.icon_key, b.removed
    FROM posts p JOIN blogs b ON b.id = p.blog_id`;
  let row = await db.prepare(`${select} WHERE p.url_key = ? AND b.removed = 0 LIMIT 1`).bind(key).first();
  if (row) return row;
  // Posts stored before url_key existed
  row = await db.prepare(`${select} WHERE p.url = ? AND b.removed = 0 LIMIT 1`).bind(rawUrl).first();
  if (row) return row;
  const candidates = urlCandidates(key).filter((u) => u !== rawUrl);
  if (candidates.length) {
    row = await db.prepare(`${select} WHERE p.url IN (${candidates.map(() => '?').join(',')}) AND b.removed = 0 LIMIT 1`)
      .bind(...candidates).first();
  }
  return row ?? null;
}

const isPostId = (n) => Number.isSafeInteger(n) && n > 0;

export function registerEmbedRoutes(app) {
  app.use('/api/embed/*', async (c, next) => {
    await next();
    c.res.headers.set('Cache-Control', 'no-store');
  });

  // The article itself. `url` is the canonical URL printed by the blog.
  app.get('/embed', async (c) => {
    const rawUrl = c.req.query('url');
    const post = rawUrl ? await resolvePost(c.env.DB, rawUrl) : null;
    if (!post) {
      c.header('Cache-Control', 'no-store');
      return c.html(embedNotFoundPage({ site: siteUrl(c) }), 404);
    }
    return renderEmbed(c, post, c.req.query('theme') ?? '');
  });

  app.get('/embed/p/:id{[0-9]+}', async (c) => {
    const post = await postById(c.env.DB, parseInt(c.req.param('id'), 10));
    if (!post || post.removed) {
      c.header('Cache-Control', 'no-store');
      return c.html(embedNotFoundPage({ site: siteUrl(c) }), post?.removed ? 410 : 404);
    }
    return renderEmbed(c, post, c.req.query('theme') ?? '');
  });

  // Public instructions for blog owners, including a copy-paste prompt for
  // coding agents.
  app.get('/embed/help', async (c) => {
    const num = parseInt(c.req.query('blog') ?? '', 10);
    const blog = Number.isSafeInteger(num)
      ? await c.env.DB.prepare('SELECT num, name FROM blogs WHERE num = ? AND removed = 0').bind(num).first()
      : null;
    c.header('Cache-Control', 'no-store');
    return c.html(embedHelpPage({ site: siteUrl(c), user: c.get('user'), blog: blog ?? null }));
  });

  // Top-level page shown in the login popup. It creates a one-time code and
  // embed-handoff.js posts it to the iframe that opened the popup.
  app.get('/embed/handoff', async (c) => {
    const url = new URL(c.req.url);
    const next = url.pathname + url.search;
    const user = c.get('user');
    if (!user) return c.redirect(`/login?next=${encodeURIComponent(next)}`, 303);
    if (!user.username) return c.redirect(`/settings?next=${encodeURIComponent(next)}`, 303);

    const code = randomToken(32);
    const t = now();
    const db = c.env.DB;
    await db.batch([
      db.prepare('DELETE FROM embed_codes WHERE expires_at < ?').bind(t - 3600),
      db.prepare('DELETE FROM embed_sessions WHERE expires_at < ?').bind(t - 86400),
      db.prepare('INSERT INTO embed_codes (code_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .bind(await sha256(code), user.id, t, t + CODE_TTL),
    ]);
    c.header('Cache-Control', 'no-store');
    return c.html(handoffPage({ code }));
  });

  // Exchange the one-time code for a bearer token.
  app.post('/api/embed/session', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) ?? {};
    const code = String(body.code ?? '');
    if (!code || code.length > 200) return c.json({ error: '登录已过期，请重试。' }, 400);

    const db = c.env.DB;
    const hash = await sha256(code);
    const t = now();
    const row = await db.prepare(`
      SELECT ec.user_id, u.username, u.avatar_url, u.banned
      FROM embed_codes ec JOIN users u ON u.id = ec.user_id
      WHERE ec.code_hash = ? AND ec.used_at IS NULL AND ec.expires_at > ?`).bind(hash, t).first();
    if (!row || row.banned) return c.json({ error: '登录已过期，请重试。' }, 400);

    const used = await db.prepare('UPDATE embed_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL').bind(t, hash).run();
    if (!used.meta.changes) return c.json({ error: '登录已过期，请重试。' }, 400);

    const token = randomToken(32);
    await db.prepare('INSERT INTO embed_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .bind(await sha256(token), row.user_id, t, t + TOKEN_DAYS * 86400).run();
    return c.json({ token, user: { username: row.username, avatar_url: row.avatar_url } });
  });

  // Authenticated state of a post's comments. Anonymous requests also work so
  // the client can fall back after a token expires.
  app.get('/api/embed/comments', async (c) => {
    const postId = parseInt(c.req.query('post') ?? '', 10);
    const post = isPostId(postId) ? await postById(c.env.DB, postId) : null;
    if (!post || post.removed) return c.json({ error: '文章不存在' }, 404);
    const hasToken = Boolean(bearerToken(c));
    const user = await embedUser(c);
    if (hasToken && !user) return c.json({ error: '登录已过期', login: true }, 401);
    return c.json(await sectionJson(c.env.DB, post, user));
  });

  app.post('/api/embed/comment', async (c) => {
    const user = await embedUser(c);
    if (!user) return c.json({ error: '请先登录', login: true }, 401);
    const body = (await c.req.json().catch(() => ({}))) ?? {};
    const postId = parseInt(body.post_id ?? body.postId ?? '', 10);
    const rawParent = body.parent_id ?? body.parentId;
    const parentId = rawParent ? parseInt(rawParent, 10) : null;
    if (!isPostId(postId)) return c.json({ error: '文章不存在' }, 404);
    if (parentId !== null && !isPostId(parentId)) return c.json({ error: '要回复的评论不存在。' }, 400);

    const db = c.env.DB;
    const post = await postById(db, postId);
    if (!post || post.removed) return c.json({ error: '文章不存在' }, 404);
    const result = await createComment(db, { postId, parentId, user, body: body.body });
    if (result.error) return c.json({ error: result.error }, result.status ?? 400);
    purgePost(c, postId, user.username);
    const updated = await postById(db, postId);
    return c.json({ ...(await sectionJson(db, updated, user)), commentId: result.id });
  });

  app.post('/api/embed/vote', async (c) => {
    const user = await embedUser(c);
    if (!user) return c.json({ error: '请先登录', login: true }, 401);
    const body = (await c.req.json().catch(() => ({}))) ?? {};
    const rawPost = body.post_id ?? body.postId;
    const rawComment = body.comment_id ?? body.commentId;
    const postId = rawPost ? parseInt(rawPost, 10) : null;
    const commentId = rawComment ? parseInt(rawComment, 10) : null;
    if (postId !== null && !isPostId(postId)) return c.json({ error: '参数错误' }, 400);
    if (commentId !== null && !isPostId(commentId)) return c.json({ error: '参数错误' }, 400);

    const db = c.env.DB;
    let result;
    if (commentId !== null) result = await voteComment(db, { commentId, user });
    else if (postId !== null) result = await votePost(db, { postId, user });
    else return c.json({ error: '参数错误' }, 400);
    if (result.error) return c.json({ error: result.error }, result.status ?? 400);

    const targetId = result.postId ?? postId;
    const post = await postById(db, targetId);
    if (!post || post.removed) return c.json({ error: '文章不存在' }, 404);
    purgePost(c, targetId, user.username);
    if (postId !== null) purge(c, `/u/${user.username}/upvoted`);
    return c.json(await sectionJson(db, post, user));
  });

  app.post('/api/embed/comment/:id{[0-9]+}/delete', async (c) => {
    const user = await embedUser(c);
    if (!user) return c.json({ error: '请先登录', login: true }, 401);
    const db = c.env.DB;
    const result = await deleteComment(db, { commentId: parseInt(c.req.param('id'), 10), user });
    if (result.error) return c.json({ error: result.error }, result.status ?? 400);
    const post = await postById(db, result.postId);
    if (!post || post.removed) return c.json({ error: '文章不存在' }, 404);
    purgePost(c, result.postId, user.username);
    return c.json(await sectionJson(db, post, user));
  });

  app.post('/api/embed/logout', async (c) => {
    const token = bearerToken(c);
    if (token) await c.env.DB.prepare('DELETE FROM embed_sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return c.json({ ok: true });
  });
}
