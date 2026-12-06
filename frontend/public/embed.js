// Host-side embed script: turn <div id="indi-comments"> into an iframe with
// the article's comments. The iframe itself is served by indi.blog, so this
// script does not need CORS or access to any Indi API.
(() => {
  const script = document.currentScript || [...document.scripts].find((s) => /\/embed\.js(?:\?|$)/.test(s.src));
  const base = script?.src ? new URL(script.src).origin : 'https://indi.blog';

  function rgb(value) {
    const match = String(value).match(/^rgba?\(([^)]+)\)$/);
    if (!match) return null;
    const parts = match[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    if (parts.length < 3) return null;
    const [r, g, b, a = 1] = parts;
    if (![r, g, b, a].every(Number.isFinite) || a === 0) return null;
    return [r, g, b];
  }

  // Match the host page's actual background instead of the OS preference: a
  // light site is often viewed by people whose system is in dark mode.
  function detectTheme(el) {
    const explicit = el.dataset.theme || document.documentElement.dataset.theme || document.body.dataset.theme;
    if (explicit === 'dark' || explicit === 'light') return explicit;
    // Walk up from the container so a white article inside a dark body (or the
    // reverse) uses the background the reader actually sees.
    for (let node = el; node; node = node.parentElement) {
      const color = rgb(getComputedStyle(node).backgroundColor);
      if (!color) continue;
      const [r, g, b] = color;
      return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 128 ? 'dark' : 'light';
    }
    // A page with no painted background is safest with the light stylesheet.
    return 'light';
  }

  function mountAll() {
    for (const mount of document.querySelectorAll('#indi-comments, [data-indi-comments]')) {
      if (mount.dataset.indiMounted) continue;
      mount.dataset.indiMounted = '1';

      const canonical = document.querySelector('link[rel="canonical"]')?.href;
      const url = mount.dataset.url || canonical || location.href;
      const params = new URLSearchParams();
      params.set('theme', detectTheme(mount));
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
