/* sitemap.xml, generated from what is actually on disk.
 *
 * WHY THIS EXISTS
 * The sitemap used to be hand-maintained, with build-breaches.js rewriting a
 * marked-off block in the middle of it. That works right up until somebody
 * adds a page and forgets the sitemap, which had already happened: 27 of the
 * 40 entries carried no <lastmod> at all, so every one of them told crawlers
 * nothing about freshness.
 *
 * Walking the output directory instead means a new .html file is in the
 * sitemap the moment it ships, and a deleted one leaves. There is no list to
 * keep in step because there is no list.
 *
 * WHERE <lastmod> COMES FROM:
 *   The latest valid, non-future date from the page's JSON-LD, its tracked
 *   content commit, or the build's changed-content date. Checkout and build
 *   mtimes are not content dates. When no reliable date exists, omit lastmod.
 *
 * Stamping today's date on everything would be the easy version and is worse
 * than useless: a sitemap where all 40 pages changed today is a sitemap a
 * crawler learns to disregard.
 *
 * WHAT IS LEFT OUT
 * Anything carrying a noindex robots meta, redirect/duplicate canonicals,
 * the operator console, the 404 page, and /content/,
 * which holds editorial fragments that get inlined into generated articles,
 * not pages meant to stand on their own.
 *
 * Run: node scripts/build-sitemap.js
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const SITE = "https://www.myrecon.xyz";

/** Directories that never contain indexable pages. */
const EXCLUDE_DIRS = new Set(["node_modules", ".git", ".vercel", "content", "data", "scripts", "tests", "worker-console"]);

/** Individual files that are real pages but must not be indexed. */
const EXCLUDE_FILES = new Set(["404.html"]);
const INTL_LOCALES = ["ar", "de", "es", "fr", "nl", "ru"];
const isIntlUrl = (u) => INTL_LOCALES.some((loc) => u === `/${loc}/` || u.startsWith(`/${loc}/`));

/**
 * Section hints are retained for compatibility. Google ignores both;
 * they are not signals that a page will rank above another page.
 */
const SECTIONS = [
  { test: (u) => u === "/", changefreq: "weekly", priority: "1.0" },
  { test: (u) => INTL_LOCALES.some((loc) => u === `/${loc}/`), changefreq: "weekly", priority: "0.9" },
  { test: (u) => isIntlUrl(u), changefreq: "monthly", priority: "0.8" },
  { test: (u) => u === "/breaches/", changefreq: "daily", priority: "0.8" },
  { test: (u) => u.startsWith("/breaches/"), changefreq: "monthly", priority: "0.6" },
  { test: (u) => u === "/guides/", changefreq: "weekly", priority: "0.9" },
  { test: (u) => u.startsWith("/guides/"), changefreq: "monthly", priority: "0.8" },
  { test: (u) => u === "/blog/", changefreq: "weekly", priority: "0.9" },
  { test: (u) => u.startsWith("/blog/"), changefreq: "monthly", priority: "0.8" },
  { test: (u) => u === "/videos/", changefreq: "weekly", priority: "0.8" },
  { test: (u) => u.startsWith("/videos/"), changefreq: "monthly", priority: "0.7" },
  { test: (u) => u === "/research/" || u.startsWith("/research/"), changefreq: "monthly", priority: "0.8" },
  { test: (u) => u === "/link-checker.html" || u === "/services.html" || u === "/app.html" || u === "/deep-search.html" || u === "/osint-cheat-sheet.html" || u === "/badge.html", changefreq: "monthly", priority: "0.9" },
  { test: (u) => u === "/pricing" || u === "/features" || u === "/privacy-audit" || u === "/enterprise-osint-api", changefreq: "monthly", priority: "0.9" },
  { test: (u) => ["/username-checker.html", "/footprint", "/digital-footprint-checker.html", "/reverse-username-lookup.html", "/reverse-email-lookup.html", "/free-osint-tool.html", "/watch.html", "/discord-id-lookup.html", "/dns-lookup.html", "/whois-lookup.html", "/email-header-analyzer.html", "/exif-viewer.html"].includes(u), changefreq: "monthly", priority: "0.8" },
  // The three explainer pages. High-intent search targets ("is X legit",
  // "X vs Y"), so they sit above About and below the tool pages. Without an
  // entry here they would fall through to the 0.3 catch-all, which is where
  // legal boilerplate lives.
  { test: (u) => u === "/is-myrecon-legit.html"
      || u === "/how-myrecon-compares.html"
      || u === "/username-sweep-vs-deep-search.html"
      || u === "/osint-tool-pricing.html"
      || u === "/whatsmyname-alternatives.html",
    changefreq: "monthly", priority: "0.8" },
  // Named head-to-head comparisons. Same intent class as the explainers.
  { test: (u) => u.startsWith("/vs/"), changefreq: "monthly", priority: "0.8" },
  // Downloadable templates (2026-11-15): searchers want the file itself.
  { test: (u) => u.startsWith("/templates/"), changefreq: "monthly", priority: "0.8" },
  { test: (u) => u === "/founder.html", changefreq: "monthly", priority: "0.7" },
  { test: (u) => u === "/about.html", changefreq: "monthly", priority: "0.6" },
  { test: (u) => u === "/contact.html", changefreq: "yearly", priority: "0.5" },
  { test: () => true, changefreq: "yearly", priority: "0.3" },
];

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || EXCLUDE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (entry.name.endsWith(".html") && !EXCLUDE_FILES.has(entry.name)) acc.push(full);
  }
  return acc;
}

