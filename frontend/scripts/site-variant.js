/*
 * Build-time site variant. Does nothing unless SITE_VARIANT is set, so the
 * original MyRecon project (myrecon.xyz) builds exactly what it always has.
 *
 * SITE_VARIANT=myosint turns the built tree into the MyOSINT site at
 * www.myosintapp.com:
 *   1. shared editorial sections publish the MyOSINT collection and section
 *      hubs. Blog articles written for MyOSINT publish through their siteVariant
 *      metadata. Product, tool, pricing and legal pages are always kept;
 *   2. links to removed pages are dropped (list items and cards removed,
 *      inline links unwrapped to plain text);
 *   3. sitemaps, feeds and llms-style text files lose entries for removed pages;
 *   4. the domain and the visible brand name are swapped.
 * Internal identifiers stay as they are: window.MyRecon*, MYRECON_*, myrecon.*
 * storage keys, myrecon.onrender.com, the Firebase project, the Play package id
 * (com.Myrecon.osint) and the GitHub repo (4ryanwalia/Myrecon).
 *
 * Runs after build-site.js and before optimize-assets.js.
 */
const fs = require('node:fs');
const path = require('node:path');
const { addEditorialLinks, editorialDates } = require('./site-variants/myosint/editorial-links');
const { workspacePage, copyAssets } = require('./site-variants/myosint/workspace.cjs');
const { breachEntry } = require('./site-variants/myosint/breach-entry.cjs');
const { reportsPage } = require('./site-variants/myosint/reports.cjs');
const { measurePage } = require('./site-variants/myosint/measurement.cjs');
const { playLinks } = require('./site-variants/myosint/play-links.cjs');
const photoCheck = require('./site-variants/myosint/photo-check.cjs');
const { shadyLook, cookieRow } = require('./site-variants/myosint/shady.cjs');

// Keep published research evidence byte-for-byte reproducible across brands.
const historicalData = new Set(['/data/benchmarks.json', '/data/username-benchmark.json',
  '/data/benchmark-evidence/recorded-inputs.json']);
// The day a page came back after its address had been missing on this site. Crawlers that
// saw the gap only return for a newer date. Put a page here only when it really was missing.
const returnedDates = {
  '/breaches/case-files/': '2026-12-25',
  '/guides/can-you-see-who-viewed-your-instagram.html': '2026-12-12',
  '/guides/questions-answered.html': '2026-12-12',
  '/guides/remove-personal-info-from-search.html': '2026-12-12',
  '/guides/see-devices-signed-in-to-your-account.html': '2026-12-12',
  '/templates/digital-footprint-audit-template.html': '2026-12-12',
};
const revisions = { ...returnedDates, '/': '2026-12-22', '/pricing': '2026-12-15', '/deep-search.html': '2026-12-22', ...editorialDates };

const ROOT = path.resolve(__dirname, '..');
const VARIANT = (process.env.SITE_VARIANT || '').trim().toLowerCase();

const VARIANTS = {
  myosint: { host: 'www.myosintapp.com', apex: 'myosintapp.com', brand: 'MyOSINT', brandUpper: 'MYOSINT' },
};

