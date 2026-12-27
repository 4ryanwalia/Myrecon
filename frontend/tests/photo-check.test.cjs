// Photo Search is MyOSINT only and stays out of a build until it is switched on.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const dir = 'scripts/site-variants/myosint/';
const photo = require('../' + dir + 'photo-check.cjs');
const { workspacePage } = require('../' + dir + 'workspace.cjs');
const { pricingPage } = require('../' + dir + 'pricing.cjs');
const switched = (value, fn) => {
  const before = process.env.PHOTO_CHECK_PAGE;
  if (value) process.env.PHOTO_CHECK_PAGE = value; else delete process.env.PHOTO_CHECK_PAGE;
  try { return fn(); } finally {
    if (before === undefined) delete process.env.PHOTO_CHECK_PAGE; else process.env.PHOTO_CHECK_PAGE = before;
  }
};
const page = photo.photoCheckPage(read('exif-viewer.html'));

test('nothing about Photo Search is published while it is switched off', () => {
  const pages = ['index.html', 'privacy.html', 'deep-search.html'];
  switched('false', () => {
    assert.equal(photo.enabled(), false);
    for (const file of pages) assert.doesNotMatch(workspacePage(read(file), '/' + file), /photo-check|photo-search|photo search|toolPhoto/i);
    const home = read(dir + 'home.css');
    assert.equal(photo.homeStyles(home), home);
  });
  switched('true', () => {
    const home = workspacePage(read('index.html'), '/index.html');
    assert.match(home, /<a href="\/photo-search\.html">Photo Search<\/a>/);
    assert.match(home, /id="tab-deepsearch"[\s\S]*?id="tab-photo"[\s\S]*?id="tab-domain"/);
    assert.equal((home.match(/id="toolPhoto" hidden/g) || []).length, 1);
    assert.match(photo.homeStyles(read(dir + 'home.css')), /repeat\(15,/);
    assert.match(workspacePage(read('exif-viewer.html'), '/exif-viewer.html'), /<a href="\/photo-search\.html">Photo Search<\/a> finds public pages/);
    assert.match(photo.sitemap(read('sitemap-core.xml')), /\/photo-search\.html<\/loc><lastmod>2026-12-27/);
    const pricing = photo.pricingText(pricingPage(workspacePage(read('pricing.html'), '/pricing.html')));
    assert.match(pricing, /<li><a href="\/photo-search\.html">Photo Search<\/a>/);
    assert.match(pricing, /plus Deep Search and Photo Search/);
    // Photo Search is not unlimited, so nothing may call all of Pro unlimited.
    assert.doesNotMatch(pricing + read('assets/js/subscriptions.js'), /unlimited Pro\b/i);
    const privacy = workspacePage(read('privacy.html'), '/privacy.html');
    assert.match(privacy, /SerpApi<\/strong> and <strong>Google Lens<\/strong> \(Photo Search, Pro\)/);
    assert.match(privacy, /SerpApi<\/strong> \(optional, when configured\)/);
  });
});

test('the original site never mentions it', () => {
  for (const file of ['index.html', 'pricing.html', 'privacy.html', 'sitemap-core.xml', 'assets/js/app.js']) {
    assert.doesNotMatch(read(file), /photo-check|photo-search/i, file);
  }
});

test('the page keeps the site shell, can be found in search and explains what it cannot do', () => {
  assert.match(page, /<header class="nav">/);
  assert.match(page, /<footer class="site-footer">/);
  assert.match(page, /<meta name="robots" content="index, follow/);
  assert.match(page, /<link rel="canonical" href="https:\/\/www\.myosintapp\.com\/photo-search\.html">/);
  assert.doesNotMatch(page, /exif-viewer|EXIF|ld\+json|android-promo|promo-rail/);
  assert.equal((page.match(/<main\b/g) || []).length, 1);
  assert.equal((page.match(/<h1>/g) || []).length, 1);
  for (const text of ['SerpApi', 'Google Lens', 'does not recognize faces', 'It does not tell you who runs the account']) assert.ok(page.includes(text), text);
  const source = ['photo-check.cjs', 'photo-check.js', 'photo-check.css'].map(file => read(dir + file)).join('\n');
  assert.doesNotMatch(source, /\u2014|\u2013/);
  assert.doesNotMatch(source, /photo check(?!\.)|a month|per week|once a week|every 7 days/i);
  assert.doesNotMatch(read(dir + 'photo-check.js'), /localStorage|sessionStorage|innerHTML|api_key/);
});

// ---- in a real browser, with a fake API --------------------------------
const row = (i, extra = {}) => ({ kind: 'web', title: `Page ${i}`, url: `https://example.com/${i}`, site: 'example.com',
  source: 'Example', date: null, handle: null, thumbnail: null, ...extra });
const WEEK = 7 * 86400;
const found = {
  matches: [row(1, { kind: 'profile', title: '<img src=x onerror=alert(1)>', url: 'https://x.com/sam', site: 'x.com', handle: 'sam' }),
    row(2, { kind: 'social', url: 'javascript:alert(1)' }), ...Array.from({ length: 20 }, (_, i) => row(i + 10))],
  counts: { profile: 1, social: 1, web: 45 }, total: 47, allowance: { allowed: true, unlimited: false, wait_seconds: WEEK },
};

async function open(browser, { access, post, user = { uid: 'u1' }, motion = 'reduce', width = 390, home = false }) {
  const tab = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: motion });
  const sent = [], errors = [], asked = [];
  tab.on('pageerror', error => errors.push(error.message));
  await tab.route('**/*', async route => {
    const request = route.request();
    if (request.url() === 'https://www.myosintapp.com/photo-search.html') {
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><body>${home ? '<div class="pc-home" id="toolPhoto">' : ''}${page.match(/<main[\s\S]*<\/main>/)[0]}${home ? '</div>' : ''}
        <script>window.MYRECON = { apiBase: '' }; window.MyReconAccount = { enabled: true, ready: Promise.resolve(),
          state: () => ({ user: ${JSON.stringify(user)} }), authHeaders: async () => (${user ? "{ Authorization: 'Bearer t' }" : '{}'}),
          onChange() {}, friendly: () => '', signIn: async () => { window.signedIn = true; } };</script></body></html>` });
    }
    if (!request.url().endsWith('/api/photo-check')) return route.abort();
    if (request.method() === 'GET') asked.push(request.url());
    if (request.method() === 'GET') return route.fulfill({ status: access.status || 200, json: access });
    sent.push({ type: request.headers()['content-type'], auth: request.headers().authorization, body: request.postDataBuffer() });
    return route.fulfill({ status: post.status || 200, json: post });
  });
  await tab.goto('https://www.myosintapp.com/photo-search.html');
  await tab.addStyleTag({ content: read('assets/css/styles.css') + read(dir + 'shared.css') + read(dir + 'photo-check.css') });
  await tab.addScriptTag({ content: read(dir + 'photo-check.js') });
  return { tab, sent, errors, asked };
}
const picture = path.join(root, 'assets/img/photos/photo-1526374965328-7f61d4dc18c5-1200.jpg');
const paid = { allowed: true, unlimited: false, wait_seconds: 0 };
const tester = { allowed: true, unlimited: true, wait_seconds: 0, site_searches_left: 50 };

test('Photo check in the browser', async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());

  await t.test('guests, free accounts and a switched-off API never see the upload form', async () => {
    const cases = [
      [{ access: {}, user: null }, 'See where your photo appears online', ['#pcSignIn', '#pcPlans']],
      [{ access: { allowed: false, reason: 'upgrade_required' } }, 'See where your photo appears online', ['#pcPlans']],
      [{ access: { status: 404 } }, 'Photo Search is not available right now', []],
      [{ access: { status: 500 } }, 'We could not check your account', ['#pcRetry']],
    ];
    for (const [options, title, buttons] of cases) {
      const { tab, errors } = await open(browser, options);
      await tab.waitForFunction(text => document.getElementById('pcAccessTitle').textContent === text, title);
      assert.equal(await tab.locator('#pcForm').isVisible(), false);
      assert.deepEqual(await tab.locator('.pc-actions > :visible').evaluateAll(nodes => nodes.map(node => '#' + node.id)), buttons);
      assert.deepEqual(errors, []);
      await tab.close();
    }
  });

  await t.test('a paid check sends one small JPEG and shows safe, grouped results', async () => {
    const { tab, sent, errors } = await open(browser, { access: paid, post: found });
    await tab.locator('#pcForm').waitFor();
    assert.equal(await tab.locator('#pcRun').isDisabled(), true);
    await tab.setInputFiles('#pcFile', picture);
    await tab.locator('#pcRun:enabled').waitFor();
    await tab.locator('#pcRun').dblclick();
    await tab.locator('.pc-results h2').waitFor();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].type, 'image/jpeg');
    assert.equal(sent[0].auth, 'Bearer t');
    assert.ok(sent[0].body.length < 500000 && sent[0].body.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])));
    assert.equal(await tab.locator('.pc-results h2').textContent(), '47 pages show this photo');
    assert.equal(await tab.locator('.pc-title').first().textContent(), '<img src=x onerror=alert(1)>');
    assert.equal(await tab.locator('.pc-results a[href^="javascript"]').count(), 0);
    assert.equal(await tab.locator('a[href="/#tool=username&q=sam"]').count(), 1);
    assert.equal(await tab.locator('.pc-group').last().locator('.pc-item').count(), 12);
    await tab.getByRole('button', { name: 'Show 8 more' }).click();
    assert.equal(await tab.locator('.pc-group').last().locator('.pc-item').count(), 20);
    assert.equal(await tab.getByText('Showing the first 20 of 45.').isVisible(), true);
    assert.equal(await tab.locator('#pcRun').isDisabled(), true);
    assert.match(await tab.locator('#pcLeft').textContent(), /^7 days left until your next photo search/);
    assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    await tab.close();
  });

  await t.test('after a search the wait is counted down, and there is no button that cannot work', async () => {
    const { tab, sent, errors } = await open(browser, { access: paid,
      post: { matches: [], counts: {}, total: 0, allowance: { ...paid, wait_seconds: WEEK } } });
    await tab.locator('#pcForm').waitFor();
    assert.equal(await tab.locator('#pcLeft').textContent(), '1 photo search ready');
    await tab.setInputFiles('#pcFile', picture);
    await tab.locator('#pcRun:enabled').click();
    await tab.getByText('No public copies found').waitFor();
    assert.equal(await tab.locator('#pcLeft').textContent(), '7 days left until your next photo search.');
    assert.equal(await tab.locator('#pcError').isVisible(), false);
    assert.equal(await tab.locator('.pc-results button').count(), 0);
    assert.match(await tab.locator('.pc-results').textContent(), /Next time, pick the square part/);
    await tab.locator('[name=pcPart][value=crop]').check();
    assert.equal(await tab.locator('#pcRun').isDisabled(), true);
    assert.equal(sent.length, 1);
    assert.deepEqual(errors, []);
    await tab.close();
  });

  await t.test('someone who comes back early sees how long is left', async () => {
    for (const [wait_seconds, title] of [[WEEK, '7 days'], [3 * 86400 + 60, '4 days'], [86401, '2 days'], [7201, '3 hours'], [60, '1 hour']]) {
      const { tab, errors } = await open(browser, { access: { ...paid, wait_seconds } });
      await tab.getByText(`${title} left until your next photo search`).waitFor();
      assert.match(await tab.locator('#pcAccessNote').textContent(), /^It opens on \w+/);
      assert.equal(await tab.locator('#pcForm').isVisible(), false);
      assert.equal(await tab.locator('.pc-actions > :visible').count(), 0);
      assert.deepEqual(errors, []);
      await tab.close();
    }
  });

  await t.test('the home page asks nothing until the tab is opened', async () => {
    const { tab, asked, errors } = await open(browser, { access: paid, home: true });
    await tab.waitForTimeout(300);
    assert.deepEqual(asked, []);
    await tab.evaluate(() => { window.MyOsintPhoto.select(false); window.MyOsintPhoto.select(true); window.MyOsintPhoto.select(true); });
    await tab.locator('#pcForm').waitFor();
    assert.equal(asked.length, 1);
    assert.deepEqual(errors, []);
    await tab.close();
  });

  await t.test('with smooth scrolling, the results heading stops below the sticky menu', async () => {
    const { tab } = await open(browser, { access: paid, post: found, motion: 'no-preference' });
    await tab.locator('#pcForm').waitFor();
    await tab.setInputFiles('#pcFile', picture);
    await tab.locator('#pcRun:enabled').click();
    await tab.locator('.pc-results h2').waitFor();
    // The phone menu is 64px tall and the page leaves 20px under it. Any other number means
    // something above the results changed size after the scroll.
    const wanted = await tab.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.pc-results')).scrollMarginTop));
    // On a busy computer the scroll can start late, so wait for it to arrive and then stay there.
    const top = await tab.evaluate(async wanted => {
      const read = () => document.querySelector('.pc-results h2').getBoundingClientRect().top;
      const end = Date.now() + 8000;
      for (let there = 0; there < 5 && Date.now() < end;) {
        await new Promise(resolve => setTimeout(resolve, 100));
        there = Math.abs(read() - wanted) <= 2 ? there + 1 : 0;
      }
      return read();
    }, wanted);
    assert.ok(Math.abs(top - wanted) <= 2, `heading is ${top}px from the top, expected ${wanted}px`);
    await tab.close();
  });

  await t.test('nothing found is worded as unknown, and a refusal keeps the photo for a retry', async () => {
    const none = await open(browser, { access: paid, post: { matches: [], counts: {}, total: 0 } });
    await none.tab.locator('#pcForm').waitFor();
    await none.tab.setInputFiles('#pcFile', picture);
    await none.tab.locator('#pcRun:enabled').click();
    await none.tab.getByText('No public copies found').waitFor();
    assert.match(await none.tab.locator('.pc-results').textContent(), /does not prove the photo is not online/);
    assert.equal(await none.tab.locator('#pcRun').isDisabled(), true);
    await none.tab.close();
    const down = await open(browser, { access: paid, post: { status: 503, code: 'photo_searches_used_up', error: 'All used.' } });
    await down.tab.locator('#pcForm').waitFor();
    await down.tab.setInputFiles('#pcFile', picture);
    await down.tab.locator('#pcRun:enabled').click();
    await down.tab.locator('#pcError').waitFor();
    assert.match(await down.tab.locator('#pcError').textContent(), /All used\. Open Google Images/);
    assert.equal(await down.tab.locator('#pcRun').isEnabled(), true);
    await down.tab.close();
  });

  await t.test('after nothing is found, a square part can be moved, resized and searched once', async () => {
    const { tab, sent, errors } = await open(browser, { access: tester, post: { matches: [], counts: {}, total: 0 } });
    const size = body => tab.evaluate(async data => {
      const bitmap = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + data)).blob());
      return [bitmap.width, bitmap.height];
    }, body.toString('base64'));
    const box = () => tab.locator('#pcFrame').evaluate(node => ['left', 'top', 'width'].map(key => parseFloat(node.style[key])));
    await tab.locator('#pcForm').waitFor();
    await tab.setInputFiles('#pcFile', picture);
    await tab.locator('#pcRun:enabled').click();
    await tab.getByRole('button', { name: 'Search a square part of it' }).click();
    assert.equal(await tab.locator('#pcFrame').evaluate(node => node === document.activeElement), true);
    const start = await box();
    await tab.keyboard.press('ArrowLeft');
    assert.ok((await box())[0] < start[0]);
    const at = await tab.locator('#pcFrame').boundingBox();
    await tab.mouse.move(at.x + 20, at.y + 20);
    await tab.mouse.down();
    await tab.mouse.move(at.x + 2000, at.y + 2000, { steps: 4 });
    await tab.mouse.up();
    const [left, top, width] = await box();
    assert.ok(Math.abs(left + width - 100) < .2 && top > start[1], 'the square stops at the edge of the photo');
    await tab.locator('#pcSize').fill('40');
    assert.ok((await box())[2] < width);
    assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await tab.locator('#pcRun:enabled').click();
    await tab.getByRole('button', { name: 'Change the square and try again' }).waitFor();
    assert.equal(sent.length, 2);
    const [whole, square] = [await size(sent[0].body), await size(sent[1].body)];
    assert.ok(whole[0] > whole[1] && square[0] === square[1] && square[0] < whole[1], `${whole} then ${square}`);
    assert.equal(await tab.locator('#pcRun').isDisabled(), true);
    await tab.locator('[name=pcPart][value=whole]').check();
    assert.equal(await tab.locator('#pcRun').isDisabled(), true, 'the whole photo was already paid for');
    assert.equal(await tab.locator('#pcRun').textContent(), 'Already searched');
    await tab.setInputFiles('#pcFile', picture);
    await tab.locator('#pcRun:enabled').waitFor();
    assert.equal(await tab.locator('#pcRun').textContent(), 'Search photo');
    assert.deepEqual(errors, []);
    await tab.close();
  });

  await t.test('the part that is sent is the part inside the square, for every photo shape', async () => {
    const wrong = [];
    for (const width of [390, 1200]) {
      const { tab, sent, errors } = await open(browser, { width, access: tester, post: { matches: [], counts: {}, total: 0 } });
      await tab.locator('#pcForm').waitFor();
      for (const [w, h] of [[900, 2000], [2000, 900], [200, 200], [1500, 1500], [120, 700]]) {
        // Red grows from left to right and green from top to bottom, so a colour is a place.
        const url = await tab.evaluate(([w, h]) => {
          const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
          const paint = canvas.getContext('2d'), image = paint.createImageData(w, h);
          for (let i = 0; i < w * h; i++) image.data.set([(i % w) / w * 255, Math.floor(i / w) / h * 255, 0, 255], i * 4);
          paint.putImageData(image, 0, 0);
          return canvas.toDataURL('image/png');
        }, [w, h]);
        const before = sent.length;
        await tab.setInputFiles('#pcFile', { name: `${w}x${h}.png`, mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') });
        await tab.waitForFunction(name => document.getElementById('pcName').textContent === name && document.getElementById('pcPreview').complete, `${w}x${h}.png`);
        await tab.locator('[name=pcPart][value=crop]').check();
        await tab.locator('#pcSize').fill('50');
        await tab.locator('#pcFrame').focus();
        for (const key of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown']) await tab.keyboard.press(key);
        const shown = await tab.evaluate(() => {
          const [stage, image, frame] = ['pcStage', 'pcPreview', 'pcFrame'].map(id => document.getElementById(id).getBoundingClientRect());
          return { gap: Math.max(Math.abs(stage.width - image.width), Math.abs(stage.height - image.height)), square: Math.abs(frame.width - frame.height),
            ratio: image.width / image.height,
            edges: [(frame.left - image.left) / image.width, (frame.right - image.left) / image.width, (frame.top - image.top) / image.height, (frame.bottom - image.top) / image.height] };
        });
        await tab.locator('#pcRun:enabled').click();
        await tab.waitForFunction(() => document.getElementById('pcRun').textContent === 'Already searched');
        const got = await tab.evaluate(async data => {
          const bitmap = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + data)).blob());
          const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
          const paint = canvas.getContext('2d');
          paint.drawImage(bitmap, 0, 0);
          const at = (x, y) => paint.getImageData(x, y, 1, 1).data;
          const right = bitmap.width - 1, bottom = bitmap.height - 1, middle = bottom >> 1, centre = right >> 1;
          return [at(0, middle)[0], at(right, middle)[0], at(centre, 0)[1], at(centre, bottom)[1]].map(value => value / 255);
        }, sent[before].body.toString('base64'));
        const off = Math.max(...got.map((value, i) => Math.abs(value - shown.edges[i])));
        if (shown.gap > 1 || shown.square > 1.5 || Math.abs(shown.ratio - w / h) > .03 * w / h || off > .04) wrong.push({ width, photo: `${w}x${h}`, off, ...shown, got });
      }
      assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.deepEqual(errors, []);
      await tab.close();
    }
    assert.deepEqual(wrong, []);
  });

  await t.test('a file that is not a photo is refused before anything is sent', async () => {
    const { tab, sent } = await open(browser, { access: paid, post: found });
    await tab.locator('#pcForm').waitFor();
    await tab.setInputFiles('#pcFile', { name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('hello') });
    await tab.locator('#pcError').waitFor();
    assert.match(await tab.locator('#pcError').textContent(), /could not be opened as a photo/);
    await tab.setInputFiles('#pcFile', { name: 'IMG_1.HEIC', mimeType: 'image/heic', buffer: Buffer.from('hello') });
    await tab.getByText('This is an iPhone HEIC photo').waitFor();
    assert.equal(sent.length, 0);
    await tab.close();
  });
});

const articles = ['find-where-your-photo-appears-online', 'photo-search-found-nothing',
  'photo-search-accuracy-exact-match-vs-face-search', 'reverse-image-search-copy-detection-study'];

test('every number in the photo matching study comes from its data file', () => {
  const rows = read('assets/downloads/photo-copy-matching-december-2026.csv').trim().split('\n').slice(1).map(line => line.split(','));
  const study = read('content/blog/reverse-image-search-copy-detection-study.html');
  const same = rows.filter(row => row[4] === '1'), other = rows.filter(row => row[4] === '0');
  assert.deepEqual([rows.length, same.length, other.length], [8400, 420, 7980]);
  const count = list => [list.filter(r => +r[5] <= 10).length, list.filter(r => +r[6] <= 10).length, list.filter(r => +r[7] >= 45).length];
  assert.deepEqual(count(other), [0, 0, 0], 'no false match at the published limits');
  assert.equal(other.filter(r => +r[7] >= 25).length, 15);
  const table = [...study.matchAll(/<tr><th scope="row">([^<]+)<\/th><td>(\d+)<\/td><td>(\d+)<\/td><td>(\d+)<\/td><\/tr>/g)];
  assert.equal(table.length, 22);
  for (const [, label, ...cells] of table) {
    const name = label.replace(' wide', '').replace('Faint watermark', 'Faint text watermark');
    const mine = label === 'All 420 copies' ? same : same.filter(row => row[1] === name);
    assert.equal(mine.length, label === 'All 420 copies' ? 420 : 20, label);
    assert.deepEqual(count(mine), cells.map(Number), label);
  }
});

test('the photo articles make no false promise and name no search limit', () => {
  for (const slug of articles) {
    const text = read(`content/blog/${slug}.html`);
    assert.match(text, /"siteVariant": "myosint"/, slug);
    assert.doesNotMatch(text, /[\u2013\u2014]/, slug);
    assert.doesNotMatch(text, /unlimited|per week|once a week|every 7 days|seven days|weekly/i, slug);
    for (const [sentence] of text.matchAll(/[^.?!>]*100% accura[^.?!<]*/g)) assert.match(sentence, /\b(?:No|not|none|Is any|Can a)\b/i, sentence);
  }
});

test('assistants, the guide and the research page describe Photo Search only while it is on', () => {
  const llms = read('llms.txt'), guide = read('guides/reverse-image-search.html');
  switched('false', () => {
    assert.equal(photo.assistantText(llms), llms);
    assert.equal(photo.guideNote(guide), guide);
  });
  switched('true', () => {
    for (const text of [photo.assistantText(llms), photo.assistantText(read('llm.txt'))]) {
      assert.doesNotMatch(text, /No hosted reverse image search/);
      assert.match(text, /It does not recognize faces/);
      for (const slug of articles) assert.ok(text.includes(`/blog/${slug}.html`), slug);
      assert.doesNotMatch(text.match(/^- \[Photo Search\].*$/m)[0], /unlimited|week|days/i);
    }
    const note = photo.guideNote(guide);
    assert.doesNotMatch(note, /does not run reverse image search/);
    assert.match(note, /href="\/photo-search\.html">Photo Search/);
  });
  assert.match(photo.researchPage(read('research/index.html')), /reverse-image-search-copy-detection-study\.html#dataset/);
});
