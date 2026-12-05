'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://www.myrecon.xyz';

const CHILD_SITEMAPS = [
  'sitemap-core.xml',
  'sitemap-blog.xml',
  'sitemap-breaches.xml',
  'sitemap-field-guide.xml',
  'sitemap-find.xml',
  'sitemap-guides.xml',
  'sitemap-privacy.xml',
  'sitemap-videos.xml',
  'sitemap-vs.xml',
];

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

function stripTags(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function mainHtml(html) {
  const m = html.match(/<main\b[\s\S]*?<\/main>/i) || html.match(/<article\b[\s\S]*?<\/article>/i);
  if (m) return m[0];
  return html
    .replace(/<header\b[\s\S]*?<\/header>/gi, ' ')
    .replace(/<nav\b[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer\b[\s\S]*?<\/footer>/gi, ' ');
}

function wordCount(html) {
  const text = stripTags(mainHtml(html));
  return text ? text.split(/\s+/).filter(Boolean).length : 0;
}

function isNoindex(html) {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const nameMatch = tag.match(/\bname\s*=\s*["']([^"']+)["']/i);
    const contentMatch = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i);
    if (
      nameMatch &&
      /^(?:robots|googlebot|bingbot|applebot)$/i.test(nameMatch[1].trim()) &&
      contentMatch &&
      /\b(?:noindex|none)\b/i.test(contentMatch[1])
    ) {
      return true;
    }
  }
  return false;
}