// Sections with a curated MyOSINT collection. Everything else is kept.
const PRUNED_SECTIONS = ['blog', 'breaches', 'guides', 'videos', 'vs', 'find', 'templates', 'privacy', 'research'];
// Root pages that only make sense under the old name.
const DROPPED_ROOT_PAGES = ['is-myrecon-legit.html'];
const SKIP_DIRS = new Set(['.git', '.vercel', 'node_modules', 'scripts', 'tests', 'content']);
const TEXT_EXT = new Set(['.html', '.xml', '.txt', '.json', '.js', '.mjs', '.css', '.md', '.webmanifest', '.svg']);
const MOBILE_PAGES = new Set(['/assets/footprint/index.html', '/badge.html', '/exif-viewer.html']);
const RESEARCH_DATASETS = [
  { article: 'username-search-benchmark-research', id: 'dataset', section: 'http-status', links: ['november-controls', 'http-200-username-evidence'] },
  { article: 'username-search-benchmark-research', id: 'repeated-tool-checks', section: 'repeatability', links: ['repeated-tool-checks'] },
  { article: 'username-search-controlled-study-2026', id: 'dataset', section: 'controlled-study', links: [''] },
];
const REWRITES = [
  [/^\/pricing$/, '/pricing.html'], [/^\/features$/, '/features.html'], [/^\/badge$/, '/badge.html'],
  [/^\/compare$/, '/compare.html'], [/^\/username-checker$/, '/username-checker.html'],
  [/^\/enterprise-osint-api$/, '/enterprise-osint-api.html'], [/^\/privacy-audit$/, '/privacy-audit.html'],
  [/^\/footprint$/, '/assets/footprint/index.html'],
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.well-known') continue;
    if (SKIP_DIRS.has(entry.name) && dir === ROOT) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const rel = file => '/' + path.relative(ROOT, file).split(path.sep).join('/');

/** Map a site path (no host) to the file that serves it, or null. */
function fileForPath(urlPath, exists) {
  let p = decodeURI(urlPath.split('#')[0].split('?')[0]);
  if (!p.startsWith('/')) return null;
  for (const [re, target] of REWRITES) if (re.test(p)) return target;
  if (p.endsWith('/')) return p + 'index.html';
  if (p.endsWith('.html')) return p;
  if (path.posix.extname(p)) return p;
  if (exists(p + '.html')) return p + '.html';
  if (exists(p + '/index.html')) return p + '/index.html';
  return p + '.html';
}

function main() {
  if (!VARIANT) return;
  const v = VARIANTS[VARIANT];
  if (!v) throw new Error(`Unknown SITE_VARIANT "${VARIANT}"`);

  // Before the walk, so the new page gets the same branding, menu and consent treatment as the rest.
  if (VARIANT === 'myosint' && photoCheck.enabled()) {
    fs.writeFileSync(path.join(ROOT, photoCheck.PAGE.slice(1)),
      photoCheck.photoCheckPage(fs.readFileSync(path.join(ROOT, 'exif-viewer.html'), 'utf8').replace(/\r\n/g, '\n')), 'utf8');
    for (const name of ['sitemap.xml', 'sitemap-core.xml']) {
      const file = path.join(ROOT, name);
      fs.writeFileSync(file, photoCheck.sitemap(fs.readFileSync(file, 'utf8')), 'utf8');
    }
  }
  const files = walk(ROOT);
  const all = new Set(files.map(rel));
  const exists = p => all.has(p);

  // 1. Decide which HTML pages stay independently of search indexing reports.
  const variantAssets = path.join(__dirname, 'site-variants', VARIANT);
  const collection = JSON.parse(fs.readFileSync(path.join(variantAssets, 'published-pages.json'), 'utf8'));
  const keep = new Set(collection.map(route => fileForPath(route, exists)));
  const { readArticles } = require('./build-blog');
  for (const article of readArticles()) {
    if (article.siteVariant === VARIANT) keep.add(`/blog/${article.slug}.html`);
  }
  const removed = new Set();
  for (const f of all) {
    if (!f.endsWith('.html')) continue;
    const parts = f.split('/');
    const section = parts.length > 2 ? parts[1] : '';
    if (parts.length === 2 && DROPPED_ROOT_PAGES.includes(parts[1])) { removed.add(f); continue; }
    if (!PRUNED_SECTIONS.includes(section)) continue;
    if (f.endsWith('/index.html') && parts.length === 3) continue; // section hub
    if (!keep.has(f)) removed.add(f);
  }
  const researchLinks = relocateResearchDatasets(removed);
  for (const f of removed) {
    fs.rmSync(path.join(ROOT, f.slice(1)), { force: true });
    all.delete(f);
    // A public markdown twin of a removed page goes too.
    const md = f.replace(/\.html$/, '.md');
    if (all.has(md)) { fs.rmSync(path.join(ROOT, md.slice(1)), { force: true }); all.delete(md); }
  }

  const OLD_HOST = /^https?:\/\/(?:www\.)?myrecon\.xyz(?=\/|$)/i;
  const isRemovedUrl = href => {
    if (!href) return false;
    let p = href.trim();
    if (OLD_HOST.test(p)) p = p.replace(OLD_HOST, '') || '/';
    else if (/^[a-z][a-z0-9+.-]*:/i.test(p) || p.startsWith('//')) return false;
    if (!p.startsWith('/')) return false; // relative links are rare in generated pages; leave them
    // Articles link to Photo Search. With the tool switched off they keep the words and lose the link.
    if (VARIANT === 'myosint' && !photoCheck.enabled() && p.split(/[?#]/)[0] === photoCheck.PAGE) return true;
    const f = fileForPath(p.replace(/\.md(?=[?#]|$)/, '.html'), exists);
    return Boolean(f && removed.has(f));
  };

  // 2-4. Rewrite every remaining text file.
  const stats = { links: 0, files: 0 };
  for (const f of [...all]) {
    const ext = path.extname(f).toLowerCase();
    if (!TEXT_EXT.has(ext)) continue;
    if (historicalData.has(f) || f.startsWith('/assets/downloads/username-controls-2026-11-01/')) continue;
    if (f.startsWith('/assets/vendor/') || f.startsWith('/assets/optimized/')) continue;
    const full = path.join(ROOT, f.slice(1));
    let text = fs.readFileSync(full, 'utf8');
    const before = text;

    if (ext === '.html') {
      if (VARIANT === 'myosint') {
        text = addEditorialLinks(text, f);
        if (f === '/guides/reverse-image-search.html') text = photoCheck.guideNote(text);
        if (f === '/research/index.html') text = photoCheck.researchPage(text);
        if (f === '/cookies.html') text = cookieRow(text);
      }
      // Secret inputs deliberately reject tool hashes. Point to the actual tab.
      text = text.replaceAll('href="/#tool=password"', 'href="/#tab-password"');
      text = pruneHtmlLinks(text, isRemovedUrl, stats);
      text = pruneStructuredData(text, f, isRemovedUrl, stats);
      if (f === '/blog/index.html') text = pruneBlogIndex(text);
      // Reserve the above-the-fold form while the custom element upgrades.
      if (text.includes('<username-search-input ')) {
        text = text.replace('</head>', '<style>username-search-input:not(:defined){display:block;min-height:11rem}' +
          '@media(max-width:540px){username-search-input:not(:defined){min-height:15rem}' +
          'username-search-input[tool="email"]:not(:defined){min-height:17rem}}</style>\n</head>');
      }
      if (MOBILE_PAGES.has(f)) {
        text = text.replace('</head>', '<link rel="stylesheet" href="/assets/css/myosint-mobile.css">\n</head>');
      }
    }
    if (ext === '.xml') text = pruneXml(text, isRemovedUrl);
    if (f.startsWith('/sitemap') && ext === '.xml') {
      text = text.replace(/(<url>\s*<loc>([^<]+)<\/loc>)(?:<lastmod>([^<]+)<\/lastmod>)?/g,
        (entry, location, url, previous) => {
          const revised = revisions[new URL(url).pathname];
          return revised && (!previous || revised > previous) ? location + '<lastmod>' + revised + '</lastmod>' : entry;
        });
    }
    if (ext === '.js' || ext === '.mjs') {
      // Links inside script templates: keep the words, drop the dead link.
      text = text.replace(/<a\b[^>]*?\bhref=(["'])([^"'$`]*)\1[^>]*>((?:(?!<\/a>)[^`])*)<\/a>/g,
        (m, q, href, inner) => (isRemovedUrl(href) ? (stats.links++, inner) : m));
    }
    if (ext === '.json' && f.startsWith('/assets/data/')) {
      // Breach and case-file records keep their data; a write-up link to a
      // removed page becomes null, which the app already treats as "no write-up".
      const data = JSON.parse(text);
      const clean = node => {
        if (Array.isArray(node)) return node.forEach(clean);
        if (!node || typeof node !== 'object') return;
        for (const [k, val] of Object.entries(node)) {
          if (typeof val === 'string' && /^(https?:\/\/(www\.)?myrecon\.xyz)?\/[a-z]/i.test(val) && isRemovedUrl(val)) { node[k] = null; stats.links++; }
          else clean(val);
        }
      };
      clean(data);
      const indent = /^\{\n(\s+)/.exec(text);
      text = JSON.stringify(data, null, indent ? indent[1] : undefined) + (text.endsWith('\n') ? '\n' : '');
    }
    if (ext === '.txt' || ext === '.md') {
      if (f === '/llm.txt' || f === '/llms.txt') {
        text = fixResearchDiscoveryLinks(text, researchLinks);
        if (VARIANT === 'myosint') text = photoCheck.assistantText(text);
      }
      if (f === '/research/index.md') text = linkToResearchSections(text, researchLinks);
      text = text.split('\n').filter(line => {
        const urls = line.match(/https?:\/\/(?:www\.)?myrecon\.xyz[^\s)<>"']*/gi) || [];
        return !urls.some(isRemovedUrl);
      }).join('\n');
    }

    // Breach pages credit each source-notes update with a commit link to the
    // MyRecon repository. The new site keeps the date, not the old-brand link.
    if (ext === '.html') {
      text = text.replace(/\s*·\s*<a href="https:\/\/github\.com\/4ryanwalia\/Myrecon\/commit\/[0-9a-f]+"[^>]*>View the update<\/a>/g, '');
    }
    text = swapDomain(text, v);
    text = swapBrand(text, v);
    if (VARIANT === 'myosint') {
      // Keep the Indian subscription and weekly pass copy in sync with checkout.
      if (f === '/assets/js/app.js' || /^\/(pricing|terms|refunds|osint-tool-pricing)\.(html|md)$/.test(f)) {
        text = text.replaceAll('₹149', '₹99').replace(/₹399(?=\/month| per month| monthly)/g, '₹299');
      }
      if (ext === '.html') {
        text = workspacePage(applyMyosintIdentity(applyMyosintIcons(text), f), f);
        if (f === '/index.html') text = reportsPage(text);
        if (f === '/index.html' || f === '/deep-search.html') {
          text = text.replace('</head>', '<link rel="stylesheet" href="/assets/css/myosint-reports.css">\n</head>')
            .replace('</body>', '<script src="/assets/js/myosint-reports.js" defer></script>\n</body>');
        }
        if (f === '/index.html') text = text.replace('</head>', '<link rel="stylesheet" href="/assets/css/myosint-reference.css">\n</head>');
        if (f === '/pricing.html') {
          const { pricingPage } = require('./site-variants/myosint/pricing.cjs');
          text = photoCheck.pricingText(pricingPage(text)).replace('</head>', '<link rel="stylesheet" href="/assets/css/myosint-pricing.css">\n</head>');
        }
        text = measurePage(text, f);
        // Keep the original opt-in treatment even for reports with no lookup coverage.
        if (f.startsWith('/breaches/')) text = breachEntry(text, f);
        text = playLinks(text, f);
        // The delight layer goes last, so its states win over the page styles.
        if (text.includes('<body data-ms-site')) {
          // A browser settles the page transition at its first frame, so the opt-in has to be read before the stylesheets.
          text = text.replace(/<meta charset="[^"]*"\s*\/?>/i, tag => tag +
            '\n<style>@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}}</style>' +
            '\n<script>getComputedStyle(document.documentElement).color;addEventListener("pagereveal",function(e){if(e.viewTransition)e.viewTransition.ready.catch(function(){})})</script>');
          text = text.replace('</head>', '<link rel="stylesheet" href="/assets/css/myosint-delight.css">\n<script src="/assets/js/myosint-delight.js" defer></script>\n</head>');
          text = shadyLook(text);
        }
      }
      if (f === '/site.webmanifest') {
        const manifest = JSON.parse(text);
        manifest.icons = [
          { src: '/assets/img/logo.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { ...myosintIcon, purpose: 'any' },
        ];
        text = JSON.stringify(manifest, null, 2) + '\n';
      }
    }
    text = text.replaceAll('/assets/img/og-image-2026-12.png', '/assets/img/myosint-social-2026-12.png');
    // Visitors sent to our sister site are counted under the site they came from.
    text = text.replaceAll('/free-website-security-check?utm_source=myrecon&', '/free-website-security-check?utm_source=myosint&');
    if (text !== before) { fs.writeFileSync(full, text, 'utf8'); stats.files++; }
  }

  for (const filename of ['myosint-social-2026-12.png', 'og-image-2026-12.png']) {
    fs.copyFileSync(path.join(variantAssets, 'social.png'), path.join(ROOT, 'assets/img', filename));
  }
  fs.writeFileSync(path.join(ROOT, 'assets/css/myosint-home.css'), photoCheck.homeStyles(fs.readFileSync(path.join(variantAssets, 'home.css'), 'utf8')), 'utf8');
  copyAssets(variantAssets, ROOT, ['shared.css', 'workspace.js', 'checkout-return.js', 'orbit.js', 'pricing.css', 'reports.css', 'reference.css', 'reports.js', 'measurement.js', 'delight.css', 'delight.js', 'shady.css', 'shady.js',
    ...(photoCheck.enabled() ? ['photo-check.css', 'photo-check.js'] : [])]);
  fs.copyFileSync(path.join(variantAssets, 'mobile.css'), path.join(ROOT, 'assets/css/myosint-mobile.css'));
  fs.copyFileSync(path.join(variantAssets, 'favicon.ico'), path.join(ROOT, 'favicon.ico'));

  // Drop child sitemaps that ended up empty, and their index entries.
  const indexPath = path.join(ROOT, 'sitemap-index.xml');
  if (fs.existsSync(indexPath)) {
    let idx = fs.readFileSync(indexPath, 'utf8');
    idx = idx.replace(/\s*<sitemap>\s*<loc>([^<]+)<\/loc>[\s\S]*?<\/sitemap>/g, (block, loc) => {
      const file = path.join(ROOT, new URL(loc).pathname.slice(1));
      if (!fs.existsSync(file)) return '';
      const body = fs.readFileSync(file, 'utf8');
      if (/<urlset/.test(body) && !/<url>/.test(body)) { fs.rmSync(file); return ''; }
      const latest = [...body.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map(m => m[1]).sort().at(-1);
      const clean = block.replace(/<lastmod>[^<]+<\/lastmod>/, '');
      return latest ? clean.replace('</loc>', '</loc><lastmod>' + latest + '</lastmod>') : clean;
    });
    fs.writeFileSync(indexPath, idx, 'utf8');
  }

  console.log(`site-variant ${VARIANT}: removed ${removed.size} pages, dropped ${stats.links} links, rewrote ${stats.files} files`);
}

const myosintHomepage = 'https://www.myosintapp.com/';
const myosintIcon = { src: '/assets/img/brand-logo-192.png', sizes: '192x192', type: 'image/png' };
const myosintAliases = ['MyOSINT App', 'My OSINT App'];
const androidStoreName = 'OSINT: Deep Username Search';
const myosintIdentity = {
  '/index.html': {
    title: 'Free OSINT Tools & Username Search | MyOSINT',
    description: 'Search usernames across 100 platforms without signing up or 560+ with a free account. Check email breaches and review your digital footprint with MyOSINT.',
    introduction: 'Search your username or check your email for breaches. Try 100 platforms without signing up, or search 560+ with a free account.',
  },
  '/app.html': {
    title: 'MyOSINT App for Android | Official Download',
    description: 'Get the official MyOSINT Android app from Google Play. Search public usernames and check breach exposure on Android 11 or newer.',
    introduction: `MyOSINT for Android is listed on Google Play as <a href="https://play.google.com/store/apps/details?id=com.Myrecon.osint">${androidStoreName}</a>, published by Aryan Walia. The app checks public usernames and breach exposure. Its official website is <a href="/">MyOSINTApp.com</a>.`,
  },
  '/about.html': {
    title: 'About MyOSINT | Official Website and Publisher',
    description: 'MyOSINTApp.com is the official MyOSINT website, operated by Aryan Walia. Learn how the web toolkit and Android app relate to the original MyRecon project.',
    introduction: 'MyOSINTApp.com is the official website for MyOSINT, a public-source OSINT toolkit operated by Aryan Walia. MyOSINT builds on the original <a href="https://www.myrecon.xyz/">MyRecon website</a> and its open-source project. The <a href="/app.html">Android app</a> is published by the same developer.',
  },
};

function applyMyosintIcons(html) {
  const { src, sizes, type } = myosintIcon;
  let addedFavicon = false;
  return html.replace(/<link\b[^>]*\bhref="(?:\/assets\/img\/favicon\.svg|\/favicon\.ico)(?:\?[^"]*)?"[^>]*>/g, (tag) => {
    if (tag.includes('rel="apple-touch-icon"')) {
      return `<link rel="apple-touch-icon" sizes="${sizes}" href="${src}">`;
    }
    if (!tag.includes('rel="icon"')) return tag;
    if (addedFavicon) return '';
    addedFavicon = true;
    return `<link rel="icon" type="${type}" sizes="${sizes}" href="${src}">`;
  });
}

function applyMyosintIdentity(html, page) {
  const identity = myosintIdentity[page];
  if (!identity) return html;

  if (page === '/index.html') {
    html = html
      .replace(/<h1 class="hero-rotating-title"[\s\S]*?(?=<p class="lead" data-site-identity>)/,
        '<p class="eyebrow">Free OSINT tools</p>\n' +
        '          <h1 data-ink-exclude>Discover your <span>digital footprint.</span></h1>\n          ')
      .replace('home-hero-retro.css', 'myosint-home.css')
      .replace('<link rel="stylesheet" href="/assets/css/fonts.css">',
        '<link rel="preload" href="/assets/fonts/jetbrainsmono-tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxDcwg.woff2" as="font" type="font/woff2" crossorigin>\n$&')
      .replace(/\s*<script data-pointer-effect data-src="[^"]*hero-handwriting[^"]*"><\/script>/, '')
      .replace("if (!matchMedia('(hover: none) and (pointer: coarse)').matches)",
        "if (!matchMedia('(hover: none) and (pointer: coarse), (prefers-reduced-motion: reduce)').matches)")
      .replaceAll('MyOSINT: investigate any digital footprint', 'MyOSINT username search and public footprint tools')
      .replace('aria-label="Search target" placeholder="Enter a target…"',
        'aria-label="Username or profile link" placeholder="Username or profile link" aria-describedby="panelSub"')
      .replace('id="runBtn" type="button">Investigate', 'id="runBtn" type="button" data-quick-label="Search free">Search free')
      .replace('id="panelSub"></div>', 'id="panelSub">Check public profiles. A matching username alone cannot confirm identity.</div>')
      .replace('id="scopeNote"></span>',
        'id="scopeNote">As a guest, get 3 Quick scans a day with up to 5 full result cards each.</span>')
      .replace('Explore a sample investigation', 'See a sample search');
  }
  const htmlTitle = identity.title.replaceAll('&', '&amp;');
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${htmlTitle}</title>`)
    .replace(/(<meta (?:name|property)="(?:description|og:description|twitter:description)" content=")[^"]*"/g,
      `$1${identity.description}"`)
    .replace(/(<meta (?:name|property)="(?:og:title|twitter:title)" content=")[^"]*"/g,
      `$1${htmlTitle}"`)
    .replace(/(<p\b[^>]*\bdata-site-identity[^>]*>)[\s\S]*?<\/p>/,
      `$1${identity.introduction}</p>`)
    .replace(/(<script\b[^>]*\btype="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/g, (full, open, value, close) => {
      const data = JSON.parse(value);
      let changed = false;
      for (const node of data['@graph'] || [data]) {
        const type = node['@type'];
        if (type === 'WebApplication' && page === '/index.html') {
          node.description = identity.description;
          node.featureList[0] = 'Quick username search across 100 platforms as a guest or Standard across 560+ with a free account';
          node.offers.name = 'Free';
          node.offers.url = new URL('/pricing', myosintHomepage).href;
        } else if (type === 'WebSite') {
          node.alternateName = [...myosintAliases, 'myosintapp.com'];
        } else if (type === 'Organization') {
          node.alternateName = [...myosintAliases, 'MyRecon'];
          node.sameAs = ['https://www.myrecon.xyz/about.html'];
        } else if (type === 'MobileApplication') {
          node.name = 'MyOSINT for Android';
          node.alternateName = [androidStoreName, 'MyRecon'];
          node.image = new URL(myosintIcon.src, myosintHomepage).href;
        } else if (type === 'WebPage' || type === 'AboutPage') {
          node.name = identity.title;
          node.description = identity.description;
          if (page === '/index.html') node.dateModified = revisions['/'];
          if (type === 'AboutPage') node.publisher = { '@id': `${myosintHomepage}#organization` };
        } else {
          continue;
        }
        changed = true;
      }
      return changed ? `${open}${JSON.stringify(data).replaceAll('<', '\\u003c')}${close}` : full;
    });
}

function relocateResearchDatasets(removed) {
  const origin = 'https://www.myrecon.xyz';
  const links = new Map();
  const relocated = new Map();
  const script = /(<script\b[^>]*\btype="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/g;
  for (const { article, id, section, links: fragments } of RESEARCH_DATASETS) {
    const oldPath = `/blog/${article}.html`;
    if (!removed.has(oldPath)) continue;
    const oldId = `${origin}${oldPath}#${id}`;
    const articleHtml = fs.readFileSync(path.join(ROOT, oldPath.slice(1)), 'utf8');
    const dataset = [...articleHtml.matchAll(script)]
      .flatMap(([, , body]) => {
        const json = JSON.parse(body);
        return json['@graph'] || json;
      })
      .find(node => node['@type'] === 'Dataset' && node['@id'] === oldId);
    if (!dataset) throw new Error(`Missing Dataset ${oldId}`);
    const url = `${origin}/research/#${section}`;
    delete dataset['@context'];
    relocated.set(oldId, { ...dataset, '@id': url, url });
    for (const fragment of fragments) links.set(`${oldPath}${fragment ? `#${fragment}` : ''}`, section);
  }
  if (!relocated.size) return links;

  const file = path.join(ROOT, 'research/index.html');
  let html = fs.readFileSync(file, 'utf8');
  html = html.replace(script, (match, open, body, close) => {
    const graph = JSON.parse(body);
    const catalog = graph['@graph']?.find(node => node['@type'] === 'DataCatalog');
    if (!catalog) return match;
    catalog.dataset = catalog.dataset.map(entry => relocated.get(entry['@id']) || entry);
    return `${open}${JSON.stringify(graph).replaceAll('<', '\\u003c')}${close}`;
  });
  html = html.replace(/<cite><a href="([^"]+)"/g, (match, href) => (
    links.has(href) ? `<cite><a href="#${links.get(href)}"` : match));
  // The same paragraphs already link to the pinned evidence, so remove the lead-in to the pruned article.
  html = html.replace(/<p><a href="([^"]+)">Read [^<]+<\/a>(?: or |, )(<a\b[^>]*>)open the /g, (match, href, evidenceLink) => (
    links.has(href) ? `<p>${evidenceLink}Open the ` : match));
  fs.writeFileSync(file, html, 'utf8');
  return links;
}

function fixResearchDiscoveryLinks(text, sections) {
  const origin = 'https://www.myrecon.xyz';
  const controlledStudy = '/blog/username-search-controlled-study-2026';
  const section = sections.get(`${controlledStudy}.html`);
  if (section) {
    const oldLink = `[Controlled eight-platform username study (Markdown)](${origin}${controlledStudy}.md)`;
    text = text.replace(oldLink, `[Controlled eight-platform username study](${origin}/research/#${section})`);
  }
  return linkToResearchSections(text, sections, true);
}

function linkToResearchSections(text, sections, fragmentsOnly = false) {
  return text.replace(/\]\(https:\/\/www\.myrecon\.xyz(\/blog\/[^\s)]+)\)/g, (match, href) => {
    const section = sections.get(href);
    return section && (!fragmentsOnly || href.includes('#'))
      ? `](https://www.myrecon.xyz/research/#${section})`
      : match;
  });
}

function pruneHtmlLinks(html, isRemovedUrl, stats) {
  const A = String.raw`<a\b[^>]*?\bhref=(["'])([^"']*)\1[^>]*>((?:(?!<\/a>)[\s\S])*)<\/a>`;
  // A list item that is only the link.
  html = html.replace(new RegExp(String.raw`<li\b[^>]*>\s*` + A + String.raw`\s*<\/li>`, 'g'), (m, q, href) => {
    if (!isRemovedUrl(href)) return m;
    stats.links++;
    return '';
  });
  // A list item that starts with the link (link + short description).
  html = html.replace(new RegExp(String.raw`<li\b[^>]*>\s*` + A + String.raw`((?:(?!<\/?li\b|<a\b)[\s\S])*)<\/li>`, 'g'), (m, q, href) => {
    if (!isRemovedUrl(href)) return m;
    stats.links++;
    return '';
  });
  // A paragraph that is only the link ("Read next: ... →"). Unwrapping it would leave a pointer to nowhere.
  html = html.replace(new RegExp(String.raw`[ \t]*<p\b[^>]*>\s*` + A + String.raw`\s*<\/p>[ \t]*\n?`, 'g'), (m, q, href) => {
    if (!isRemovedUrl(href)) return m;
    stats.links++;
    return '';
  });
  // Card-style links (block content inside, or a title with a description),
  // removed with the anchor; inline links unwrapped.
  html = html.replace(new RegExp(A, 'g'), (m, q, href, inner) => {
    if (!isRemovedUrl(href)) return m;
    stats.links++;
    if (/<(?:h[1-6]|p|div|img|picture|span class="[^"]*card)\b|<\/strong>\s*(?:<br>\s*)?<span\b/i.test(inner) || /class=["'][^"']*card/i.test(m.slice(0, m.indexOf('>')))) return '';
    return inner;
  });
  // <link rel="alternate"/"prev"/"next"> pointing at removed pages.
  html = html.replace(/<link\b[^>]*\bhref=(["'])([^"']*)\1[^>]*>\s*/g, (m, q, href) => (
    /\brel=["'](?:prev|next|alternate)["']/i.test(m) && isRemovedUrl(href) ? '' : m));
  return html;
}

function pruneXml(xml, isRemovedUrl) {
  const drop = (block, re) => {
    const m = block.match(re);
    return m && isRemovedUrl(m[1].trim()) ? '' : block;
  };
  xml = xml.replace(/\s*<url>[\s\S]*?<\/url>/g, b => drop(b, /<loc>([^<]+)<\/loc>/));
  xml = xml.replace(/\s*<item>[\s\S]*?<\/item>/g, b => drop(b, /<link>([^<]+)<\/link>/));
  xml = xml.replace(/\s*<entry>[\s\S]*?<\/entry>/g, b => drop(b, /<link\b[^>]*href="([^"]+)"/));
  return xml;
}

/** Drop removed pages from the page lists search engines read (ItemList, hasPart), at any depth. */
function pruneStructuredData(html, file, isRemovedUrl, stats) {
  // Section hubs and the directory list our own pages. Lists elsewhere name
  // things (tools in a comparison), so an entry stays and only loses its URL.
  const listsPages = file.endsWith('/index.html') || file === '/directory.html';
  return html.replace(/(<script\b[^>]*\btype="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/g, (full, open, json, close) => {
    const data = JSON.parse(json);
    const before = stats.links;
    const gone = entry => isRemovedUrl(typeof entry === 'string' ? entry : entry?.url) && Boolean(++stats.links);
    const clean = node => {
      if (Array.isArray(node)) return node.forEach(clean);
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node.hasPart)) node.hasPart = node.hasPart.filter(entry => !gone(entry));
      if (node['@type'] === 'ItemList' && Array.isArray(node.itemListElement)) {
        const removed = stats.links;
        if (listsPages) {
          node.itemListElement = node.itemListElement.filter(entry => !gone(entry));
          if (stats.links > removed) {
            node.itemListElement.forEach((entry, i) => { entry.position = i + 1; });
            if ('numberOfItems' in node) node.numberOfItems = node.itemListElement.length;
          }
        } else {
          for (const entry of node.itemListElement) if (gone(entry)) delete entry.url;
        }
      }
      Object.values(node).forEach(clean);
    };
    clean(data);
    return stats.links === before ? full : open + JSON.stringify(data).replaceAll('<', '\\u003c') + close;
  });
}

function pruneBlogIndex(html) {
  const emptyTopics = new Set();
  html = html.replace(/<section class="blog-category" aria-labelledby="([^"]+)"><h2[^>]*>[^<]*<\/h2><div class="guide-grid">\s*<\/div><\/section>/g, (match, id) => {
    emptyTopics.add(id);
    return '';
  });
  return html.replace(/<a href="#(topic-[^"]+)">[^<]*<\/a>/g, (match, id) => emptyTopics.has(id) ? '' : match);
}

function swapDomain(text, v) {
  return text
    .replace(/https?:\/\/(?:www\.)?myrecon\.xyz(?![\w-])/gi, `https://${v.host}`)
    .replace(/(?<![\w@.-])www\.myrecon\.xyz(?![\w-])/gi, v.host)
    .replace(/(?<![\w.-])myrecon\.xyz(?![\w-])/gi, v.apex)
    .replace(/(%3D|%2F%2F)myrecon\.xyz(?![\w-])/gi, `$1${v.apex}`);
}

function swapBrand(text, v) {
  // Visible name only: not window.MyRecon*, MyReconAnalytics, MYRECON_* or $MyRecon.
  return text
    .replace(/(?<![\w$.])MyRecon(?![\w$])/g, v.brand)
    .replace(/(?<![\w$.])MYRECON(?![\w$])/g, v.brandUpper)
    .replace(/%20MyRecon(?![\w$])/g, `%20${v.brand}`)
    // The old name was spelled out for "My Recon" searches; the new one needs no gloss.
    .replace(new RegExp(`${v.brand} \\(My Recon\\)`, 'g'), v.brand)
    .replace(/"alternateName":\s*"My Recon"/g, `"alternateName":"${v.brand} App"`)
    .replace(/\bMy Recon\b/g, v.brand)
    // Header logo: "MyRecon <small>OSINT</small>" would read "MyOSINT OSINT".
    .replace(new RegExp(`${v.brand}(\\s*)<small>OSINT<\\/small>`, 'g'), v.brand)
    .replace(new RegExp(`${v.brand} OSINT: home`, 'g'), `${v.brand}: home`);
}

if (require.main === module) main();

module.exports = { pruneHtmlLinks, pruneStructuredData, returnedDates };
