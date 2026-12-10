#!/usr/bin/env node
/* Related-pages links: give every page Google has not indexed yet a few
 * in-content links from the pages it already has.
 *
 * Why: on 10 Dec 2026 the 148 indexed pages had a median of 3 links from
 * other indexed pages inside their body text; the pages Google crawled and
 * left out had 1, and 54 had none. Footer links reach every page equally, so
 * they do not tell Google which pages matter. A topical link from a page
 * Google already trusts does.
 *
 * How:
 *  - Pages: every URL in the last sitemap.xml (the site's own list of
 *    indexable pages). Sources: those listed as indexed in
 *    content/gsc-index-status.json. Targets: the rest.
 *  - Each target gets up to TARGET_LINKS sources, picked by TF-IDF cosine
 *    similarity of the page text, so links stay on topic. A source carries
 *    at most SOURCE_CAP added links, and never one it already has in its
 *    body.
 *  - Anchor text: the target's primary query from content/keyword-map.json
 *    on its first link, its H1 on the rest, so anchors read naturally.
 *  - Output is a marked block, replaced on every build, so the step is
 *    idempotent and the plan follows the content as it changes.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const START = '<!-- related-pages:start -->';
const END = '<!-- related-pages:end -->';
const TARGET_LINKS = 3;
const SOURCE_CAP = 6;
// Pages that should not be pushed from unrelated articles: policies, the
// HTML sitemap, prices and dated promotions.
const NOT_TARGETS = new Set([
  '/privacy.html', '/terms.html', '/cookies.html', '/refunds.html', '/contact.html',
  '/directory.html', '/pricing', '/guides/myrecon-black-friday-sale-2026',
]);
const NOT_SOURCES = new Set(['/']); // index.html is restored after the build.
const STOP = new Set(('the and for are but not you your with this that from have has was were will can its into about more what when which who how than then them they their there these those also only just over such each other some most many much any all our out use used using may one two new get see open check page pages myrecon free').split(' '));

function read(file) { return fs.readFileSync(file, 'utf8'); }

function fileFor(urlPath) {
  const { fileForUrl, htmlRewrites } = require('./build-sitemap');
  const rewrites = fileFor.rewrites || (fileFor.rewrites = htmlRewrites(JSON.parse(read(path.join(ROOT, 'vercel.json'))), ROOT));
  return rewrites.get(urlPath) || fileForUrl(urlPath, ROOT);
}

const norm = p => p.replace(/index\.html$/, '').replace(/\.html$/, '');

function stripBlock(html) {
  const s = html.indexOf(START);
  const e = html.indexOf(END);
  if (s < 0 || e < s) return html;
  return html.slice(0, s) + html.slice(e + END.length);
}

function mainHtml(html) {
  let h = stripBlock(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ');
  const m = h.match(/<main[\s\S]*<\/main>/i);
  return m ? m[0] : h;
}

const decode = s => s.replace(/&amp;/g, '&').replace(/&#39;|&#x27;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&[a-z#0-9]+;/gi, ' ');
const textOf = h => decode(h.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function terms(text) {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
}

function pageInfo(urlPath) {
  const file = fileFor(urlPath);
  if (!file) return null;
  const html = read(file);
  if (/<meta name="robots" content="[^"]*noindex/i.test(html)) return null;
  const pick = re => decode(((html.match(re) || [])[1] || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  const title = pick(/<title>([^<]*)/i).replace(/\s*\|\s*MyRecon.*$/i, '');
  const h1 = pick(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || title;
  const description = pick(/<meta name="description" content="([^"]*)/i);
  const main = mainHtml(html);
  const links = new Set();
  for (const m of main.matchAll(/href="([^"#?]+)/g)) {
    try {
      const u = new URL(m[1], `https://www.myrecon.xyz${urlPath}`);
      if (/myrecon\.xyz$/.test(u.hostname)) links.add(norm(u.pathname));
    } catch { /* not a URL */ }
  }
  const words = terms(textOf(main));
  const heading = terms(`${title} ${h1} ${description}`);
  return { urlPath, file, title, h1, description, links, bag: words.concat(heading, heading, heading, heading) };
}

function vectors(pages) {
  const df = new Map();
  for (const p of pages) for (const t of new Set(p.bag)) df.set(t, (df.get(t) || 0) + 1);
  const n = pages.length;
  for (const p of pages) {
    const tf = new Map();
    for (const t of p.bag) tf.set(t, (tf.get(t) || 0) + 1);
    const v = new Map();
    let norm2 = 0;
    for (const [t, c] of tf) {
      const d = df.get(t);
      if (d < 2 || d > n * 0.5) continue; // unique words cannot match; common ones say nothing.
      const w = (1 + Math.log(c)) * Math.log(n / d);
      v.set(t, w);
      norm2 += w * w;
    }
    p.vec = v;
    p.len = Math.sqrt(norm2) || 1;
  }
}

function cosine(a, b) {
  const [small, big] = a.vec.size < b.vec.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [t, w] of small.vec) { const o = big.vec.get(t); if (o) dot += w * o; }
  return dot / (a.len * b.len);
}

