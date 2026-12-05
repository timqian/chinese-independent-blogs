// Host-side embed script: turn <div id="indi-comments"> into an iframe with
// the article's comments. The iframe itself is served by indi.blog, so this
// script does not need CORS or access to any Indi API.
(() => {
  const script = document.currentScript || [...document.scripts].find((s) => /\/embed\.js(?:\?|$)/.test(s.src));
  const base = script?.src ? new URL(script.src).origin : 'https://indi.blog';
  const theme = (el) => el.dataset.theme
    || document.documentElement.dataset.theme
    || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  function mountAll() {
    for (const mount of document.querySelectorAll('#indi-comments, [data-indi-comments]')) {
      if (mount.dataset.indiMounted) continue;
      mount.dataset.indiMounted = '1';

      const canonical = document.querySelector('link[rel="canonical"]')?.href;
      const url = mount.dataset.url || canonical || location.href;
      const params = new URLSearchParams();
      const t = theme(mount);
      if (t !== 'auto') params.set('theme', t);
      const path = mount.dataset.post
        ? `/embed/p/${encodeURIComponent(mount.dataset.post)}${params.size ? `?${params}` : ''}`
        : `/embed?${new URLSearchParams({ url, ...Object.fromEntries(params) })}`;

      const iframe = document.createElement('iframe');
      iframe.src = `${base}${path}`;
      iframe.loading = 'lazy';
      iframe.title = '评论';
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.style.cssText = 'width:100%;border:0;min-height:240px;display:block';
      mount.append(iframe);

      window.addEventListener('message', (e) => {
        if (e.origin !== base || e.source !== iframe.contentWindow) return;
        if (e.data?.type !== 'indi:height' || !Number.isFinite(e.data.height)) return;
        iframe.style.height = `${Math.max(200, Math.min(4000, Math.ceil(e.data.height)))}px`;
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll, { once: true });
  else mountAll();
})();
