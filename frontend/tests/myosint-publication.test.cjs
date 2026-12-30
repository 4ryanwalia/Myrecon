const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('MyOSINT publishes its own articles and curated pages without a Search Console export', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'myosint-publication-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.cpSync(path.resolve(__dirname, '../scripts'), path.join(root, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(root, 'assets/img'), { recursive: true });

  const legacyOrigin = 'https://www.myrecon.xyz';
  const origin = 'https://www.myosintapp.com';
  const retained = '/blog/after-finding-an-old-account.html';
  const excluded = '/blog/unselected-article-1.html';
  const guide = '/blog/what-to-do-after-data-breach.html';
  const emailCheck = '/guides/check-email-data-breach.html';

  const file = route => path.join(root, route);
  const write = (route, content) => {
    fs.mkdirSync(path.dirname(file(route)), { recursive: true });
    fs.writeFileSync(file(route), content);
  };
  const read = route => fs.readFileSync(file(route), 'utf8');
  const writeArticle = (route, headline, metadata = {}) => {
    const meta = {
      title: headline, headline, description: headline, category: 'Research',
      datePublished: '2026-12-11', dateModified: '2026-12-11', ...metadata,
    };
    write('/content' + route, '<!-- ' + JSON.stringify(meta) + ' -->\n<h2>Source evidence</h2><p>Open the original.</p>');
  };

  const archive = '/assets/downloads/username-controls-2026-11-01/';
  fs.cpSync(path.join(__dirname, '..', archive), file(archive), { recursive: true });
  write('/assets/css/blog.css', '');
  // Photo Search is built from this page's shell.
  write('/exif-viewer.html', fs.readFileSync(path.resolve(__dirname, '../exif-viewer.html'), 'utf8'));
  write('/content/blog-media.json', '{}');
  write('/llms.txt', '<!-- BEGIN GENERATED BLOG LINKS -->\n<!-- END GENERATED BLOG LINKS -->\n');
  write(emailCheck, '<!doctype html><html><head><title>Check my email</title>' +
    '<link rel="canonical" href="' + legacyOrigin + emailCheck + '"></head>' +
    '<body><h2 id="security-actions">What to do next</h2><div class="seo-link-grid">' +
    '<a href="' + excluded + '"><strong>Unselected card</strong><br><span>Its description</span></a>' +
    '<a href="' + retained + '"><strong>Selected card</strong><br><span>Its description</span></a></div></body></html>');
  writeArticle(retained, 'Shared account article');
  for (let i = 1; i <= 7; i++) {
    writeArticle('/blog/unselected-article-' + i + '.html', 'Unselected article ' + i);
  }
  writeArticle(guide, 'What to do after a breach', { siteVariant: 'myosint' });

  const build = variant => {
    for (const script of ['build-blog', 'build-llms', 'build-sitemap', 'site-variant']) {
      execFileSync(process.execPath, ['scripts/' + script + '.js'], {
        cwd: root, env: { ...process.env, SITE_VARIANT: variant },
      });
    }
  };
  const discoveryFiles = ['/sitemap.xml', '/sitemap-blog.xml', '/llms.txt', '/llm.txt'];

  build('');
  assert.ok(fs.existsSync(file(excluded)));
  assert.ok(!fs.existsSync(file(guide)));
  for (const route of [...discoveryFiles, '/blog/index.html', emailCheck]) {
    assert.ok(!read(route).includes(guide), route);
  }

  build('myosint');
  for (const line of read(archive + 'SHA256SUMS.txt').trim().split(/\r?\n/)) {
    const [expected, filename] = line.split(/\s+/);
    const bytes = fs.readFileSync(file(archive + filename));
    assert.equal(require('node:crypto').createHash('sha256').update(bytes).digest('hex'), expected, filename);
  }
  assert.ok(fs.existsSync(file(retained)));
  assert.ok(!fs.existsSync(file(excluded)));
  assert.ok(read(guide).includes('rel="canonical" href="' + origin + guide + '"'));
  for (const route of discoveryFiles) {
    assert.ok(read(route).includes(origin + guide), route);
    assert.ok(!read(route).includes(excluded), route);
  }
  for (const route of ['/sitemap.xml', '/sitemap-guides.xml', '/llms.txt', '/llm.txt']) {
    assert.ok(read(route).includes(origin + emailCheck), route);
  }
  for (const route of ['/blog/index.html', emailCheck]) {
    assert.ok(read(route).includes('href="' + guide + '"'), route);
    assert.ok(!read(route).includes(excluded), route);
  }
  // A card goes away with its page; its title and text must not stay behind as loose grid items.
  assert.doesNotMatch(read(emailCheck), /Unselected card/);
  assert.match(read(emailCheck), /<a href="[^"]+"><strong>Selected card<\/strong>/);
});

