const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { toUrlPath, validDate, lastmod, collectEntries, renderSitemap, buildSitemap } = require('../scripts/build-sitemap.js');
const { buildLlms } = require('../scripts/build-llms.js');
const { buildPublicMarkdown } = require('../scripts/build-public-markdown.js');
const { getPageMetadata } = require('../scripts/build-html-sitemap.js');
const { datasetSchemas } = require('../scripts/dataset-schema.js');

test('Dataset dates reflect the release of the data on an older article', () => {
  const article = {
    slug: 'research', url: 'https://www.myrecon.xyz/blog/research.html',
    datePublished: '2026-01-01', dateModified: '2026-02-01',
    dataset: {
      name: 'Sample', description: 'A sample of observations.',
      temporalCoverage: '2026-01-15/2026-01-16', measurementTechnique: 'A recorded measurement.',
      distribution: [{ url: '/assets/sample.csv', format: 'text/csv' }],
    },
  };
  assert.equal(datasetSchemas(article)[0].datePublished, '2026-01-01');
  article.dataset.datePublished = '2026-01-17';
  article.dataset.dateModified = '2026-01-17';
  assert.equal(datasetSchemas(article)[0].datePublished, '2026-01-17');
  assert.equal(datasetSchemas(article)[0].dateModified, '2026-01-17');
  article.dataset.dateModified = '2026-01-16';
  assert.throws(() => datasetSchemas(article), /invalid Dataset publication or modification date/);
});

