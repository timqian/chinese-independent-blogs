// Server-rendered HTML. Every page is complete without JavaScript, so search
// engines (Baidu doesn't run JS) see the real content; /app.js only adds
// in-place voting and following, and directory search.
import { html, raw } from 'hono/html';
import { CATEGORIES } from './categories.js';

export const SITE_NAME = 'indi';
// Suggestions and feedback happen on Bodhi; this links to the indi.blog token page there
const FEEDBACK_URL = 'https://bodhi.wtf/token/0x5e1ed306Bb5192b340851DFd5dB01A963b3c2b21';
// What Indi is, for titles and descriptions that need the Chinese keywords
export const SITE_TAGLINE = '中文独立博客';
// Name under the icon when the site is added to the home screen
const APP_NAME = 'indi.blog';
// Bump this when favicon/app icons change: iOS and browsers cache them by URL.
const ICON_VERSION = '20261210';
// Bump this when style.css changes: the file itself is cached for 10 minutes,
// and an old stylesheet with new markup can break the comment/discussion layout.
const CSS_VERSION = '20261225-1';
const JS_VERSION = '20261214-3';
const TZ = 'Asia/Shanghai';
const DAY = 86400;

const fDayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fTime = new Intl.DateTimeFormat('zh-CN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const fDate = new Intl.DateTimeFormat('zh-CN', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fMonth = new Intl.DateTimeFormat('zh-CN', { timeZone: TZ, month: 'numeric' });

export const categoryName = (id) => CATEGORIES.find(([cid]) => cid === id)?.[1];
// Links to blogs and posts come from feeds and the CSV; only http(s) may become an href
const safeHref = (url) => (/^https?:\/\//i.test(url ?? '') ? url : '#');
const iso = (t) => new Date(t * 1000).toISOString();
const dayKey = (t) => fDayKey.format(t * 1000);
export const host = (u) => {
  try {
    return new URL(u).host.replace(/^www\./, '');
  } catch {
    return u;
  }
};
const hue = (s) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
};
const glyph = (name) => ([...name.replace(/^[\s\p{P}\p{S}]+/u, '')][0] ?? '·').toUpperCase();
const current = (on) => (on ? raw(' aria-current="page"') : '');

function ago(t, now) {
  if (!t) return '—';
  const d = (now - t) / DAY;
  if (d < 1) return '今天';
  if (d < 2) return '昨天';
  if (d < 30) return `${Math.floor(d)} 天前`;
  if (d < 365) return `${Math.floor(d / 30)} 个月前`;
  return `${Math.floor(d / 365)} 年前`;
}

// Finer-grained than ago(), for comments
function timeAgo(t, now) {
  const s = now - t;
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < DAY) return `${Math.floor(s / 3600)} 小时前`;
  if (s < 30 * DAY) return `${Math.floor(s / DAY)} 天前`;
  return fDate.format(t * 1000);
}

// Favicon over a letter tile; the tile shows if there's no icon or it fails to load
function avatar(blog, cls = '') {
  return html`<span class="av ${cls}" style="--h:${hue(blog.id)}" aria-hidden="true">${glyph(blog.name)}${blog.icon ? html`<img src="${blog.icon}" alt="" loading="lazy" decoding="async">` : ''
    }</span>`;
}

function spark(m, w = 62, h = 16) {
  if (!m) return html`<svg class="spark" width="${w}" height="${h}" aria-hidden="true"></svg>`;
  const max = Math.max(...m, 1);
  const bw = w / 12;
  const bars = m.map((v, i) => {
    const bh = v ? Math.max(3, (v / max) * h) : 2;
    return `<rect class="${v ? 'on' : 'off'}" x="${(i * bw + 1).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${bh.toFixed(1)}" rx="1"/>`;
  });
  const total = m.reduce((a, b) => a + b, 0);
  return html`<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="近 12 个月 ${total} 篇">${raw(bars.join(''))}</svg>`;
}

const favicon = (blog) => avatar(blog, 'sm');

// A user's picture, or a letter tile from their name; round to tell people from blogs
const userAvatar = (u, cls = 'xs') => avatar({ id: u.username ?? '?', name: u.username ?? '?', icon: u.avatar_url }, `round ${cls}`);

// A plain form like voting; following needs an account (it lives on the server)
// Follower count next to the button; `showZero` keeps "0 人关注" visible on blog pages
function followButton(blog, following, next, { showZero = false } = {}) {
  const on = following?.has(blog.num);
  const n = blog.followers ?? 0;
  return html`<div class="follow-box">
    <a class="followers" href="/b/${blog.num}/followers"${n || showZero ? '' : raw(' hidden')}>${n} 人关注</a>
    <form class="follow-form" method="post" action="/follow">
      <input type="hidden" name="num" value="${blog.num}"><input type="hidden" name="next" value="${next}">
      <button type="submit" class="follow" aria-pressed="${on ? 'true' : 'false'}">${on ? '已关注' : '关注'}</button>
    </form>
  </div>`;
}

// A plain form, so voting works without JS; app.js upgrades it to fetch()
function voteForm({ action, field, id, score, voted, next, label }) {
  return html`<form class="vote" method="post" action="${action}">
    <input type="hidden" name="${field}" value="${id}"><input type="hidden" name="next" value="${next}">
    <button type="submit" aria-pressed="${voted ? 'true' : 'false'}" aria-label="${label}" title="${label}">▲</button><span class="score">${score || ''}</span>
  </form>`;
}
const postVote = (p, voted, next) => voteForm({ action: '/vote', field: 'post_id', id: p.id, score: p.score, voted: voted?.has(p.id), next, label: '给这篇文章投票' });

// Own comments keep the vote button visible for a consistent layout, but it
// is disabled: authors cannot vote for themselves.
function ownVote(score) {
  return html`<div class="vote vote-static" title="自己的评论不能投票">
    <button type="button" disabled aria-label="自己的评论不能投票">▲</button><span class="score">${score || ''}</span>
  </div>`;
}

// One place for the comment vote control, shared by the post page and the
// discussions page.
function commentVote(c, { user, voted, next }) {
  if (c.deleted) return '';
  if (user && user.id === c.user_id) return ownVote(c.score);
  return voteForm({
    action: '/comment-vote', field: 'comment_id', id: c.id, score: c.score,
    voted: voted?.has(c.id), next, label: '给这条评论投票',
  });
}

const commentsLink = (p) => html`<a class="discuss" href="/p/${p.id}">${p.comment_count ? `${p.comment_count} 条评论` : '讨论'}</a>`;

function jsonLdScript(data) {
  // Escape "<" so a title can't close the script tag
  return raw(`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`);
}

function breadcrumbs(site, items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: site + path })),
  };
}

const NAV = [
  ['latest', '/latest', '最新'],
  ['discussions', '/discussions', '讨论'],
  ['following', '/following', '关注'],
];

// Shown when "每小时抓取一次 RSS" is clicked; keep in sync with nextCheckIn in crawl.js
const CRAWL_DETAILS = '30 天内有更新的博客每小时检查一次，一年内有更新的每 3 小时，更久没更新的每 12 小时。抓取失败时会先照常重试，失败超过一天后逐步降低频率（12 小时、3 天、7 天）；连续 7 天抓不到标记为疑似失效，超过 90 天标记为已失效、每 90 天才检查一次。恢复后自动回到正常节奏。RSS 没有变化时只发一个很小的请求，不会重复下载。';

