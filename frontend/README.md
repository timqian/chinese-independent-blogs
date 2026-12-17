# Indi

中文独立博客列表的网站，名字叫 Indi。一个 Cloudflare Worker 完成全部工作：

- `public/`：静态页面（原生 JS，无构建步骤）
- `worker/`：API、favicon，以及每小时一次的定时抓取
- `migrations/`：D1 数据库表结构
- 博客名单：每次抓取时从 GitHub 拉取 master 上的 `blogs-original.csv`（`BLOGS_CSV_URL`），合并的 PR 一小时内生效，不用重新部署；拉取失败时用部署时打包的那份。RSS 解析逻辑和仓库根目录 `scripts/` 下的脚本共用 `../scripts/lib/feed.mjs`

所有抓取到的文章都存进 D1，不会因为文章被挤出 RSS 而丢失。

## 本地开发

本地用 wrangler 模拟 D1，数据存在 `.wrangler/state` 里的 SQLite 文件中，不需要 Cloudflare 账号。

```sh
cd frontend
npm install
printf 'ADMIN_TOKEN=local-dev-token\nCACHE_TTL=0\nEMAIL_DEV_LOG=1\nBLOGS_CSV_URL=\nGITHUB_CLIENT_ID=\n' > .dev.vars
npm run db:migrate      # 建表
npm run dev:seed        # 写入一组本地测试博客和最近文章（只改本地 D1）
npm run dev             # http://localhost:8787
```

本地测试登录请使用「邮箱验证码」，不要点 GitHub 登录：输入任意可接受的邮箱后，验证码会打印在运行 `npm run dev` 的终端中（`EMAIL_DEV_LOG=1`），不发送邮件。GitHub OAuth 通常只配置了线上回调地址。

`npm run dev:seed` 会创建「本地屏蔽测试博客」和 3 篇近期文章（各带 1 个赞，因此也会出现在最热首页），所以“最新”和“最热”页面都有可见内容。登录后进入该博客主页点击「屏蔽」，该博客文章应从你的最新、分类最新和最热页面消失；在用户主页的「屏蔽的博客」标签中取消后，文章会重新出现。该种子命令可重复运行，不会重复插入文章。若想测试真实 RSS 抓取，可另开终端运行 `npm run crawl`；这会向外请求并抓取全部博客，耗时较长。

可以直接用 sqlite3 查看本地数据：

```sh
sqlite3 .wrangler/state/v3/d1/miniflare-D1DatabaseObject/*.sqlite "SELECT COUNT(*) FROM posts"
```

## 页面与接口

页面全部由 Worker 在服务端渲染（Hono + `hono/html`），不依赖 JS 就能看到完整内容，方便搜索引擎抓取（百度基本不执行 JS）。`public/app.js` 只负责投票和关注不刷新页面、目录搜索和复制按钮；没有 JS 时这些表单照常可用。

