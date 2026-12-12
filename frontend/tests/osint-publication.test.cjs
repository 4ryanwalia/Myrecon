const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateArticle, articleContent, readArticles } = require('../scripts/build-blog');
const root = path.resolve(__dirname, '..');
const site = 'https://www.myrecon.xyz';
// Two of the original twelve articles were consolidated. Keep checking the
// original entry points, the canonical replacements and all twelve videos.
const consolidated = {
  'top-10-osint-tools': '/blog/best-free-osint-tools-for-investigators.html',
  'reverse-username-search': '/reverse-username-lookup.html',
};

test('article metadata cannot advertise invisible answers or tools', () => {
  const meta = { title: 'Example', headline: 'Example', description: 'Example', category: 'Example', datePublished: '2026-10-08', dateModified: '2026-10-08' };
  const body = '<h2>Visible question?</h2><p>Visible answer.</p>';
  validateArticle({ ...meta, faq: [{question:'Visible question?', answer:'Visible answer.'}] }, body, 'fixture');
  assert.throws(() => validateArticle({ ...meta, faq: [{question:'Visible question?', answer:'Invented answer.'}] }, body, 'fixture'), /match visible/);
  assert.throws(() => validateArticle({ ...meta, tools: [{name:'Invisible tool', url:'https://example.com', description:'Example'}] }, body, 'fixture'), /match visible/);
  assert.throws(() => validateArticle({ ...meta, dateModified:'2026-10-07' }, body, 'fixture'), /precedes publication/);
  assert.throws(() => validateArticle({ ...meta, datePublished:'2026-02-30' }, body, 'fixture'), /invalid datePublished/);
});

test('section links resolve when headings repeat or already have IDs', () => {
  const {content, toc} = articleContent('<h2 id="sources">Sources</h2><h2>Sources</h2><h2>Sources</h2>');
  const ids = [...content.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, 3);
  for (const [, id] of toc.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(id));
});

test('reviewed articles are published with matching canonical, FAQ and date data', () => {
  const articles = readArticles().filter(article => article.datePublished === '2026-10-08');
  const original = Object.keys(require('../content/blog-media.json')).sort();
  assert.equal(original.length, 12);
  assert.deepEqual([...articles.map(a => a.slug), ...Object.keys(consolidated)].sort(), original);
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  const hub = fs.readFileSync(path.join(root, 'blog/index.html'), 'utf8');
  const titles = new Set();
  for (const [slug, destination] of Object.entries(consolidated)) {
    const source = '/blog/' + slug + '.html';
    const rule = require('../vercel.json').redirects.find(r => r.source === source && !r.has);
    assert.equal(rule?.permanent, true, source);
    assert.equal(rule.destination, destination);
    assert.ok(!sitemap.includes('<loc>' + site + source + '</loc>'));
    assert.ok(sitemap.includes('<loc>' + site + destination + '</loc>'));
    const replacement = fs.readFileSync(path.join(root, destination), 'utf8');
    assert.equal([...replacement.matchAll(/<h1\b/g)].length, 1);
    assert.ok(replacement.includes('rel="canonical" href="' + site + destination + '"'));
  }
  for (const article of articles) {
    const html = fs.readFileSync(path.join(root, 'blog', `${article.slug}.html`), 'utf8');
    assert.equal([...html.matchAll(/<h1\b/g)].length, 1, article.slug);
    assert.ok(html.includes(`rel="canonical" href="${article.url}"`), article.slug);
    assert.ok(sitemap.includes(`<loc>${article.url}</loc>`), article.slug);
    assert.ok(hub.includes(`href="/blog/${article.slug}.html"`), article.slug);
    assert.ok(html.includes('2026-10-08'), article.slug);
    assert.ok(html.includes('class="blog-toc"'), article.slug);
    assert.ok(!titles.has(article.title), article.slug);
    titles.add(article.title);
    const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
    const schema = schemas.find(value => value['@type'] === 'Article');
    assert.equal(schema.mainEntityOfPage, article.url);
    assert.equal(schema.dateModified, article.dateModified);
    if (article.faq?.length) {
      const faq = schemas.find(value => value['@type'] === 'FAQPage');
      assert.equal(faq.mainEntity.length, article.faq.length);
      assert.deepEqual(faq.mainEntity.map(item => item.acceptedAnswer.text), article.faq.map(item => item.answer));
    }
  }
});