// GitHub-style "Star | 12.3k" button, drawn here instead of loading a badge
// image from a third-party service (slow from mainland China)
const GITHUB_MARK = 'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z';
function githubBadge(stars) {
  const count = stars == null ? '' : stars >= 1000 ? `${(stars / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(stars);
  return html`<a class="gh-badge" href="https://github.com/timqian/chinese-independent-blogs" target="_blank" rel="noopener" title="在 GitHub 上给这个项目点 Star">
    <span class="gh-star"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="${GITHUB_MARK}"/></svg>Star</span>${count ? html`<span class="gh-count">${count}</span>` : ''}
  </a>`;
}

// Category links: in the sidebar on wide screens, and as one scrolling row
// above the latest list on narrow ones
function categoryLinks(cat, cls) {
  return html`<nav class="${cls}" aria-label="分类">
    <a href="/latest"${current(cat === '')}>全部</a>
    ${CATEGORIES.map(([id, name]) => html`<a href="/c/${id}"${current(cat === id)}>${name}</a>`)}
  </nav>`;
}

// ---------- layout ----------

export function layout({ site, path, canonicalPath = path, title, description, nav, noindex, jsonLd = [], stats, user, cat = null, body }) {
  const canonical = site + canonicalPath;
  return html`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${canonical}">
${noindex ? html`<meta name="robots" content="noindex, follow">` : ''}
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${canonical}">
<meta property="og:type" content="website">
<meta property="og:locale" content="zh_CN">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#f6f7f9" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#12151b" media="(prefers-color-scheme: dark)">
<meta name="application-name" content="${APP_NAME}">
<meta name="apple-mobile-web-app-title" content="${APP_NAME}">
<link rel="icon" href="/favicon.svg?v=${ICON_VERSION}" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png?v=${ICON_VERSION}" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=${ICON_VERSION}" sizes="180x180">
<link rel="manifest" href="/site.webmanifest?v=${ICON_VERSION}">
<link rel="stylesheet" href="/style.css?v=${CSS_VERSION}">
<script src="/app.js" defer></script>
<!-- Analytics are inert here; app.js turns them into real scripts after the
     page's load event. As defer scripts in the head they delayed
     DOMContentLoaded/load by up to ~2s when their hosts were slow. -->
<script type="text/plain" data-src="https://vibefriends.com/telemetry/v1.js"
  data-vc-product-id="cmwu4gnsj003g01ns86uu8alg"
  data-vc-auth-key="vc_web_Kv8Z3WL-RQtTBTkHxAJejxK5-lWXlI6qiOIC0nLnRPs"
></script>
<script type="text/plain" data-src="https://cloud.umami.is/script.js" data-website-id="099dd0af-c585-4e91-8ffa-3ceba97f4447"></script>
${jsonLd.map(jsonLdScript)}
</head>
<body>
<div class="wrap">
  <header class="top">
    <a class="brand" href="/" title="${SITE_NAME} · ${SITE_TAGLINE}">${SITE_NAME}</a>
    <nav class="tabs" aria-label="主导航">
      ${NAV.map(([id, href, label]) => html`<a href="${href}"${current(nav === id)}>${label}</a>`)}
    </nav>
    <div class="account"><a href="${FEEDBACK_URL}" target="_blank" rel="noopener" title="在 Bodhi 上提建议">建议 ↗</a><a class="search" href="/blogs" title="搜索博客" aria-label="搜索博客"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></a>${user
      ? html`${user.username
        ? html`<a class="inbox" href="/notifications" title="${user.unread ? `${user.unread} 条未读消息` : '消息'}" aria-label="${user.unread ? `${user.unread} 条未读消息` : '消息'}"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>${user.unread ? html`<span class="unread">${user.unread > 99 ? '99+' : user.unread}</span>` : ''}</a>
              <a class="me" href="/u/${user.username}" title="${user.username}" aria-label="${user.username}">${userAvatar(user)}</a>`
        : html`<a href="/settings">设置用户名</a>`}`
      : html`<a href="/login?next=${encodeURIComponent(path)}" rel="nofollow">登录</a>`}</div>
  </header>
  <div class="page">
    <main>${body}</main>
    <aside class="side">
      ${stats ? html`<p class="stats"><a href="/blogs">收录 <b>${stats.blogs.toLocaleString('en-US')}</b> 个博客</a><br>本周 <b>${stats.weekBlogs}</b> 位博主更新<br>24 小时内 <b>${stats.dayPosts}</b> 篇</p>` : ''}
      <h2>分类</h2>
      ${categoryLinks(cat, 'side-cats')}
      <p class="side-links"><a href="/random" rel="nofollow">随机逛一个博客 →</a></p>
      ${githubBadge(stats?.stars)}
      <div class="about">${SITE_NAME} 收录中文独立博客，<details class="hint"><summary>每小时检查一次 RSS。</summary><span class="hint-body">${CRAWL_DETAILS}</span></details>欢迎在 GitHub 上<a href="https://github.com/timqian/chinese-independent-blogs">提交你的博客</a>。想把评论嵌到自己的博客？<a href="/embed/help">看这里</a>。</div>
    </aside>
  </div>
</div>
<div class="toast" id="toast" role="status" hidden></div>
</body>
</html>`;
}

function pager(base, page, hasMore, labels = ['← 较新的文章', '更早的文章 →']) {
  if (page <= 1 && !hasMore) return '';
  const href = (n) => (n <= 1 ? base || '/' : `${base}/page/${n}`);
  return html`<nav class="pager" aria-label="翻页">
    ${page > 1 ? html`<a class="btn" rel="prev" href="${href(page - 1)}">${labels[0]}</a>` : html`<span></span>`}
    <span class="pager-page">第 ${page} 页</span>
    ${hasMore ? html`<a class="btn" rel="next" href="${href(page + 1)}">${labels[1]}</a>` : html`<span></span>`}
  </nav>`;
}

// ---------- latest (/latest, /c/:cat) ----------

// A blog showing more than this many posts on one day is folded into a link
const PER_BLOG_PER_DAY = 2;

// Two lines, HN style: title, then blog · time · comments. No summary on lists.
function postItem(p, { now, folded, voted, next, showDate, rank }) {
  return html`<li class="item${rank ? ' ranked-item' : ''}">
    ${rank ? html`<span class="rank">${rank}.</span>` : ''}
    ${postVote(p, voted, next)}
    <div class="item-main">
      <a class="item-title" href="${safeHref(p.url)}" target="_blank" rel="noopener">${p.title || '(无标题)'}</a>
      <div class="meta">
        <span class="byline"><a class="who" href="/b/${p.blog.num}">${favicon(p.blog)}${p.blog.name}</a>${p.blog.owner ? html`<span class="by">by</span><a class="owner" href="/u/${p.blog.owner}" title="认领这个博客的博主">@${p.blog.owner}</a>` : ''}</span>
        <time datetime="${iso(p.published_at)}">${showDate ? timeAgo(p.published_at, now) : fTime.format(p.published_at * 1000)}</time>
        ${commentsLink(p)}
        ${folded ? html`<a class="more-from" href="/b/${p.blog.num}">同日另有 ${folded} 篇</a>` : ''}
      </div>
    </div>
  </li>`;
}

// A plain list. A blog with more than PER_BLOG_PER_DAY posts on one day shows
// the first ones and folds the rest into a link to its page.
function foldedList(posts, opts) {
  const key = (p) => `${p.blog.num}:${dayKey(p.published_at)}`;
  const count = new Map();
  for (const p of posts) count.set(key(p), (count.get(key(p)) ?? 0) + 1);
  const seen = new Map();
  const items = [];
  for (const p of posts) {
    const n = (seen.get(key(p)) ?? 0) + 1;
    seen.set(key(p), n);
    if (n > PER_BLOG_PER_DAY) continue;
    const total = count.get(key(p));
    items.push(postItem(p, { ...opts, folded: total > PER_BLOG_PER_DAY && n === PER_BLOG_PER_DAY ? total - PER_BLOG_PER_DAY : 0 }));
  }
  return html`<ul class="items">${items}</ul>`;
}

export function timelinePage({ site, stats, user, voted, posts, page, hasMore, cat, now }) {
  const name = cat && categoryName(cat);
  const base = cat ? `/c/${cat}` : '/latest';
  const path = page > 1 ? `${base}/page/${page}` : base;
  const pageSuffix = page > 1 ? ` · 第 ${page} 页` : '';
  const title = name ? `${name}${pageSuffix} · ${SITE_NAME}` : `最新文章${pageSuffix} · ${SITE_NAME}`;
  const description = name
    ? `${SITE_TAGLINE}中「${name}」分类的最新文章，点击直达原博客。`
    : `${stats?.blogs ?? 1400} 个${SITE_TAGLINE}的最新文章，点击直达原博客。`;
  return layout({
    site, stats, user, title, description, path, cat: cat || '',
    nav: 'latest',
    jsonLd: name ? [breadcrumbs(site, [[SITE_NAME, '/'], [name, base]])] : [],
    body: html`
      <h1 class="${name ? 'page-title' : 'visually-hidden'}">${name || '最新文章'}</h1>
      ${categoryLinks(cat || '', 'top-cats')}
      ${posts.length ? foldedList(posts, { now, voted, next: path, showDate: true }) : html`<p class="empty-note">这里还没有文章。</p>`}
      ${pager(base, page, hasMore)}`,
  });
}

// ---------- hot (/) ----------

export function hotPage({ site, stats, user, voted, posts, page, hasMore, now, offset }) {
  const path = page > 1 ? `/page/${page}` : '/';
  const description = `收录 ${stats?.blogs ?? 1400} 个${SITE_TAGLINE}，用一个简单的算法，帮助你找到值得读的内容。`;
  return layout({
    site, stats, user, path, description,
    title: page > 1 ? `热门 · 第 ${page} 页 · ${SITE_NAME}` : `${SITE_NAME} · ${SITE_TAGLINE}`,
    nav: 'hot',
    jsonLd: page === 1 ? [{ '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, alternateName: SITE_TAGLINE, url: `${site}/`, description, inLanguage: 'zh-CN' }] : [],
    body: html`
      <h1 class="visually-hidden">${SITE_NAME} · ${SITE_TAGLINE}热门文章</h1>
      ${posts.length
        ? html`<ol class="items">${posts.map((p, i) => postItem(p, { now, voted, next: path, showDate: true, rank: offset + i + 1 }))}</ol>`
        : html`<p class="empty-note">最近还没有文章。</p>`}
      ${pager('', page, hasMore, ['← 上一页', '下一页 →'])}`,
  });
}

// ---------- discussions (/discussions) ----------

// A comment and its replies as a nested thread, with the post it belongs to.
// `comments` holds the whole thread (or post) in chronological order.
function discussionThread({ post, comments, rootId, now, ownerId = post.ownerId, user = null, voted, next = '/discussions' }) {
  const children = new Map();
  for (const c of comments) {
    const key = c.parent_id ?? 0;
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(c);
  }
  const node = (c, depth) => {
    const kids = (children.get(c.id) ?? []).map((k) => node(k, depth + 1)).filter(Boolean);
    // A deleted comment only stays as a placeholder when it has replies
    if (c.deleted && !kids.length) return '';
    const vote = commentVote(c, { user, voted, next });
    return html`<div class="d-comment" id="c${c.id}">
      <div class="c-vote">${vote}</div>
      <div class="d-head">
        ${c.deleted ? html`<span class="d-user">[已删除]</span>` : html`<a class="d-user" href="/u/${c.username}">${userAvatar({ username: c.username, avatar_url: c.avatar_url })}${c.username}</a>`}
        ${!c.deleted && ownerId && c.user_id === ownerId ? html`<span class="badge author" title="这个博客的博主">博主</span>` : ''}
        <a class="d-time" href="/p/${post.id}/c/${c.id}" title="这条评论的链接"><time datetime="${iso(c.created_at)}">${timeAgo(c.created_at, now)}</time></a>
      </div>
      ${c.deleted ? '' : html`<div class="d-body">${c.body.trim().replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n')}</div>`}
      ${kids.length ? html`<div class="d-replies">${kids}</div>` : ''}
    </div>`;
  };
  const root = comments.find((c) => c.id === rootId);
  return html`<div class="disc">
    ${node(root, 0)}
    <div class="d-on">评论于 <a href="/p/${post.id}">${post.title || '(无标题)'}</a><span>${post.comment_count} 条评论</span></div>
  </div>`;
}

export function discussionsPage({ site, stats, user, items, page, hasMore, now, voted }) {
  const base = '/discussions';
  const path = page > 1 ? `${base}/page/${page}` : base;
  const pageSuffix = page > 1 ? ` · 第 ${page} 页` : '';
  const description = `${SITE_NAME} 上读者对${SITE_TAGLINE}文章的讨论，按最近活跃排序。`;
  return layout({
    site, stats, user, path, description,
    title: `讨论${pageSuffix} · ${SITE_NAME}`,
    nav: 'discussions',
    jsonLd: [breadcrumbs(site, [[SITE_NAME, '/'], ['讨论', base]])],
    body: html`
      <h1 class="visually-hidden">讨论</h1>
      ${items.length ? html`<ol class="discussions">${items.map((d) => html`<li>${discussionThread({ ...d, now, user, voted, next: path })}</li>`)}</ol>` : html`<p class="empty-note">还没有讨论。</p>`}
      ${pager(base, page, hasMore, ['← 较新的讨论', '更早的讨论 →'])}`,
  });
}

// ---------- directory (/blogs) ----------

const DIRECTORY_VIEWS = {
  all: ['全部', '/blogs'],
  active: ['一年内活跃', '/blogs/active'],
  dead: ['疑似失效', '/blogs/dead'],
};

// A crawl error in words people can act on
function errorReason(error) {
  if (!error) return '抓取失败';
  if (error === 'HTTP 404' || error === 'HTTP 410') return `RSS 地址不存在（${error.slice(5)}）`;
  if (error === 'HTTP 530') return '域名无法解析';
  // Cloudflare's codes for sites behind it: 525/526 bad origin certificate, 521–523 origin unreachable
  if (error === 'HTTP 525' || error === 'HTTP 526') return `证书错误（${error.slice(5)}）`;
  if (['HTTP 521', 'HTTP 522', 'HTTP 523'].includes(error)) return `服务器无响应（${error.slice(5)}）`;
  if (error.startsWith('HTTP 5')) return `服务器错误（${error.slice(5)}）`;
  if (error.startsWith('HTTP ')) return `请求被拒绝（${error.slice(5)}）`;
  if (error === 'ssl_error' || /CERT|SSL|TLS/.test(error)) return '证书错误';
  if (error === 'not_a_feed' || error.startsWith('response is not')) return '返回的不是 RSS';
  return '无法连接';
}

const failureBadge = (b) => html`<span class="badge${b.dead ? '' : ' mild'}">${b.gone ? '已失效' : b.dead ? '疑似失效' : '抓取失败'}</span>`;

function blogRow(b, now, following, next, { showFailure = false } = {}) {
  const search = [b.name, host(b.url), ...b.tags].join(' ').toLowerCase();
  const failingFor = !b.failingSince ? '' : now - b.failingSince < DAY
    ? `${Math.max(1, Math.floor((now - b.failingSince) / 3600))} 小时`
    : `${Math.floor((now - b.failingSince) / DAY)} 天`;
  return html`<li class="blog blog-row" data-search="${search}" data-cats="${b.categories.join(' ')}" data-followers="${b.followers ?? 0}" data-last="${b.last ?? 0}" data-num="${b.num}">${avatar(b)}
    <div class="blog-main"><a class="blog-name" href="/b/${b.num}">${b.name}</a>
      <div class="blog-sub">${host(b.url)}${showFailure && b.failingSince
      ? ` · ${errorReason(b.error)} · 已失败 ${failingFor}`
      : b.tags.length ? ` · ${b.tags.slice(0, 4).join(' / ')}` : ''}</div></div>
    <div class="blog-stat">${b.dead || (showFailure && b.failingSince) ? failureBadge(b) : spark(b.monthly)}<span class="ago">${ago(b.last, now)}</span></div>
    ${followButton(b, following, next)}</li>`;
}

export function directoryPage({ site, stats, user, following, blogs, view, sort = 'recent', now }) {
  const [label, path] = DIRECTORY_VIEWS[view];
  const sortHref = (id) => (id === 'recent' ? path : `${path}?sort=${id}`);
  return layout({
    site, stats, user, path,
    title: view === 'all' ? `博客列表 · ${SITE_NAME}` : `博客列表：${label} · ${SITE_NAME}`,
    description: `${blogs.length} 个中文独立博客，${sort === 'followers' ? '按关注数排序' : '按最近更新排序'}，附每月发文数量。`,
    nav: null,
    noindex: view === 'dead',
    jsonLd: [breadcrumbs(site, [[SITE_NAME, '/'], ['博客列表', '/blogs']])],
    body: html`
      <h1 class="visually-hidden">博客列表</h1>
      <div class="controls">
        <input type="search" id="q" placeholder="搜索博客名、域名或标签" aria-label="搜索博客">
        <nav class="seg" aria-label="状态">
          ${Object.entries(DIRECTORY_VIEWS).map(([id, [text, href]]) => html`<a href="${href}"${current(id === view)}>${text}</a>`)}
        </nav>
      </div>
      <div class="top-cats always" id="dir-chips">
        <button data-cat="" aria-pressed="true">全部</button>
        ${CATEGORIES.map(([id, name]) => html`<button data-cat="${id}" aria-pressed="false">${name}</button>`)}
      </div>
      ${view === 'dead' ? html`<p class="list-note">以下博客的 RSS 目前抓取失败，最近失败的在前。连续失败 7 天（RSS 不存在、域名失效等明确错误为 1 天）标记为疑似失效，90 天为已失效。如果你知道正确的 RSS 地址，欢迎<a href="https://github.com/timqian/chinese-independent-blogs/edit/master/blogs-original.csv" target="_blank" rel="noopener">在 GitHub 上修改</a>，合并后一小时内会重新抓取。</p>` : ''}
      <div class="blog-head"${view === 'dead' ? '' : raw(' id="dir-sort"')}>
        <span class="blog-head-count" id="result-count">共 ${blogs.length} 个博客</span>
        ${view === 'dead'
          ? html`<span class="blog-head-sort">最近更新</span><span class="blog-head-sort">关注数</span>`
          : html`<a class="blog-head-sort" href="${sortHref('recent')}" data-sort="recent"${current(sort === 'recent')}>最近更新</a><a class="blog-head-sort" href="${sortHref('followers')}" data-sort="followers"${current(sort === 'followers')}>关注数</a>`}
        <span class="blog-head-end" aria-hidden="true"></span>
      </div>
      <ul class="blogs" id="bloglist">${blogs.map((b) => blogRow(b, now, following, path, { showFailure: view === 'dead' }))}</ul>`,
  });
}

// ---------- blog page (/b/:num) ----------

export function blogPage({ site, stats, user, voted, following, blocked, blog, owner, claimed, unclaimed, posts, page, hasMore, now, refreshResult }) {
  const base = `/b/${blog.num}`;
  const path = page > 1 ? `${base}/page/${page}` : base;
  const latest = posts[0]?.title;
  const description = `${blog.name}（${host(blog.url)}）的全部文章与更新${blog.tags.length ? `，关于${blog.tags.slice(0, 5).join('、')}` : ''}。${latest ? `最近一篇：${latest}` : ''}`.slice(0, 160);
  const total = blog.monthly ? blog.monthly.reduce((a, b) => a + b, 0) : 0;
  const months = Array.from({ length: 12 }, (_, i) => fMonth.format((now - (11 - i) * 30.44 * DAY) * 1000));
  const failingDays = blog.failingSince ? Math.floor((now - blog.failingSince) / DAY) : 0;
  const removed = Boolean(blog.removed);
  const status = removed
    ? html`<span class="badge">已从目录移除，不再更新</span>`
    : blog.gone
      ? html`<span class="badge">已失效：RSS 已经 ${failingDays} 天无法访问，每 90 天重新检查一次</span>`
      : blog.dead
        ? html`<span class="badge">疑似失效：RSS 已经 ${failingDays} 天无法访问</span>`
        : !blog.feed
          ? html`<span class="badge">没有提供 RSS</span>`
          : html`最近更新 <b>${ago(blog.last, now)}</b>`;
  return layout({
    site, stats, user, description, path,
    title: `${blog.name}${page > 1 ? ` · 第 ${page} 页` : ''} · ${SITE_NAME}`,
    nav: 'blogs',
    noindex: removed,
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'Blog',
        name: blog.name,
        url: blog.url,
        inLanguage: 'zh-CN',
        ...(blog.tags.length && { keywords: blog.tags.join(', ') }),
        blogPost: posts.slice(0, 10).map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: p.url, datePublished: iso(p.published_at) })),
      },
      breadcrumbs(site, [[SITE_NAME, '/'], ['博客列表', '/blogs'], [blog.name, base]]),
    ],
    body: html`
      <article class="blog-page">
        ${removed ? html`<p class="removed-note" role="status">这个博客已从目录移除，不再抓取更新。以下是移除前的存档内容。</p>` : ''}
        <header class="bp-head"><a class="bp-avatar" href="${safeHref(blog.url)}" target="_blank" rel="noopener" title="${host(blog.url)} ↗" aria-hidden="true" tabindex="-1">${avatar(blog, 'lg')}</a>
          <div class="bp-title">
            <h1><a class="bp-name-link" href="${safeHref(blog.url)}" target="_blank" rel="noopener" title="${host(blog.url)} ↗">${blog.name}</a>${blog.feed
              ? html`<a class="bp-rss" href="${safeHref(blog.feed)}" target="_blank" rel="noopener nofollow" title="RSS" aria-label="RSS"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.5" fill="currentColor" stroke="none"/></svg></a>`
              : ''}</h1>
            ${removed ? '' : owner
              ? html`<span class="bp-byline">by <a href="${user?.id === owner.id ? `/b/${blog.num}/claim` : `/u/${owner.username}`}" title="${user?.id === owner.id ? '管理这个博客的认领' : `查看 @${owner.username} 的主页`}">@${owner.username}</a></span>`
              : html`<a class="claim-link" href="/b/${blog.num}/claim">认领这个博客</a>`}
          </div>
          ${removed ? '' : html`<div class="bp-actions">
            ${followButton(blog, following, path, { showZero: true })}
            ${user ? html`<form class="inline-form" method="post" action="/block">
              <input type="hidden" name="num" value="${blog.num}"><input type="hidden" name="next" value="${path}">
              <button type="submit" class="follow block-toggle" aria-pressed="${blocked ? 'true' : 'false'}">${blocked ? '取消屏蔽' : '屏蔽'}</button>
            </form>` : ''}
          </div>`}
        </header>
        ${claimed ? html`<p class="claim-message" role="status">认领成功。你在本博客文章下的评论会显示「博主」标识。</p>` : ''}
        ${unclaimed ? html`<p class="claim-message" role="status">已取消认领。</p>` : ''}
        ${blog.tags.length ? html`<div class="tags">${blog.tags.map((t) => html`<span class="tag">${t}</span>`)}</div>` : ''}
        <div class="bp-pulse">
          <div class="label"><span>${status}</span><span>近 12 个月 ${blog.monthly ? `${total} 篇` : '—'}</span></div>
          ${blog.monthly ? html`${spark(blog.monthly, 480, 44)}<div class="label"><span>${months[0]}</span><span>${months[11]}（本月）</span></div>` : ''}
        </div>
        <div class="bp-posts-heading">
          <h2 class="section-title">文章</h2>
          ${user && blog.feed && !removed ? html`<form method="post" action="/b/${blog.num}/refresh?page=${page}" class="inline-form"><button type="submit" class="btn refresh-button" title="立即重新抓取 RSS">刷新 RSS</button></form>` : ''}
        </div>
        ${refreshResult === 'done' ? html`<p class="refresh-message" role="status">RSS 已刷新，文章列表已更新。</p>` : ''}
        ${refreshResult === 'failed' ? html`<p class="refresh-message" role="status">RSS 刷新失败，请稍后再试。</p>` : ''}
        ${refreshResult === 'no-feed' ? html`<p class="refresh-message" role="status">这个博客没有 RSS 地址，无法刷新。</p>` : ''}
        ${posts.length
        ? html`<ul class="bp-posts">${posts.map((p) => html`<li>
              ${postVote(p, voted, path)}
              <a href="${safeHref(p.url)}" target="_blank" rel="noopener">${p.title || '(无标题)'}</a>
              <span class="bp-post-meta">${commentsLink(p)}<time datetime="${iso(p.published_at)}">${fDate.format(p.published_at * 1000)}</time></span>
            </li>`)}</ul>`
        : html`<p class="empty-note">还没有收录到这个博客的文章。</p>`}
        ${pager(base, page, hasMore)}
      </article>`,
  });
}

// ---------- claim a blog (/b/:num/claim) ----------

export function claimPage({ site, stats, user, blog, owner, claim, githubShortcut, error, expired }) {
  const base = `/b/${blog.num}`;
  let hostname = host(blog.url);
  try { hostname = new URL(blog.url).hostname; } catch { /* keep host() */ }
  const dnsName = `_indi.${hostname}`;
  const altDnsName = hostname.toLowerCase().startsWith('www.') ? `_indi.${hostname.slice(4)}` : '';
  // Many DNS providers append the zone themselves and only want the subdomain
  const relativeDns = hostname.toLowerCase().startsWith('www.') ? '_indi.www' : '_indi';
  const token = claim?.token ?? '';
  const dnsValue = `indi-verify=${token}`;
  const metaTag = `<meta name="indi-site-verification" content="${token}">`;
  const method = owner?.method ?? claim?.method;
  const methodName = { dns: 'DNS TXT', meta: 'HTML meta 标签', github: 'GitHub Pages' }[method] ?? '—';
  const isOwner = Boolean(owner && owner.id === user.id);
  const someoneElse = Boolean(owner && owner.id !== user.id);
  const embedSnippet = `<div id="indi-comments"></div>\n<script src="${site}/embed.js" defer></script>`;
  return layout({
    site, stats, user, path: `${base}/claim`, noindex: true, nav: 'blogs',
    title: `认领 ${blog.name} · ${SITE_NAME}`,
    description: `认领 ${blog.name}，验证博客所有权。`,
    body: html`
      <div class="claim-page">
        <h1 class="page-title">认领 ${blog.name}</h1>
        <div class="claim-blog">
          ${avatar(blog, 'lg')}
          <div>
            <a href="${base}">${blog.name}</a>
            <span class="note"><a href="${safeHref(blog.url)}" target="_blank" rel="noopener">${host(blog.url)} ↗</a></span>
          </div>
        </div>
        ${error ? html`<p class="form-error" role="alert">${error}</p>` : ''}
        ${expired ? html`<p class="form-error" role="alert">验证码已过期，已经为你生成新的验证码。</p>` : ''}
        ${someoneElse ? html`
          <p>这个博客已经由 <a href="/u/${owner.username}">@${owner.username}</a> 认领。</p>
          <p class="note">如果这是你的博客但被错误认领，请联系管理员处理。</p>
        ` : isOwner ? html`
          <p class="claim-ok">✓ 你已认领这个博客。</p>
          <dl class="claim-fields">
            <div><dt>验证方式</dt><dd>${methodName}</dd></div>
            <div><dt>认领时间</dt><dd>${fDate.format((owner.verified_at ?? claim?.verified_at) * 1000)}</dd></div>
          </dl>
          <section class="claim-method">
            <h2>嵌入评论</h2>
            <p>把下面两行加到文章模板里，读者就能在文章页直接看评论、登录和回复：</p>
            <pre><code>${embedSnippet}</code></pre>
            <p><button type="button" class="copy-btn" data-copy="${embedSnippet}">复制代码</button></p>
            <p class="note">脚本会自动读取页面的 <code>link rel="canonical"</code> 匹配 Indi 文章，也可以用 <code>data-post="文章 id"</code> 指定。宿主页如果设置了 CSP，需要允许 <code>script-src ${site}</code> 和 <code>frame-src ${site}</code>。</p>
            <p><a href="/embed/help?blog=${blog.num}">查看完整说明和给 agent 的提示词 →</a></p>
          </section>
          <div class="claim-actions">
            <a class="btn" href="${base}">查看博客页</a>
            <form method="post" action="${base}/claim/delete" data-confirm="取消后，博客页的「已认领」标识和评论里的「博主」标识会消失。确定吗？">
              <button type="submit" class="btn">取消认领</button>
            </form>
          </div>
        ` : claim ? html`
          <p>认领后，博客页会显示你的账号，你在该博客文章下的评论会带有「博主」标识，新评论也会通过站内信通知你。</p>
          <p class="note">下面几种方式任选一种，验证码 7 天内有效。一直无法验证（例如博客已经打不开、域名已过期）请联系管理员处理。</p>
          <section class="claim-method">
            <h2>方式一：DNS TXT（推荐）</h2>
            <p>在域名 DNS 里添加一条 TXT 记录。博客打不开时也可以用这种方式验证。</p>
            <dl class="claim-fields">
              <div><dt>记录名</dt><dd><code>${dnsName}</code>（有的服务商自动补域名，只填 <code>${relativeDns}</code>）</dd></div>
              <div><dt>记录类型</dt><dd>TXT</dd></div>
              <div><dt>记录值</dt><dd><code>${dnsValue}</code> <button type="button" class="copy-btn" data-copy="${dnsValue}">复制</button></dd></div>
            </dl>
            ${altDnsName ? html`<p class="note">博客用 www 时，也可以把记录名设为 <code>_indi</code>（完整域名 <code>${altDnsName}</code>）。</p>` : ''}
            <p class="note">DNS 修改可能需要几分钟到几小时生效。</p>
          </section>
          <section class="claim-method">
            <h2>方式二：HTML meta 标签</h2>
            <p>把下面这行加到博客首页的 <code>&lt;head&gt;</code> 里：</p>
            <pre><code>${metaTag}</code></pre>
            <p><button type="button" class="copy-btn" data-copy="${metaTag}">复制标签</button></p>
          </section>
          ${githubShortcut ? html`<section class="claim-method">
            <h2>方式三：GitHub Pages</h2>
            <p>这个博客是 <code>${hostname}</code>，对应你的 GitHub 账号 <code>@${user.github_login}</code>，直接点下面的验证即可。</p>
          </section>` : ''}
          <form method="post" action="${base}/claim/verify" class="claim-actions">
            <button type="submit" class="btn primary">我已完成，验证</button>
          </form>
          <form method="post" action="${base}/claim/delete" class="inline-form">
            <button type="submit" class="link-button">取消认领申请</button>
          </form>
        ` : html`<p>认领信息已失效，请<a href="${base}/claim">刷新页面</a>。</p>`}
      </div>`,
  });
}

// ---------- post page (/p/:id) ----------

// Plain text with blank-line paragraphs; URLs become links that pass no SEO weight
function formatBody(text) {
  const escaped = text.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  const linked = escaped.replace(/https?:\/\/[^\s<"']+[^\s<"'.,;:!?)\]，。！？）」]/g, (url) => `<a href="${url}" rel="ugc nofollow noopener" target="_blank">${url}</a>`);
  return raw(linked.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join(''));
}

function replyForm(postId, parentId, { showLogout = false } = {}) {
  return html`<form class="comment-form" method="post" action="/comment">
    <input type="hidden" name="post_id" value="${postId}">
    ${parentId ? html`<input type="hidden" name="parent_id" value="${parentId}">` : ''}
    <textarea name="body" rows="${parentId ? 2 : 3}" maxlength="5000" required placeholder="${parentId ? '写下你的回复' : '说说你的看法'}"></textarea>
    <div class="comment-form-actions">
      ${showLogout ? html`<button type="button" class="link-button" data-embed-logout>退出登录</button>` : ''}
      <button type="submit" class="btn primary">${parentId ? '回复' : '发表评论'}</button>
    </div>
  </form>`;
}

function commentTree(comments, { post, user, voted, now, ownerId, embed = false }) {
  const children = new Map();
  for (const c of comments) {
    const key = c.parent_id ?? 0;
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(c);
  }
  const loginNext = `/login?next=${encodeURIComponent(`/p/${post.id}`)}`;
  const render = (parentId, depth) => (children.get(parentId) ?? []).map((c) => {
    const kids = children.get(c.id);
    // A deleted comment only stays as a placeholder when it has replies
    if (c.deleted && !kids) return '';
    const own = user && user.id === c.user_id;
    const canDelete = own || user?.is_admin || (user && ownerId && user.id === ownerId);
    const deleteForm = canDelete ? html`<form method="post" action="/comment/${c.id}/delete" class="inline-form"><button type="submit" class="link-button">删除</button></form>` : '';
    const vote = commentVote(c, { user, voted, next: `/p/${post.id}#c${c.id}` });
    return html`<div class="comment" id="c${c.id}" style="--depth:${Math.min(depth, 6)}">
      <div class="c-head${c.deleted ? ' c-deleted' : ''}">
        <div class="c-vote">${vote}</div>
        <div class="c-meta">
          ${c.deleted ? html`<span class="c-user">[已删除]</span>` : html`<a class="c-user" href="/u/${c.username}"${embed ? raw(' target="_blank" rel="noopener"') : ''}>${userAvatar(c)}${c.username}</a>`}
          ${!c.deleted && ownerId && c.user_id === ownerId ? html`<span class="badge author" title="这个博客的博主">博主</span>` : ''}
          ${c.deleted ? '' : html`<a class="c-time" href="/p/${post.id}/c/${c.id}"${embed ? raw(' target="_blank" rel="noopener"') : ''}><time datetime="${iso(c.created_at)}">${timeAgo(c.created_at, now)}</time></a>`}
        </div>
      </div>
      ${c.deleted ? '' : html`<div class="c-body">${formatBody(c.body)}</div>
      ${user
        ? html`<div class="c-reply">
          <input type="checkbox" id="reply-${c.id}" class="reply-toggle visually-hidden">
          <div class="c-actions">
            <label class="reply-label" for="reply-${c.id}">回复</label>
            ${deleteForm}
          </div>
          ${replyForm(post.id, c.id)}
        </div>`
        : html`<div class="c-actions">
          ${embed
            ? html`<button type="button" class="link-button" data-embed-login>回复</button>`
            : html`<a href="${loginNext}" rel="nofollow">登录后回复</a>`}
          ${deleteForm}
        </div>`}`}
      ${kids ? html`<div class="c-children">${render(c.id, depth + 1)}</div>` : ''}
    </div>`;
  });
  return render(0, 0);
}

