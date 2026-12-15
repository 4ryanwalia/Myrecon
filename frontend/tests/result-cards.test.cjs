const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const brand = (() => {
  const context = { window: {}, URL };
  vm.runInNewContext(read('assets/js/platform-brand.js'), context);
  return context.window.MyReconBrand;
})();

test('each platform finds its own colours, however a source writes its name', () => {
  for (const [platform, url, expected] of [
    ['Twitter / X', '', 'x'], ['GitHub', '', 'github'], ['Gist', 'https://gist.github.com/nasa', 'github'],
    ['Dev.to', '', 'dev'], ['Chess.com', '', 'chess'], ['Hacker News', '', 'hackernews'],
    ['Stack Overflow', '', 'stackoverflow'], ['Bluesky', '', 'bluesky'],
    ['', 'https://www.reddit.com/user/nasa', 'reddit'], ['Web result', 'https://m.youtube.com/@nasa', 'youtube'],
    ['Inkitt', 'https://www.inkitt.com/nasa', ''], ['constructor', 'https://__proto__.example/', ''],
    [null, 'not a url', ''],
  ]) assert.equal(brand.key(platform, url), expected, `${platform} ${url}`);
});

test('a scan response can only choose a colour, never write one', () => {
  const style = /^ style="--brand-grad:linear-gradient\(90deg(?:,#[0-9a-f]{6}){2,3}\);--brand-button:linear-gradient\(90deg(?:,#[0-9a-f]{6}){2,3}\);--brand-accent:(?:#[0-9a-f]{6}|var\(--text\));--brand-on:#[0-9a-f]{6}"$/;
  for (const value of ['Instagram', 'GitHub', 'Inkitt', '"><script>', 'x;background:url(//evil.example)', '__proto__', '', null, undefined, 7, {}]) {
    assert.match(brand.cardStyle(value, value, value), style, String(value));
  }
  assert.equal(brand.style('inkitt'), '');
  assert.notEqual(brand.cardStyle('Inkitt', '', 'Blogging'), brand.cardStyle('Inkitt', '', 'Gaming'));
  // The two letters are the only part of a name that is printed.
  assert.equal(brand.face('<b>"x', ''), 'BX');
  assert.equal(brand.face('Hacker News', ''), 'HN');
  assert.equal(brand.face('', ''), '?');
});