test('the current editorial list matches visible ordering and discloses the publisher', () => {
  const html = fs.readFileSync(path.join(root, consolidated['top-10-osint-tools']), 'utf8');
  const list = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1])).find(value => value['@type'] === 'ItemList');
  assert.equal(list.numberOfItems, 5);
  assert.deepEqual(list.itemListElement.map(x => x.item.name),
    ['Sherlock', 'MyRecon', 'Maigret', 'SpiderFoot', 'Have I Been Pwned']);
  for (const [i, entry] of list.itemListElement.entries()) {
    assert.equal(entry.position, i + 1);
    assert.ok(html.includes(String(i + 1) + '. ' + entry.item.name));
  }
  assert.match(html, /publisher|publish.*MyRecon/i);
  assert.match(html, /not an independent|not.*performance ranking|not.*benchmark/i);
  assert.match(html, /Publisher disclosure:<\/strong> MyRecon publishes this list and ranks itself second/);
});

test('new article media matches visible content and appears in the sitemap', () => {
  const media = JSON.parse(fs.readFileSync(path.join(root, 'content/blog-media.json')));
  assert.equal(Object.keys(media).length, 12);
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  assert.equal([...sitemap.matchAll(/<video:video>/g)].length, Object.keys(media).length, "only dedicated watch pages advertise video indexing");
  // Guide illustrations also publish image entries; article media must be among them.
  assert.ok([...sitemap.matchAll(/<image:image>/g)].length >= Object.keys(media).length);
  for (const [slug, item] of Object.entries(media)) {
    const article = fs.readFileSync(consolidated[slug] ? path.join(root, consolidated[slug]) : path.join(root, 'blog', `${slug}.html`), 'utf8');
    assert.ok(!article.includes('<video ') && !article.includes('VideoObject'));
    // The archived top-ten video links forward to a new five-tool edition.
    // The current list must not advertise that earlier ranking as its own.
    if (slug === 'top-10-osint-tools') {
      assert.ok(fs.readFileSync(path.join(root, 'videos/index.html'), 'utf8').includes('/videos/top-10-osint-tools.html'));
    } else assert.ok(article.includes(`/videos/${slug}.html`));
    const html = fs.readFileSync(path.join(root, 'videos', `${slug}.html`), 'utf8');
    const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(match => { const data = JSON.parse(match[1]); return data['@graph'] || [data]; });
    if (consolidated[slug]) assert.ok(html.includes('href="' + consolidated[slug] + '">Read the full guide'));
    const video = schemas.find(value => value['@type'] === 'VideoObject');
    assert.equal(video.name, item.title);
    assert.equal(video.contentUrl, `${site}/assets/media/blog/${slug}.mp4`);
    assert.ok(sitemap.includes(`<video:content_loc>${video.contentUrl}</video:content_loc>`));
    assert.equal(video.duration, 'PT32S');
    assert.ok(html.includes('preload="metadata"'));
    assert.ok(!/<video[^>]*\bautoplay\b/.test(html));
    const captions = fs.readFileSync(path.join(root, 'assets/media/blog', `${slug}.vtt`), 'utf8');
    for (const [heading, text] of item.steps) {
      assert.ok(video.transcript.includes(heading) && captions.includes(heading));
      assert.ok(video.transcript.includes(text) && captions.includes(text));
    }
  }
});

test('homepage is identical to its pre-SEO version and tools were not edited', () => {
  const {execFileSync} = require('node:child_process');
  const baseline = execFileSync('git', ['show', '92ff85bb:frontend/index.html'], {cwd:root});
  assert.ok(baseline.equals(execFileSync('git', ['show', 'bb7b8960:frontend/index.html'], {cwd:root})), 'homepage must remain unchanged');
  const changedTools = execFileSync('git', ['diff', 'dbdea313', 'bb7b8960', '--name-only', '--', 'frontend/assets/js', 'frontend/assets/css/styles.css', 'frontend/assets/css/fx.css', 'frontend/deep-search.html', 'frontend/pricing.html', 'backend'], {cwd:path.resolve(root, '..'), encoding:'utf8'});
  assert.equal(changedTools.trim(), '');
});