| 路径 | 说明 |
| --- | --- |
| `/`、`/page/2` | 热门（首页）：只收录 30 天内且至少 1 赞的文章（0 赞文章即使有评论也不出现），排序为 `(1 ÷ √博客本周发文数 + 票数×3 + 评论数×3) ÷ (小时数+2)^0.8`；同一博客的文章在榜单中依次乘 0.4。参数在 `worker/discuss.js` 的 `HOT` |
| `/latest`、`/latest/page/2` | 最新文章，平铺列表；同一博客同一天超过 2 篇时折叠 |
| `/c/<分类>`、`/c/<分类>/page/2` | 分类下的最新文章 |
| `/blogs`、`/blogs/active`、`/blogs/dead` | 博客目录（全部 / 一年内活跃 / 疑似失效），默认按最近更新排序，`?sort=followers` 按关注数排序，显示关注数；抓取失败页列出所有当前失败的博客、原因和持续时间，方便纠错 |
| `/b/<数字 id>`、`/b/<id>/page/2` | 博客主页：信息、发文统计、全部文章 |
| `POST /b/<数字 id>/refresh` | 登录后立即重新抓取该博客的 RSS 并更新文章 |
| `/b/<id>/followers` | 关注这个博客的人（公开，`noindex`） |
| `/p/<数字 id>` | 文章讨论页。没有评论前是 `noindex`，避免几万个只有摘要的页面被判为薄内容 |
| `/embed?url=<文章地址>`、`/embed/p/<id>` | 给其他博客嵌入的评论区 iframe；`noindex`，只允许这些页面被 iframe |
| `/embed/help` | 嵌入评论的说明页，含基础代码、CSP 和可直接交给 AI/agent 的提示词 |
| `/embed/handoff` | 登录弹窗的交接页，生成一次性 code 给 iframe |
| `/following`、`/following/page/2` | 我的关注：关注博主的全部文章，按时间倒序（需要登录，`noindex`） |
| `/following/blogs`、`/following.opml` | 管理关注的博客、导出 OPML |
| `/u/<用户名>`、`/u/<用户名>/upvoted`、`/u/<用户名>/following` | 用户主页：评论 / 点赞的文章 / 关注的博客（都公开） |
| `/u/<用户名>/blocked` | 管理自己屏蔽的博客；仅本人可见，屏蔽仅影响自己的最新、分类最新和最热时间线 |
| `/avatars/<用户 id>` | 用户头像 |
| `/random` | 302 到一个最近活跃的博客 |
| `/sitemap.xml`、`/robots.txt` | |
| `/icons/<key>` | 博客 favicon |
| `POST /api/admin/crawl?all=1&favicons=all` | 手动抓取，需要 `Authorization: Bearer $ADMIN_TOKEN` |
| `POST /api/admin/backfill-url-keys?cursor=0&limit=2000` | 回填已有文章的 `posts.url_key`（嵌入评论的 URL 匹配），需要管理员 token |

博客的数字 id 在第一次入库时分配（当前最大值 + 1），之后不变。渲染好的页面在边缘缓存 `CACHE_TTL` 秒（默认 3600，浏览器最多存 300 秒），本地开发在 `.dev.vars` 里设为 0。

## 部署到 Cloudflare

需要 **Workers 付费计划**（$5/月）：免费计划每次运行最多只能发 50 个外部请求，不够抓取。

```sh
npx wrangler login
npx wrangler d1 create independent-blogs   # 把输出的 database_id 填进 wrangler.jsonc
npx wrangler secret put ADMIN_TOKEN
# 在 wrangler.jsonc 里把 SITE_URL 设为正式域名（canonical、sitemap、RSS 都用它）
npm run deploy                              # 本地手动执行远程迁移并部署
curl -N -X POST -H "Authorization: Bearer <token>" "https://<域名>/api/admin/crawl?all=1&favicons=all"   # 首次全量抓取
```

推送到 master 时，`.github/workflows/deploy.yml` 会自动执行 D1 迁移并部署（改动 `frontend/` 或 `scripts/lib/` 时触发，也可手动运行）。仓库的 Actions secrets 需要配置：

- `CLOUDFLARE_API_TOKEN`：API token，权限为 Workers Scripts: Edit、D1: Edit、Workers Routes: Edit、Zone: Read，账号资源选当前账号，Zone 资源选站点域名。
- `CLOUDFLARE_ACCOUNT_ID`：Cloudflare 账号 ID（`npx wrangler whoami` 可以查看）。

Worker 的 secrets（如 `ADMIN_TOKEN`）保存在 Cloudflare，不需要放进 GitHub。

之后定时任务每小时抓取「到期」的博客：30 天内有更新的每 1 小时，一年内有更新的每 3 小时，其余每 12 小时。抓取失败不到 1 天的保持原频率（可能只是临时故障），1–7 天 12 小时一次；连续 7 天失败标记为「疑似失效」，3 天一次，30 天后 7 天一次；超过 90 天标记为「已失效」，每 90 天检查一次（博客可能复活）。恢复后自动回到正常频率；在 CSV 里改了 feed 地址会立即重新抓取。临时错误（网络错误、429、5xx）会在同一轮里重试一次。手动抓取不带 `all=1` 时也只抓到期的博客。域名在 Cloudflare 的话，在 Worker 的 Settings → Domains & Routes 里添加自定义域名即可。

