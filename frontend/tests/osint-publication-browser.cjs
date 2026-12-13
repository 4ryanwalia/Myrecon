const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { readArticles } = require('../scripts/build-blog');
const { available, localize } = require('../scripts/localize-photos');
const root = path.resolve(__dirname, '..');
const output = path.resolve(root, '../output/osint-release');
const articles = readArticles().filter(article => article.datePublished === '2026-10-08');
// The original ranking and reverse-username articles were consolidated.
// Check their current destinations and the ten remaining article pages.
const ranking = '/blog/best-free-osint-tools-for-investigators.html';
const replacement = '/reverse-username-lookup.html';
const routes = ['/', '/blog/', '/username-checker.html', ranking, replacement, ...articles.map(article => `/blog/${article.slug}.html`)];
const photos = available();
const base = process.env.MYRECON_PUBLICATION_URL;
fs.mkdirSync(output, {recursive:true});
const server = http.createServer((req, res) => {
  const route = new URL(req.url, 'http://localhost').pathname;
  let file = path.resolve(root, `.${route}`);
  if (route.endsWith('/')) file = path.join(file, 'index.html');
  else if (!path.extname(file)) file += '.html';
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {res.writeHead(404).end(); return;}
  const type = {'.html':'text/html', '.js':'application/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp', '.mp4':'video/mp4', '.vtt':'text/vtt', '.json':'application/json'}[path.extname(file)];
  if (type) res.setHeader('Content-Type', type);
  const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  if (range) {
    const size = fs.statSync(file).size;
    const start = Number(range[1]);
    const end = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1);
    if (start >= size || end < start) { res.writeHead(416, {'Content-Range':`bytes */${size}`}).end(); return; }
    res.writeHead(206, {'Content-Range':`bytes ${start}-${end}/${size}`, 'Accept-Ranges':'bytes', 'Content-Length':end - start + 1});
    fs.createReadStream(file, {start,end}).pipe(res);
    return;
  }
  res.end(fs.readFileSync(file));
});
(async () => {
  if (!base) await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({channel:'chrome', headless:true});
  try {
    assert.equal(articles.length, 10);
    const origin = base || `http://127.0.0.1:${server.address().port}`;
    for (const width of [375, 1280]) {
      const page = await browser.newPage({viewport:{width,height:900}});
      if (!base) await page.route('**/*', route => {
        const src = new URL(route.request().url());
        if (src.origin === origin) return route.continue();
        // Match the build's photo localization using only checked-in files.
        const asset = new URL(localize(src.href, photos, origin));
        if (/^\/assets\/img\/photos\/photo-[\w-]+\.jpg$/.test(asset.pathname)) {
          return route.fulfill({path:path.join(root, asset.pathname), contentType:'image/jpeg'});
        }
        return route.abort();
      });
      await page.route(/googletagmanager\.com|google-analytics\.com|analytics\.google\.com|googlesyndication\.com|doubleclick\.net/, route => route.abort());
      for (const route of routes) {
        const response = await page.goto(origin + route, {waitUntil:'domcontentloaded'});
        assert.equal(response.status(), 200, route);
        await page.evaluate(() => document.fonts.ready);
        assert.equal(await page.locator('h1').count(), 1, route);
        assert.ok(await page.locator('h1').isVisible(), route);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), `horizontal overflow ${width} ${route}`);
        const schemas = await page.locator('script[type="application/ld+json"]').allTextContents();
        schemas.forEach(schema => JSON.parse(schema));
        if (route.startsWith('/blog/') && route !== '/blog/') {
          const introduction = page.locator('main article > .lead');
          assert.ok(await introduction.isVisible(), route);
          assert.ok((await introduction.innerText()).trim().length > 0);
          assert.ok(await page.locator('.blog-toc a').count() > 0, route);
          assert.ok(await introduction.evaluate(el =>
            !!(el.compareDocumentPosition(document.querySelector('.blog-toc')) & Node.DOCUMENT_POSITION_FOLLOWING)),
            `answer must precede contents ${route}`);
          for (const link of await page.locator('.blog-toc a').all()) {
            const href = await link.getAttribute('href');
            assert.equal(await page.locator(href).count(), 1, `${route} ${href}`);
          }
          for (const table of await page.locator('main table').all()) {
            assert.equal(await table.locator('caption').count(), 1, `${route}: accessible table caption`);
            assert.ok(await table.locator('th').count() > 0, `${route}: table headers`);
          }
          const photo = page.locator('main .story-photo img');
          assert.equal(await photo.count(), 1, route);
          await photo.scrollIntoViewIfNeeded();
          await photo.evaluate(image => image.decode());
          assert.equal(await photo.getAttribute('width'), '1200', route);
          assert.ok(await photo.evaluate(image => image.naturalWidth >= 400 && image.alt.trim().length > 0), `${route}: photo loaded`);
          assert.ok(await page.locator('main .story-photo figcaption a').isVisible(), route);
          assert.equal(await page.locator('.blog-explainer video').count(), 0, route);
          if (route === ranking) {
            assert.equal(await page.locator('main a[href="/videos/top-10-osint-tools.html"]').count(), 0);
            const list = schemas.map(schema => JSON.parse(schema)).find(schema => schema['@type'] === 'ItemList');
            assert.equal(list.numberOfItems, 5);
            assert.equal(list.itemListElement[1].item.name, 'MyRecon');
            assert.ok(await page.getByRole('heading', {name: /^2\. MyRecon/}).isVisible());
            assert.match(await page.locator('main').innerText(), /Publisher disclosure/);
            await page.screenshot({path:path.join(output, `current-ranking-${base ? 'live' : 'local'}-${width}-viewport.png`)});
            await page.screenshot({path:path.join(output, `current-ranking-${base ? 'live' : 'local'}-${width}.png`),fullPage:true});
            continue;
          }
          const watchLink = page.locator('.blog-explainer a').first();
          assert.equal(await watchLink.getAttribute('href'), route.replace('/blog/', '/videos/'), route);
          assert.ok(await watchLink.isVisible(), `${route}: dedicated watch page link`);
          if (route === '/blog/instagram-username-search.html') {
            await page.locator('.blog-explainer').screenshot({path:path.join(output, `article-video-${base ? 'live' : 'local'}-${width}.png`)});
            await photo.screenshot({path:path.join(output, `article-photo-${base ? 'live' : 'local'}-${width}.png`)});
          }
        }
        if (route === replacement) {
          assert.ok(await page.locator('main a[href="/videos/reverse-username-search.html"]').first().isVisible());
        }
      }
      // Playback belongs on the watch page. Sample one local video at each width.
      if (!base) {
        await page.goto(origin + '/videos/instagram-username-search.html');
        const video = page.locator('video.watch-video');
        assert.ok(await video.isVisible());
        assert.equal(await video.locator('track[kind="captions"][srclang="en"]').count(), 1);
        assert.ok(await page.getByRole('heading', { name: 'Video transcript' }).isVisible());
        await video.evaluate(el => { el.muted = true; return el.play(); });
        await page.waitForFunction(() => document.querySelector('video').currentTime > 0);
        assert.equal(await video.evaluate(el => { el.pause(); return Math.round(el.duration); }), 32);
      }
      await page.close();
    }
    console.log(`Verified ${routes.length} routes at 375px and 1280px, including article photos, headings, watch links and overflow.`);
    if (!base) console.log('Verified a local 32-second watch page video starts playback with a caption track and visible transcript heading.');
  } finally {await browser.close(); if (!base) server.close();}
})().catch(error => {console.error(error); server.close(); process.exitCode=1;});