function extractCanonical(html) {
  const m =
    html.match(/<link\b[^>]*\brel\s*=\s*["'][^"']*\bcanonical\b[^"']*["'][^>]*\bhref\s*=\s*["']([^"']+)["']/i) ||
    html.match(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*\brel\s*=\s*["'][^"']*\bcanonical\b[^"']*["']/i);
  return m ? decodeEntities(m[1].trim()) : '';
}

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decodeEntities(m[1].trim()) : '';
}

function extractDescription(html) {
  const m =
    html.match(/<meta\b[^>]*\bname\s*=\s*["']description["'][^>]*\bcontent\s*=\s*"([^"]*)"/i) ||
    html.match(/<meta\b[^>]*\bname\s*=\s*["']description["'][^>]*\bcontent\s*=\s*'([^']*)'/i) ||
    html.match(/<meta\b[^>]*\bcontent\s*=\s*"([^"]*)"[^>]*\bname\s*=\s*["']description["']/i) ||
    html.match(/<meta\b[^>]*\bcontent\s*=\s*'([^']*)'[^>]*\bname\s*=\s*["']description["']/i);
  return m ? decodeEntities(m[1].trim()) : '';
}

function extractJsonLdNodes(html) {
  const nodes = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const parsed = JSON.parse(m[1]);
    if (Array.isArray(parsed)) {
      nodes.push(...parsed);
    } else if (parsed && Array.isArray(parsed['@graph'])) {
      nodes.push(...parsed['@graph']);
    } else if (parsed) {
      nodes.push(parsed);
    }
  }
  return nodes;
}

function extractLocs(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decodeEntities(m[1].trim()));
}

function resolveRouteToFile(pathname, vercelConfig) {
  const clean = pathname.split(/[?#]/)[0];
  if (clean === '/') {
    const p = path.join(ROOT, 'index.html');
    return fs.existsSync(p) ? p : null;
  }
  if (clean.endsWith('/')) {
    const p = path.join(ROOT, clean.slice(1), 'index.html');
    return fs.existsSync(p) ? p : null;
  }
  const direct = path.join(ROOT, clean.slice(1));
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
    return direct;
  }
  for (const rw of vercelConfig.rewrites || []) {
    if (!rw.destination || !rw.destination.startsWith('/')) continue;
    if (rw.source === clean) {
      const target = path.join(ROOT, rw.destination.slice(1));
      if (fs.existsSync(target) && fs.statSync(target).isFile()) return target;
    }
    const paramMatch = rw.source.match(/^(\/[a-z0-9_-]+)\/:([a-z0-9_]+)$/i);
    if (paramMatch && clean.startsWith(paramMatch[1] + '/')) {
      const slug = clean.slice(paramMatch[1].length + 1);
      if (slug && !slug.includes('/')) {
        const dest = rw.destination.replace(`:${paramMatch[2]}`, slug);
        const target = path.join(ROOT, dest.slice(1));
        if (fs.existsSync(target) && fs.statSync(target).isFile()) return target;
      }
    }
  }
  return null;
}

function walkPublicHtml(dir = ROOT, out = []) {
  const skipDirs = new Set(['node_modules', 'content', 'scripts', 'tests', 'assets', 'data', '.well-known']);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || skipDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkPublicHtml(full, out);
    else if (entry.isFile() && entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

test('R2: sitemaps are complete, consistent, non-duplicate, and contain zero noindex or redirecting URLs', () => {
  const vercelConfig = JSON.parse(read('vercel.json'));
  const sitemapXml = read('sitemap.xml');
  const indexXml = read('sitemap-index.xml');
  const indexAliasXml = read('sitemap_index.xml');

  assert.equal(indexXml, indexAliasXml, 'sitemap-index.xml and sitemap_index.xml must match');
  assert.ok(sitemapXml.includes('<urlset'), 'sitemap.xml must be a valid <urlset>');
  assert.ok(!/&(?!(?:amp|lt|gt|quot|apos);)/.test(sitemapXml), 'sitemap.xml must XML-escape ampersands');

  const mainLocs = extractLocs(sitemapXml);
  assert.equal(mainLocs.length, new Set(mainLocs).size, 'sitemap.xml must not contain duplicate <loc> entries');
  assert.ok(mainLocs.length >= 310, `expected >= 310 indexable URLs in sitemap.xml, got ${mainLocs.length}`);

  const childLocsInIndex = extractLocs(indexXml);
  const childUnion = [];
  for (const childName of CHILD_SITEMAPS) {
    const childPath = path.join(ROOT, childName);
    assert.ok(fs.existsSync(childPath), `missing child sitemap: ${childName}`);
    const childXml = read(childName);
    const locs = extractLocs(childXml);
    if (locs.length > 0) {
      assert.ok(
        childLocsInIndex.includes(`${SITE}/${childName}`),
        `${childName} has URLs so it must be listed in sitemap-index.xml`
      );
    }
    childUnion.push(...locs);
  }
  assert.deepEqual([...childUnion].sort(), [...mainLocs].sort(), 'child sitemaps union must equal sitemap.xml');

  const exactRedirects = new Map(
    (vercelConfig.redirects || [])
      .filter((r) => !r.source.includes(':') && !r.has && !r.missing)
      .map((r) => [r.source, r.destination])
  );

  for (const loc of mainLocs) {
    assert.ok(loc.startsWith(SITE + '/'), `sitemap URL must use canonical origin: ${loc}`);
    const pathname = new URL(loc).pathname;
    assert.ok(!exactRedirects.has(pathname), `sitemap URL must not match an exact redirect: ${pathname}`);

    const file = resolveRouteToFile(pathname, vercelConfig);
    assert.ok(file, `sitemap URL does not resolve to a local file: ${loc}`);
    const html = fs.readFileSync(file, 'utf8');
    assert.equal(isNoindex(html), false, `noindex page must not appear in sitemap.xml: ${loc}`);
    assert.equal(extractCanonical(html), loc, `canonical mismatch for ${loc}`);
  }

  // Required new & upgraded routes in sitemap.xml
  const requiredInSitemap = [
    `${SITE}/guides/myrecon-black-friday-sale-2026`,
    `${SITE}/videos/`,
    `${SITE}/upcoming-osint-tools-2027.html`,
    `${SITE}/badge.html`,
    `${SITE}/directory.html`,
    `${SITE}/`,
    `${SITE}/cli.html`,
    `${SITE}/desktop-app.html`,
    `${SITE}/field-guide/`,
    `${SITE}/field-guide/display-name-versus-username.html`,
    `${SITE}/dns-lookup.html`,
    `${SITE}/whois-lookup.html`,
    `${SITE}/blog/subdomain-discovery-and-wayback-osint.html`,
    `${SITE}/blog/cross-platform-identity-correlation.html`,
    `${SITE}/blog/geolocation-and-photo-gps-osint.html`,
  ];
  const locSet = new Set(mainLocs);
  for (const url of requiredInSitemap) {
    assert.ok(locSet.has(url), `expected URL in sitemap.xml: ${url}`);
  }

  // Intentionally noindex pages must remain excluded from sitemap.xml
  const excludedFromSitemap = [
    `${SITE}/compare`,
    `${SITE}/badge`,
    `${SITE}/guides/myrecon-black-friday-sale-2026.html`,
  ];
  for (const url of excludedFromSitemap) {
    assert.ok(!locSet.has(url), `noindex page must stay out of sitemap.xml: ${url}`);
  }
});

test('R2: llms.txt and llm.txt are identical at root, truthful, comprehensive, and free of noindex headers', () => {
  const llmsPath = path.join(ROOT, 'llms.txt');
  const llmPath = path.join(ROOT, 'llm.txt');
  assert.ok(fs.existsSync(llmsPath), 'frontend/llms.txt must exist');
  assert.ok(fs.existsSync(llmPath), 'frontend/llm.txt must exist');

  const llms = fs.readFileSync(llmsPath, 'utf8');
  const llm = fs.readFileSync(llmPath, 'utf8');
  assert.equal(llm, llms, 'frontend/llm.txt must be byte-for-byte identical to frontend/llms.txt');
  for (const page of extractLocs(read('sitemap.xml'))) {
    assert.ok(llms.includes(`](${page})`), `Missing canonical page in AI discovery files: ${page}`);
  }

  for (const expectedLink of [
    `${SITE}/cli.html`,
    `${SITE}/desktop-app.html`,
    `${SITE}/field-guide/`,
    `${SITE}/blog/subdomain-discovery-and-wayback-osint.html`,
    `${SITE}/blog/cross-platform-identity-correlation.html`,
    `${SITE}/blog/geolocation-and-photo-gps-osint.html`,
  ]) {
    assert.ok(llms.includes(expectedLink), `llms.txt missing link: ${expectedLink}`);
  }

  // Truth check on reverse image search / face recognition / OCR
  assert.ok(
    !/No reverse image search, face recognition or OCR\.\*\*\s*MyRecon does not offer these/i.test(llms),
    'llms.txt must not claim MyRecon offers no reverse image search anywhere'
  );
  assert.match(llms, /GOOGLE_API_KEY/i);
  assert.match(llms, /myrecon image|backend\/services\/image\.py|Python CLI/i);
  assert.match(llms, /face recognition/i);
  assert.match(llms, /OCR/i);

  const vercelConfig = JSON.parse(read('vercel.json'));
  const headers = vercelConfig.headers || [];
  assert.ok(
    !headers.some((rule) => rule.source === '/llms-full.txt'),
    'dead /llms-full.txt header rule must be removed from vercel.json'
  );

  for (const route of ['/llms.txt', '/llm.txt']) {
    const rule = headers.find((h) => h.source === route);
    assert.ok(rule, `vercel.json must configure headers for ${route}`);
    const hasPlain = rule.headers.some(
      (h) => h.key.toLowerCase() === 'content-type' && /text\/plain/i.test(h.value)
    );
    const hasNoindex = rule.headers.some(
      (h) => h.key.toLowerCase() === 'x-robots-tag' && /noindex/i.test(h.value)
    );
    assert.ok(hasPlain, `${route} must serve text/plain Content-Type`);
    assert.equal(hasNoindex, false, `${route} must NOT send X-Robots-Tag: noindex`);
  }
});

test('R2: robots.txt permits Google and AI crawlers in one unified rule group', () => {
  const robots = read('robots.txt');
  const groups = [];
  let current = null;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const m = line.match(/^(User-agent|Allow|Disallow|Sitemap):\s*(.*)$/i);
    assert.ok(m, `unexpected robots.txt line: ${line}`);
    const [, directive, value] = m;
    if (directive.toLowerCase() === 'sitemap') continue;
    if (directive.toLowerCase() === 'user-agent') {
      if (!current || current.rules.length) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else {
      current.rules.push([directive.toLowerCase(), value]);
    }
  }

  assert.equal(groups.length, 1, 'robots.txt must use a single User-agent group');
  const requiredBots = [
    '*',
    // Google & Gemini
    'Googlebot',
    'Google-Extended',
    'Google-CloudVertexBot',
    'Gemini-Deep-Research',
    // Anthropic / Claude
    'ClaudeBot',
    'Claude-SearchBot',
    'Claude-User',
    'anthropic-ai',
    // OpenAI / ChatGPT
    'GPTBot',
    'OAI-SearchBot',
    'ChatGPT-User',
    // DeepSeek
    'DeepSeekBot',
    // AWS / Amazon
    'Amazonbot',
    'Amzn-SearchBot',
    'Amzn-User',
    // Open-source & other AI crawlers
    'CCBot',
    'AI2Bot',
    'PerplexityBot',
    'Perplexity-User',
    'Meta-ExternalAgent',
    'Meta-WebIndexer',
    'Meta-ExternalFetcher',
    'Applebot',
    'Applebot-Extended',
    'DuckAssistBot',
    'MistralAI-User',
    'cohere-ai',
  ];
  for (const bot of requiredBots) {
    assert.ok(groups[0].agents.includes(bot.toLowerCase()), `robots.txt missing User-agent: ${bot}`);
  }
  assert.ok(groups[0].rules.some(([d, v]) => d === 'allow' && v === '/'), 'robots.txt must Allow: /');
  assert.ok(
    !groups[0].rules.some(([d, v]) => d === 'disallow' && (v === '/' || v.includes('?'))),
    'robots.txt must not block / or query parameters'
  );
  assert.ok(robots.includes(`Sitemap: ${SITE}/sitemap-index.xml`));
});

test('R1: vercel.json enforces canonical redirects for /field-guide/, /cli, and /desktop-app', () => {
  const vercelConfig = JSON.parse(read('vercel.json'));
  const redirects = vercelConfig.redirects || [];
  const vercelHostIdx = redirects.findIndex((r) =>
    r.has?.some((c) => c.type === 'host' && c.value === 'myrecon-jet.vercel.app')
  );
  assert.ok(vercelHostIdx >= 0);

  // /field-guide apex host, directory index, and trailing-slash strip
  const apexHub = redirects.find(
    (r) => r.source.startsWith('/:hub(') && r.has?.some((c) => c.type === 'host' && c.value === 'myrecon.xyz')
  );
  assert.ok(apexHub, 'missing apex /:hub(...) host redirect');
  const apexHubRe = new RegExp('^/' + apexHub.source.slice('/:hub'.length) + '$');
  assert.equal(apexHubRe.exec('/field-guide/')?.[1], 'field-guide');

  const slashRules = redirects.filter((r) => /^\/:page\(.+\)\/$/.test(r.source));
  assert.ok(slashRules.length >= 1);
  const matchedSlash = slashRules.some((r) =>
    new RegExp('^/' + r.source.slice('/:page'.length) + '$').test('/field-guide/display-name-versus-username.html/')
  );
  assert.ok(matchedSlash, 'field-guide/*.html/ must redirect to strip trailing slash');

  const fieldGuideNoSlash = redirects.find((r) => !r.has && r.source === '/field-guide');
  assert.ok(fieldGuideNoSlash?.permanent && fieldGuideNoSlash.destination.endsWith('/field-guide/'));

  const fieldGuideIndex = redirects.find((rule) => !rule.has && rule.source === '/field-guide/index.html');
  assert.ok(fieldGuideIndex?.permanent, 'missing permanent redirect for /field-guide/index.html');
  assert.ok(
    fieldGuideIndex.destination === '/field-guide/' || fieldGuideIndex.destination === `${SITE}/field-guide/`,
    `unexpected destination for /field-guide/index.html: ${fieldGuideIndex.destination}`
  );

  const exactIndexSlash = redirects.find((rule) => !rule.has && rule.source === '/field-guide/index.html/');
  const hubIndexSlash = redirects.find(
    (rule) =>
      !rule.has &&
      rule.source.startsWith('/:hub(') &&
      rule.source.endsWith(')/index.html/') &&
      new RegExp('^/' + rule.source.slice('/:hub'.length) + '$').exec('/field-guide/index.html/')?.[1] === 'field-guide'
  );
  const indexSlashRule = exactIndexSlash || hubIndexSlash;
  assert.ok(indexSlashRule?.permanent, 'missing permanent redirect for /field-guide/index.html/');
  assert.ok(
    indexSlashRule.destination === '/field-guide/' ||
      indexSlashRule.destination === `${SITE}/field-guide/` ||
      indexSlashRule.destination === `${SITE}/:hub/`,
    `unexpected destination for /field-guide/index.html/: ${indexSlashRule.destination}`
  );

  for (const [src, dest] of [
    ['/cli', `${SITE}/cli.html`],
    ['/cli/', `${SITE}/cli.html`],
    ['/desktop-app', `${SITE}/desktop-app.html`],
    ['/desktop-app/', `${SITE}/desktop-app.html`],
  ]) {
    const idx = redirects.findIndex((r) => !r.has && r.source === src);
    assert.ok(idx >= 0 && idx < vercelHostIdx, `${src} redirect must appear before vercel.app catch-all`);
    assert.equal(redirects[idx].destination, dest);
    assert.equal(redirects[idx].permanent, true);
  }
});

test('R1: MyRecon brand signals are primary with zero sitewide BugSnaps footer overshadowing', () => {
  // 1. Sitewide footer check across all public HTML pages
  const publicFiles = walkPublicHtml();
  const footerOffenders = [];
  for (const file of publicFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const html = fs.readFileSync(file, 'utf8');
    const footerMatch = html.match(/<footer\b[\s\S]*?<\/footer>/i);
    if (!footerMatch) continue;
    const footer = footerMatch[0];
    if (/aryan@bugsnaps\.in/i.test(footer)) {
      footerOffenders.push(`${rel}: aryan@bugsnaps.in in footer`);
    }
    if (/upcoming-osint-tools-2027\.html/i.test(footer)) {
      footerOffenders.push(`${rel}: noindex upcoming-osint-tools-2027.html in footer`);
    }
  }
  assert.deepEqual(footerOffenders, [], `Footer brand/noindex issues: ${footerOffenders.join('; ')}`);

  // 2. founder.html leads with MyRecon instead of BugSnaps
  const founder = read('founder.html');
  const founderTitle = extractTitle(founder);
  const founderDesc = extractDescription(founder);
  assert.match(founderTitle, /^.*MyRecon/i);
  if (/bugsnaps/i.test(founderTitle)) {
    assert.ok(founderTitle.toLowerCase().indexOf('myrecon') < founderTitle.toLowerCase().indexOf('bugsnaps'));
  }
  assert.match(founderDesc, /MyRecon/i);
  if (/bugsnaps/i.test(founderDesc)) {
    assert.ok(founderDesc.toLowerCase().indexOf('myrecon') < founderDesc.toLowerCase().indexOf('bugsnaps'));
  }
  const ogTitle = founder.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1] || '';
  assert.match(ogTitle, /MyRecon/i);
  if (/bugsnaps/i.test(ogTitle)) {
    assert.ok(ogTitle.toLowerCase().indexOf('myrecon') < ogTitle.toLowerCase().indexOf('bugsnaps'));
  }

  // 3. index.html schema and exact H1 contract
  const indexHtml = read('index.html');
  const indexH1 = stripTags(indexHtml.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '');
  assert.equal(
    indexH1,
    'MyRecon | Free username search & digital footprint checker Check your username. Know your footprint.'
  );
  const indexNodes = extractJsonLdNodes(indexHtml);
  const org = indexNodes.find((n) => n['@type'] === 'Organization');
  assert.ok(org, 'index.html must include Organization JSON-LD');
  assert.equal(org.name, 'MyRecon');
  assert.ok(!org.email || !/bugsnaps\.in/i.test(String(org.email)), 'Organization schema must not use bugsnaps.in email');
  const altNames = Array.isArray(org.alternateName) ? org.alternateName : [org.alternateName];
  assert.ok(altNames.includes('My Recon'), 'Organization.alternateName should include "My Recon"');
  assert.ok(
    Array.isArray(org.sameAs) && org.sameAs.some((u) => u.includes('pypi.org/project/myrecon')),
    'Organization.sameAs should include PyPI myrecon package'
  );

  // 4. Key feature & discovery pages mention MyRecon in H1 or first paragraph
  for (const rel of [
    'features.html',
    'username-checker.html',
    'reverse-username-lookup.html',
    'digital-footprint-checker.html',
    'free-osint-tool.html',
  ]) {
    const html = read(rel);
    const main = mainHtml(html);
    const h1 = stripTags(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '');
    const firstP = stripTags(main.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '');
    assert.ok(
      /myrecon/i.test(h1) || /myrecon/i.test(firstP),
      `${rel} must mention MyRecon in <h1> or opening <p> of <main>`
    );
  }
});

test('R3: field-guide (all 65 pages), dns-lookup, and whois-lookup meet substantive content and metadata bars', () => {
  const fgDir = path.join(ROOT, 'field-guide');
  const fgFiles = fs.readdirSync(fgDir).filter((f) => f.endsWith('.html')).sort();
  assert.equal(fgFiles.length, 65, `expected 65 field-guide HTML files, found ${fgFiles.length}`);

  const indexHtml = fs.readFileSync(path.join(fgDir, 'index.html'), 'utf8');

  for (const name of fgFiles) {
    const rel = `field-guide/${name}`;
    const html = fs.readFileSync(path.join(fgDir, name), 'utf8');
    assert.equal(isNoindex(html), false, `${rel} must be indexable`);

    const words = wordCount(html);
    assert.ok(words >= 300, `${rel} main content has only ${words} words (< 300)`);

    const title = extractTitle(html);
    assert.ok(title.length >= 40 && title.length <= 60, `${rel} title length ${title.length} outside [40, 60]`);

    const desc = extractDescription(html);
    assert.ok(desc.length >= 110 && desc.length <= 160, `${rel} description length ${desc.length} outside [110, 160]`);

    const expectedCanon = name === 'index.html' ? `${SITE}/field-guide/` : `${SITE}/field-guide/${name}`;
    assert.equal(extractCanonical(html), expectedCanon, `${rel} canonical mismatch`);

    assert.ok(/<meta\b[^>]*property=["']og:title["']/i.test(html), `${rel} missing og:title`);
    assert.ok(/<meta\b[^>]*name=["']twitter:card["']/i.test(html), `${rel} missing twitter:card`);
    assert.ok(/<header\b[^>]*class=["'][^"']*\bnav\b/i.test(html), `${rel} missing <header class="nav">`);
    assert.ok(/<main\b[^>]*id=["']main["']/i.test(html), `${rel} missing <main id="main">`);
    assert.ok(/aria-label=["']Breadcrumb["']/i.test(html), `${rel} missing visible Breadcrumb nav`);

    const nodes = extractJsonLdNodes(html);
    assert.ok(nodes.some((n) => n['@type'] === 'BreadcrumbList'), `${rel} missing BreadcrumbList JSON-LD`);
    assert.ok(
      nodes.some((n) => n['@type'] === (name === 'index.html' ? 'CollectionPage' : 'Article')),
      `${rel} missing Article/CollectionPage JSON-LD`
    );

    if (name !== 'index.html') {
      assert.ok(
        indexHtml.includes(`/field-guide/${name}`),
        `field-guide/index.html must link to /field-guide/${name}`
      );
    }
  }

  for (const toolPage of ['dns-lookup.html', 'whois-lookup.html']) {
    const html = read(toolPage);
    const words = wordCount(html);
    assert.ok(words >= 400, `${toolPage} main content has only ${words} words (< 400)`);
  }

  const guidesHub = read('guides/index.html');
  assert.ok(guidesHub.includes('/field-guide/'), '/guides/index.html must link to /field-guide/');
  assert.ok(guidesHub.includes('/cli.html'), '/guides/index.html must link to /cli.html');
  assert.ok(guidesHub.includes('/desktop-app.html'), '/guides/index.html must link to /desktop-app.html');

  const directoryHtml = read('directory.html');
  assert.ok(directoryHtml.includes('/field-guide/'), 'directory.html must include /field-guide/');
  assert.ok(directoryHtml.includes('/cli.html'), 'directory.html must include /cli.html');
  assert.ok(directoryHtml.includes('/desktop-app.html'), 'directory.html must include /desktop-app.html');
});

test('R3: new /cli.html, /desktop-app.html, and 3 OSINT guides are substantive, truthful, linked, and error-free', () => {
  const indexHtml = read('index.html');
  const blogIndexHtml = read('blog/index.html');
  const llmsTxt = read('llms.txt');
  const llmTxt = read('llm.txt');
  const sitemapBlog = read('sitemap-blog.xml');
  const sitemapCore = read('sitemap-core.xml');

  // 1. /cli.html
  const cliHtml = read('cli.html');
  assert.equal(isNoindex(cliHtml), false);
  assert.equal(extractCanonical(cliHtml), `${SITE}/cli.html`);
  assert.ok(wordCount(cliHtml) >= 500, `cli.html must have >= 500 words, got ${wordCount(cliHtml)}`);
  const cliTitle = extractTitle(cliHtml);
  const cliDesc = extractDescription(cliHtml);
  assert.ok(cliTitle.length >= 40 && cliTitle.length <= 60, `cli.html title length ${cliTitle.length}`);
  assert.ok(cliDesc.length >= 110 && cliDesc.length <= 160, `cli.html desc length ${cliDesc.length}`);
  assert.ok(/aria-label=["']Breadcrumb["']/i.test(cliHtml));
  const cliNodes = extractJsonLdNodes(cliHtml);
  assert.ok(cliNodes.some((n) => n['@type'] === 'BreadcrumbList'));
  assert.ok(cliNodes.some((n) => n['@type'] === 'SoftwareApplication'));
  assert.ok(cliNodes.some((n) => n['@type'] === 'WebPage' || n['@type'] === 'TechArticle'));

  // Truth checks against cli/__main__.py and backend/services/image.py
  assert.match(cliHtml, /pip install myrecon/i);
  assert.match(cliHtml, /--deep/);
  assert.match(cliHtml, /--json/);
  assert.match(cliHtml, /GOOGLE_API_KEY/);
  assert.match(cliHtml, /reverse image search/i);
  for (const subcmd of [
    'username',
    'email',
    'password',
    'domain',
    'dns',
    'whois',
    'ip',
    'subdomains',
    'enrich',
    'wayback',
    'investigate',
    'forensics',
    'geo',
    'name',
    'image',
    'platforms',
    'serve',
  ]) {
    assert.ok(new RegExp(`\\b${subcmd}\\b`).test(cliHtml), `cli.html missing documented subcommand: ${subcmd}`);
  }
  assert.ok(indexHtml.includes('/cli.html'), 'index.html must link to /cli.html');
  assert.ok(sitemapCore.includes(`${SITE}/cli.html`), 'sitemap-core.xml must include /cli.html');

  // 2. /desktop-app.html
  const desktopHtml = read('desktop-app.html');
  assert.equal(isNoindex(desktopHtml), false);
  assert.equal(extractCanonical(desktopHtml), `${SITE}/desktop-app.html`);
  assert.ok(
    wordCount(desktopHtml) >= 500,
    `desktop-app.html must have >= 500 words, got ${wordCount(desktopHtml)}`
  );
  const deskTitle = extractTitle(desktopHtml);
  const deskDesc = extractDescription(desktopHtml);
  assert.ok(deskTitle.length >= 40 && deskTitle.length <= 60, `desktop-app.html title length ${deskTitle.length}`);
  assert.ok(deskDesc.length >= 110 && deskDesc.length <= 160, `desktop-app.html desc length ${deskDesc.length}`);
  assert.ok(/aria-label=["']Breadcrumb["']/i.test(desktopHtml));
  const deskNodes = extractJsonLdNodes(desktopHtml);
  assert.ok(deskNodes.some((n) => n['@type'] === 'BreadcrumbList'));
  assert.ok(deskNodes.some((n) => n['@type'] === 'SoftwareApplication'));
  assert.ok(deskNodes.some((n) => n['@type'] === 'WebPage'));

  // Truth checks against main.py / gui/app.py (Desktop GUI does NOT run reverse image search)
  assert.match(desktopHtml, /PySide6/i);
  assert.match(desktopHtml, /main\.py/i);
  assert.match(desktopHtml, /JSON/i);
  assert.match(desktopHtml, /GOOGLE_API_KEY|SEARCH_ENGINE_ID|SERPAPI_KEY|Custom Search|Programmable Search/i);
  const desktopMainText = stripTags(mainHtml(desktopHtml));
  for (const m of desktopMainText.matchAll(/reverse image search/gi)) {
    const ctx = desktopMainText.slice(Math.max(0, m.index - 50), m.index + m[0].length + 120);
    assert.match(
      ctx,
      /\b(?:no|not|without|unlike|only|CLI)\b/i,
      `desktop-app.html must not claim Desktop GUI supports reverse image search: "${ctx}"`
    );
  }
  assert.ok(indexHtml.includes('/desktop-app.html'), 'index.html must link to /desktop-app.html');
  assert.ok(sitemapCore.includes(`${SITE}/desktop-app.html`), 'sitemap-core.xml must include /desktop-app.html');

  // 3. Three new blog guides
  const guides = [
    {
      slug: 'subdomain-discovery-and-wayback-osint',
      patterns: [/Certificate Transparency|crt\.sh/i, /Wayback|CDX/i, /subdomains/i],
    },
    {
      slug: 'cross-platform-identity-correlation',
      patterns: [/enrichment|enrich/i, /investigate|correlat/i, /handle collision|false positive/i],
    },
    {
      slug: 'geolocation-and-photo-gps-osint',
      patterns: [/EXIF|GPS/i, /forensics/i, /Nominatim|OpenStreetMap|reverse geocod/i],
    },
  ];

  for (const { slug, patterns } of guides) {
    const srcRel = `content/blog/${slug}.html`;
    const htmlRel = `blog/${slug}.html`;
    const mdRel = `blog/${slug}.md`;
    assert.ok(fs.existsSync(path.join(ROOT, srcRel)), `missing ${srcRel}`);
    assert.ok(fs.existsSync(path.join(ROOT, htmlRel)), `missing ${htmlRel}`);
    assert.ok(fs.existsSync(path.join(ROOT, mdRel)), `missing ${mdRel}`);

    const html = read(htmlRel);
    assert.equal(isNoindex(html), false, `${htmlRel} must be indexable`);
    assert.equal(extractCanonical(html), `${SITE}/${htmlRel}`);
    assert.ok(wordCount(html) >= 500, `${htmlRel} must have >= 500 words, got ${wordCount(html)}`);
    assert.ok(/aria-label=["']Breadcrumb["']/i.test(html), `${htmlRel} missing Breadcrumb nav`);
    const nodes = extractJsonLdNodes(html);
    assert.ok(nodes.some((n) => n['@type'] === 'BreadcrumbList'), `${htmlRel} missing BreadcrumbList JSON-LD`);
    assert.ok(
      nodes.some((n) => n['@type'] === 'BlogPosting' || n['@type'] === 'Article'),
      `${htmlRel} missing BlogPosting/Article JSON-LD`
    );

    for (const pat of patterns) {
      assert.match(html, pat, `${htmlRel} missing truthful capability detail matching ${pat}`);
    }
    assert.ok(!html.includes('&amp;amp;'), `${htmlRel} must not contain double-escaped &amp;amp;`);
    assert.doesNotMatch(stripTags(mainHtml(html)), /\b(?:Lorem ipsum|TODO|TBD|coming soon)\b/i);

    assert.ok(blogIndexHtml.includes(`/${htmlRel}`), `blog/index.html must link to /${htmlRel}`);
    assert.ok(sitemapBlog.includes(`${SITE}/${htmlRel}`), `sitemap-blog.xml must include ${htmlRel}`);
    assert.ok(llmsTxt.includes(`${SITE}/${htmlRel}`), `llms.txt must include ${htmlRel}`);
    assert.ok(llmTxt.includes(`${SITE}/${htmlRel}`), `llm.txt must include ${htmlRel}`);
  }

  // Ensure free-osint-tool.html does not link to noindex upcoming-osint-tools-2027.html anywhere
  const freeOsintHtml = read('free-osint-tool.html');
  assert.ok(
    !freeOsintHtml.includes('upcoming-osint-tools-2027.html'),
    'free-osint-tool.html must not link to noindex upcoming-osint-tools-2027.html'
  );
});

test(
  'R1/AC4 live-site probe: checks inferred production origin https://www.myrecon.xyz for crawl status and pre-deploy blockers',
  { skip: process.env.LIVE_SEO_CHECK !== '1' },
  async () => {
    const probes = ['/', '/robots.txt', '/sitemap.xml', '/llms.txt', '/llm.txt', '/field-guide', '/cli'];
    const summary = {};
    for (const p of probes) {
      const res = await fetch(`${SITE}${p}`, { redirect: 'manual' });
      summary[p] = {
        status: res.status,
        location: res.headers.get('location') || '',
        xRobotsTag: res.headers.get('x-robots-tag') || '',
        contentType: res.headers.get('content-type') || '',
      };
    }
    assert.equal(summary['/'].status, 200, 'Live homepage must return 200');
    assert.equal(summary['/robots.txt'].status, 200, 'Live robots.txt must return 200');
    assert.equal(summary['/sitemap.xml'].status, 200, 'Live sitemap.xml must return 200');
    assert.equal(summary['/llms.txt'].status, 200, 'Live llms.txt must return 200');
  }
);