// Breach records and case files sit apart from the username and privacy
// guides: a breach page links out only to breach, password or email pages.
const BREACHY = /breach|leak|pwned|password|stealer|phish|email|credential|hack|ransom/i;
function fit(source, target) {
  const fromBreach = source.urlPath.startsWith('/breaches/');
  const toBreach = target.urlPath.startsWith('/breaches/');
  if (fromBreach && !toBreach && !BREACHY.test(`${target.urlPath} ${target.title}`)) return 0.25;
  if (toBreach && !fromBreach && !BREACHY.test(`${source.urlPath} ${source.title}`)) return 0.25;
  return 1;
}

function anchorText(h1) {
  const text = h1.replace(/^MyRecon(?:'s)?\s+(?!vs\b)/i, '').replace(/\s+by MyRecon$/i, '');
  // Capitalise only what the prefix strip left lower case; keep "eBay".
  return text === h1 ? text : text.charAt(0).toUpperCase() + text.slice(1);
}

function summary(description) {
  const sentences = description.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [description];
  let text = sentences[0].trim();
  // A one-line answer ("Not on its own.") says little out of context.
  if (text.length < 50 && sentences[1]) text = `${text} ${sentences[1].trim()}`;
  if (text.length <= 160) return text;
  return `${text.slice(0, 157).replace(/\s+\S*$/, '')}...`;
}

function plan() {
  const sitemap = read(path.join(ROOT, 'sitemap.xml'));
  const urls = [...sitemap.matchAll(/<loc>https:\/\/www\.myrecon\.xyz([^<]*)<\/loc>/g)].map(m => m[1]);
  const status = JSON.parse(read(path.join(ROOT, 'content/gsc-index-status.json')));
  const indexed = new Set(status.indexed.map(norm));
  const keywords = JSON.parse(read(path.join(ROOT, 'content/keyword-map.json'))).pages;
  const pages = urls.map(pageInfo).filter(Boolean);
  vectors(pages);
  const sources = pages.filter(p => indexed.has(norm(p.urlPath)) && !NOT_SOURCES.has(p.urlPath));
  const targets = pages.filter(p => !indexed.has(norm(p.urlPath)) && !NOT_TARGETS.has(p.urlPath));
  // Deterministic order: pages with a mapped query first, then by path.
  targets.sort((a, b) => (keywords[b.urlPath] ? 1 : 0) - (keywords[a.urlPath] ? 1 : 0) || a.urlPath.localeCompare(b.urlPath));
  const load = new Map(sources.map(s => [s.urlPath, []]));
  const ranked = new Map();
  for (const target of targets) {
    const key = norm(target.urlPath);
    ranked.set(target, sources
      .filter(s => s.urlPath !== target.urlPath && !s.links.has(key))
      .map(s => ({ s, score: cosine(s, target) * fit(s, target) }))
      .filter(r => r.score >= 0.05)
      .sort((a, b) => b.score - a.score || a.s.urlPath.localeCompare(b.s.urlPath)));
    target.linkedFrom = 0;
  }
  // Rounds, so every target gets its best free source before any target
  // gets a second one.
  for (let round = 0; round < TARGET_LINKS; round++) {
    for (const target of targets) {
      const pick = ranked.get(target).find(({ s }) => load.get(s.urlPath).length < SOURCE_CAP
        && !load.get(s.urlPath).some(l => l.href === target.urlPath));
      if (!pick) continue;
      const query = keywords[target.urlPath] && keywords[target.urlPath].query;
      const anchor = round === 0 && query ? query.charAt(0).toUpperCase() + query.slice(1) : anchorText(target.h1);
      load.get(pick.s.urlPath).push({ href: target.urlPath, anchor, note: summary(target.description) });
      target.linkedFrom += 1;
    }
  }
  return { sources, targets, load };
}

function block(links) {
  const items = links.map(l => `<li><a href="${escape(l.href)}">${escape(l.anchor)}</a>${l.note ? `${/[?!.]$/.test(l.anchor) ? '' : '.'} ${escape(l.note)}` : ''}</li>`).join('');
  return `${START}<aside class="related-pages" aria-label="Related pages" style="margin-top:32px"><h2 id="related-pages">Related pages</h2><ul class="related-guides">${items}</ul></aside>${END}`;
}

function inject(html, links) {
  html = stripBlock(html);
  if (!links.length) return html;
  const b = block(links);
  const mainStart = html.search(/<main[\s>]/i);
  const mainEnd = html.lastIndexOf('</main>');
  if (mainStart < 0 || mainEnd < 0) return html;
  const articleEnd = html.lastIndexOf('</article>', mainEnd);
  const at = articleEnd > mainStart ? articleEnd : mainEnd;
  return `${html.slice(0, at)}${b}${html.slice(at)}`;
}

function run() {
  const { sources, targets, load } = plan();
  let written = 0;
  for (const s of sources) {
    const html = read(s.file);
    const next = inject(html, load.get(s.urlPath));
    if (next !== html) { fs.writeFileSync(s.file, next); written += 1; }
  }
  for (const t of targets) {
    const html = read(t.file);
    const next = stripBlock(html);
    if (next !== html) { fs.writeFileSync(t.file, next); written += 1; }
  }
  const unlinked = targets.filter(t => !t.linkedFrom).map(t => t.urlPath);
  console.log(`[related-pages] ${targets.length} target page(s), ${sources.length} source page(s), ${written} file(s) updated, ${unlinked.length} target(s) without a topical source${unlinked.length ? `: ${unlinked.join(', ')}` : ''}`);
  return { sources, targets, load };
}

if (require.main === module) run();
module.exports = { run, plan, inject, stripBlock, START, END };