// Shared by the normal post page and the embedded comment widget.
export function commentsSection({ post, comments, user, voted, now, ownerId, embed = false, error = '' }) {
  const postPath = `/p/${post.id}`;
  return html`<section class="comments" id="comments">
    <h2 class="section-title">${post.comment_count ? `${post.comment_count} 条评论` : '讨论'}${embed ? html`<span class="embed-powered"> – 由 <a href="/p/${post.id}" target="_blank" rel="noopener">indi.blog</a> 驱动</span>` : ''}</h2>
    <div id="comment-form">
      ${error ? html`<p class="form-error" role="alert">${error}</p>` : ''}
      ${user
        ? user.username
          ? replyForm(post.id, null, { showLogout: embed })
          : html`<p class="empty-note"><a href="/settings?next=${encodeURIComponent(postPath)}" target="_blank" rel="noopener">设置用户名</a>后就可以参与讨论。</p>`
        : embed
          ? html`<div class="comment-form">
              <textarea name="body" rows="3" maxlength="5000" placeholder="说说你的看法"></textarea>
              <button type="button" class="btn primary" data-embed-login>登录</button>
            </div>`
          : html`<p class="login-prompt"><a class="btn" href="/login?next=${encodeURIComponent(postPath)}" rel="nofollow">登录后参与讨论</a></p>`}
    </div>
    ${comments.length ? commentTree(comments, { post, user, voted, now, ownerId, embed }) : html`<p class="empty-note">还没有评论，来说第一句吧。</p>`}
  </section>`;
}