/** Prefer a page's canonical URL; this also supports clean URLs backed by .html files. */
function attribute(tag, name) {
  const match = tag.match(new RegExp(`(?:\\s|<)${name}\\s*=\\s*(?:"([^\"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match ? (match[1] ?? match[2] ?? match[3]) : null;
}

function decodeHtml(value) {
  return value.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi, entity => {
    const named = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' };
    if (named[entity.toLowerCase()]) return named[entity.toLowerCase()];
    const number = entity.toLowerCase().startsWith('&#x') ? parseInt(entity.slice(3, -1), 16) : parseInt(entity.slice(2, -1), 10);
    return number > 0 && number <= 0x10ffff && !(number >= 0xd800 && number <= 0xdfff) ? String.fromCodePoint(number) : entity;
  });
}

function toUrlPath(file, html, root = ROOT) {
  const tags = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map(match => match[0]).filter(tag => (attribute(tag, 'rel') || '').split(/\s+/).some(token => token.toLowerCase() === 'canonical'));
  if (tags.length) {
    const urls = new Set();
    for (const tag of tags) {
      const href = attribute(tag, 'href');
      if (!href || !href.trim()) return null;
      try {
        const canonical = new URL(decodeHtml(href.trim()), SITE);
        if (![SITE, 'https://myrecon.xyz'].includes(canonical.origin) || canonical.username || canonical.password || canonical.search || canonical.hash) return null;
        urls.add(canonical.pathname || '/');
      } catch { return null; }
    }
    return urls.size === 1 ? [...urls][0] : null;
  }
  const rel = path.relative(root, file).split(path.sep).join("/");
  return "/" + (rel.endsWith("index.html") ? rel.slice(0, -"index.html".length) : rel);
}

function gitDate(file, root = ROOT) {
  try {
    const out = execFileSync("git", ["log", "-1", "--format=%cs", "--", file], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(out) ? out : "";
  } catch {
    return ""; // no git, shallow clone, or the file is untracked
  }
}

function publishingDate() {
  // Article dates and source commits use the publisher's India calendar.
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
}

function validDate(value, today = publishingDate()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(value)) return '';
  if (value.length > 10 && !Number.isFinite(new Date(value).getTime())) return '';
  const date = typeof value === 'string' ? value.slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) return '';
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : '';
}

function renderedChangeDates(environment = process.env, today) {
  const date = validDate(environment.MYRECON_SITEMAP_CHANGED_DATE, today);
  if (!date) return new Map();
  try {
    const files = JSON.parse(environment.MYRECON_SITEMAP_CHANGED_FILES || '[]');
    if (!Array.isArray(files)) return new Map();
    return new Map(files.filter(file => typeof file === 'string').map(file => [file, date]));
  } catch {
    return new Map();
  }
}

function lastmod(file, html, changedDates, { root = ROOT, today, gitDateFor = gitDate } = {}) {
  const relative = path.relative(root, file).split(path.sep).join('/');
  const changed = validDate(changedDates.get(relative), today);
  const schemaDates = [];
  function collect(value) {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (key === 'dateModified' || key === 'datePublished') schemaDates.push(child);
      else if (typeof child === 'object') collect(child);
    }
  }
  for (const [, attrs, content] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if ((attribute(`<script ${attrs}>`, 'type') || '').toLowerCase() !== 'application/ld+json') continue;
    try { collect(JSON.parse(content)); } catch { /* Invalid JSON-LD is not a freshness source. */ }
  }
  const validSchemaDates = schemaDates.map(date => validDate(date, today)).filter(Boolean);
  if (validSchemaDates.length) {
    return [...validSchemaDates, changed].filter(Boolean).sort().at(-1) || '';
  }
  const fallback = [changed, validDate(gitDateFor(file, root), today)].filter(Boolean);
  return fallback.sort().at(-1) || '';
}

function hreflangAlternates(html) {
  const alternates = [];
  const seen = new Set();
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = (attribute(tag, 'rel') || '').split(/\s+/).map(t => t.toLowerCase());
    if (!rel.includes('alternate')) continue;
    const hreflang = (attribute(tag, 'hreflang') || '').trim();
    const rawHref = (attribute(tag, 'href') || '').trim();
    if (!hreflang || !rawHref) continue;
    let href;
    try {
      const parsed = new URL(decodeHtml(rawHref), SITE);
      if (parsed.protocol !== 'https:' || parsed.search || parsed.hash) continue;
      href = parsed.href;
    } catch { continue; }
    const key = `${hreflang.toLowerCase()}|${href}`;
    if (seen.has(key)) continue;
    seen.add(key);
    alternates.push({ hreflang, href });
  }
  return alternates;
}

function fileForUrl(url, root = ROOT) {
  let decoded;
  try { decoded = decodeURIComponent(url); } catch { return null; }
  const base = path.resolve(root, `.${decoded}`);
  const relative = path.relative(root, base);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  const candidates = url.endsWith('/') ? [path.join(base, 'index.html')] : [base, `${base}.html`, path.join(base, 'index.html')];
  return candidates.find(candidate => candidate.endsWith('.html') && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) || null;
}

function htmlRewrites(config, root) {
  return new Map((config.rewrites || [])
    .filter(rule => !/[:(*]/.test(rule.source) && !rule.has && !rule.missing && /^\/[^?#:]+\.html$/.test(rule.destination || ''))
    .map(rule => [rule.source, fileForUrl(rule.destination, root)]));
}

function collectEntries({ root = ROOT, environment = process.env, today, gitDateFor = gitDate } = {}) {
  const entries = [];
  const skipped = [];
  const changedDates = renderedChangeDates(environment, today);
  const config = fs.existsSync(path.join(root, 'vercel.json')) ? JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')) : {};
  const redirected = new Set((config.redirects || []).filter(rule => !rule.source.includes(':') && !rule.has && !rule.missing).map(rule => rule.source));
  const rewritten = htmlRewrites(config, root);

  for (const file of walk(root)) {
    const html = fs.readFileSync(file, "utf8");
    const url = toUrlPath(file, html, root);

    if (url === null) {
      skipped.push(`${path.relative(root, file)} (invalid or external canonical)`);
      continue;
    }
    const noindex = isNoindex(html);
    const refresh = [...html.matchAll(/<meta\b[^>]*>/gi)].some(([tag]) => /^refresh$/i.test(attribute(tag, 'http-equiv') || ''));
    if (noindex || refresh) {
      skipped.push(`${url} (noindex)`);
      continue;
    }
    // A page with no <title> is a fragment, not a document.
    if (!/<title\b[^>]*>[^<]+<\/title\s*>/i.test(html)) {
      skipped.push(`${url} (no <title>, fragment)`);
      continue;
    }

    if (redirected.has(url) || (fileForUrl(url, root) || rewritten.get(url)) !== file) {
      skipped.push(`${url} (redirect, duplicate or missing canonical target)`);
      continue;
    }

    const section = SECTIONS.find((s) => s.test(url));
    const alternates = hreflangAlternates(html);
    entries.push({ url, lastmod: lastmod(file, html, changedDates, { root, today, gitDateFor }), ...section, ...articleMedia(html, root), ...(alternates.length ? { alternates } : {}) });
  }

  // Homepage first, then alphabetically, deterministic output, so a rebuild
  // that changed nothing produces no diff.
  entries.sort((a, b) => (a.url === "/" ? -1 : b.url === "/" ? 1 : a.url.localeCompare(b.url)));

  const unique = [];
  const canonicalPaths = new Set();
  for (const entry of entries) {
    if (canonicalPaths.has(entry.url)) {
      skipped.push(`${entry.url} (duplicate canonical)`);
      continue;
    }
    canonicalPaths.add(entry.url);
    unique.push(entry);
  }

  return { entries: unique, skipped };
}

const xmlEscape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function articleMedia(html, root) {
  const schemas = [];
  function collect(value) {
    if (!value || typeof value !== 'object') return;
    if (value['@type']) schemas.push(value);
    for (const child of Object.values(value)) if (typeof child === 'object') collect(child);
  }
  for (const [, attributes, text] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (attribute(`<script ${attributes}>`, 'type') !== 'application/ld+json') continue;
    try { collect(JSON.parse(text)); } catch { /* Invalid data is not discovery metadata. */ }
  }
  function localAsset(href) {
    try {
      const url = new URL(href);
      if (url.origin !== SITE || url.search || url.hash) return false;
      const target = path.resolve(root, `.${decodeURIComponent(url.pathname)}`);
      return target.startsWith(root + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile();
    } catch { return false; }
  }
  const image = schemas.find(item => item['@type'] === 'Article' && typeof item.image === 'string' && localAsset(item.image))?.image;
  const video = schemas.find(item => item['@type'] === 'VideoObject' && item.name && item.description && localAsset(item.thumbnailUrl) && localAsset(item.contentUrl) && validDate(item.uploadDate));
  return { ...(image ? {image} : {}), ...(video ? {video} : {}) };
}

function renderSitemap(entries) {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n` +
    entries
      .map(
        (e) =>
          `  <url><loc>${xmlEscape(SITE + e.url)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}` +
          `<changefreq>${e.changefreq}</changefreq><priority>${e.priority}</priority>` +
          (e.alternates ? e.alternates.map((alt) => `<xhtml:link rel="alternate" hreflang="${xmlEscape(alt.hreflang)}" href="${xmlEscape(alt.href)}"/>`).join('') : '') +
          (e.image ? `<image:image><image:loc>${xmlEscape(e.image)}</image:loc></image:image>` : '') +
          (e.video ? `<video:video><video:thumbnail_loc>${xmlEscape(e.video.thumbnailUrl)}</video:thumbnail_loc><video:title>${xmlEscape(e.video.name)}</video:title><video:description>${xmlEscape(e.video.description)}</video:description><video:content_loc>${xmlEscape(e.video.contentUrl)}</video:content_loc>${/^PT\d+S$/.test(e.video.duration || '') ? `<video:duration>${Number(e.video.duration.slice(2, -1))}</video:duration>` : ''}<video:publication_date>${xmlEscape(e.video.uploadDate)}</video:publication_date></video:video>` : '') + '</url>',
      )
      .join("\n") +
    `\n</urlset>\n`);
}

function buildSitemap(options = {}) {
  const root = options.root || ROOT;
  const { entries, skipped } = collectEntries(options);
  const xml = renderSitemap(entries);
  // Fail before replacing the deployed artifact if protocol limits are exceeded.
  if (entries.length > 50000 || Buffer.byteLength(xml, 'utf8') > 50 * 1024 * 1024) {
    throw new Error('[sitemap] exceeds 50,000 URLs or 50MB; split into child sitemaps');
  }

  function writeIfChanged(filename, contents) {
    const target = path.join(root, filename);
    if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== contents) fs.writeFileSync(target, contents, 'utf8');
  }

  function writeSafe(filePath, content) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.writeFileSync(filePath, content, "utf8");
        break;
      } catch (err) {
        if (attempt === 4) throw err;
        const wait = 100 * (attempt + 1);
        const start = Date.now();
        while (Date.now() - start < wait) {}
      }
    }
  }

  // .gitattributes normalises the repo to LF; writing CRLF back would show the
  // whole file as changed on every build.
  writeIfChanged('sitemap.xml', xml.replace(/\r\n/g, '\n'));

  // Section sitemaps share the aggregate inventory. Keep their URLs stable for
  // existing submissions and let crawlers fetch each section independently.
  const sections = ['blog', 'breaches', 'find', 'guides', 'privacy', 'videos', 'vs'];
  const children = [
    ['sitemap-core.xml', entries.filter(entry => !isIntlUrl(entry.url) && !sections.some(section => entry.url.startsWith(`/${section}/`)))],
    ...sections.map(section => [
      `sitemap-${section}.xml`, entries.filter(entry => entry.url.startsWith(`/${section}/`)),
    ]),
    ['sitemap-intl.xml', entries.filter(entry => isIntlUrl(entry.url))],
  ];
  for (const [filename, urls] of children) {
    writeIfChanged(filename, renderSitemap(urls));
  }

  const links = children.filter(([, urls]) => urls.length)
    .map(([filename, urls]) => {
      const latest = urls.map(entry => entry.lastmod).filter(Boolean).sort().at(-1) || '';
      return `  <sitemap><loc>${SITE}/${filename}</loc>${latest ? `<lastmod>${latest}</lastmod>` : ''}</sitemap>\n`;
    });
  const index =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    links.join('') +
    `</sitemapindex>\n`;
  writeIfChanged('sitemap-index.xml', index);
  writeIfChanged('sitemap_index.xml', index);

  console.log(`[sitemap] ${entries.length} URLs written`);
  if (skipped.length) console.log(`[sitemap] skipped ${skipped.length}: ${skipped.join(", ")}`);

  return { entries, skipped };
}

function isNoindex(html) {
  return [...html.matchAll(/<meta\b[^>]*>/gi)].some(([tag]) =>
      /^(?:robots|googlebot|bingbot|applebot)$/i.test(attribute(tag, 'name') || '') &&
      /\b(?:noindex|none)\b/i.test(attribute(tag, 'content') || ''));
}

if (require.main === module) buildSitemap();
module.exports = { isNoindex, xmlEscape, attribute, decodeHtml, toUrlPath, validDate, lastmod, hreflangAlternates, fileForUrl, htmlRewrites, collectEntries, renderSitemap, buildSitemap };