test('the ranked AI article and its variants keep the same single-hop tutorial destination', () => {
  const { redirects } = require('../vercel.json');
  const { addEditorialLinks } = require('../scripts/site-variants/myosint/editorial-links');
  const target = '/guides/verify-osint-account-matches';
  const blog = '/blog/verify-ai-deep-search-results';
  for (const ext of ['', '.html', '.md']) {
    const rule = redirects.find(r => !r.has && r.source === blog + ext);
    assert.equal(rule.destination, target);
    assert.equal(rule.permanent, true);
  }
  assert.ok(!redirects.some(r => !r.has && r.source === target));
  const template = fs.readFileSync(path.join(__dirname, '..', target + '.html'), 'utf8');
  const page = addEditorialLinks(template, target + '.html');
  assert.match(page, /<h1>How to verify a Deep Search result<\/h1>/);
  assert.match(page, /href="#how-to-verify-ai-deep-search-results"/);
  assert.match(page, /Use a source ledger in five columns/);
  assert.match(page, /account-match-decision-log\.csv/);
  assert.match(page, /id="shared-usernames"/);
  assert.equal(page.match(/id="how-to-verify-ai-deep-search-results"/g).length, 1);
});

test('legacy guide redirects are permanent and never redirect the MyOSINT host to itself', () => {
  const { redirects } = require('../vercel.json');
  const routes = redirects.filter(r => r.has?.[0].value.includes('myrecon\\.xyz') && r.has?.[0].value.includes('myrecon-jet') && r.destination.startsWith('https://www.myosintapp.com/'));
  assert.ok(routes.length >= 9);
  for (const r of routes) {
    const host = new RegExp('^(?:' + r.has[0].value + ')$');
    for (const old of ['www.myrecon.xyz', 'myrecon.xyz', 'myrecon-jet.vercel.app']) assert.match(old, host);
    for (const current of ['www.myosintapp.com', 'myosintapp.com']) assert.doesNotMatch(current, host);
    assert.equal(r.permanent, true);
    assert.ok(!redirects.some(next => !next.has && next.source === new URL(r.destination).pathname));
  }
});

test('breach guide opts into the narrower lookup and explains missing coverage', () => {
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  assert.match(read('guides/check-email-data-breach.html'), /<username-search-input tool="email" breach-first>/);
  assert.match(read('assets/js/app.js'), /!breached .*?breach-check-no-results-meaning\.html/);
  assert.match(read('content/blog/what-to-do-after-data-breach.html'), /id="response-list"/);
  assert.match(read('content/blog/find-forgotten-accounts-you-own.html'), /id="cleanup-list"/);
});