export function postPage({ site, stats, user, post, blog, morePosts, comments, voted, commentVoted, error, now, focus }) {
  const postPath = `/p/${post.id}`;
  const focused = focus ? comments.find((c) => c.id === focus) : null;
  const path = focused ? `${postPath}/c/${focused.id}` : postPath;
  const title = `${post.title || '(无标题)'} · ${blog.name}`;
  const description = (focused
    ? `${focused.username} 评论：${focused.body.replace(/\s+/g, ' ')}`
    : post.summary || `${blog.name} 发表于 ${fDate.format(post.published_at * 1000)} 的文章。`).slice(0, 160);
  const visible = comments.filter((c) => !c.deleted);
  return layout({
    site, stats, user, description, path,
    title: focused ? `${focused.username} 评论了「${title}」` : title,
    // A single comment's page is a share link; the full discussion is the indexable one
    canonicalPath: postPath,
    nav: focused ? 'discussions' : 'latest',
    // Index a post page only once it has discussion of its own; until then it
    // is just a title and summary, and the original article should rank instead.
    noindex: blog.removed || post.comment_count === 0 || Boolean(focused),
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'DiscussionForumPosting',
        headline: post.title,
        url: site + path,
        datePublished: iso(post.published_at),
        author: { '@type': 'Person', name: blog.name, url: blog.url },
        ...(post.summary && { text: post.summary }),
        sharedContent: { '@type': 'WebPage', url: post.url },
        interactionStatistic: [
          { '@type': 'InteractionCounter', interactionType: 'https://schema.org/CommentAction', userInteractionCount: post.comment_count },
          { '@type': 'InteractionCounter', interactionType: 'https://schema.org/LikeAction', userInteractionCount: post.score },
        ],
        ...(visible.length && {
          comment: visible.slice(0, 20).map((c) => ({
            '@type': 'Comment', text: c.body, datePublished: iso(c.created_at), author: { '@type': 'Person', name: c.username, url: `${site}/u/${c.username}` },
          })),
        }),
      },
      breadcrumbs(site, [[SITE_NAME, '/'], [blog.name, `/b/${blog.num}`], [post.title || '(无标题)', path]]),
    ],
    body: focused ? html`
      ${discussionThread({ post, comments, rootId: focused.id, now, ownerId: blog.ownerId, user, voted: commentVoted, next: postPath })}` : html`
      <article class="post-page">
        ${blog.removed ? html`<p class="removed-note" role="status">这个博客已从目录移除，不再更新；这篇文章是移除前的存档。</p>` : ''}
        <div class="pp-title">
          ${postVote(post, voted, path)}
          <h1><a href="${safeHref(post.url)}" target="_blank" rel="noopener">${post.title || '(无标题)'}</a></h1>
        </div>
        <div class="meta">
          ${avatar(blog)}<a class="who" href="/b/${blog.num}">${blog.name}</a>
          <span>${host(post.url)}</span>
          <time datetime="${iso(post.published_at)}">${fDate.format(post.published_at * 1000)}</time>
        </div>
        ${post.summary ? html`<p class="pp-summary">${post.summary}…</p>` : ''}
        ${commentsSection({ post, comments, user, voted: commentVoted, now, ownerId: blog.ownerId, error })}
        ${morePosts.length ? html`<section>
          <h2 class="section-title">${blog.name} 的其他文章</h2>
          <ul class="bp-posts">${morePosts.map((p) => html`<li>
            <a href="/p/${p.id}">${p.title || '(无标题)'}</a>
            <time datetime="${iso(p.published_at)}">${fDate.format(p.published_at * 1000)}</time></li>`)}</ul>
        </section>` : ''}
      </article>`,
  });
}