test('every logo a card can ask for exists, and button words stay readable', () => {
  const sprite = read('assets/img/platforms.svg');
  const source = read('assets/js/platform-brand.js');
  const names = [...source.match(/COLORS = new Map\(Object\.entries\(\{([\s\S]*?)\}\)\)/)[1].matchAll(/(\w+): \[/g)].map((m) => m[1]);
  const categories = [...source.match(/CATEGORIES = new Map\(Object\.entries\(\{([\s\S]*?)\}\)\)/)[1].matchAll(/"?([\w &]+?)"?: "#/g)].map((m) => m[1].trim());
  assert.ok(names.length > 60 && categories.length > 12);
  let marks = 0;
  for (const name of names) {
    const mark = brand.face(name, '').match(/#([a-z]+)"/)?.[1];
    if (mark) { marks++; assert.ok(sprite.includes(`id="${mark}"`), mark); }
  }
  assert.ok(marks >= 16);

  const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const luminance = (color) => {
    const [r, g, b] = color.map((part) => { const c = part / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const check = (style, label) => {
    const stops = style.match(/--brand-button:linear-gradient\(90deg,([^)]*)\)/)[1].split(',').map(rgb);
    const words = rgb(style.match(/--brand-on:(#\w+)/)[1]);
    for (let at = 0.2; at <= 0.8; at += 0.05) {
      const spans = stops.length - 1, left = Math.min(spans - 1, Math.floor(at * spans)), share = at * spans - left;
      const color = stops[left].map((part, i) => part + (stops[left + 1][i] - part) * share);
      assert.ok(contrast(color, words) >= 4.45, `${label} at ${at.toFixed(2)}`);
    }
  };
  for (const name of names) check(brand.style(name), name);
  for (const category of [...categories, 'Unknown']) check(brand.cardStyle('Zzqx', 'https://zzqx.example/', category), category);
});

// A plain picture of any size, so no network and no stored fixtures are needed.
const picture = (width, height) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="teal"/></svg>`);

test('a real profile picture replaces the mark; banners, pixels and broken pictures leave it', async (t) => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
  const errors = [], requests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => { requests.push(route.request().url()); return route.abort(); });
  await page.setContent('<!doctype html><html lang="en"><body><main><div id="results" class="results"></div></main></body></html>');
  for (const file of ['assets/css/styles.css', 'assets/css/result-cards.css']) await page.addStyleTag({ content: read(file) });
  await page.evaluate(() => { window.MYRECON = { endpoints: {} }; });
  const app = read('assets/js/app.js').replace(/\}\)\(\);\s*$/, 'window.renderCard = profileCard;})();');
  for (const content of [read('assets/js/platform-brand.js'), read('assets/js/match-choices.js'), app]) await page.addScriptTag({ content });

  // Cards print https pictures only, so the test swaps each address for a local picture.
  await page.evaluate((pictures) => {
    const grid = document.createElement('div');
    grid.className = 'card-grid';
    grid.innerHTML = Object.keys(pictures).map((name) => window.renderCard({ platform: name, platform_category: 'Gaming',
      category: 'profile', url: `https://${name}.example/nasa`, username: 'nasa', confidence: 'high' })).join('');
    document.getElementById('results').append(grid);
    [...grid.children].forEach((card, i) => {
      const img = document.createElement('img');
      img.dataset.avatar = '';
      img.src = Object.values(pictures)[i];
      card.querySelector('.avatar').append(img);
    });
  }, { square: picture(200, 200), portrait: picture(200, 250), banner: picture(1200, 630), pixel: picture(1, 1), broken: 'data:image/png;base64,AAAA' });
  await page.waitForFunction(() => document.querySelectorAll('img[data-avatar]').length === 2 &&
    document.querySelectorAll('.avatar.loaded').length === 2);
  const shown = await page.locator('.profile-card').evaluateAll((cards) => cards.map((card) => ({
    name: card.querySelector('.card-title').textContent, picture: !!card.querySelector('.avatar.loaded img'),
    letters: card.querySelector('.avatar-fallback').textContent })));
  assert.deepEqual(shown, [
    { name: 'square', picture: true, letters: 'SQ' }, { name: 'portrait', picture: true, letters: 'PO' },
    { name: 'banner', picture: false, letters: 'BA' }, { name: 'pixel', picture: false, letters: 'PI' },
    { name: 'broken', picture: false, letters: 'BR' },
  ]);

  // "Is this you?" sets the hidden select, which stays the one source of truth.
  const first = page.locator('.profile-card').first();
  await first.getByRole('button', { name: 'Mine', exact: true }).click();
  assert.equal(await first.locator('[data-match-choice]').inputValue(), 'mine');
  assert.equal(await first.locator('[data-own="mine"]').getAttribute('aria-pressed'), 'true');
  assert.ok(await first.locator('[data-cleanup]').isVisible());
  await first.getByRole('button', { name: 'Not mine' }).click();
  assert.equal(await first.locator('[data-match-choice]').inputValue(), 'not_mine');
  assert.equal(await first.locator('[data-own][aria-pressed="true"]').count(), 1);

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.locator('.profile-card').evaluateAll((cards) => cards.every((card) => card.scrollWidth <= card.clientWidth + 1)), 'overflow at ' + width);
    if (width <= 820) assert.ok(await page.locator('.profile-card :is(.card-open, [data-own])').evaluateAll((controls) => controls.every((c) => c.getBoundingClientRect().height >= 44)), 'small target at ' + width);
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});

test('a page title never stands in for a name, and the printed address carries no parameters', () => {
  const context = { window: { MYRECON: { endpoints: {} }, matchMedia: () => ({ matches: true }) }, URL,
    location: { href: 'https://myrecon.xyz/' },
    document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] } };
  vm.createContext(context);
  vm.runInContext(read('assets/js/platform-brand.js'), context);
  vm.runInContext(read('assets/js/app.js').replace(/\}\)\(\);\s*$/, 'globalThis.card = profileCard;})();'), context);
  const name = (platform, display_name) => context.card({ platform, display_name, username: 'nasa', url: 'https://source.example/nasa?token=1#top',
    confidence: 'high' }).match(/class="card-name">([^<]*)</)?.[1];
  assert.equal(name('Twitch', 'NASA - Twitch'), 'NASA');
  assert.equal(name('Hacker News', 'Profile: nasa | Hacker News'), 'nasa');
  assert.equal(name('Instagram', 'NASA (@nasa) • Instagram photos and videos'), 'NASA');
  assert.equal(name('Bitbucket', 'Bitbucket'), '@nasa');
  assert.equal(name('Snapchat', 'NASA on Snapchat'), 'NASA');
  assert.equal(name('About.me', 'Mr Beast on about.me'), 'Mr Beast');
  assert.equal(name('Kick', 'nasa Live Stream - Watch Live on KICK'), 'nasa');
  assert.equal(name('YouTube', 'Hooked on Phonics'), 'Hooked on Phonics');
  assert.equal(name('Fixture', 'Jean-Luc Picard'), 'Jean-Luc Picard');
  const html = context.card({ platform: 'Fixture', url: 'https://source.example/nasa?token=1#top', confidence: 'high',
    bio: 'Share your videos with friends, family, and the world' });
  assert.match(html, />Share your videos with friends, family, and the world</, 'a site\'s own sentence is never put in quote marks');
  assert.match(html, /class="card-url">source\.example\/nasa</);
  assert.match(html, /href="https:\/\/source\.example\/nasa\?token=1#top"/);
});

test('Deep Search shows the same marks at once; only other sites ask for an icon', () => {
  const context = { window: { MYRECON: {} }, URL, location: { href: 'https://myrecon.xyz/deep-search.html' },
    document: { addEventListener() {}, querySelector: () => null } };
  vm.createContext(context);
  vm.runInContext(read('assets/js/platform-brand.js'), context);
  vm.runInContext(read('assets/js/deep-search.js').replace(/\}\)\(\);\s*$/, 'globalThis.card = brandCard;})();'), context);
  const known = context.card({ platform: 'GitHub', url: 'https://github.com/nasa' });
  assert.match(known, /class="ds-face is-mark"[^>]*><svg[^>]*><use href="\/assets\/img\/platforms\.svg#github"/);
  assert.doesNotMatch(known, /<img/);
  const other = context.card({ platform: '', url: 'https://www.inkitt.com/nasa?q=<x>' });
  assert.match(other, /class="ds-face" aria-hidden="true">IN<img data-site-icon src="https:\/\/www\.google\.com\/s2\/favicons\?domain=inkitt\.com&amp;sz=64"/);
  assert.match(context.card({ platform: '<img src=x>', url: '' }), /class="ds-face" aria-hidden="true">IS<\/span>/);
});
