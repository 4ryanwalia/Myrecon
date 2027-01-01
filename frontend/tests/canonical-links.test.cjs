const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { canonicalHref } = require('../scripts/canonicalize-links');
const config = require('../vercel.json');
test('the public Vercel alias forwards pages to myosintapp.com and preserves service routes', () => {
  const rules = config.redirects.filter(rule => rule.has?.some(condition =>
    condition.type === 'host' && condition.value === 'myrecon-jet.vercel.app'));
  assert.ok(rules.every(rule => rule.permanent));
  assert.equal(rules.find(rule => rule.source === '/').destination, 'https://www.myosintapp.com/');
  const pages = rules.find(rule => rule.source.startsWith('/:path('));
  assert.equal(pages.destination, 'https://www.myosintapp.com/:path');
  const pattern = new RegExp('^/' + pages.source.slice('/:path'.length) + '$');
  for (const route of ['/terms.html', '/blog/instagram-osint-public-profile-guide.html', '/find/github-profile', '/breaches/']) {
    assert.equal(pattern.exec(route)?.[1], route.slice(1));
  }
  for (const route of ['/api', '/api/handle-tryout/status', '/assets/js/app.js', '/data/benchmarks.json', '/.well-known/security.txt', '/worker-console/', '/_vercel/insights/script.js']) {
    assert.equal(pattern.test(route), false, route);
  }
});
test('canonical links retain tool state and external destinations', () => {
  const redirects = new Map([['/old', '/middle'], ['/middle', '/final.html']]);
  assert.equal(canonicalHref('/old?q=hello#section', redirects), '/final.html?q=hello#section');
  for (const href of ['/#tool=email', '#section', '//example.com/old', 'https://example.com/old']) assert.equal(canonicalHref(href, redirects), href);
  assert.throws(() => canonicalHref('/old', new Map([['/old', '/old']])), /cycle/);
});
test('canonical sitemap URLs never redirect; alternate routes have one final destination', () => {
  const sitemap = fs.readFileSync(path.join(__dirname, '../sitemap.xml'), 'utf8');
  const routes = new Set([...sitemap.matchAll(/<loc>https:\/\/www.myrecon.xyz([^<]*)<\/loc>/g)].map(m => m[1]));
  const redirects = new Map(config.redirects.filter(r => !r.source.includes(':') && !r.has && !r.missing).map(r => [r.source, r.destination]));
  assert.equal(redirects.size, config.redirects.filter(r => !r.source.includes(':') && !r.has && !r.missing).length, 'unique sources');
  for (const route of routes) assert.ok(!redirects.has(route), route);
  for (const [source, dest] of redirects) assert.ok(!redirects.has(dest), `chain: ${source} -> ${dest}`);
});

test('myrecon.xyz and www.myrecon.xyz 301 directly to www.myosintapp.com without noindex while preserving app/API routes', () => {
  const sitemap = fs.readFileSync(path.join(__dirname, '../sitemap.xml'), 'utf8');
  const directories = [...sitemap.matchAll(/<loc>https:\/\/www\.myrecon\.xyz(\/[^<]+\/)\s*<\/loc>/g)]
    .map(match => match[1]);
  assert.ok(directories.includes('/breaches/case-files/'));
  const hostValue = '(?:www\\.)?myrecon\\.xyz';
  const myreconRules = config.redirects.filter(rule => rule.has?.some(condition =>
    condition.type === 'host' && condition.value === hostValue));
  const rootRule = myreconRules.find(rule => rule.source === '/');
  const catchAll = myreconRules.find(rule => rule.source.startsWith('/:path('));
  assert.equal(rootRule?.statusCode, 301);
  assert.equal(rootRule?.destination, 'https://www.myosintapp.com/');
  assert.equal(catchAll?.statusCode, 301);
  assert.equal(catchAll?.destination, 'https://www.myosintapp.com/:path');
  const hostPattern = new RegExp('^(?:' + hostValue + ')$');
  for (const h of ['myrecon.xyz', 'www.myrecon.xyz']) assert.match(h, hostPattern);
  for (const h of ['myosintapp.com', 'www.myosintapp.com']) assert.doesNotMatch(h, hostPattern);
  const pattern = new RegExp('^/' + catchAll.source.slice('/:path'.length) + '$');
  for (const route of ['/pricing', '/breaches/1win.html', '/breaches/', '/api-guide.html', '/terms.html', ...directories]) {
    assert.equal(pattern.exec(route)?.[1], route.slice(1), route);
  }
  for (const servicePath of ['/api', '/api/handle-tryout/status', '/app-ads.txt', '/.well-known/assetlinks.json', '/.well-known/security.txt']) {
    assert.equal(pattern.test(servicePath), false, servicePath);
  }
  const noindexHeaders = config.headers.filter(rule =>
    rule.headers?.some(h => h.key.toLowerCase() === 'x-robots-tag' && /noindex/i.test(h.value)));
  for (const rule of noindexHeaders) {
    if (!rule.has) continue;
    for (const condition of rule.has.filter(c => c.type === 'host')) {
      const re = new RegExp('^(?:' + condition.value + ')$');
      assert.doesNotMatch('myrecon.xyz', re);
      assert.doesNotMatch('www.myrecon.xyz', re);
    }
  }
  const localRules = new Map(config.redirects.filter(rule => !rule.has).map(rule => [rule.source, rule]));
  for (const directory of [...directories, '/videos/']) {
    const source = directory.slice(0, -1);
    assert.equal(localRules.get(source)?.destination, directory === '/privacy/' ? '/privacy.html' : directory, source);
    assert.equal(localRules.get(source)?.permanent, true, source);
    assert.equal(localRules.get(directory + 'index.html')?.destination, directory);
  }
  for (const lookup of ['/digital-footprint-checker', '/reverse-username-lookup', '/free-osint-tool']) {
    assert.equal(localRules.get(lookup)?.destination, lookup + '.html');
    assert.equal(localRules.get(lookup)?.permanent, true);
    assert.ok(!config.rewrites.some(rule => rule.source === lookup));
  }
});