// ---------- embedded comments (/embed) ----------

// A page meant to live inside an iframe: no article header, navigation,
// sidebar or analytics — the host page already shows all of that.
export function embedPage({ site, post, comments, user, commentVoted, ownerId, now, error = '', theme = '' }) {
  const themeAttr = theme === 'dark' || theme === 'light' ? raw(` data-theme="${theme}"`) : '';
  return html`<!doctype html>
<html lang="zh-CN" class="embed-root"${themeAttr}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${post.title || '(无标题)'} · 评论</title>
<meta name="robots" content="noindex, follow">
<link rel="canonical" href="${site}/p/${post.id}">
<link rel="stylesheet" href="/style.css?v=${CSS_VERSION}">
</head>
<body class="embed-body">
<main class="embed-wrap" id="indi-embed" data-post="${post.id}">
  <div id="embed-status" class="embed-status" role="status" aria-live="polite"></div>
  ${commentsSection({ post, comments, user, voted: commentVoted, now, ownerId, embed: true, error })}
</main>
<script src="/embed-client.js?v=${JS_VERSION}" defer></script>
</body>
</html>`;
}

// Top-level page opened in the login popup. It hands a one-time code to the
// iframe that opened it, so the widget can get a bearer token without relying
// on third-party cookies.
export function handoffPage({ code }) {
  return html`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>登录成功 · ${SITE_NAME}</title>
<meta name="robots" content="noindex">
<link rel="stylesheet" href="/style.css?v=${CSS_VERSION}">
</head>
<body class="handoff-body">
<p>已登录，正在返回文章…</p>
<p class="note">如果没有自动返回，请关闭此窗口，回到文章页刷新。</p>
<div id="handoff" data-code="${code}"></div>
<script src="/embed-handoff.js" defer></script>
</body>
</html>`;
}

