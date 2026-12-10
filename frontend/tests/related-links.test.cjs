'use strict';
// Related-pages links (scripts/link-related-pages.js) and the keyword map
// they draw anchors from.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { plan, inject, stripBlock, START, END } = require('../scripts/link-related-pages');
const { fileForUrl, htmlRewrites } = require('../scripts/build-sitemap');

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const sitemapPaths = [...read('sitemap.xml').matchAll(/<loc>https:\/\/www\.myrecon\.xyz([^<]*)<\/loc>/g)].map(m => m[1]);
const rewrites = htmlRewrites(JSON.parse(read('vercel.json')), ROOT);
const fileFor = p => rewrites.get(p) || fileForUrl(p, ROOT);

test('keyword map gives each page its own query and only maps live pages', () => {
  const pages = JSON.parse(read('content/keyword-map.json')).pages;
  const seen = new Map();
  for (const [page, { query }] of Object.entries(pages)) {
    const q = query.toLowerCase();
    assert.ok(!seen.has(q), `${page} and ${seen.get(q)} share the query "${query}"`);
    seen.set(q, page);
    assert.ok(sitemapPaths.includes(page), `${page} is mapped but not in the sitemap`);
  }
});

test('injection is idempotent and lands inside main', () => {
  const html = '<html><body><main><article><p>x</p></article></main><footer>f</footer></body></html>';
  const links = [{ href: '/a.html', anchor: 'A & B', note: 'Note.' }];
  const once = inject(html, links);
  assert.strictEqual(inject(once, links), once);
  assert.ok(once.indexOf(START) < once.indexOf('</article>'));
  assert.ok(once.includes('A &amp; B'));
  assert.strictEqual(stripBlock(once), html);
  assert.strictEqual(inject(once, []), html);
});

test('every unindexed page except hubs gets at least two topical links', () => {
  const { targets, load } = plan();
  const thin = targets.filter(t => t.linkedFrom < 2).map(t => t.urlPath);
  // The breach hub is already linked from every breach page's body.
  const allowed = new Set(['/breaches/', '/blog/spotify-audio-twin-not-showing.html']);
  assert.deepStrictEqual(thin.filter(p => !allowed.has(p)), []);
  for (const [source, links] of load) {
    assert.ok(links.length <= 6, `${source} carries ${links.length} added links`);
    for (const l of links) assert.ok(sitemapPaths.includes(l.href), `${source} links to ${l.href}, which is not in the sitemap`);
  }
});

test('built pages carry the block inside main and only link to sitemap pages', () => {
  let pagesWithBlock = 0;
  for (const p of sitemapPaths) {
    const file = fileFor(p);
    if (!file) continue;
    const html = fs.readFileSync(file, 'utf8');
    const at = html.indexOf(START);
    if (at < 0) continue;
    pagesWithBlock += 1;
    assert.ok(at > html.search(/<main[\s>]/i) && html.indexOf(END) < html.lastIndexOf('</main>'), `${p}: block outside main`);
    const blockHtml = html.slice(at, html.indexOf(END));
    for (const m of blockHtml.matchAll(/href="([^"]+)"/g)) assert.ok(sitemapPaths.includes(m[1]), `${p} links to ${m[1]}`);
  }
  assert.ok(pagesWithBlock >= 100, `only ${pagesWithBlock} pages carry related links; run the build`);
});