test('research charts retain the dated samples and report the unresolved checks', () => {
  const { editArticle } = require('../scripts/site-variants/myosint/research');
  const { editorialDates } = require('../scripts/site-variants/myosint/editorial-links');
  const root = path.resolve(__dirname, '..');
  const source = slug => {
    const raw = fs.readFileSync(path.join(root, 'content/blog', slug + '.html'), 'utf8');
    const [, metadata, body] = raw.match(/^\s*<!--\s*(\{[\s\S]+?\})\s*-->([\s\S]+)$/);
    const meta = JSON.parse(metadata);
    const before = structuredClone(meta);
    const html = editArticle(slug, meta, body.trim(), editorialDates['/blog/' + slug + '.html']);
    assert.equal(meta.datePublished, before.datePublished);
    assert.equal(meta.dateModified, '2026-12-12');
    assert.equal(html.split('class="lead"').length, 2);
    assert.deepEqual([meta.dataset].flat().map(d => d.dateModified), [before.dataset].flat().map(d => d.dateModified));
    return html;
  };
  const controls = source('username-search-controlled-study-2026');
  const benchmark = source('username-search-benchmark-research');
  assert.ok(!controls.includes('All raw payloads'));
  assert.match(controls, /unscored_reference/);
  assert.match(controls, /#cite-study-data/);
  assert.match(benchmark, /research\/#repeatability/);
  const values = html => [...html.matchAll(/<meter min="0" max="(\d+)" value="(\d+)"/g)].map(m => m.slice(1).map(Number));
  const downloads = path.join(root, 'assets/downloads');
  const study = JSON.parse(fs.readFileSync(path.join(downloads, 'username-controls-2026-11-01/study.json'), 'utf8'));
  assert.deepEqual(values(controls), ['myrecon', 'sherlock', 'maigret'].map(tool => [
    study.checks.length,
    study.checks.filter(row => !['unresolved_prediction','unscored_reference'].includes(row[tool].outcome)).length,
  ]));
  const csv = fs.readFileSync(path.join(downloads, 'username-http-status-controls-november-2026.csv'), 'utf8');
  const rows = csv.trim().split(/\r?\n/).slice(1).map(line => line.split(','));
  assert.deepEqual(values(benchmark), ['GitHub', 'GitLab', 'Hacker News'].map(platform => {
    const group = rows.filter(r => r[1] === platform);
    return [group.length, group.filter(r => r[4] === 'unknown').length];
  }));
  const omissions = rows.filter(r => r[4] === 'unknown' && r[5] === 'found').length;
  assert.ok(benchmark.includes('include ' + omissions + ' observations'));
});

test('privacy pages keep working inputs and send readers to the relevant next step', () => {
  const { addEditorialLinks, articleNavigation } = require('../scripts/site-variants/myosint/editorial-links');
  const page = route => addEditorialLinks(fs.readFileSync(path.join(__dirname, '..', route), 'utf8'), route);
  const footprints = page('/digital-footprint-checker.html');
  assert.match(footprints, /username-search-input tool="email"/);
  assert.match(footprints, /href="\/templates\/digital-footprint-audit-template.html"/);
  assert.ok(!footprints.includes('/guides/digital-footprint-audit-checklist"'));
  const guide = page('/guides/username-osint-search.html');
  assert.match(guide, /href="\/blog\/username-search-controlled-study-2026.html#results"/);
  assert.ok(!guide.includes('a strong hint that they belong to the same individual'));
  const comparison = page('/username-sweep-vs-deep-search.html');
  assert.ok(!comparison.includes('FAQPage'));
  assert.match(comparison, /"@type":"WebPage"/);
  const reverse = page('/reverse-username-lookup.html');
  assert.ok(!reverse.includes('Watch the 32-second walkthrough'));
  assert.match(reverse, /<username-search-input/);
  const article = { category: 'Breach checks' };
  const related = { category: 'Breach response' };
  const nav = articleNavigation(article, [{ category: 'Photo privacy' }, related]);
  assert.deepEqual(nav.related, [related]);
  assert.match(nav.next, /check-email-data-breach/);
  assert.match(articleNavigation({ category: 'Research' }, []).next, /href="\/research\//);
});

test('removed pages leave no dead pointer text and no entry in structured data', () => {
  const { pruneHtmlLinks, pruneStructuredData } = require('../scripts/site-variant');
  const site = 'https://www.myrecon.xyz';
  const gone = href => /\/removed(?:-\d)?(?:$|[#?])/.test(href || '');
  const stats = { links: 0 };
  assert.equal(pruneHtmlLinks('<p>Before</p>\n<p class="x"><a href="/removed" style="c">Read next: more →</a></p>\n<p>See <a href="/removed">this</a> too.</p>', gone, stats),
    '<p>Before</p>\n<p>See this too.</p>');
  assert.match(pruneHtmlLinks('<p><a href="/kept">Read next →</a></p>', gone, stats), /href="\/kept"/);

  const script = data => '<script type="application/ld+json">' + JSON.stringify(data) + '</script>';
  const read = html => JSON.parse(html.match(/<script[^>]*>([\s\S]*)<\/script>/)[1]);
  const list = { '@type': 'ItemList', numberOfItems: 3, itemListElement: ['/a', '/removed', '/b']
    .map((path, i) => ({ '@type': 'ListItem', position: i + 1, name: path, url: site + path })) };
  const hub = read(pruneStructuredData(script({ '@type': 'CollectionPage', mainEntity: list }), '/guides/index.html', gone, stats)).mainEntity;
  assert.deepEqual(hub.itemListElement.map(e => [e.position, e.name]), [[1, '/a'], [2, '/b']]);
  assert.equal(hub.numberOfItems, 2);
  const graph = read(pruneStructuredData(script({ '@graph': [{ '@type': 'CollectionPage', hasPart: [{ url: site + '/removed' }, { url: site + '/a' }] }] }), '/directory.html', gone, stats));
  assert.deepEqual(graph['@graph'][0].hasPart, [{ url: site + '/a' }]);
  // A comparison lists tools, so the tool stays named after its page goes.
  const tools = read(pruneStructuredData(script(list), '/upcoming-osint-tools-2027.html', gone, stats)).itemListElement;
  assert.deepEqual(tools[1], { '@type': 'ListItem', position: 2, name: '/removed' });
  const kept = script({ '@type': 'ItemList', itemListElement: [{ url: site + '/a' }] });
  assert.equal(pruneStructuredData(kept, '/vs/index.html', gone, stats), kept);
});

test('the case files list and the field guide address resolve on MyOSINT', () => {
  const { redirects } = require('../vercel.json');
  const pages = require('../scripts/site-variants/myosint/published-pages.json');
  assert.ok(pages.includes('/breaches/case-files/'));
  const onMyosint = source => redirects.filter(r => r.source === source && r.has?.[0].value.includes('myosintapp'));
  assert.equal(onMyosint('/breaches/case-files/').length, 0);
  for (const source of ['/field', '/field/']) assert.equal(onMyosint(source)[0].destination, '/guides/#field-guides');
});

test('guides that few articles point to keep their links from related articles', () => {
  const { inlineLinks, addInlineLinks } = require('../scripts/site-variants/myosint/inline-links');
  const { addEditorialLinks } = require('../scripts/site-variants/myosint/editorial-links');
  const { atlas, searchable, groups, articleUrl } = require('../scripts/site-variants/myosint/library/shared');
  const root = path.join(__dirname, '..');
  const published = new Set([...require('../scripts/site-variants/myosint/published-pages.json'), atlas,
    ...Object.values(groups).flat().map(articleUrl).filter(searchable)]);
  const sources = {};
  for (const [file, entries] of Object.entries(inlineLinks)) {
    // The published list covers the sections. Pages at the top level are always kept.
    if (file.split('/').length > 2) assert.ok(published.has(file) || published.has(file.replace(/\.html$/, '')), file);
    // Blog pages are rebuilt from content/blog on every deploy, so read the current text there.
    const html = file.startsWith('/blog/')
      ? '<main>' + fs.readFileSync(path.join(root, 'content', file), 'utf8').replace(/^\s*<!--[\s\S]*?-->/, '') + '</main>'
      : fs.readFileSync(path.join(root, file), 'utf8');
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    const page = addEditorialLinks(html, file);
    assert.ok(entries.length <= 2, file);
    for (const { at, add } of entries) {
      assert.equal(main.split(at).length, 2, file + ': "' + at + '" must appear once. Update inline-links.js if the paragraph changed.');
      assert.equal(page.split(add).length, 2, file + ': ' + add);
      assert.match(page.slice(page.indexOf(add) + add.length), /^<\/(?:p|li)>/, file + ': ' + at);
      assert.ok(!add.includes('\u2014'), add);
      const targets = [...add.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
      assert.equal(targets.length, 1, add);
      assert.ok(published.has(targets[0]), targets[0]);
      assert.ok(!main.includes('href="' + targets[0] + '"'), file + ' already links to ' + targets[0]);
      (sources[targets[0]] ||= new Set()).add(file);
    }
  }
  for (const guide of ['/blog/how-to-find-hidden-social-media-profiles.html', '/field/boss-gift-card-request.html',
    '/field/marketplace-payment-screenshot.html', '/field/remote-job-equipment-check.html', '/field/verify-quote-from-ai-search.html',
    '/field/credit-card-opened-in-my-name.html', atlas, '/find/instagram-account', '/guides/build-a-breach-monitor.html',
    '/guides/passkeys-explained.html']) assert.ok(sources[guide]?.size >= 2, guide);
  // Changed copy skips the link without stopping the build.
  const warn = console.warn;
  try {
    console.warn = () => {};
    assert.equal(addInlineLinks('<main><p>New copy.</p></main>', '/developers.html'), '<main><p>New copy.</p></main>');
  } finally { console.warn = warn; }
});

test('pages that came back after being missing are published and keep their return date', () => {
  const { returnedDates } = require('../scripts/site-variant');
  const { editorialDates } = require('../scripts/site-variants/myosint/editorial-links');
  const { validDate } = require('../scripts/build-sitemap');
  const published = new Set(require('../scripts/site-variants/myosint/published-pages.json'));
  for (const [route, date] of Object.entries(returnedDates)) {
    assert.ok(published.has(route), route);
    assert.equal(validDate(date), date, route);
    assert.ok(!editorialDates[route] || editorialDates[route] >= date, route + ' would lose its later date');
  }
});

test('breach revision records name real breach pages', () => {
  const revisions = require('../content/breach-archive-revisions.json');
  for (const [date, { records }] of Object.entries(revisions)) {
    assert.equal(new Set(records).size, records.length, date);
    for (const name of records) {
      assert.ok(['breach-stories', 'breaches'].some(dir =>
        fs.existsSync(path.join(__dirname, '../content', dir, name + '.html'))), date + ' ' + name);
    }
  }
});
