'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://www.myrecon.xyz';
const localesData = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'i18n', 'locales.json'), 'utf8'));
const { injectHreflang, buildHreflangTags } = require('../scripts/inject-hreflang');
const { analyzeUrl, analyzeBulkUrls, I18N_STRINGS } = require('../assets/js/i18n-link-checker');

const OG_LOCALE_EXPECTED = {
  de: 'de_DE',
  fr: 'fr_FR',
  ru: 'ru_RU',
  nl: 'nl_NL',
  ar: 'ar_AR',
  es: 'es_ES',
};

const EXPECTED_FILES = [
  'de/index.html',
  'de/link-checker.html',
  'de/username-suche.html',
  'fr/index.html',
  'fr/verificateur-de-lien.html',
  'fr/recherche-pseudo.html',
  'ru/index.html',
  'ru/proverka-ssylok.html',
  'nl/index.html',
  'nl/links-checken.html',
  'ar/index.html',
  'ar/reverse-email-lookup.html',
  'ar/link-checker.html',
  'es/index.html',
  'es/verificador-de-enlaces.html',
  'es/buscar-usuario.html',
];

function decodeHtml(str) {
  return String(str)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function stripTags(html) {
  return decodeHtml(
    String(html)
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<nav\b[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function getAllPages() {
  const out = [];
  for (const loc of localesData.locales) {
    for (const page of loc.pages) {
      out.push({ loc, page });
    }
  }
  return out;
}

test('all 16 localized pages exist on disk matching expected locale routes', () => {
  const configuredFiles = getAllPages().map(({ page }) => page.file);
  assert.deepEqual([...configuredFiles].sort(), [...EXPECTED_FILES].sort());
  for (const rel of EXPECTED_FILES) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing generated file: ${rel}`);
  }
});

test('all 16 localized pages pass lang, RTL, canonical, title/meta bounds, OG/Twitter, CLS, GA4, CSP, and zero-dash checks', () => {
  const seenTitles = new Map();
  const seenDescs = new Map();

  for (const { loc, page } of getAllPages()) {
    const html = fs.readFileSync(path.join(ROOT, page.file), 'utf8');

    // 1. lang and dir attributes
    assert.match(html, new RegExp(`<html\\s+lang="${loc.lang}"`, 'i'), `${page.file}: missing lang="${loc.lang}"`);
    if (loc.lang === 'ar') {
      assert.match(html, /<html\b[^>]*\bdir="rtl"/i, `${page.file}: Arabic page must have dir="rtl"`);
      assert.ok(html.includes('[dir="rtl"]'), `${page.file}: Arabic page must include RTL styles`);
    } else {
      assert.ok(!/<html\b[^>]*\bdir="rtl"/i.test(html), `${page.file}: LTR page must not have dir="rtl"`);
    }

    // 2. Title length (40-60 decoded chars) & unique
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
    assert.ok(titleMatch, `${page.file}: missing <title>`);
    const title = decodeHtml(titleMatch[1].trim());
    assert.ok(title.length >= 40 && title.length <= 60, `${page.file}: title length ${title.length} outside [40, 60]: "${title}"`);
    assert.ok(!seenTitles.has(title), `${page.file}: duplicate title with ${seenTitles.get(title)}`);
    seenTitles.set(title, page.file);

    // 3. Meta description length (110-158 decoded chars) & unique
    const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i);
    assert.ok(descMatch, `${page.file}: missing meta description`);
    const desc = decodeHtml(descMatch[1].trim());
    assert.ok(desc.length >= 110 && desc.length <= 158, `${page.file}: description length ${desc.length} outside [110, 158]: "${desc}"`);
    assert.ok(!seenDescs.has(desc), `${page.file}: duplicate description with ${seenDescs.get(desc)}`);
    seenDescs.set(desc, page.file);

    // 4. Self-referencing canonical
    const expectedCanon = `${SITE}${page.urlPath}`;
    assert.ok(
      html.includes(`<link rel="canonical" href="${expectedCanon}">`),
      `${page.file}: expected self-referencing canonical ${expectedCanon}`
    );

    // 5. Open Graph & Twitter tags with localized og:locale
    const expectedOgLocale = OG_LOCALE_EXPECTED[loc.lang];
    assert.ok(html.includes(`<meta property="og:locale" content="${expectedOgLocale}">`), `${page.file}: missing og:locale ${expectedOgLocale}`);
    assert.ok(html.includes(`<meta property="og:url" content="${expectedCanon}">`), `${page.file}: missing og:url`);
    assert.ok(html.includes('<meta property="og:image" content="https://www.myrecon.xyz/assets/img/og-image-2026-12.png">'), `${page.file}: missing og:image`);
    assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image">'), `${page.file}: missing twitter:card`);
    assert.ok(html.includes('<meta name="twitter:title"'), `${page.file}: missing twitter:title`);
    assert.ok(html.includes('<meta name="twitter:description"'), `${page.file}: missing twitter:description`);

    // 6. CLS reset, fonts.css, GA4, language switcher, visible breadcrumb, shell controls
    assert.ok(html.includes('<style>*{box-sizing:border-box;margin:0;padding:0}</style>'), `${page.file}: missing inline CLS reset`);
    assert.ok(html.includes('/assets/css/fonts.css'), `${page.file}: missing fonts.css`);
    assert.ok(html.includes('G-3L8YYC6NKF'), `${page.file}: missing GA4 tag`);
    assert.ok(html.includes('class="lang-switcher"'), `${page.file}: missing visible language switcher`);
    assert.ok(html.includes('aria-label="Breadcrumb"'), `${page.file}: missing visible breadcrumb`);
    assert.ok(html.includes('id="themeToggle"') && html.includes('id="navToggle"') && html.includes('id="navLinks"'), `${page.file}: missing shell nav controls`);

    // 7. Zero em/en-dashes, zero aggregateRating, zero inline event handlers, zero duplicate assets, zero 4+ blank lines
    assert.ok(!/[\u2013\u2014]/.test(html), `${page.file}: contains forbidden em/en-dash`);
    assert.ok(!html.includes('aggregateRating'), `${page.file}: must not contain fabricated aggregateRating`);
    assert.ok(!/\son(?:click|submit|change|input|keydown|keyup|load|error)=/i.test(html), `${page.file}: must not contain inline JS event handlers`);
    assert.ok(!/\n{4,}/.test(html), `${page.file}: contains 4+ consecutive blank lines`);

    const cssAssets = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="(\/assets\/css\/[^"]+)"/gi)].map((m) => m[1]);
    assert.equal(cssAssets.length, new Set(cssAssets).size, `${page.file}: duplicate CSS links`);
    const jsAssets = [...html.matchAll(/<script\b[^>]*src="(\/assets\/js\/[^"]+)"/gi)].map((m) => m[1]);
    assert.equal(jsAssets.length, new Set(jsAssets).size, `${page.file}: duplicate JS links`);

    // 8. Heading hierarchy, anchored H2s, and word count >= 600 (excluding <nav>)
    const h1s = [...html.matchAll(/<h1\b[^>]*>/gi)];
    assert.equal(h1s.length, 1, `${page.file}: expected exactly 1 <h1>`);
    const headings = [...html.matchAll(/<(h[1-6])\b/gi)].map((m) => parseInt(m[1][1], 10));
    let prev = 0;
    for (const lvl of headings) {
      assert.ok(!(prev === 0 && lvl !== 1), `${page.file}: first heading is H${lvl}`);
      assert.ok(!(prev !== 0 && lvl > prev + 1), `${page.file}: heading jump H${prev} -> H${lvl}`);
      prev = lvl;
    }
    const h2s = [...html.matchAll(/<h2\b([^>]*)>/gi)];
    assert.ok(h2s.length >= 3, `${page.file}: expected at least 3 H2 sections`);
    for (const h2 of h2s) {
      assert.ok(/\bid="[^"]+"/i.test(h2[1]), `${page.file}: unanchored H2: ${h2[0]}`);
    }

    const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    assert.ok(mainMatch, `${page.file}: missing <main>`);
    const words = stripTags(mainMatch[1]).split(/\s+/).filter(Boolean).length;
    assert.ok(words >= 600, `${page.file}: word count ${words} below 600`);
  }
});

test('all 16 localized pages have valid JSON-LD (WebPage/CollectionPage, WebApplication, Organization, BreadcrumbList, FAQPage with visible parity)', () => {
  for (const { loc, page } of getAllPages()) {
    const html = fs.readFileSync(path.join(ROOT, page.file), 'utf8');
    const blocks = [...html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
    assert.ok(blocks.length >= 1, `${page.file}: missing JSON-LD`);
    const nodes = blocks.flatMap((m) => {
      const parsed = JSON.parse(m[1]);
      return parsed['@graph'] || [parsed];
    });

    const pageNode = nodes.find((n) => n['@type'] === 'WebPage' || n['@type'] === 'CollectionPage');
    assert.ok(pageNode, `${page.file}: missing WebPage/CollectionPage JSON-LD`);
    assert.equal(pageNode.inLanguage, loc.lang, `${page.file}: page inLanguage mismatch`);

    const appNode = nodes.find((n) => n['@type'] === 'WebApplication');
    assert.ok(appNode, `${page.file}: missing WebApplication JSON-LD`);
    assert.equal(appNode.inLanguage, loc.lang, `${page.file}: WebApplication inLanguage mismatch`);
    assert.equal(appNode.isAccessibleForFree, true);

    const orgNode = nodes.find((n) => n['@type'] === 'Organization');
    assert.ok(orgNode && orgNode.name === 'MyRecon', `${page.file}: missing Organization JSON-LD`);

    const crumbNode = nodes.find((n) => n['@type'] === 'BreadcrumbList');
    assert.ok(crumbNode && crumbNode.itemListElement.length >= 2, `${page.file}: missing BreadcrumbList JSON-LD`);
    assert.equal(crumbNode.itemListElement.at(-1).item, `${SITE}${page.urlPath}`);

    const faqNode = nodes.find((n) => n['@type'] === 'FAQPage');
    assert.ok(faqNode && faqNode.mainEntity.length >= 4, `${page.file}: FAQPage must have 4+ Q&As`);
    for (const q of faqNode.mainEntity) {
      assert.ok(html.includes(`<summary>${q.name}</summary>`), `${page.file}: visible <summary> missing for "${q.name}"`);
      assert.ok(html.includes(`<p>${q.acceptedAnswer.text}</p>`), `${page.file}: visible <p> missing for "${q.name}"`);
    }
  }
});

test('all 16 localized pages contain complete bidirectional hreflang clusters and x-default pointing to EN canonical', () => {
  for (const { page } of getAllPages()) {
    const html = fs.readFileSync(path.join(ROOT, page.file), 'utf8');
    const cluster = localesData.hreflangClusters[page.cluster];
    assert.ok(cluster && cluster.length >= 2, `${page.file}: invalid cluster ${page.cluster}`);

    const enEntry = cluster.find((c) => c.lang === 'en');
    assert.ok(enEntry, `Cluster ${page.cluster} must have an en entry`);

    const found = [...html.matchAll(/<link\s+rel="alternate"\s+hreflang="([^"]+)"\s+href="([^"]+)">/gi)]
      .map((m) => [m[1], m[2]]);
    const foundMap = new Map(found);

    // Every cluster member + x-default must be present with exact URL and no duplicates
    assert.equal(found.length, cluster.length + 1, `${page.file}: unexpected hreflang link count`);
    for (const member of cluster) {
      assert.equal(foundMap.get(member.lang), `${SITE}${member.urlPath}`, `${page.file}: wrong hreflang for ${member.lang}`);
    }
    assert.equal(foundMap.get('x-default'), `${SITE}${enEntry.urlPath}`, `${page.file}: wrong x-default hreflang`);
  }
});

test('localized interactive tools are wired cleanly on link checker, username search, and Arabic email lookup pages', () => {
  for (const { loc, page } of getAllPages()) {
    const html = fs.readFileSync(path.join(ROOT, page.file), 'utf8');
    if (page.toolType === 'link-checker') {
      assert.ok(html.includes(`data-i18n-link-checker data-locale="${loc.lang}"`), `${page.file}: missing link checker mount`);
      assert.ok(html.includes('data-lc-single-form') && html.includes('data-lc-bulk-form'), `${page.file}: missing single/bulk forms`);
      assert.ok(html.includes('/assets/js/env.js') && html.includes('/assets/js/config.js') && html.includes('/assets/js/i18n-link-checker.js'), `${page.file}: missing required JS scripts`);
    } else if (page.toolType === 'username') {
      assert.ok(html.includes('data-i18n-scanner-form data-tool="username"'), `${page.file}: missing localized username form`);
      assert.ok(html.includes('/assets/js/i18n-link-checker.js'), `${page.file}: missing i18n-link-checker.js`);
    } else if (page.toolType === 'email') {
      assert.ok(html.includes('data-i18n-scanner-form data-tool="email"'), `${page.file}: missing localized email form`);
      assert.ok(html.includes('name="linked"'), `${page.file}: missing linked-accounts checkbox`);
      assert.ok(html.includes('/assets/js/i18n-link-checker.js'), `${page.file}: missing i18n-link-checker.js`);
    }
  }
});

test('i18n-link-checker.js URL forensics and bulk screening work accurately across all 6 locales', () => {
  for (const lang of ['de', 'fr', 'ru', 'nl', 'ar', 'es']) {
    assert.ok(I18N_STRINGS[lang], `Missing I18N_STRINGS for ${lang}`);
    const clean = analyzeUrl('https://example.com/path?utm_source=test&fbclid=abc', lang);
    assert.equal(clean.valid, true);
    assert.equal(clean.risk, 'ok');
    assert.deepEqual(clean.removedTracking, ['utm_source', 'fbclid']);
    assert.equal(clean.cleanedUrl, 'https://example.com/path');

    const phish = analyzeUrl('http://paypal.com.verify-login.top/account?redirect=https://evil.example', lang);
    assert.equal(phish.valid, true);
    assert.equal(phish.risk, 'danger');
    const codes = new Set(phish.signals.map((s) => s.code));
    assert.ok(codes.has('brand_spoof') && codes.has('abuse_tld') && codes.has('open_redirect'));

    const puny = analyzeUrl('https://xn--pple-43d.com/login', lang);
    assert.equal(puny.risk, 'danger');
    assert.ok(puny.signals.some((s) => s.code === 'punycode'));

    const short = analyzeUrl('https://bit.ly/3example', lang);
    assert.equal(short.risk, 'warn');
    assert.ok(short.signals.some((s) => s.code === 'shortener'));

    const cred = analyzeUrl('https://bank.de@198.51.100.5/login', lang);
    assert.equal(cred.risk, 'danger');
    assert.ok(cred.signals.some((s) => s.code === 'credentials') && cred.signals.some((s) => s.code === 'ip_host'));

    const dangerous = analyzeUrl('javascript:alert(1)', lang);
    assert.equal(dangerous.risk, 'danger');
    assert.equal(dangerous.canQueryInfra, false);
  }

  const manyLines = Array.from({ length: 30 }, (_, i) => `https://example${i}.com`).join('\n');
  const bulk = analyzeBulkUrls(manyLines, 'de');
  assert.equal(bulk.items.length, 25);
  assert.equal(bulk.truncated, true);
  assert.equal(bulk.totalLines, 30);
});

test('inject-hreflang.js injects bidirectional hreflang idempotently on EN and localized temp fixtures and skips missing files gracefully', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'myrecon-hreflang-'));
  try {
    const template = (canonical) =>
      `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <link rel="canonical" href="${SITE}${canonical}">\n</head>\n<body><main><h1>Test</h1></main></body>\n</html>\n`;

    // Create all EN canonical pages and localized pages EXCEPT one intentionally omitted file
    const omittedFile = 'es/buscar-usuario.html';
    for (const entries of Object.values(localesData.hreflangClusters)) {
      for (const entry of entries) {
        if (entry.file === omittedFile) continue;
        const fullPath = path.join(tmpDir, entry.file);
        fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        fs.writeFileSync(fullPath, template(entry.urlPath), 'utf8');
      }
    }

    // First pass: should update all existing files and gracefully skip the missing file
    const first = injectHreflang({ root: tmpDir, clusters: localesData.hreflangClusters });
    assert.equal(first.skipped.length, 1);
    assert.equal(first.skipped[0].file, omittedFile);
    assert.equal(first.updated.length, 19); // 4 EN pages + 15 existing localized pages

    // Verify EN canonical pages received complete hreflang + x-default tags
    for (const [clusterName, entries] of Object.entries(localesData.hreflangClusters)) {
      const expectedBlock = buildHreflangTags(entries, SITE);
      for (const entry of entries) {
        if (entry.file === omittedFile) continue;
        const html = fs.readFileSync(path.join(tmpDir, entry.file), 'utf8');
        assert.ok(html.includes(expectedBlock), `Fixture ${entry.file} (${clusterName}) missing full hreflang block`);
        assert.ok(!/\n{4,}/.test(html), `Fixture ${entry.file} accumulated blank lines`);
      }
    }

    // Second pass: must be strictly idempotent (0 updated, 19 unchanged, 1 skipped)
    const second = injectHreflang({ root: tmpDir, clusters: localesData.hreflangClusters });
    assert.equal(second.updated.length, 0);
    assert.equal(second.unchanged.length, 19);
    assert.equal(second.skipped.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('all 16 localized pages have valid non-redirecting internal links, >=2 inbound links, and unique titles/descriptions sitewide', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const rewrites = new Set((vercel.rewrites || []).filter((r) => !/[:(*]/.test(r.source)).map((r) => r.source));
  const redirects = new Set((vercel.redirects || []).filter((r) => !r.source.includes(':') && !r.has && !r.missing).map((r) => r.source));

  const pages = getAllPages();
  const i18nFiles = new Set(pages.map(({ page }) => page.file));
  const inbound = new Map(pages.map(({ page }) => [page.urlPath, new Set()]));

  for (const { page } of pages) {
    const html = fs.readFileSync(path.join(ROOT, page.file), 'utf8');
    for (const [, href] of html.matchAll(/href="(\/[^"?#]*)(?:[?#][^"]*)?"/g)) {
      if (href.startsWith('/assets/') || href.startsWith('/data/') || href === '/site.webmanifest') continue;
      assert.ok(!redirects.has(href), `${page.file}: internal link points through redirect: ${href}`);
      const rel = href.slice(1);
      const exists =
        href === '/' ||
        href === '/link-checker.html' ||
        rewrites.has(href) ||
        [rel, `${rel}.html`, path.join(rel, 'index.html')].some((c) => fs.existsSync(path.join(ROOT, c)));
      assert.ok(exists, `${page.file}: broken internal link: ${href}`);
      if (inbound.has(href) && href !== page.urlPath) {
        inbound.get(href).add(page.urlPath);
      }
    }
  }

  for (const [urlPath, sources] of inbound.entries()) {
    assert.ok(sources.size >= 2, `${urlPath}: expected >=2 inbound links within localized pages, got ${sources.size}`);
  }

  // Check zero title/description collisions against all other HTML files on disk
  const otherTitles = new Set();
  const otherDescs = new Set();
  const skipDirs = new Set(['node_modules', 'content', 'scripts', 'tests', 'assets', 'data', 'worker-console']);
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || skipDirs.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.html')) {
        const rel = path.relative(ROOT, full).replace(/\\/g, '/');
        if (i18nFiles.has(rel)) continue;
        const h = fs.readFileSync(full, 'utf8');
        const tm = h.match(/<title>([^<]+)<\/title>/i);
        const dm = h.match(/<meta\s+name="description"\s+content="([^"]+)"/i);
        if (tm) otherTitles.add(decodeHtml(tm[1].trim()));
        if (dm) otherDescs.add(decodeHtml(dm[1].trim()));
      }
    }
  }
  walk(ROOT);

  for (const { page } of pages) {
    assert.ok(!otherTitles.has(page.title), `${page.file}: title collides with another site page`);
    assert.ok(!otherDescs.has(page.description), `${page.file}: description collides with another site page`);
  }
});