test('every public guide extension alias redirects directly to its sitemap URL', () => {
  const site = 'https://www.myrecon.xyz';
  const sitemap = fs.readFileSync(path.join(__dirname, '../sitemap-guides.xml'), 'utf8');
  const guides = [...sitemap.matchAll(/<loc>https:\/\/www\.myrecon\.xyz(\/guides\/[^/<]+)<\/loc>/g)]
    .map(match => match[1]);
  const localRules = new Map(config.redirects.filter(rule => !rule.has && !rule.missing)
    .map(rule => [rule.source, rule]));
  for (const guide of guides) {
    const alias = guide.endsWith('.html') ? guide.slice(0, -5) : `${guide}.html`;
    const rule = localRules.get(alias);
    assert.ok(rule?.permanent, alias);
    assert.equal(new URL(rule.destination, site).href, `${site}${guide}`, alias);
  }
  const slashAliases = [...localRules.keys()].filter(source => /^\/guides\/[a-z\d-]+\/$/.test(source));
  assert.ok(slashAliases.includes('/guides/delete-github-account/'));
  for (const alias of slashAliases) {
    const rule = localRules.get(alias);
    const withoutSlash = localRules.get(alias.slice(0, -1));
    assert.ok(rule.permanent && withoutSlash?.permanent, alias);
    assert.equal(new URL(rule.destination, site).href, new URL(withoutSlash.destination, site).href, alias);
    assert.ok(guides.includes(new URL(rule.destination, site).pathname), alias);
  }
  assert.equal(localRules.has('/guides/this-guide-does-not-exist/'), false);
});

test('public pages accept only their published trailing-slash form', () => {
  const sitemap = fs.readFileSync(path.join(__dirname, '../sitemap.xml'), 'utf8');
  const pages = [...sitemap.matchAll(/<loc>https:\/\/www\.myrecon\.xyz([^<]*)<\/loc>/g)].map(match => match[1]);
  const slashRules = config.redirects.filter(rule => /^\/:page\(.+\)\/$/.test(rule.source));
  assert.equal(slashRules.length, 2);
  const patterns = slashRules.map(rule => {
    assert.equal(rule.permanent, true);
    assert.equal(rule.destination, '/:page');
    return new RegExp('^/' + rule.source.slice('/:page'.length) + '$');
  });
  for (const page of pages) {
    assert.ok(patterns.every(pattern => !pattern.test(page)), page);
    if (!page.endsWith('/')) {
      const matches = patterns.map(pattern => pattern.exec(page + '/')).filter(Boolean);
      assert.equal(matches.length, 1, page);
      assert.equal('/' + matches[0][1], page);
    }
  }
  for (const route of ['/api/geo/', '/assets/footprint/source.html/', '/data/benchmark-evidence/index.html/', '/worker-console/index.html/', '/research/index.md/']) {
    assert.ok(patterns.every(pattern => !pattern.test(route)), route);
  }
  const rootIndex = config.redirects.find(rule => rule.source === '/index.html/');
  assert.equal(rootIndex.destination, '/');
  const directoryIndex = config.redirects.find(rule => rule.source.endsWith(')/index.html/'));
  assert.equal(directoryIndex.destination, '/:hub/');
  const hubs = new RegExp('^/' + directoryIndex.source.slice('/:hub'.length) + '$');
  for (const page of pages.filter(page => page !== '/' && page.endsWith('/'))) {
    assert.equal(hubs.exec(page + 'index.html/')?.[1], page.slice(1, -1), page);
  }
  assert.ok(config.redirects.indexOf(directoryIndex) < config.redirects.indexOf(slashRules[0]));
});