## 账号与讨论

- 登录方式：GitHub OAuth 和邮箱验证码。同一个已验证邮箱对应同一个账号；邮箱只用于登录，不公开。
- 邮箱登录的新用户需要先在 `/settings` 设置用户名，才能投票和评论。
- 文章投票、嵌套评论、评论投票（不能给自己投），没有 downvote。评论和文章一样从 0 分开始，点赞 +1。评论获得的赞计入用户的 karma。
- 屏蔽博客：在博客主页点击「屏蔽」或「取消屏蔽」；被屏蔽博客的文章只对当前用户隐藏，在自己主页的「屏蔽的博客」标签管理。
- 头像：GitHub 用户登录时把 GitHub 头像复制到本站（githubusercontent.com 在国内常常打不开）；也可以在 `/settings` 上传，浏览器先裁剪压缩成 160×160 再上传。只接受 PNG/JPEG/WebP/GIF。
- `/icons/*` 和 `/avatars/*` 的响应带 `Content-Security-Policy: sandbox` 和 `nosniff`：favicon 可能是 SVG，直接打开时不能在本站执行脚本。
- 站内信：有人回复你的评论、评论你认领的博客，或给你的文章、评论点赞时，右上角「消息」显示未读数，`/notifications` 查看，打开即标为已读。自己的回复和点赞不通知；取消点赞时对应通知删除；评论被删除时通知一起删除。
- 评论删除是软删除（`deleted = 1`），正文保留在数据库里以便管理员恢复，但页面、用户主页和 JSON-LD 都不会再输出它；有回复时只显示「[已删除]」占位。评论作者、管理员和该博客的已验证认领人都可以删除评论。
- 文章讨论页有评论后才允许搜索引擎收录，并进入 sitemap。
- 本地开发时 `.dev.vars` 里的 `EMAIL_DEV_LOG=1` 会把验证码打印到 `wrangler dev` 的输出里，不真正发信。
- 设为管理员（可以删除任何评论）：`npx wrangler d1 execute independent-blogs --remote --command "UPDATE users SET is_admin = 1 WHERE username = '<用户名>'"`

## 嵌入评论

已收录博客可以在文章模板里放一个容器和一行脚本，把 Indi 的评论区嵌到文章下面。完整的配置说明、CSP 写法和可直接交给 AI/agent 的提示词在 `/embed/help`：

```html
<div id="indi-comments" data-url="https://example.com/posts/hello"></div>
<script src="https://indi.blog/embed.js" defer></script>
```

- `data-url` 可以省略，`embed.js` 会依次读取容器上的 `data-url`、页面的 `<link rel="canonical">`、当前地址。
- 知道 Indi 文章 id 时可以用 `data-post="123"`，跳过 URL 匹配。
- 可选 `data-theme="light|dark|auto"`；默认读取宿主页面的实际背景色，也可以强制指定。
- 宿主页如果设置了 CSP，需要允许 `script-src https://indi.blog`（加载 `embed.js`）和 `frame-src https://indi.blog`（iframe）。

嵌入页由 `GET /embed?url=...`（或 `/embed/p/<id>`）服务端渲染，和 `/p/<id>` 用的是同一份评论数据。搜索结果是 `noindex`，canonical 指回 `/p/<id>`。

### 登录

GitHub OAuth 不能被 iframe，而且站点的 `sid` 是 `SameSite=Lax`，第三方 iframe 里不会带上。所以嵌入区使用“登录弹窗 + 一次性 code + Bearer token”：

1. 用户在 iframe 里点登录，打开 `/login?next=/embed/handoff?...` 弹窗。
2. 弹窗里用现有的 GitHub 或邮箱验证码登录。
3. `/embed/handoff` 生成 60 秒有效、只能使用一次的 code，通过 `postMessage` 交给 iframe。
4. iframe 用 code 换 `embed_sessions` 里的 token，之后所有评论、回复、投票都带 `Authorization: Bearer`。