export function embedNotFoundPage({ site }) {
  return html`<!doctype html>
<html lang="zh-CN" class="embed-root">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>文章未收录 · ${SITE_NAME}</title>
<meta name="robots" content="noindex">
<link rel="stylesheet" href="/style.css?v=${CSS_VERSION}">
</head>
<body class="embed-body">
<main class="embed-wrap">
  <p>这篇文章还没有被 ${SITE_NAME} 收录。</p>
  <p class="note">如果博客已经收录，请确认页面里的 <code>link rel="canonical"</code> 和 RSS 里的文章链接一致。</p>
  <p><a href="${site}/blogs" target="_blank" rel="noopener">查看已收录的博客</a></p>
</main>
</body>
</html>`;
}

// Public help page, also used as the destination for the copy-paste agent prompt.
export function embedHelpPage({ site, user, blog = null }) {
  const snippet = `<div id="indi-comments"></div>\n<script src="${site}/embed.js" defer></script>`;
  const csp = `script-src ${site};\nframe-src ${site};`;
  const urlSnippet = `<div id="indi-comments" data-url="https://example.com/posts/hello"></div>`;
  const prompt = `你是一个博客项目的维护者。请帮我把 Indi 评论嵌入到文章页。

背景：
- 文章详情页模板：<填写模板路径，例如 src/pages/posts/[slug].astro>
- 每篇文章的公开 URL：<填写，例如 https://example.com/posts/{slug}>
- Indi 地址：${site}

要求：
1. 只在文章详情页添加，不要加到首页、列表页或分类页。
2. 在文章正文之后、页脚之前加入：
${snippet}
3. 确认文章页 <head> 中有指向该文章公开 URL 的 canonical。如果没有，把容器改成：
   ${urlSnippet.replace('https://example.com/posts/hello', '<文章公开 URL>')}
4. 如果项目配置了 CSP，允许：
${csp}
5. 不要修改文章正文、路由和其他页面，不要引入新依赖。
6. 构建并本地打开一篇文章，确认 iframe 出现、评论能加载；如果控制台有 CSP 或跨域错误，把错误和修改的文件一起报告。
7. 最后列出修改的文件和测试步骤。`;

  return layout({
    site, stats: null, user, path: '/embed/help', nav: 'blogs',
    title: `把 Indi 评论嵌入你的博客 · ${SITE_NAME}`,
    description: '在自己的博客文章页嵌入 Indi 评论区，支持 GitHub 和邮箱验证码登录。',
    body: html`<article class="embed-help">
      <h1 class="page-title">把 Indi 评论嵌入你的博客</h1>
      <p> <a href="https://t9t.io/blog/zh/8">Example</a> 
      <p>${blog ? html`正在为 <a href="/b/${blog.num}">${blog.name}</a> 配置。` : ''}嵌入后读者可以在你的文章页直接看评论、登录和回复；评论和 Indi 的 <code>/p/&lt;id&gt;</code> 页面是同一份数据。</p>
      <p class="note">只支持已经被 Indi 收录的 RSS 文章。博客还没收录的话，先去 <a href="https://github.com/timqian/chinese-independent-blogs" target="_blank" rel="noopener">GitHub 提交</a>，收录后即可使用。</p>

      <section class="claim-method">
        <h2>1. 在文章模板里加两行</h2>
        <pre><code>${snippet}</code></pre>
        <p><button type="button" class="copy-btn" data-copy="${snippet}">复制代码</button></p>
        <p class="note">放在文章正文之后、页脚之前。不要放在会被列表页共用的布局里，否则列表页也会尝试加载评论。评论区的明暗会自动读取宿主页面的背景色，需要强制时再用 <code>data-theme</code>。</p>
      </section>

      <section class="claim-method">
        <h2>2. 确认文章 URL</h2>
        <p>脚本默认读取页面的 <code>&lt;link rel="canonical"&gt;</code> 来匹配 Indi 文章。只要 canonical 指向这篇文章的公开地址，就不需要额外配置。</p>
        <p>没有 canonical 时，用 <code>data-url</code> 指定：</p>
        <pre><code>${urlSnippet}</code></pre>
        <dl class="claim-fields">
          <div><dt>data-url</dt><dd>文章公开 URL；不填则读 canonical，再退回当前地址。</dd></div>
          <div><dt>data-post</dt><dd>Indi 文章 id（<code>/p/&lt;id&gt;</code> 里的数字），跳过 URL 匹配。</dd></div>
          <div><dt>data-theme</dt><dd><code>light</code>、<code>dark</code> 或 <code>auto</code>；不填自动读取宿主页面背景色。</dd></div>
        </dl>
      </section>

      <section class="claim-method">
        <h2>3. 如果站点有 CSP</h2>
        <p>允许脚本和 iframe：</p>
        <pre><code>${csp}</code></pre>
        <p><button type="button" class="copy-btn" data-copy="${csp}">复制 CSP</button></p>
      </section>

      <section class="claim-method" id="agent">
        <h2>4. 把提示词交给 AI / agent</h2>
        <p>把下面这段复制给你的 coding agent，先填好尖括号里的模板路径和文章 URL：</p>
        <pre><code>${prompt}</code></pre>
        <p><button type="button" class="copy-btn" data-copy="${prompt}">复制提示词</button></p>
        <p class="note">提示词要求 agent 只改文章模板、补齐 canonical、处理 CSP，并在本地验证。</p>
      </section>

      <section class="claim-method">
        <h2>常见博客系统放哪里</h2>
        <dl class="claim-fields">
          <div><dt>Hugo</dt><dd><code>layouts/_default/single.html</code>，正文之后、页脚之前</dd></div>
          <div><dt>Hexo</dt><dd><code>themes/&lt;theme&gt;/layout/post.ejs</code>（或 <code>post.pug</code>）</dd></div>
          <div><dt>Astro</dt><dd><code>src/pages/posts/[slug].astro</code>，<code>&lt;Content /&gt;</code> 之后</dd></div>
          <div><dt>Next.js</dt><dd><code>app/posts/[slug]/page.tsx</code>，文章内容之后</dd></div>
          <div><dt>WordPress</dt><dd><code>single.php</code>，<code>get_footer()</code> 之前</dd></div>
        </dl>
      </section>

      <section class="claim-method">
        <h2>5. 验证</h2>
        <ol>
          <li>打开一篇文章，评论 iframe 应该出现。</li>
          <li>点「登录后参与讨论」，弹窗里可以用 GitHub 或邮箱验证码登录。</li>
          <li>发一条测试评论；它也会出现在 Indi 的 <code>/p/&lt;id&gt;</code> 页面。</li>
          <li>如果显示「这篇文章还没有被 Indi 收录」，检查 canonical 和 RSS 里的链接是否一致。</li>
        </ol>
      </section>

      <p class="note">认领自己的博客后，还可以在认领页复制嵌入代码、删除自己博客下的评论。<a href="/blogs">查看已收录博客</a></p>
    </article>`,
  });
}

