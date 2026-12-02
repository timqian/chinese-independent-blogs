// Write feed.opml: every blog in blogs-original.csv that has an RSS feed.
//
// Feeds are grouped into folders by their first tag, so importing this file
// gives readers a browsable structure instead of one flat list of 1400+
// subscriptions. Long-tail tags are collected into a single "其他" folder.
// Each blog appears exactly once: grouping never duplicates a feed.
//
// Usage: node scripts/generate-opml.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCsvRows } from './lib/feed.mjs';

const CSV_FILE = new URL('../blogs-original.csv', import.meta.url);
const OPML_FILE = new URL('../feed.opml', import.meta.url);

// Number of tag folders to keep. Everything else goes to OTHER.
const TOP_TAGS = 30;
const OTHER = '其他';

const attr = (value) => `"${value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')}"`;

const rows = parseCsvRows(readFileSync(CSV_FILE, 'utf-8')).filter((row) => row['RSS feed']);

// The first tag is treated as the blog's primary category; extra tags stay in
// the CSV untouched and are still shown on the site.
const firstTag = (row) => String(row.tags || '').split(';')[0].trim();

const counts = new Map();
for (const row of rows) {
  const tag = firstTag(row);
  if (tag) counts.set(tag, (counts.get(tag) || 0) + 1);
}
const topTags = new Set(
  [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'))
    .slice(0, TOP_TAGS)
    .map(([tag]) => tag),
);

const groups = new Map();
for (const row of rows) {
  const tag = firstTag(row);
  const key = topTags.has(tag) ? tag : OTHER;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(row);
}

const outlineFor = (row) =>
  `<outline text=${attr(row.Introduction)} title=${attr(row.Introduction)} type="rss" xmlUrl=${attr(row['RSS feed'])} htmlUrl=${attr(row.Address)}/>\n`;

// Largest folders first, then "其他" last so the tail never buries the head.
const ordered = [...groups.entries()].sort((a, b) => {
  if (a[0] === OTHER) return 1;
  if (b[0] === OTHER) return -1;
  return b[1].length - a[1].length || a[0].localeCompare(b[0], 'zh');
});

const folders = ordered
  .map(([tag, list]) => `<outline text=${attr(tag)} title=${attr(tag)}>\n${list.map(outlineFor).join('')}</outline>\n`)
  .join('');

writeFileSync(
  OPML_FILE,
  `<?xml version="1.0" encoding="UTF-8"?><opml version="1.0"><head><title>中文独立博客列表</title></head><body>${folders}</body></opml>`,
);
console.log(`feed.opml: ${rows.length} feeds in ${ordered.length} folders`); 