test('public short links take both slash forms directly to the canonical host', () => {
  const site = 'https://www.myrecon.xyz';
  const aliases = {
    '/osint-cheat-sheet': '/osint-cheat-sheet.html',
    '/watch': '/watch.html',
    '/plan': '/pricing',
    '/learn': '/guides/',
    '/teamwork': '/contact.html',
    '/exif-viewer': '/exif-viewer.html',
    '/email-header-analyzer': '/email-header-analyzer.html',
  };
  const sitemap = fs.readFileSync(path.join(__dirname, '../sitemap.xml'), 'utf8');
  const hostRedirect = config.redirects.findIndex(rule => rule.has?.some(condition => condition.type === 'host'));
  assert.ok(hostRedirect >= 0);
  for (const [alias, canonical] of Object.entries(aliases)) {
    assert.ok(sitemap.includes(`<loc>${site}${canonical}</loc>`), canonical);
    for (const source of [alias, `${alias}/`]) {
      const index = config.redirects.findIndex(rule => rule.source === source);
      assert.ok(index >= 0 && index < hostRedirect, source);
      assert.deepEqual(config.redirects[index], { source, destination: canonical, permanent: true });
      assert.ok(!config.rewrites.some(rule => rule.source === source), source);
    }
  }
});

test('retired Spotify Audio Twin routes (11 Dec 2026) go straight to the homepage', () => {
  const posts = ['match-codes', 'not-showing', 'privacy', 'vs-blend'];
  const sources = ['/twin', '/twin/', '/spotify-audio-twin-finder', '/spotify-audio-twin-finder/', '/spotify-audio-twin-finder.html',
    ...posts.flatMap(p => [`/blog/spotify-audio-twin-${p}.html`, `/blog/spotify-audio-twin-${p}`])];
  const sitemap = fs.readFileSync(path.join(__dirname, '../sitemap.xml'), 'utf8');
  assert.ok(!sitemap.includes('spotify-audio-twin'));
  for (const source of sources) {
    const rule = config.redirects.find(r => r.source === source);
    assert.deepEqual(rule, { source, destination: '/', permanent: true });
  }
});

test('clean lookup and comparison routes receive direct HTML-slash redirects', () => {
  const site = 'https://www.myrecon.xyz';
  const sitemap = fs.readFileSync(path.join(__dirname, '../sitemap.xml'), 'utf8');
  const pages = [...sitemap.matchAll(/<loc>https:\/\/www\.myrecon\.xyz(\/(?:find|vs)\/[a-z\d-]+)<\/loc>/g)]
    .map(match => match[1]);
  assert.ok(pages.includes('/find/github-profile') && pages.includes('/vs/sherlock'));
  const genericSlashRule = config.redirects.findIndex(rule => rule.source.startsWith('/:page('));
  for (const page of pages) {
    const source = `${page}.html/`;
    const index = config.redirects.findIndex(rule => rule.source === source && !rule.has && !rule.missing);
    assert.ok(index >= 0 && index < genericSlashRule, source);
    assert.deepEqual(config.redirects[index], { source, destination: page, permanent: true });
  }
});

test('shared compare cards have one public route outside the sitemap', () => {
  const site = 'https://www.myrecon.xyz';
  const canonical = '/compare';
  const sitemap = fs.readFileSync(path.join(__dirname, '../sitemap.xml'), 'utf8');
  const document = fs.readFileSync(path.join(__dirname, '../compare.html'), 'utf8');
  assert.ok(document.includes(`<link rel="canonical" href="${site}${canonical}">`));
  assert.ok(document.includes('<meta name="robots" content="noindex, follow">'));
  assert.ok(!sitemap.includes(`<loc>${site}${canonical}`));
  assert.ok(config.rewrites.some(rule => rule.source === canonical && rule.destination === '/compare.html'));

  const aliases = ['/compare.html', '/compare.html/', '/compare/'];
  const slashRedirect = config.redirects.findIndex(rule => rule.source.startsWith('/:page('));
  assert.ok(slashRedirect >= 0);
  for (const source of aliases) {
    const index = config.redirects.findIndex(rule => rule.source === source);
    assert.ok(index >= 0 && index < slashRedirect, source);
    assert.deepEqual(config.redirects[index], { source, destination: canonical, permanent: true });
  }
});

test('MyRecon pages that MyOSINT never published go to a related MyOSINT page, not a 404', () => {
  const rules = config.redirects.filter(rule => /:slug\(.+\):ext\(\\\.html\)\?$/.test(rule.source)
    && rule.has?.[0]?.value === '(?:www\\.)?myrecon\\.xyz|www\\.myosintapp\\.com');
  const slugs = rules.flatMap(rule => {
    const [, dir, list] = rule.source.match(/^(\/[a-z]+\/):slug\((.+)\):ext/);
    return list.split('|').map(slug => dir + slug);
  });
  assert.equal(slugs.length, 28);
  assert.equal(new Set(slugs).size, 28);
  const catchAll = config.redirects.findIndex(rule => rule.source.startsWith('/:path(')
    && rule.has?.[0]?.value === '(?:www\\.)?myrecon\\.xyz');
  assert.ok(catchAll > 0);
  for (const rule of rules) {
    assert.ok(config.redirects.indexOf(rule) < catchAll, rule.source);
    assert.ok(rule.destination.startsWith('https://www.myosintapp.com/'), rule.destination);
    const target = rule.destination.slice('https://www.myosintapp.com'.length);
    assert.ok(!slugs.includes(target.replace(/\.html$/, '')), `${target} would loop`);
  }
});
