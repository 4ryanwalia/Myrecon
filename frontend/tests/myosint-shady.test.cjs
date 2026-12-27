const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const variant = path.join(root, 'scripts/site-variants/myosint');
const { shadyLook, cookieRow } = require(path.join(variant, 'shady.cjs'));
const css = fs.readFileSync(path.join(variant, 'shady.css'), 'utf8');
const files = {
  '/assets/css/shared.css': path.join(variant, 'shared.css'),
  '/assets/css/myosint-shady.css': path.join(variant, 'shady.css'),
  '/assets/js/editorial-shell.js': path.join(root, 'assets/js/editorial-shell.js'),
  '/assets/js/delight.js': path.join(variant, 'delight.js'),
  '/assets/js/myosint-shady.js': path.join(variant, 'shady.js'),
};
// An article page: light unless the visitor chose something, with the real theme handler.
const shell = theme => shadyLook(`<!doctype html><html lang="en" data-theme="${theme}"><head><meta charset="utf-8"><meta name="theme-color" content="#f7f7f4">
<script>window.first=[document.documentElement.dataset.theme,document.documentElement.dataset.look||'']</script>
<link rel="stylesheet" href="/assets/css/shared.css"><script defer src="/assets/js/editorial-shell.js"></script><script defer src="/assets/js/delight.js"></script></head>
<body data-ms-site><header class="nav ms-header"><button id="themeToggle" type="button" aria-label="Toggle theme"><svg viewBox="0 0 24 24"><path d="M4 4h9"/></svg></button></header><main><h1>Title</h1><p>Text</p></main></body></html>`);

async function open(browser, reducedMotion, theme = 'light') {
  const context = await browser.newContext({ reducedMotion });
  await context.route('**/*', route => {
    const file = files[new URL(route.request().url()).pathname];
    if (file) return route.fulfill({ path: file });
    return route.fulfill({ contentType: 'text/html', body: shell(theme) });
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('https://site.test/');
  return { page, errors };
}
const state = page => page.evaluate(() => {
  const d = document.documentElement;
  return [d.dataset.theme, d.dataset.look || '', document.getElementById('themeToggle').getAttribute('aria-label')];
});

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`the button goes light, dark, Shady, light and remembers it (${reducedMotion})`, async t => {
    const browser = await chromium.launch({ channel: 'chrome' });
    t.after(() => browser.close());
    const { page, errors } = await open(browser, reducedMotion);
    const press = async look => {
      await page.click('#themeToggle');
      await page.waitForFunction(want => {
        const d = document.documentElement;
        return (d.dataset.look || d.dataset.theme) === want && !d.classList.contains('ms-lamp');
      }, look);
    };
    assert.deepEqual(await state(page), ['light', '', 'Switch to dark theme'], 'a new visitor never starts in Shady');
    await press('dark');
    assert.deepEqual(await state(page), ['dark', '', 'Switch to Shady theme']);
    await press('shady');
    assert.deepEqual(await state(page), ['dark', 'shady', 'Switch to light theme']);
    assert.equal(await page.locator('.ms-look').textContent(), 'Shady');
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(5, 8, 6)');

    // The next page is already Shady before it draws anything.
    await page.reload();
    assert.deepEqual(await page.evaluate(() => window.first), ['dark', 'shady']);
    assert.deepEqual(await state(page), ['dark', 'shady', 'Switch to light theme']);
    assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'), '#050806');

    await press('light');
    assert.deepEqual(await state(page), ['light', '', 'Switch to dark theme']);
    assert.notEqual(await page.locator('meta[name=theme-color]').getAttribute('content'), '#050806');
    await page.reload();
    assert.deepEqual(await state(page), ['light', '', 'Switch to dark theme'], 'nothing is left of the old choice');
    assert.deepEqual(errors, []);
  });
}

test('Shady text and buttons stay readable', () => {
  const token = name => new RegExp(`--ms-${name}:(#[0-9a-f]{6})`).exec(css)[1];
  const light = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  for (const back of ['bg', 'surface', 'raised', 'hover']) {
    for (const front of ['text', 'sub', 'muted', 'accent', 'good', 'warning', 'error']) {
      assert.ok(contrast(token(front), token(back)) >= 4.5, `${front} on ${back}`);
    }
  }
  assert.ok(contrast(token('on-action'), token('action')) >= 4.5);
});

test('the choice is listed on the cookie page and pages without the button are left alone', () => {
  const cookies = cookieRow(fs.readFileSync(path.join(root, 'cookies.html'), 'utf8'));
  assert.match(cookies, /<code>myosint-look<\/code>/);
  assert.equal(shadyLook('<html><head></head></html>'), '<html><head></head></html>');
});
