// Canonical keys for article URLs. Feeds and pages often disagree about
// http/https, www, trailing slashes and tracking parameters, so embed requests
// are matched on this normalized form instead of the raw link.
export function urlKey(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    u.protocol = 'https:';
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    u.searchParams.sort();
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|spm$|ref$|source$|from$)/i.test(key)) u.searchParams.delete(key);
    }
    u.pathname = u.pathname.replace(/\/+$/, '') || '/';
    return u.href;
  } catch {
    return null;
  }
}

// Candidate spellings of a key, for posts stored before url_key existed.
export function urlCandidates(key) {
  if (!key) return [];
  const u = new URL(key);
  const out = new Set();
  const hosts = new Set([u.hostname]);
  if (u.hostname.startsWith('www.')) hosts.add(u.hostname.slice(4));
  else hosts.add(`www.${u.hostname}`);
  const paths = new Set([u.pathname, u.pathname === '/' ? '/' : `${u.pathname}/`]);
  const searches = new Set([u.search, '']);
  for (const host of hosts) {
    for (const protocol of ['https:', 'http:']) {
      for (const pathname of paths) {
        for (const search of searches) {
          const c = new URL(u);
          c.protocol = protocol;
          c.hostname = host;
          c.pathname = pathname;
          c.search = search;
          out.add(c.href);
        }
      }
    }
  }
  return [...out];
}