test('the research catalog links each dataset to its source and CSV', () => {
  const root = path.resolve(__dirname, '..');
  const hub = fs.readFileSync(path.join(root, 'research/index.html'), 'utf8');
  const graph = JSON.parse(hub.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  const catalog = graph.find(node => node['@type'] === 'DataCatalog');
  const datasets = ['username-search-benchmark-research', 'username-search-controlled-study-2026'].flatMap(slug => {
    const html = fs.readFileSync(path.join(root, `content/blog/${slug}.html`), 'utf8');
    const [frontMatter, meta] = html.match(/^\s*<!--([\s\S]*?)-->/);
    return datasetSchemas({ ...JSON.parse(meta), slug, url: `https://www.myrecon.xyz/blog/${slug}.html`, body: html.slice(frontMatter.length) });
  });
  assert.equal(datasets.length, 3);
  assert.equal(new Set(datasets.map(dataset => dataset.url)).size, datasets.length);
  assert.deepEqual(catalog.dataset.map(item => item['@id']), datasets.map(dataset => dataset['@id']));
  for (const dataset of datasets) {
    assert.equal(dataset.includedInDataCatalog['@id'], catalog['@id']);
    const csv = dataset.distribution.find(file => file.encodingFormat === 'text/csv');
    const file = path.join(root, new URL(csv.contentUrl).pathname);
    assert.ok(fs.statSync(file).isFile());
  }
});

test('research Markdown is discoverable and preserves the published study evidence', t => {
  const source = path.resolve(__dirname, '..');
  const root = fixture(t);
  const pages = [
    { file: 'research/index', canonical: '/research/', evidence: '660 paired observations', download: 'username-tool-repeatability-november-2026.csv' },
    { file: 'blog/username-search-benchmark-research', canonical: '/blog/username-search-benchmark-research.html', evidence: 'HTTP-status baseline compared with the official API reference', download: 'username-http-status-controls-november-2026.csv' },
    { file: 'blog/username-search-controlled-study-2026', canonical: '/blog/username-search-controlled-study-2026.html', evidence: 'All 35 controls per tool', download: 'username-controls-2026-11-01/' },
  ];
  const config = JSON.parse(fs.readFileSync(path.join(source, 'vercel.json'), 'utf8'));
  const llms = fs.readFileSync(path.join(source, 'llms.txt'), 'utf8');
  for (const { file } of pages) {
    const htmlPath = `${file}.html`;
    write(root, htmlPath, fs.readFileSync(path.join(source, htmlPath), 'utf8'));
  }
  for (const { file } of pages.filter(page => page.file.startsWith('blog/'))) {
    write(root, `content/${file}.html`, fs.readFileSync(path.join(source, `content/${file}.html`), 'utf8'));
  }
  buildPublicMarkdown(root);
  for (const { file, canonical, evidence, download } of pages) {
    const route = `/${file}.md`;
    const htmlHeaders = config.headers.find(rule => rule.source === canonical)?.headers;
    assert.ok(htmlHeaders?.some(header => header.key === 'Link' && header.value.includes(`<${route}>; rel="alternate"; type="text/markdown"`)));
    const textHeaders = config.headers.find(rule => new RegExp(`^${rule.source}$`).test(route) && rule.headers.some(header => header.value.startsWith('text/markdown')))?.headers;
    assert.ok(textHeaders?.some(header => header.key === 'X-Robots-Tag' && header.value === 'noindex'));
    assert.ok(llms.includes(`](${site}${route})`));

    const text = fs.readFileSync(path.join(root, `${file}.md`), 'utf8');
    assert.match(text, /^# /);
    assert.ok(text.includes(`](${site}${canonical})`));
    assert.ok(text.includes(evidence));
    assert.ok(text.includes(download));
    assert.match(text, /^\| --- /m);
    assert.doesNotMatch(text, /googletagmanager|<script\b|<form\b|\]\(\/|\]\(#/i);
  }
});

test('public articles advertise Markdown and retired or noindex copies are removed', t => {
  const root = fixture(t);
  const canonical = '/blog/example.html';
  const article = `<head><link rel="canonical" href="${site}${canonical}"></head><main id="main"><article class="article"><h1>Example article</h1><p><a href="/test.html">Source link</a></p><form>Private input</form></article></main>`;
  const html = write(root, 'blog/example.html', article);
  const retired = write(root, 'blog/retired.md', 'Previously published');
  write(root, 'research/index.html', `<head><link rel="canonical" href="${site}/research/"></head><main id="main"><h1>Research</h1></main>`);
  write(root, 'llms.txt', '# MyRecon\n\n<!-- BEGIN GENERATED BLOG LINKS -->\n<!-- END GENERATED BLOG LINKS -->\n');
  write(root, 'content/blog/example.html', '<!-- {"headline":"Example article","description":"Example description","dateModified":"2026-10-08"} -->');

  buildPublicMarkdown(root);
  const markdown = path.join(root, 'blog/example.md');
  assert.ok(!fs.existsSync(retired));
  assert.match(fs.readFileSync(html, 'utf8'), /<link rel="alternate" type="text\/markdown" href="\/blog\/example\.md">/);
  assert.match(fs.readFileSync(html, 'utf8'), /<link rel="describedby" href="\/llms\.txt">/);
  const text = fs.readFileSync(markdown, 'utf8');
  assert.ok(text.includes(`[Original page](${site}${canonical})`));
  assert.ok(text.includes(`[Source link](${site}/test.html)`));
  assert.ok(!text.includes('Private input'));
  assert.ok(buildLlms(root).includes(`[Markdown](${site}/blog/example.md)`));

  fs.writeFileSync(html, article.replace('</head>', '<meta name="robots" content="noindex"></head>'));
  buildPublicMarkdown(root);
  assert.ok(!fs.existsSync(markdown));
  assert.ok(!buildLlms(root).includes('/blog/example'));
});

test('directory metadata preserves punctuation and decodes one layer of HTML entities', t => {
  const root = fixture(t);
  const file = write(root, 'guide.html', `<title>Accounts &amp; privacy | MyRecon</title>
    <meta content="What's public? Read the owner&#39;s guide to &quot;account &amp; privacy&quot;." name="description">`);
  const { title, desc } = getPageMetadata(file);
  assert.equal(title, 'Accounts & privacy');
  assert.equal(desc, `What's public? Read the owner's guide to "account & privacy".`);
});

const site = 'https://www.myrecon.xyz';
const today = '2026-10-08';
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'myrecon-crawl-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
function write(root, relative, contents) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents, 'utf8');
  return file;
}
function page(route, extra = '') {
  return `<html><head><title>Public resource</title><link href="${site}${route}" rel="canonical">${extra}</head><body>Public content</body></html>`;
}

test('canonical parsing rejects conflicting, private-host and parameter variants', () => {
  const file = path.join(__dirname, '../example.html');
  assert.equal(toUrlPath(file, '<link REL = "alternate canonical" HREF = "https://myrecon.xyz/example.html">'), '/example.html');
  for (const href of ['https://elsewhere.example/example.html', 'https://www.myrecon.xyz:8443/example.html', 'https://user:pass@www.myrecon.xyz/example.html', 'http://www.myrecon.xyz/example.html', '/example.html?q=one&amp;page=two', '/example.html#section', '', 'http://[invalid']) {
    assert.equal(toUrlPath(file, `<link rel="canonical" href="${href}">`), null, href);
  }
  assert.equal(toUrlPath(file, '<link rel="canonical" href="/a.html"><link rel="canonical" href="/b.html">'), null);
  assert.equal(toUrlPath(file, '<link rel="canonical" href="/a.html"><link rel="canonical" href="/a.html">'), '/a.html');
});

test('lastmod uses validated content dates and never a checkout timestamp', () => {
  assert.equal(validDate('2026-02-30', today), '');
  assert.equal(validDate('2026-10-09', today), '');
  assert.equal(validDate('2026-10-07nonsense', today), '');
  assert.equal(validDate('2026-10-07T99:99:99Z', today), '');
  assert.equal(validDate('2026-10-07T12:30:00Z', today), '2026-10-07');
  const root = path.resolve(os.tmpdir(), 'myrecon-date-example');
  const file = path.join(root, 'article.html');
  const options = { root, today, gitDateFor: () => '2026-10-02' };
  const html = page('/article.html', '<script type="application/ld+json">{"datePublished":"2026-09-20","dateModified":"2026-10-08"}</script>');
  assert.equal(lastmod(file, html, new Map([['article.html', '2026-10-04']]), options), '2026-10-08');
  assert.equal(lastmod(file, page('/article.html', '<script type="application/ld+json">{"dateModified":"2026-10-10"}</script>'), new Map(), options), '2026-10-02');
  assert.equal(lastmod(file, '<p>"dateModified":"2026-10-08"</p>', new Map(), { ...options, gitDateFor: () => '' }), '');
});

test('sitemap contains only public canonical documents and XML-escapes URLs', t => {
  const root = fixture(t);
  write(root, 'index.html', page('/'));
  write(root, 'article.html', page('/article.html', '<script type="application/ld+json">{"dateModified":"2026-10-08"}</script>'));
  write(root, 'features.html', page('/features'));
  write(root, 'alias.html', page('/article.html'));
  write(root, 'redirect.html', page('/redirect.html'));
  write(root, 'private.html', page('/private.html', '<meta content = "none" name = "bingbot">'));
  write(root, 'refresh.html', page('/refresh.html', '<meta content="0;url=/" http-equiv = "refresh">'));
  write(root, 'fragment.html', '<p>Fragment</p>');
  write(root, '404.html', page('/404.html'));
  write(root, 'content/source.html', page('/content/source.html'));
  write(root, 'worker-console/index.html', page('/worker-console/'));
  write(root, 'broken.html', page('/missing.html'));
  write(root, 'a&b.html', page('/a&amp;b.html'));
  write(root, 'vercel.json', JSON.stringify({ redirects: [{ source: '/redirect.html', destination: '/article.html' }] }));
  const { entries } = collectEntries({ root, environment: {}, today, gitDateFor: () => '' });
  assert.deepEqual(entries.map(entry => entry.url), ['/', '/a&b.html', '/article.html', '/features']);
  const xml = renderSitemap(entries);
  assert.match(xml, /<loc>https:\/\/www\.myrecon\.xyz\/a&amp;b\.html<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.myrecon\.xyz\/article\.html<\/loc><lastmod>2026-10-08<\/lastmod>/);
  assert.ok(!xml.includes('<loc>https://www.myrecon.xyz/</loc><lastmod>'));
});

test('unchanged sitemap rebuild preserves the child and index artifacts', t => {
  const root = fixture(t);
  write(root, 'index.html', page('/'));
  const options = { root, environment: {}, today, gitDateFor: () => '' };
  buildSitemap(options);
  const targets = ['sitemap.xml', 'sitemap-index.xml', 'sitemap_index.xml', 'sitemap-core.xml', 'sitemap-blog.xml', 'sitemap-breaches.xml', 'sitemap-field-guide.xml', 'sitemap-find.xml', 'sitemap-guides.xml', 'sitemap-privacy.xml', 'sitemap-videos.xml', 'sitemap-vs.xml'].map(name => path.join(root, name));
  for (const target of targets) fs.utimesSync(target, new Date('2020-01-01'), new Date('2020-01-01'));
  const stamps = targets.map(target => fs.statSync(target).mtimeMs);
  buildSitemap(options);
  assert.deepEqual(targets.map(target => fs.statSync(target).mtimeMs), stamps);
  const index = fs.readFileSync(targets[1], 'utf8');
  assert.match(index, /<loc>https:\/\/www\.myrecon\.xyz\/sitemap-core\.xml<\/loc>/);
  assert.equal((index.match(/<loc>/g) || []).length, 1, 'empty sections stay out of the index');
  assert.ok(!index.includes('<lastmod>'));
});

test('legacy sitemap URLs are refreshed from the current canonical inventory', t => {
  const root = fixture(t);
  write(root, 'index.html', page('/'));
  write(root, 'blog/article.html', page('/blog/article.html'));
  write(root, 'blog/old.html', page('/blog/old.html'));
  write(root, 'find/private.html', page('/find/private.html', '<meta name="robots" content="noindex">'));
  write(root, 'vercel.json', JSON.stringify({ redirects: [{ source: '/blog/old.html', destination: '/blog/article.html' }] }));
  write(root, 'sitemap-blog.xml', '<urlset><loc>https://www.myrecon.xyz/blog/old.html</loc></urlset>');
  write(root, 'sitemap_index.xml', 'stale index');
  buildSitemap({ root, environment: {}, today, gitDateFor: () => '' });
  const blog = fs.readFileSync(path.join(root, 'sitemap-blog.xml'), 'utf8');
  const core = fs.readFileSync(path.join(root, 'sitemap-core.xml'), 'utf8');
  const find = fs.readFileSync(path.join(root, 'sitemap-find.xml'), 'utf8');
  assert.match(blog, /\/blog\/article\.html/);
  assert.doesNotMatch(blog, /old\.html/);
  assert.doesNotMatch(core, /\/blog\//);
  assert.doesNotMatch(find, /private\.html/);
  const sitemapUrls = xml => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  const readSitemap = filename => fs.readFileSync(path.join(root, filename), 'utf8');
  const childNames = sitemapUrls(readSitemap('sitemap-index.xml')).map(url => new URL(url).pathname.slice(1));
  assert.deepEqual(childNames, ['sitemap-core.xml', 'sitemap-blog.xml']);
  assert.deepEqual(
    childNames.flatMap(filename => sitemapUrls(readSitemap(filename))).sort(),
    sitemapUrls(readSitemap('sitemap.xml')).sort(),
  );
  assert.equal(fs.readFileSync(path.join(root, 'sitemap_index.xml'), 'utf8'), fs.readFileSync(path.join(root, 'sitemap-index.xml'), 'utf8'));
});

test('llms navigation follows redirects and stays deterministic after article additions', t => {
  const root = fixture(t);
  write(root, 'index.html', page('/'));
  write(root, 'features.html', page('/features'));
  write(root, 'vercel.json', JSON.stringify({ redirects: [{ source: '/old.html', destination: '/features' }] }));
  write(root, 'llms.txt', '# MyRecon\n\n- [Features](https://www.myrecon.xyz/old.html)\n\n<!-- BEGIN GENERATED BLOG LINKS -->\n<!-- END GENERATED BLOG LINKS -->\n');
  for (const [slug, date, title] of [['alpha', '2026-10-01', 'Alpha guide'], ['zeta', '2026-10-08', 'Zeta guide']]) {
    write(root, `content/blog/${slug}.html`, `<!-- ${JSON.stringify({ headline: title, description: 'Public research guide.', dateModified: date })} -->\n<h2>Resource</h2>`);
    write(root, `blog/${slug}.html`, page(`/blog/${slug}.html`));
  }
  const first = buildLlms(root);
  assert.ok(first.includes('[Features](https://www.myrecon.xyz/features)'));
  assert.ok(first.indexOf('Zeta guide') < first.indexOf('Alpha guide'));
  assert.equal(buildLlms(root), first);
  const file = path.join(root, 'llms.txt');
  fs.utimesSync(file, new Date('2020-01-01'), new Date('2020-01-01'));
  buildLlms(root);
  assert.equal(fs.statSync(file).mtimeMs, Date.parse('2020-01-01'));
});

test('all named and future crawlers share public access and protected-path rules', () => {
  const robots = fs.readFileSync(path.resolve(__dirname, '../robots.txt'), 'utf8');
  const groups = [];
  let current = null;
  for (const rawLine of robots.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    if (!line) continue;
    const match = line.match(/^(User-agent|Allow|Disallow|Sitemap):\s*(.*)$/i);
    assert.ok(match, 'Unexpected robots.txt directive: ' + line);
    const [, directive, value] = match;
    if (directive.toLowerCase() === 'sitemap') continue;
    if (directive.toLowerCase() === 'user-agent') {
      if (!current || current.rules.length) { current = { agents: [], rules: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase());
    } else current.rules.push([directive.toLowerCase(), value]);
  }
  assert.equal(groups.length, 1, 'A new named group must not lose shared exclusions');
  const group = groups[0];
  assert.ok(group.agents.includes('*'));
  for (const agent of ['OAI-SearchBot', 'GPTBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'ClaudeBot', 'anthropic-ai', 'Googlebot', 'Google-Extended', 'Google-CloudVertexBot', 'Gemini-Deep-Research', 'bingbot', 'Applebot', 'Applebot-Extended', 'PerplexityBot', 'Perplexity-User', 'DuckAssistBot', 'DeepSeekBot', 'MistralAI-User', 'cohere-ai', 'AI2Bot', 'Amazonbot', 'Amzn-SearchBot', 'Amzn-User', 'Meta-WebIndexer', 'Meta-ExternalAgent', 'Meta-ExternalFetcher', 'CCBot']) {
    assert.ok(group.agents.includes(agent.toLowerCase()), agent);
  }
  for (const route of ['/api/', '/content/', '/worker-console/']) assert.ok(group.rules.some(([type, value]) => type === 'disallow' && value === route), route);
  assert.ok(group.rules.some(([type, value]) => type === 'allow' && value === '/'));
  assert.ok(!group.rules.some(([type, value]) => type === 'disallow' && (value === '/' || value.includes('?'))));
  assert.deepEqual(robots.match(/^Sitemap:.*$/gm), ['Sitemap: https://www.myrecon.xyz/sitemap-index.xml']);
});

test('recently revised public collections retain their content dates without Git', () => {
  const root = path.resolve(__dirname, '..');
  for (const [filename, minimum] of [
    ['about.html', '2026-11-29'],
    ['blog/index.html', '2026-11-28'],
    ['breaches/index.html', '2026-11-22'],
    ['breaches/case-files/index.html', '2026-11-29'],
  ]) {
    const file = path.join(root, filename);
    const html = fs.readFileSync(file, 'utf8');
    const date = lastmod(file, html, new Map(), { root, gitDateFor: () => '' });
    assert.ok(date >= minimum, filename + ' lost its published revision date');
  }
});

test('case-file question links resolve to sections in the incident reports', () => {
  const cases = path.resolve(__dirname, '../breaches/case-files');
  const index = fs.readFileSync(path.join(cases, 'index.html'), 'utf8');
  const chooser = index.match(/<section\b[^>]*aria-labelledby="find-cases-by-question"[^>]*>([\s\S]*?)<\/section>/);
  assert.ok(chooser, 'The public case-file index needs its question links');
  const links = [...chooser[1].matchAll(/href="\/breaches\/case-files\/([-\w]+\.html)#([-\w]+)"/g)];
  assert.equal(links.length, 8);
  for (const [, file, section] of links) {
    const article = fs.readFileSync(path.join(cases, file), 'utf8');
    assert.ok(article.includes('id="' + section + '"'), file + '#' + section);
  }
});

test('the agent discovery manifest advertises the read-only public breach catalogue', () => {
  const frontend = path.resolve(__dirname, '..');
  const manifestPath = '/.well-known/ard.json';
  const manifest = JSON.parse(fs.readFileSync(path.join(frontend, manifestPath.slice(1)), 'utf8'));
  assert.equal(manifest.entries.length, 1);
  const [entry] = manifest.entries;
  assert.equal(entry.identifier, 'urn:air:www.myrecon.xyz:api:public-breach-metadata');
  assert.equal(entry.url, site + '/data/v1/openapi.json');
  assert.equal(entry.type, 'application/json');
  assert.ok(entry.representativeQueries.length >= 2 && entry.representativeQueries.length <= 5);
  const config = JSON.parse(fs.readFileSync(path.join(frontend, 'vercel.json'), 'utf8'));
  const homepageHeaders = config.headers.filter(rule => rule.source === '/').flatMap(rule => rule.headers);
  assert.ok(homepageHeaders.some(header => header.key.toLowerCase() === 'link' && header.value === '<' + manifestPath + '>; rel="ard"'));
  assert.ok(fs.readFileSync(path.join(frontend, 'index.html'), 'utf8').includes('<link rel="ard" href="' + manifestPath + '">'));
  assert.ok(fs.readFileSync(path.join(frontend, 'llms.txt'), 'utf8').includes('](' + site + manifestPath + ')'));
  const { buildOpenApi } = require('../scripts/breach-api-openapi');
  const api = buildOpenApi(site, 1);
  assert.deepEqual(api.servers.map(server => server.url), [site + '/data/v1']);
  assert.ok(Object.keys(api.paths).length > 0);
  for (const operations of Object.values(api.paths)) assert.deepEqual(Object.keys(operations), ['get']);
});

test('llm.txt matches llms.txt, vercel.json allows indexing them, and new pages appear in sitemap.xml', () => {
  const root = path.resolve(__dirname, '..');
  const llms = fs.readFileSync(path.join(root, 'llms.txt'), 'utf8');
  const llm = fs.readFileSync(path.join(root, 'llm.txt'), 'utf8');
  assert.equal(llm, llms, 'llm.txt must match llms.txt byte-for-byte');

  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  for (const route of ['/llms.txt', '/llm.txt']) {
    const rule = config.headers.find(r => r.source === route);
    assert.ok(rule, `vercel.json should configure headers for ${route}`);
    assert.ok(rule.headers.some(h => h.key === 'Content-Type' && h.value === 'text/plain; charset=utf-8'), `${route} needs text/plain Content-Type`);
    assert.ok(!rule.headers.some(h => h.key.toLowerCase() === 'x-robots-tag' && /noindex/i.test(h.value)), `${route} must not send X-Robots-Tag: noindex`);
  }
  assert.ok(!config.headers.some(r => r.source === '/llms-full.txt'), 'dead /llms-full.txt header rule must stay removed');

  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  for (const route of [
    '/cli.html',
    '/desktop-app.html',
    '/field-guide/',
    '/blog/subdomain-discovery-and-wayback-osint.html',
    '/blog/cross-platform-identity-correlation.html',
    '/blog/geolocation-and-photo-gps-osint.html',
  ]) {
    assert.ok(sitemap.includes(`<loc>${site}${route}</loc>`), `${route} missing from sitemap.xml`);
  }
});