// ---------- user page (/u/:username) ----------

const USER_TABS = [
  ['blogs', '/blogs', '博客'],
  ['comments', '', '评论'],
  ['upvoted', '/upvoted', '点赞'],
  ['following', '/following', '关注的博客'],
  ['blocked', '/blocked', '屏蔽的博客'],
];

function userHeader(profile, tab, user) {
  const base = `/u/${profile.username}`;
  const tabs = USER_TABS.filter(([id]) =>
    (id !== 'blocked' || user?.id === profile.id) && (id !== 'blogs' || profile.has_blogs));
  return html`<header class="user-head">
    ${userAvatar(profile, 'xl')}
    <div>
      <h1>${profile.username}</h1>
      <p class="note">${fDate.format(profile.created_at * 1000)} 加入 · 获得 ${profile.karma} 个赞${profile.github_login ? html` · <a href="https://github.com/${profile.github_login}" rel="nofollow noopener" target="_blank">GitHub</a>` : ''}${user?.id === profile.id ? html` · <a href="/settings">编辑资料</a> · <form method="post" action="/logout" class="inline-form"><button type="submit" class="link-button">退出登录</button></form>` : ''}</p>
    </div>
  </header>
  <nav class="subnav" aria-label="${profile.username} 的动态">
    ${tabs.map(([id, suffix, label]) => html`<a href="${base}${suffix}"${current(tab === id)}>${label}</a>`)}
  </nav>`;
}

export function userPage({ site, stats, user, profile, comments, now }) {
  return layout({
    site, stats, user, path: `/u/${profile.username}`,
    title: `${profile.username} · ${SITE_NAME}`,
    description: `${profile.username} 在 ${SITE_NAME} 的评论。`,
    noindex: comments.length === 0,
    body: html`
      ${userHeader(profile, 'comments', user)}
      ${comments.length
        ? html`<ul class="user-comments">${comments.map((c) => html`<li>
            <div class="c-head"><a href="/p/${c.post_id}#c${c.id}">${timeAgo(c.created_at, now)}</a> · 评论于 <a href="/p/${c.post_id}">${c.post_title || '(无标题)'}</a></div>
            <div class="c-body">${formatBody(c.body)}</div>
          </li>`)}</ul>`
        : html`<p class="empty-note">还没有评论。</p>`}`,
  });
}

export function userBlogsPage({ site, stats, user, profile, blogs }) {
  return layout({
    site, stats, user, path: `/u/${profile.username}/blogs`, noindex: true,
    title: `${profile.username} 的博客 · ${SITE_NAME}`,
    description: `${profile.username} 在 ${SITE_NAME} 认领的博客。`,
    body: html`
      ${userHeader(profile, 'blogs', user)}
      ${blogs.length
        ? html`<ul class="blogs user-blogs">${blogs.map((b) => html`<li class="blog">
            ${avatar({ id: b.id, name: b.name, icon: b.icon_key ? `/icons/${b.icon_key}` : undefined })}
            <div class="blog-main"><a class="blog-name" href="/b/${b.num}">${b.name}</a>
              <div class="blog-sub">${host(b.url)} · ${fDate.format(b.verified_at * 1000)} 认领</div>
            </div>
            ${user?.id === profile.id ? html`<a class="btn user-blogs-manage" href="/b/${b.num}/claim">管理</a>` : ''}
          </li>`)}</ul>`
        : html`<p class="empty-note">还没有认领博客。</p>`}`,
  });
}

export function userUpvotedPage({ site, stats, user, profile, posts, voted, now }) {
  const path = `/u/${profile.username}/upvoted`;
  return layout({
    site, stats, user, path, noindex: true,
    title: `${profile.username} 点赞的文章 · ${SITE_NAME}`,
    description: `${profile.username} 在 ${SITE_NAME} 点赞的文章。`,
    body: html`
      ${userHeader(profile, 'upvoted', user)}
      ${posts.length
        ? html`<ul class="items">${posts.map((p) => postItem(p, { now, voted, next: path, showDate: true }))}</ul>`
        : html`<p class="empty-note">还没有点赞。</p>`}`,
  });
}

// ---------- notifications (/notifications) ----------

const NOTIFICATION_ACTION = {
  reply: '回复了你',
  blog_comment: '评论了你的博客',
  comment_vote: '赞了你的评论',
  post_vote: '赞了你的文章',
};

export function notificationsPage({ site, stats, user, items, now }) {
  const href = (n) => (n.comment_id ? `/p/${n.post_id}#c${n.comment_id}` : `/p/${n.post_id}`);
  return layout({
    site, stats, user, path: '/notifications', noindex: true,
    title: `消息 · ${SITE_NAME}`,
    description: '回复你的评论、评论你的博客，或给你的文章和评论点赞。',
    body: html`
      <h1 class="page-title">消息</h1>
      ${items.length
        ? html`<ul class="notifications">${items.map((n) => html`<li class="${n.read_at ? '' : 'is-unread'}">
            <div class="c-head">
              <a class="c-user" href="/u/${n.actor}">${userAvatar({ username: n.actor, avatar_url: n.actor_avatar })}${n.actor}</a> ${NOTIFICATION_ACTION[n.type] ?? '有新消息'} ·
              <a href="${href(n)}"><time datetime="${iso(n.created_at)}">${timeAgo(n.created_at, now)}</time></a>
              ${n.read_at ? '' : html`<span class="new-dot">新</span>`}
            </div>
            ${n.body ? html`<a class="n-body" href="${href(n)}">${n.body.length > 140 ? `${n.body.slice(0, 140)}…` : n.body}</a>` : ''}
            <div class="n-post">${n.type === 'post_vote' ? '《' : '在《'}<a href="/p/${n.post_id}">${n.post_title || '(无标题)'}</a>》${n.type === 'post_vote' ? '' : '下'}</div>
          </li>`)}</ul>`
        : html`<div class="empty"><h2>还没有消息</h2>有人回复你的评论、评论你认领的博客，或给你的文章和评论点赞时，会在这里通知你。</div>`}`,
  });
}

// ---------- sign in ----------

export function loginPage({ site, next, github, email = '', error, verifying = false }) {
  return layout({
    site, path: '/login', noindex: true,
    title: `登录 · ${SITE_NAME}`,
    description: `登录 ${SITE_NAME}，给文章投票、参与讨论。`,
    body: html`
      <div class="auth">
        <h1 class="page-title">登录</h1>
        <p class="note">登录后可以给文章投票、参与讨论。没有账号会自动创建。</p>
        ${error ? html`<p class="form-error" role="alert">${error}</p>` : ''}
        <p class="form-error" id="login-error" role="alert" hidden></p>
        ${github ? html`<a class="btn block-btn" href="/login/github?next=${encodeURIComponent(next)}">使用 GitHub 登录</a><div class="or"><span>或</span></div>` : ''}
        <form method="post" action="/login" class="auth-form email-login">
          <input type="hidden" name="next" value="${next}">
          <label for="email">邮箱</label>
          <input type="email" id="email" name="email" value="${email}" required autocomplete="email" placeholder="you@example.com">
          <button type="submit" class="btn primary block-btn">发送验证码</button>
          <p class="note">邮箱只用于登录，不会公开。</p>
        </form>
        <div class="verification" id="verification"${verifying ? '' : ' hidden'}>
          <p class="note" id="code-sent">验证码已发送到 <b>${email}</b>，10 分钟内有效。没收到的话看看垃圾邮件文件夹。</p>
          <form method="post" action="/login/verify" class="auth-form">
            <input type="hidden" name="email" value="${email}">
            <input type="hidden" name="next" value="${next}">
            <label for="code">验证码</label>
            <input type="text" id="code" name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" placeholder="6 位数字"${verifying ? ' autofocus' : ''}>
            <button type="submit" class="btn primary block-btn">登录</button>
          </form>
          <p class="note"><a href="/login?next=${encodeURIComponent(next)}">换个邮箱或重新发送</a></p>
        </div>
      </div>`,
  });
}

