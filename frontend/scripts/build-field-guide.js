/* Build the OSINT Field Guide hub and all 64 field-guide entries from
 * frontend/content/field-guide/entries.json.
 *
 * Keeps every page consistent with MyRecon's editorial shell, JSON-LD
 * (Article / CollectionPage + BreadcrumbList), Open Graph / Twitter cards,
 * and downstream enhancers (article-story-design.js, enhance-site-footer.js,
 * anchor-headings.js, build-sitemap.js).
 *
 * Run from frontend/: node scripts/build-field-guide.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'content', 'field-guide', 'entries.json');
const ENRICHMENTS_SOURCE = path.join(ROOT, 'content', 'field-guide', 'enrichments.json');
const OUT_DIR = path.join(ROOT, 'field-guide');
const SITE = 'https://www.myrecon.xyz';

const esc = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const safeJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

const decodeEntities = (str) => String(str)
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'");

const stripTags = (html) => decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

const wordCount = (html) => {
  const txt = stripTags(html);
  return txt ? txt.split(/\s+/).filter(Boolean).length : 0;
};

function writeIfChangedSafe(filePath, content) {
  const normalized = content.replace(/\r\n/g, '\n');
  if (fs.existsSync(filePath)) {
    try {
      if (fs.readFileSync(filePath, 'utf8') === normalized) return false;
    } catch (_) {}
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      fs.writeFileSync(filePath, normalized, 'utf8');
      return true;
    } catch (err) {
      if (!['UNKNOWN', 'EBUSY', 'EPERM'].includes(err.code) || attempt === 7) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120 * (attempt + 1));
    }
  }
  return false;
}

function formatDisplayDate(iso) {
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) throw new Error(`Invalid ISO date: ${iso}`);
  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function validateData(data) {
  if (!data || !data.hub || !Array.isArray(data.categories) || !Array.isArray(data.entries)) {
    throw new Error('entries.json must define hub, categories, and entries');
  }
  const catIds = new Set(data.categories.map((c) => c.id));
  const slugs = new Set(data.entries.map((e) => e.slug));
  if (slugs.size !== data.entries.length) throw new Error('Duplicate slug in entries.json');

  const allPages = [data.hub, ...data.entries];
  const titles = new Set();
  const descs = new Set();

  for (const page of allPages) {
    const t = decodeEntities(page.title || '').trim();
    const d = decodeEntities(page.description || '').trim();
    if (t.length < 40 || t.length > 60) {
      throw new Error(`${page.slug || 'hub'}: decoded title length ${t.length} outside [40, 60]: "${t}"`);
    }
    if (d.length < 110 || d.length > 160) {
      throw new Error(`${page.slug || 'hub'}: decoded description length ${d.length} outside [110, 160]: "${d}"`);
    }
    if (titles.has(t)) throw new Error(`Duplicate title: "${t}"`);
    if (descs.has(d)) throw new Error(`Duplicate description: "${d}"`);
    titles.add(t);
    descs.add(d);
    if (/[\u2013\u2014]/.test(JSON.stringify(page))) {
      throw new Error(`${page.slug || 'hub'}: contains en/em dash; use standard punctuation`);
    }
  }

  for (const entry of data.entries) {
    if (!catIds.has(entry.category)) {
      throw new Error(`${entry.slug}: unknown category "${entry.category}"`);
    }
    if (!Array.isArray(entry.sections) || entry.sections.length < 2) {
      throw new Error(`${entry.slug}: expected at least 2 sections`);
    }
    if (!Array.isArray(entry.related) || entry.related.length < 2) {
      throw new Error(`${entry.slug}: expected at least 2 related field-guide slugs`);
    }
    for (const rel of entry.related) {
      if (rel === entry.slug || !slugs.has(rel)) {
        throw new Error(`${entry.slug}: invalid related slug "${rel}"`);
      }
    }
  }
}

function renderHead({ title, description, url, ogType, schemas, extraHead = '' }) {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
  <meta name="theme-color" content="#f7f7f4">
  <link rel="canonical" href="${esc(url)}">
  <meta property="og:type" content="${esc(ogType)}">
  <meta property="og:site_name" content="MyRecon">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:image" content="${SITE}/assets/img/og-image-2026-12.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="MyRecon: public-source research and online privacy">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${SITE}/assets/img/og-image-2026-12.png">
  <link rel="icon" type="image/svg+xml" href="/assets/img/favicon.svg">
  <link rel="apple-touch-icon" href="/assets/img/favicon.svg">
  <link rel="manifest" href="/site.webmanifest">
  <style>*{box-sizing:border-box;margin:0;padding:0}</style>
  <link rel="stylesheet" href="/assets/css/styles.css?v=16">
  <link rel="stylesheet" href="/assets/css/fx.css?v=10">
  <link rel="stylesheet" href="/assets/css/blog.css">
  <style>
    .fg-breadcrumb{font-size:.88rem;margin:18px 0 18px;color:var(--text-dim)}
    .fg-breadcrumb a{color:var(--text-dim);text-decoration:none}
    .fg-breadcrumb a:hover{text-decoration:underline}
    .fg-breadcrumb span[aria-current="page"]{color:var(--text);font-weight:500}
    .fg-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px;margin:14px 0 28px}
    .fg-card{display:block;padding:14px 16px;border:1px solid var(--border);border-radius:10px;background:var(--surface);text-decoration:none;color:inherit}
    .fg-card:hover{border-color:var(--accent)}
    .fg-card strong{display:block;color:var(--text);margin-bottom:6px;line-height:1.35}
    .fg-card span{display:block;color:var(--text-dim);font-size:.9rem;line-height:1.5}
    .fg-topics{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0 28px}
    .fg-topics a{border:1px solid var(--border);border-radius:999px;padding:7px 13px;font-size:.88rem;text-decoration:none;color:var(--text)}
    .fg-topics a:hover{border-color:var(--accent)}
    .fg-tools{margin:24px 0;padding:16px 18px;border:1px solid var(--border);border-radius:10px;background:var(--surface)}
    .fg-tools p{margin:0 0 8px}
    .fg-tools p:last-child{margin-bottom:0}
    .fg-summary{margin:22px 0;padding:16px 18px;border-left:3px solid var(--accent);border-radius:8px;background:var(--surface)}
    .fg-summary h2{margin-top:0;font-size:1.1rem}
    .fg-table-wrap{overflow-x:auto;margin:14px 0 22px}
    .fg-table{width:100%;border-collapse:collapse;font-size:.92rem;line-height:1.5}
    .fg-table th,.fg-table td{padding:10px 12px;border:1px solid var(--border);text-align:left;vertical-align:top}
    .fg-table th{background:var(--surface);font-weight:600}
    .fg-faq details{border:1px solid var(--border);border-radius:8px;padding:12px 14px;margin-bottom:10px;background:var(--surface)}
    .fg-faq summary{cursor:pointer;font-weight:600;line-height:1.4}
    .fg-faq details p{margin:10px 0 0}
  </style>
${extraHead}${schemas.map((s) => `  <script type="application/ld+json">${safeJson(s)}</script>`).join('\n')}
</head>`;
}

function renderNav() {
  return `<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="nav">
    <div class="container nav-inner">
      <a class="brand" href="/" aria-label="MyRecon OSINT: home"><img class="logo" src="/assets/img/logo.svg" alt="" width="32" height="32"> MyRecon <small>OSINT</small></a>
      <nav class="nav-links" id="navLinks" aria-label="Primary"><a href="/#tool">Tool</a><a href="/services.html">Services</a><a href="/breaches/">Breaches</a><a href="/guides/">Guides</a><a href="/field-guide/" aria-current="page">Field guide</a><a href="/blog/">Blog</a><a href="/vs/">Compare</a><a href="/pricing">Pricing</a></nav>
      <button class="icon-btn" id="themeToggle" type="button" aria-label="Toggle theme"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" stroke-linejoin="round"/></svg></button>
      <button class="icon-btn nav-toggle" id="navToggle" type="button" aria-label="Toggle menu"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke-linecap="round"/></svg></button>
    </div>
  </header>`;
}

function renderFoot() {
  return `
  <footer class="footer"><div class="container"><div class="footer-bottom">
    <span>&copy; 2026 MyRecon · myrecon.xyz</span>
    <span><a href="/field-guide/">Field guide</a> · <a href="/guides/">Guides</a> · <a href="/blog/">Blog</a> · <a href="/vs/">Compare</a> · <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a></span>
  </div></div></footer>
  <script src="/assets/js/editorial-shell.js" defer></script>
  <script src="/assets/js/consent.js?v=10"></script>
  <script src="/assets/js/fx.js" defer></script>
</body>
</html>
`;
}

function renderEntry(entry, bySlug, categoriesById, enrichment) {
  const url = `${SITE}/field-guide/${entry.slug}.html`;
  const category = categoriesById.get(entry.category);
  const displayDate = formatDisplayDate(entry.dateModified);

  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: entry.h1,
    name: entry.h1,
    description: entry.description,
    datePublished: entry.datePublished,
    dateModified: entry.dateModified,
    articleSection: category.label,
    inLanguage: 'en',
    author: {
      '@type': 'Person',
      '@id': `${SITE}/founder.html#person`,
      name: 'Aryan Walia',
      jobTitle: 'Penetration Tester and Founder',
      url: `${SITE}/founder.html`,
    },
    editor: {
      '@type': 'Person',
      '@id': `${SITE}/founder.html#person`,
      name: 'Aryan Walia',
      url: `${SITE}/founder.html`,
    },
    publisher: {
      '@type': 'Organization',
      '@id': `${SITE}/#organization`,
      name: 'MyRecon',
      url: `${SITE}/`,
      logo: {
        '@type': 'ImageObject',
        url: `${SITE}/assets/img/brand-logo-192.png`,
        width: 192,
        height: 192,
      },
    },
    isPartOf: { '@id': `${SITE}/#website` },
    mainEntityOfPage: url,
    image: `${SITE}/assets/img/og-image-2026-12.png`,
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'MyRecon', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: 'Field guide', item: `${SITE}/field-guide/` },
      { '@type': 'ListItem', position: 3, name: entry.h1, item: url },
    ],
  };

  const schemas = [articleSchema, breadcrumbSchema];
  if (enrichment && Array.isArray(enrichment.faqs) && enrichment.faqs.length) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: enrichment.faqs.map(({ q, a }) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    });
  }

  const extraHead = `  <meta property="article:published_time" content="${esc(entry.datePublished)}T00:00:00Z">
  <meta property="article:modified_time" content="${esc(entry.dateModified)}T00:00:00Z">
  <meta property="article:section" content="${esc(category.label)}">
`;

  const quickTakeawayHtml = enrichment && enrichment.quickTakeaway
    ? `\n      <section class="fg-summary" aria-label="Quick answer">\n        <h2 id="quick-answer">Quick answer</h2>\n        <p>${esc(enrichment.quickTakeaway)}</p>\n      </section>`
    : '';

  const sectionsHtml = entry.sections.map((sec) => {
    const idAttr = sec.id ? ` id="${esc(sec.id)}"` : '';
    const paragraphs = (sec.paragraphs || []).map((p) => `      <p>${p}</p>`).join('\n');
    const list = Array.isArray(sec.list) && sec.list.length
      ? `\n      <ul>\n${sec.list.map((li) => `        <li>${li}</li>`).join('\n')}\n      </ul>`
      : '';
    return `      <section>\n        <h2${idAttr}>${esc(sec.heading)}</h2>\n${paragraphs}${list}\n      </section>`;
  }).join('\n');

  const matrixHtml = enrichment && Array.isArray(enrichment.matrix) && enrichment.matrix.length
    ? `\n      <section>\n        <h2 id="evidence-matrix">Signal and limitation matrix</h2>\n        <div class="fg-table-wrap"><table class="fg-table"><thead><tr><th>Signal observed</th><th>What it supports</th><th>What it does not prove</th><th>Next verification step</th></tr></thead><tbody>${enrichment.matrix.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>\n      </section>`
    : '';

  const faqHtml = enrichment && Array.isArray(enrichment.faqs) && enrichment.faqs.length
    ? `\n      <section class="fg-faq">\n        <h2 id="frequently-asked-questions">Frequently asked questions</h2>\n${enrichment.faqs.map(({ q, a }) => `        <details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}\n      </section>`
    : '';

  const toolLinksHtml = Array.isArray(entry.tools) && entry.tools.length
    ? `\n      <div class="fg-tools">\n        <p><strong>Apply this check in MyRecon</strong></p>\n        <p>${entry.tools.map((t) => `<a href="${esc(t.href)}">${esc(t.label)}</a>`).join(' · ')}</p>\n      </div>`
    : '';

  const relatedHtml = entry.related.map((slug) => {
    const peer = bySlug.get(slug);
    return `<li><a href="/field-guide/${esc(peer.slug)}.html">${esc(peer.h1)}</a></li>`;
  }).join('');

  const mainHtml = `  <main id="main" class="container prose">
    <nav class="fg-breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> <span aria-hidden="true">/</span> <a href="/field-guide/">Field guide</a> <span aria-hidden="true">/</span> <span aria-current="page">${esc(entry.h1)}</span></nav>
    <article class="article">
      <span class="kicker">${esc(category.label)}</span>
      <h1>${esc(entry.h1)}</h1>
      <p class="meta">Updated <time datetime="${esc(entry.dateModified)}">${displayDate}</time> · <a href="/about.html">MyRecon editorial</a> · <a href="/about.html#editorial-method">Editorial method</a></p>
      <p class="lead">${entry.lead}</p>${quickTakeawayHtml}
${sectionsHtml}${matrixHtml}${faqHtml}${toolLinksHtml}
      <aside class="blog-related" aria-label="Related field guide entries">
        <h2 id="related-reading">Related field guide entries</h2>
        <ul>${relatedHtml}</ul>
        <p><a href="/field-guide/">Browse all 64 OSINT field guide entries</a> · <a href="/guides/">Step-by-step OSINT guides</a> · <a href="/osint-glossary.html">OSINT glossary</a></p>
      </aside>
    </article>
  </main>`;

  const words = wordCount(mainHtml);
  if (words < 320) {
    throw new Error(`${entry.slug}: rendered <main> word count ${words} is below 320`);
  }

  return `${renderHead({ title: entry.title, description: entry.description, url, ogType: 'article', schemas, extraHead })}\n${renderNav()}\n${mainHtml}\n${renderFoot()}`;
}

function renderHub(data, entriesByCategory) {
  const { hub, categories, entries } = data;
  const url = `${SITE}/field-guide/`;
  const displayDate = formatDisplayDate(hub.dateModified);

  const collectionSchema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: hub.h1,
    description: hub.description,
    url,
    dateModified: hub.dateModified,
    inLanguage: 'en',
    isPartOf: { '@id': `${SITE}/#website` },
    publisher: {
      '@type': 'Organization',
      '@id': `${SITE}/#organization`,
      name: 'MyRecon',
      url: `${SITE}/`,
      logo: {
        '@type': 'ImageObject',
        url: `${SITE}/assets/img/brand-logo-192.png`,
        width: 192,
        height: 192,
      },
    },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: entries.length,
      itemListElement: entries.map((entry, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: entry.h1,
        url: `${SITE}/field-guide/${entry.slug}.html`,
      })),
    },
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'MyRecon', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: 'Field guide', item: url },
    ],
  };

  const topicNav = `<nav class="fg-topics" aria-label="Field guide topics">${categories.map((c) => `<a href="#${esc(c.id)}">${esc(c.label)}</a>`).join('')}</nav>`;

  const sections = categories.map((cat) => {
    const items = entriesByCategory.get(cat.id) || [];
    const cards = items.map((entry) => `          <a class="fg-card" href="/field-guide/${esc(entry.slug)}.html"><strong>${esc(entry.h1)}</strong><span>${esc(entry.description)}</span></a>`).join('\n');
    return `      <section>\n        <h2 id="${esc(cat.id)}">${esc(cat.label)}</h2>\n        <p>${cat.intro}</p>\n        <div class="fg-grid">\n${cards}\n        </div>\n      </section>`;
  }).join('\n');

  const mainHtml = `  <main id="main" class="container prose">
    <nav class="fg-breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> <span aria-hidden="true">/</span> <span aria-current="page">Field guide</span></nav>
    <article class="article">
      <span class="kicker">Field reference</span>
      <h1>${esc(hub.h1)}</h1>
      <p class="meta">Updated <time datetime="${esc(hub.dateModified)}">${displayDate}</time> · ${entries.length} reference entries · <a href="/about.html#editorial-method">Editorial method</a></p>
      <p class="lead">${hub.lead}</p>
      ${topicNav}
${sections}
      <div class="fg-tools">
        <p><strong>Run checks in the browser</strong></p>
        <p><a href="/username-checker.html">Username checker</a> · <a href="/dns-lookup.html">DNS lookup</a> · <a href="/whois-lookup.html">WHOIS &amp; RDAP lookup</a> · <a href="/exif-viewer.html">EXIF viewer</a> · <a href="/email-header-analyzer.html">Email header analyzer</a> · <a href="/digital-footprint-checker.html">Digital footprint checker</a></p>
      </div>
    </article>
  </main>`;

  const words = wordCount(mainHtml);
  if (words < 320) {
    throw new Error(`field-guide/index.html: rendered <main> word count ${words} is below 320`);
  }

  return `${renderHead({ title: hub.title, description: hub.description, url, ogType: 'website', schemas: [collectionSchema, breadcrumbSchema] })}\n${renderNav()}\n${mainHtml}\n${renderFoot()}`;
}

function buildFieldGuide() {
  const data = JSON.parse(fs.readFileSync(SOURCE, 'utf8'));
  validateData(data);
  const enrichments = fs.existsSync(ENRICHMENTS_SOURCE)
    ? JSON.parse(fs.readFileSync(ENRICHMENTS_SOURCE, 'utf8'))
    : {};

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const bySlug = new Map(data.entries.map((e) => [e.slug, e]));
  const categoriesById = new Map(data.categories.map((c) => [c.id, c]));
  const entriesByCategory = new Map(data.categories.map((c) => [c.id, []]));
  for (const entry of data.entries) {
    entriesByCategory.get(entry.category).push(entry);
  }

  const expected = new Set(['index.html', ...data.entries.map((e) => `${e.slug}.html`)]);
  for (const file of fs.readdirSync(OUT_DIR)) {
    if (file.endsWith('.html') && !expected.has(file)) {
      fs.unlinkSync(path.join(OUT_DIR, file));
    }
  }

  let written = 0;
  if (writeIfChangedSafe(path.join(OUT_DIR, 'index.html'), renderHub(data, entriesByCategory))) written++;
  for (const entry of data.entries) {
    const html = renderEntry(entry, bySlug, categoriesById, enrichments[entry.slug]);
    if (writeIfChangedSafe(path.join(OUT_DIR, `${entry.slug}.html`), html)) written++;
  }

  console.log(`[field-guide] ${data.entries.length} entries + index (${written} file(s) updated)`);
}

if (require.main === module) buildFieldGuide();
module.exports = { buildFieldGuide };
