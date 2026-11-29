const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { canonicalHref } = require('../scripts/canonicalize-links');
const config = require('../vercel.json');
test('the public Vercel alias forwards pages to www and preserves service routes', () => {
  const rules = config.redirects.filter(rule => rule.has?.some(condition =>
    condition.type === 'host' && condition.value === 'myrecon-jet.vercel.app'));
  assert.ok(rules.every(rule => rule.permanent));
  assert.equal(rules.find(rule => rule.source === '/').destination, 'https://www.myrecon.xyz/');
  const pages = rules.find(rule => rule.source.startsWith('/:path('));
  assert.equal(pages.destination, 'https://www.myrecon.xyz/:path');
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

test('public directory and lookup aliases lead to their published paths', () => {
  const sitemap = fs.readFileSync(path.join(__dirname, '../sitemap.xml'), 'utf8');
  const directories = [...sitemap.matchAll(/<loc>https:\/\/www\.myrecon\.xyz(\/[^<]+\/)\s*<\/loc>/g)]
    .map(match => match[1]);
  assert.ok(directories.includes('/breaches/case-files/'));
  const apexDirectory = config.redirects.find(rule => rule.source.startsWith('/:hub('));
  assert.deepEqual(apexDirectory.has, [{ type: 'host', value: 'myrecon.xyz' }]);
  assert.equal(apexDirectory.destination, 'https://www.myrecon.xyz/:hub/');
  assert.equal(apexDirectory.permanent, true);
  const pattern = new RegExp('^/' + apexDirectory.source.slice('/:hub'.length) + '$');
  const localRules = new Map(config.redirects.filter(rule => !rule.has).map(rule => [rule.source, rule]));
  for (const directory of [...directories, '/videos/']) {
    assert.equal(pattern.exec(directory)?.[1], directory.slice(1, -1), directory);
    const source = directory.slice(0, -1);
    assert.equal(localRules.get(source)?.destination, directory === '/privacy/' ? '/privacy.html' : directory, source);
    assert.equal(localRules.get(source)?.permanent, true, source);
    assert.equal(localRules.get(directory + 'index.html')?.destination, directory);
  }
  for (const servicePath of ['/api/', '/assets/', '/.well-known/', '/worker-console/']) {
    assert.equal(pattern.test(servicePath), false, servicePath);
  }
  for (const lookup of ['/digital-footprint-checker', '/reverse-username-lookup', '/free-osint-tool']) {
    assert.equal(localRules.get(lookup)?.destination, lookup + '.html');
    assert.equal(localRules.get(lookup)?.permanent, true);
    assert.ok(!config.rewrites.some(rule => rule.source === lookup));
  }
});