export function settingsPage({ site, user, next, username, error, avatarError }) {
  const first = !user.username;
  return layout({
    site, user, path: '/settings', noindex: true,
    title: `${first ? '设置用户名' : '账号设置'} · ${SITE_NAME}`,
    description: '设置你在本站显示的用户名和头像。',
    body: html`
      <div class="auth">
        <h1 class="page-title">${first ? '欢迎！先取个用户名' : '账号设置'}</h1>
        <p class="note">用户名会显示在你的评论旁边。2–20 个字符，可以用中文、字母、数字、下划线和连字符。</p>
        ${error ? html`<p class="form-error" role="alert">${error}</p>` : ''}
        <form method="post" action="/settings" class="auth-form">
          <input type="hidden" name="next" value="${next}">
          <label for="username">用户名</label>
          <input type="text" id="username" name="username" value="${username ?? user.username ?? ''}" required minlength="2" maxlength="20" autocomplete="username">
          <button type="submit" class="btn primary block-btn">保存</button>
        </form>
        ${first ? '' : html`
          <h2 class="section-title">头像</h2>
          ${avatarError ? html`<p class="form-error" role="alert">${avatarError}</p>` : ''}
          <div class="avatar-edit">
            <span id="avatar-preview">${userAvatar(user, 'xl')}</span>
            <div>
              <form method="post" action="/settings/avatar" enctype="multipart/form-data" id="avatar-form" class="avatar-form">
                <input type="file" id="avatar" name="avatar" accept="image/png,image/jpeg,image/webp,image/gif" required>
                <button type="submit" class="btn">上传</button>
              </form>
              <p class="note">PNG、JPEG、WebP 或 GIF。会裁剪成正方形。</p>
              ${user.avatar_url ? html`<form method="post" action="/settings/avatar/delete" class="inline-form"><button type="submit" class="link-button">删除头像</button></form>` : ''}
            </div>
          </div>`}
        ${first ? html`<form method="post" action="/logout" class="inline-form"><button type="submit" class="link-button">退出登录</button></form>` : ''}
      </div>`,
  });
}

// ---------- following (/following) ----------

export function followingPage({ site, stats, user, voted, posts, blogCount, page, hasMore, now }) {
  const path = page > 1 ? `/following/page/${page}` : '/following';
  let body;
  if (!user) {
    body = html`<div class="empty"><h2>登录后关注博客</h2>关注的博主发表的文章，会按时间顺序汇总在这里。<p><a class="btn" href="/login?next=/following" rel="nofollow">登录</a></p></div>`;
  } else if (!blogCount) {
    body = html`<div class="empty"><h2>还没有关注任何博客</h2>在<a href="/blogs">博客列表</a>或博客主页点「关注」，它们的文章会按时间顺序出现在这里。</div>`;
  } else {
    body = html`
      <p class="list-note">${blogCount} 个博客（公开） · <a href="/following/blogs">管理</a> · <a href="/following.opml">导出 OPML</a></p>
      ${posts.length ? html`<ul class="items">${posts.map((p) => postItem(p, { now, voted, next: path, showDate: true }))}</ul>` : html`<p class="empty-note">关注的博客还没有文章。</p>`}
      ${pager('/following', page, hasMore)}`;
  }
  return layout({
    site, stats, user, path, nav: 'following', noindex: true,
    title: `我的关注 · ${SITE_NAME}`,
    description: '你关注的博主发表的文章。',
    body: html`<h1 class="visually-hidden">关注</h1>${body}`,
  });
}

export function blockedBlogsPage({ site, stats, user, profile, blogs }) {
  return layout({
    site, stats, user, path: `/u/${profile.username}/blocked`, noindex: true,
    title: `${profile.username} 屏蔽的博客 · ${SITE_NAME}`,
    description: '管理不想在最新和最热时间线看到的博客。',
    body: html`
      ${userHeader(profile, 'blocked', user)}
      <p class="list-note">屏蔽仅影响你的最新和最热时间线。</p>
      ${blogs.length
        ? html`<ul class="blogs">${blogs.map((b) => html`<li class="blog">
            ${avatar({ id: b.id, name: b.name, icon: b.icon_key ? `/icons/${b.icon_key}` : undefined })}
            <div class="blog-main"><a class="blog-name" href="/b/${b.num}">${b.name}</a>
              <div class="blog-sub">${host(b.url)}${b.removed ? ' · 已从列表移除' : ''}</div>
            </div>
            <span class="blog-stat">已屏蔽</span>
            <form class="inline-form" method="post" action="/block">
              <input type="hidden" name="num" value="${b.num}"><input type="hidden" name="next" value="/u/${profile.username}/blocked">
              <button type="submit" class="btn">取消屏蔽</button>
            </form>
          </li>`)}</ul>`
        : html`<p class="empty-note">你还没有屏蔽任何博客。</p>`}`,
  });
}

// ---------- public follow lists ----------

export function userFollowingPage({ site, stats, user, profile, blogs, following, now }) {
  const path = `/u/${profile.username}/following`;
  return layout({
    site, stats, user, path, noindex: true,
    title: `${profile.username} 关注的博客 · ${SITE_NAME}`,
    description: `${profile.username} 在 ${SITE_NAME} 关注的博客。`,
    body: html`
      ${userHeader(profile, 'following', user)}
      ${blogs.length ? html`<ul class="blogs">${blogs.map((b) => blogRow(b, now, following, path))}</ul>` : html`<p class="empty-note">还没有关注任何博客。</p>`}`,
  });
}

export function blogFollowersPage({ site, stats, user, blog, people, now }) {
  const path = `/b/${blog.num}/followers`;
  return layout({
    site, stats, user, path, noindex: true, nav: 'blogs',
    title: `关注 ${blog.name} 的人 · ${SITE_NAME}`,
    description: `在 ${SITE_NAME} 关注 ${blog.name} 的人。`,
    body: html`
      <h1 class="page-title">关注 <a href="/b/${blog.num}">${blog.name}</a> 的人</h1>
      ${people.length
        ? html`<ul class="people">${people.map((p) => html`<li><a href="/u/${p.username}">${userAvatar(p, 'sm')}${p.username}</a><span>${timeAgo(p.created_at, now)}关注</span></li>`)}</ul>`
        : html`<p class="empty-note">还没有人关注。</p>`}`,
  });
}

export function followingBlogsPage({ site, stats, user, blogs, following, now }) {
  return layout({
    site, stats, user, path: '/following/blogs', nav: 'following', noindex: true,
    title: `关注的博客 · ${SITE_NAME}`,
    description: '你关注的博客。',
    body: html`
      <h1 class="page-title">关注的博客</h1>
      <p class="list-note"><a href="/following">← 返回文章列表</a> · <a href="/following.opml">导出 OPML</a></p>
      ${blogs.length ? html`<ul class="blogs">${blogs.map((b) => blogRow(b, now, following, '/following/blogs'))}</ul>` : html`<p class="empty-note">还没有关注任何博客。</p>`}`,
  });
}

export function followingOpml(blogs) {
  const outlines = blogs.filter((b) => b.feed)
    .map((b) => `  <outline text="${xml(b.name)}" title="${xml(b.name)}" type="rss" xmlUrl="${xml(b.feed)}" htmlUrl="${xml(b.url)}"/>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<opml version="1.0"><head><title>我在 ${SITE_NAME} 关注的博客</title></head><body>
${outlines}
</body></opml>`;
}

export function errorPage({ site, stats, user, status, message }) {
  return layout({
    site, stats, user,
    title: `${message} · ${SITE_NAME}`,
    description: message,
    path: '/',
    noindex: true,
    body: html`<div class="empty"><h1>${message}</h1><p>${status === 410 ? '这个博客已经从名单中移除。' : '找不到这个页面。'} <a href="/">回到首页</a></p></div>`,
  });
}

// ---------- sitemap ----------

const xml = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

export function sitemap({ site, blogs, discussed, now }) {
  const url = (path, lastmod) => `  <url><loc>${xml(site + path)}</loc>${lastmod ? `<lastmod>${iso(lastmod).slice(0, 10)}</lastmod>` : ''}</url>`;
  const lines = [
    url('/', now),
    url('/latest', now),
    url('/discussions', now),
    url('/blogs', now),
    ...CATEGORIES.map(([id]) => url(`/c/${id}`, now)),
    ...blogs.map((b) => url(`/b/${b.num}`, b.last)),
    // Only post pages with discussion are indexable (see postPage)
    ...discussed.map((p) => url(`/p/${p.id}`, p.last)),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${lines.join('\n')}
</urlset>`;
}
