// Blog ownership claims. A blogger proves control of the blog's site with a
// DNS TXT record, a meta tag on the homepage, or a matching GitHub Pages
// account; a verified claim is shown on the blog page and gives the owner a
// "博主" badge on their comments plus notifications for new comments.
import { requireUser } from './auth.js';
import { claimPage, errorPage } from './views.js';
import { readTextCapped, USER_AGENT } from '../../scripts/lib/feed.mjs';

const CLAIM_TTL = 7 * 86400;       // a pending claim's token stays valid this long
const CHECK_INTERVAL = 30;         // seconds between verification attempts
const DNS_TIMEOUT = 5000;
const META_TIMEOUT = 10_000;
const META_MAX_BYTES = 1024 * 1024;

const now = () => Math.floor(Date.now() / 1000);
const siteUrl = (c) => c.env.SITE_URL || new URL(c.req.url).origin;

function claimToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function statsFor(db) {
  const row = await db.prepare("SELECT value FROM meta WHERE key = 'stats'").first();
  return row ? JSON.parse(row.value) : null;
}

const blogForView = (b) => ({
  id: b.id, num: b.num, name: b.name, url: b.url,
  icon: b.icon_key ? `/icons/${b.icon_key}` : undefined,
});

const blogByNum = (db, num) => db.prepare(
  'SELECT id, num, name, url, feed, icon_key, removed FROM blogs WHERE num = ?').bind(num).first();

// The verified owner, if any. Banned owners still count so their claim blocks
// a new one until an admin removes it.
async function ownerFor(db, blogId) {
  const row = await db.prepare(`
    SELECT u.id, u.username, u.avatar_url, bc.method, bc.verified_at
    FROM blog_claims bc JOIN users u ON u.id = bc.user_id
    WHERE bc.blog_id = ? AND bc.verified_at IS NOT NULL`)
    .bind(blogId).first();
  return row ?? null;
}

const claimFor = (db, blogId, userId) => db.prepare(
  'SELECT * FROM blog_claims WHERE blog_id = ? AND user_id = ?').bind(blogId, userId).first();

// A pending claim is created on first visit and regenerated after it expires.
async function ensurePendingClaim(db, blogId, userId) {
  const t = now();
  const claim = await claimFor(db, blogId, userId);
  if (claim?.verified_at) return claim;
  if (claim && t - claim.created_at <= CLAIM_TTL) return claim;
  const token = claimToken();
  await db.prepare(`
    INSERT INTO blog_claims (blog_id, user_id, token, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (blog_id, user_id) DO UPDATE SET
      token = excluded.token, created_at = excluded.created_at,
      method = NULL, last_checked_at = NULL, verified_at = NULL`)
    .bind(blogId, userId, token, t).run();
  return { ...claim, blog_id: blogId, user_id: userId, token, method: null, created_at: t, last_checked_at: null, verified_at: null };
}

// <login>.github.io is controlled by that GitHub account, so the existing
// GitHub sign-in is enough proof; no DNS or HTML edit needed.
function githubPagesMatch(blogUrl, user) {
  if (!user.github_login) return false;
  try {
    return new URL(blogUrl).hostname.toLowerCase() === `${user.github_login.toLowerCase()}.github.io`;
  } catch {
    return false;
  }
}

function dnsNames(blogUrl) {
  try {
    const host = new URL(blogUrl).hostname.toLowerCase();
    const names = [`_indi.${host}`];
    // Accept the record on the bare domain too when the blog uses www
    if (host.startsWith('www.')) names.push(`_indi.${host.slice(4)}`);
    return names;
  } catch {
    return [];
  }
}