token 只存在 iframe 的存储里，不依赖第三方 Cookie；Safari、Firefox、Chrome 都可以用。弹窗被浏览器拦截时，登录按钮会在评论区提示允许弹窗后重试。

本地开发时把 `SITE_URL` 设为 `http://localhost:8787`，嵌入区登录弹窗里的邮箱验证码会打印在运行 `npm run dev` 的终端中。

### 上线后回填 URL

`posts.url_key` 用于匹配文章链接（统一 `http/https`、`www`、尾斜杠和 `utm_*` 等）。新抓取的文章会自动写入；已有文章在部署后执行一次回填：

```sh
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" \
  "https://indi.blog/api/admin/backfill-url-keys?cursor=0&limit=2000"
```

返回 `done: false` 时，用返回的 `next` 作为下一次的 `cursor` 继续执行。

第一版只支持 RSS 里出现过的文章；非 RSS 页面、独立页面和未收录博客暂时不会自动建讨论。

## 认领博客

博客页面的「认领这个博客」需要登录；认领后博客页在博客名下方显示 `by @认领人`，首页、最新、分类、关注和点赞等文章列表里该博客名下也会显示 `by @认领人`，有博客的用户页（`/u/<用户名>`）最前面会多一个「博客」标签页列出认领的博客，认领人在该博客文章下的评论带「博主」标识，新评论会收到站内信。一个博客只能有一个已验证的认领人，未验证的申请可以多人同时存在，先验证成功的人获得认领。

验证码是 128 位随机数（32 个十六进制字符），保存在 `blog_claims` 表里，7 天内有效；每 30 秒最多验证一次。三种验证方式任选一种（页面会给出具体的记录值或标签）：

1. **DNS TXT（推荐）**：在 `_indi.<博客域名>` 添加 `indi-verify=<token>`。博客本身打不开时也能用。用 `www.` 的博客，记录放在 `_indi.www.example.com` 或 `_indi.example.com` 都可以。
2. **HTML meta 标签**：把 `<meta name="indi-site-verification" content="<token>">` 加到博客首页的 `<head>` 里。Worker 只检查 CSV 里登记的那个博客地址，不会请求用户提交的其他 URL。
3. **GitHub Pages**：`<github_login>.github.io` 的博客，登录的 GitHub 账号匹配就直接通过。

认领人可以随时在认领页取消认领。博客换主人时，目前由管理员删除原认领记录后让新主人重新认领：

```sh
npx wrangler d1 execute independent-blogs --remote --command "DELETE FROM blog_claims WHERE blog_id = (SELECT id FROM blogs WHERE num = <博客编号>)"
```

认领不会改动博客的名称、RSS 或标签，这些仍然以 `blogs-original.csv` 为准。无法验证时（例如博客已经无法访问、域名已经过期）请联系管理员处理。

上线前需要：

```sh
# GitHub 登录：在 https://github.com/settings/developers 新建 OAuth App，
# 回调地址填 <SITE_URL>/auth/github/callback，把 Client ID 填进 wrangler.jsonc 的 GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
# 邮箱验证码：开通发信域名，并把 wrangler.jsonc 里的 EMAIL_FROM 改成这个域名下的地址
npx wrangler email sending enable <域名>
```

## Telegram 群通知

有新博客收录时（名单同步发现从没见过的博客）立即发一条消息；每周一北京时间 9:00 发本周获赞最多的 10 篇文章（统计过去 7 天内的点赞）。未配置时什么都不会发。

```sh
# 用 @BotFather 创建 bot，把它拉进群；chat id 填进 wrangler.jsonc 的 TELEGRAM_CHAT_ID（群一般是负数）
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler deploy
# 手动发一次周榜：curl -X POST -H "Authorization: Bearer <ADMIN_TOKEN>" https://indi.blog/api/admin/weekly-top
```