async function verifyDns(blogUrl, token) {
  const names = dnsNames(blogUrl);
  if (!names.length) return { ok: false, error: '博客地址无效' };
  let lastError = '未找到 TXT 记录';
  for (const name of names) {
    try {
      const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`, {
        headers: { Accept: 'application/dns-json' },
        signal: AbortSignal.timeout(DNS_TIMEOUT),
      });
      if (!res.ok) {
        lastError = `DNS 查询失败（HTTP ${res.status}）`;
        continue;
      }
      const data = await res.json();
      const answers = Array.isArray(data.Answer) ? data.Answer : [];
      // TXT values may be split into several quoted strings; join them.
      const found = answers.some((a) => String(a.data ?? '').replace(/"/g, '').replace(/\s+/g, '').includes(token));
      if (found) return { ok: true };
      lastError = `未找到 ${name} 的 TXT 记录`;
    } catch (err) {
      lastError = err.name === 'TimeoutError' ? 'DNS 查询超时' : 'DNS 查询失败';
    }
  }
  return { ok: false, error: lastError };
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
}

function hasMetaToken(html, token) {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (attr(m[0], 'name')?.toLowerCase() === 'indi-site-verification' && attr(m[0], 'content')?.trim() === token) return true;
  }
  return false;
}

async function verifyMeta(blogUrl, token) {
  let url;
  try {
    url = new URL(blogUrl);
  } catch {
    return { ok: false, error: '博客地址无效' };
  }
  if (!/^https?:$/.test(url.protocol)) return { ok: false, error: '博客地址无效' };
  try {
    const res = await fetch(url.href, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
      signal: AbortSignal.timeout(META_TIMEOUT),
    });
    if (!res.ok) {
      res.body?.cancel();
      return { ok: false, error: `无法访问博客首页（HTTP ${res.status}）` };
    }
    const text = await readTextCapped(res, META_MAX_BYTES);
    return hasMetaToken(text, token)
      ? { ok: true }
      : { ok: false, error: '博客首页里没有找到 meta 标签' };
  } catch (err) {
    const error = err.code === 'TOO_LARGE'
      ? '博客首页太大，无法检查'
      : err.name === 'TimeoutError' ? '访问博客首页超时' : '无法访问博客首页';
    return { ok: false, error };
  }
}

function notFound(c, stats, status = 404) {
  return c.html(errorPage({
    site: siteUrl(c), stats, user: c.get('user'), status,
    message: status === 410 ? '博客已移除' : '页面不存在',
  }), status);
}

// Drop cached anonymous copies so a new owner badge or profile entry shows.
function purgePath(c, path) {
  const url = new URL(path, c.req.url).href;
  c.executionCtx.waitUntil(caches.default.delete(new Request(url)).catch(() => {}));
}
const purgeBlogPage = (c, num) => purgePath(c, `/b/${num}`);

function claimView(c, stats, blog, { owner = null, claim = null, error = null, expired = false } = {}) {
  return claimPage({
    site: siteUrl(c), stats, user: c.get('user'), blog: blogForView(blog),
    owner, claim, error, expired,
    githubShortcut: githubPagesMatch(blog.url, c.get('user')),
  });
}

export function registerClaimRoutes(app) {
  app.get('/b/:num{[0-9]+}/claim', async (c) => {
    const num = parseInt(c.req.param('num'), 10);
    const gate = requireUser(c, `/b/${num}/claim`);
    if (gate) return gate;
    const db = c.env.DB;
    const stats = await statsFor(db);
    const blog = await blogByNum(db, num);
    if (!blog || blog.removed) return notFound(c, stats, blog?.removed ? 410 : 404);
    const user = c.get('user');
    const owner = await ownerFor(db, blog.id);
    if (owner) {
      return c.html(claimView(c, stats, blog, {
        owner,
        claim: owner.id === user.id ? await claimFor(db, blog.id, user.id) : null,
      }));
    }
    const claim = await ensurePendingClaim(db, blog.id, user.id);
    return c.html(claimView(c, stats, blog, {
      claim,
      error: c.req.query('error'),
      expired: c.req.query('expired') === '1',
    }));
  });

  app.post('/b/:num{[0-9]+}/claim/verify', async (c) => {
    const num = parseInt(c.req.param('num'), 10);
    const gate = requireUser(c, `/b/${num}/claim`);
    if (gate) return gate;
    const db = c.env.DB;
    const stats = await statsFor(db);
    const blog = await blogByNum(db, num);
    if (!blog || blog.removed) return notFound(c, stats, blog?.removed ? 410 : 404);
    const user = c.get('user');
    const t = now();

    const owner = await ownerFor(db, blog.id);
    if (owner) {
      return c.html(claimView(c, stats, blog, {
        owner,
        claim: owner.id === user.id ? await claimFor(db, blog.id, user.id) : null,
        error: owner.id === user.id ? null : '这个博客已经被其他用户认领了。',
      }), owner.id === user.id ? 200 : 409);
    }

    const claim = await claimFor(db, blog.id, user.id);
    if (!claim || t - claim.created_at > CLAIM_TTL) {
      return c.redirect(`/b/${num}/claim?expired=1`, 303);
    }
    if (claim.last_checked_at && t - claim.last_checked_at < CHECK_INTERVAL) {
      return c.html(claimView(c, stats, blog, { claim, error: '验证太频繁了，请 30 秒后再试。' }), 429);
    }
    await db.prepare('UPDATE blog_claims SET last_checked_at = ? WHERE blog_id = ? AND user_id = ?')
      .bind(t, blog.id, user.id).run();

    let method = null;
    let error = null;
    if (githubPagesMatch(blog.url, user)) {
      method = 'github';
    } else {
      const dns = await verifyDns(blog.url, claim.token);
      if (dns.ok) {
        method = 'dns';
      } else {
        const meta = await verifyMeta(blog.url, claim.token);
        if (meta.ok) method = 'meta';
        else error = `${dns.error}；${meta.error}。`;
      }
    }
    if (!method) {
      return c.html(claimView(c, stats, blog, { claim, error: `没有找到验证记录（${error}）` }), 400);
    }

    // Someone may have verified the same blog while this page was open.
    const verified = await ownerFor(db, blog.id);
    if (verified && verified.id !== user.id) {
      return c.html(claimView(c, stats, blog, {
        owner: verified, error: '这个博客刚刚被其他用户认领了。',
      }), 409);
    }
    try {
      await db.prepare(`
        UPDATE blog_claims SET verified_at = ?, method = ?, last_checked_at = ?
        WHERE blog_id = ? AND user_id = ? AND verified_at IS NULL`)
        .bind(t, method, t, blog.id, user.id).run();
    } catch (err) {
      // The unique index on verified claims is the final arbiter of races.
      const again = await ownerFor(db, blog.id);
      return c.html(claimView(c, stats, blog, {
        owner: again, error: '这个博客刚刚被其他用户认领了。',
      }), 409);
    }
    // Other pending claims can no longer succeed.
    await db.prepare('DELETE FROM blog_claims WHERE blog_id = ? AND user_id <> ? AND verified_at IS NULL')
      .bind(blog.id, user.id).run();
    purgeBlogPage(c, num);
    purgePath(c, `/u/${user.username}`);
    purgePath(c, `/u/${user.username}/blogs`);
    return c.redirect(`/b/${num}?claimed=1`, 303);
  });

  // The owner can cancel a pending claim or unclaim a verified blog. Admins
  // transfer ownership by deleting the row (see README).
  app.post('/b/:num{[0-9]+}/claim/delete', async (c) => {
    const num = parseInt(c.req.param('num'), 10);
    const gate = requireUser(c, `/b/${num}/claim`);
    if (gate) return gate;
    const db = c.env.DB;
    const stats = await statsFor(db);
    const blog = await blogByNum(db, num);
    if (!blog || blog.removed) return notFound(c, stats, blog?.removed ? 410 : 404);
    const user = c.get('user');
    await db.prepare('DELETE FROM blog_claims WHERE blog_id = ? AND user_id = ?').bind(blog.id, user.id).run();
    purgeBlogPage(c, num);
    purgePath(c, `/u/${user.username}`);
    purgePath(c, `/u/${user.username}/blogs`);
    return c.redirect(`/b/${num}?unclaimed=1`, 303);
  });
}
