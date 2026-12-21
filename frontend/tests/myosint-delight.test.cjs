const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const variant = path.join(root, 'scripts/site-variants/myosint');
const script = fs.readFileSync(path.join(variant, 'delight.js'), 'utf8');
const layer = fs.readFileSync(path.join(variant, 'delight.css'), 'utf8');
// In page order, with the article styles the checklist is built on.
const styles = [path.join(root, 'assets/css/article-story.css'), ...['shared.css', 'home.css'].map(file => path.join(variant, file))]
  .map(file => fs.readFileSync(file, 'utf8')).concat(layer);

const SHELL = `<!doctype html><html lang="en" data-theme="dark"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box;margin:0;padding:0}.input{width:100%}</style></head><body class="home-page" data-ms-site>
<header class="nav ms-header"><button id="themeToggle" type="button" aria-label="Switch theme"><svg viewBox="0 0 24 24"><path d="M4 4h9"/></svg></button></header>
<main><section id="tool" class="hero-tool" data-mode="username"><div class="ms-modes"><div id="toolTabs">
<button class="tab" id="tab-username" aria-selected="true">Username</button><button class="tab" id="tab-email" aria-selected="false">Email</button></div></div>
<div id="toolPanel"><div class="field-row"><div class="input-wrap">
<span class="in-ico"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/></svg></span>
<input class="input" id="queryInput" placeholder="Search"><button class="reveal-btn" id="revealBtn" type="button" hidden aria-label="Show password" aria-pressed="false"><svg></svg></button>
</div><button class="btn" id="runBtn" type="button">Search</button></div><div class="scope-picker">
<label class="scope-opt"><input type="radio" name="scope" value="standard" checked>Quick</label><label class="scope-opt"><input type="radio" name="scope" value="full">Standard</label></div></div></section><div id="results"></div>
<div class="story-checklist"><label><input type="checkbox"><span>Change the password</span></label><label><input type="checkbox"><span>Turn on two-step sign-in</span></label></div>
<div class="bx-check-result" data-state="loading">Checking</div></main>
<footer class="site-footer"><div class="site-footer__panel">Links</div></footer></body></html>`;

// The page's own handlers, as app.js wires them: the layer must only react to these.
const PAGE = `
  const root = document.documentElement, reveal = document.getElementById('revealBtn'), field = document.getElementById('queryInput');
  window.flips = 0;
  document.getElementById('themeToggle').addEventListener('click', () => { window.flips += 1; root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light'; });
  reveal.addEventListener('click', () => {
    const show = reveal.getAttribute('aria-pressed') !== 'true';
    reveal.setAttribute('aria-pressed', String(show));
    reveal.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    field.type = show ? 'text' : 'password';
  });
  document.getElementById('toolTabs').addEventListener('click', event => {
    for (const tab of event.currentTarget.children) tab.setAttribute('aria-selected', String(tab === event.target));
  });
  window.openPassword = () => { document.getElementById('tool').dataset.mode = 'password'; reveal.hidden = false; field.type = 'password'; };`;

async function open(browser, options = {}) {
  const page = await browser.newPage(options);
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!/^(data|about|blob):/.test(request.url())) requests.push(request.url()); });
  await page.setContent(SHELL);
  for (const content of styles) await page.addStyleTag({ content });
  await page.addScriptTag({ content: PAGE });
  await page.addScriptTag({ content: script });
  return { page, errors, requests };
}

test('the delight layer never reads, stores or sends what is typed', () => {
  assert.doesNotMatch(script, /\.(?:value|key|code|data)\b/);
  assert.doesNotMatch(script, /\b(?:fetch|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB|cookie|WebSocket)\b/);
  assert.doesNotMatch(script + layer, /\u2014|https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
  const build = fs.readFileSync(path.join(root, 'scripts/site-variant.js'), 'utf8');
  for (const file of ['myosint-delight.css', 'myosint-delight.js']) assert.ok(build.includes(file));
  // The page transition is switched on in the head, only for visitors who allow motion, and nowhere else.
  assert.match(build, /<style>@media \(prefers-reduced-motion:no-preference\)\{@view-transition\{navigation:auto\}\}<\/style>/);
  assert.doesNotMatch(layer, /@view-transition/);
});

test('nothing in the layer can make the whole page stutter', () => {
  // A live SVG filter froze the page for half a second each time a stamp landed.
  assert.doesNotMatch(layer + script, /filter:\s*url\(|<filter\b|feTurbulence/);
  // :has() on the page itself, or a rule for every element, restyles everything on each small change.
  assert.doesNotMatch(layer, /(?:^|[\s,}])(?:html|body|main|:root)[^\s{,]*:has\(/m);
  assert.doesNotMatch(layer, /\bbody \*/);
});

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`the monkey mirrors the show and hide state (${reducedMotion})`, async t => {
    const browser = await chromium.launch({ channel: 'chrome' });
    t.after(() => browser.close());
    const { page, errors, requests } = await open(browser, { reducedMotion });
    assert.equal(await page.locator('.mk-guard').count(), 0, 'nothing is drawn until the password tool opens');
    await page.evaluate(() => window.openPassword());
    const guard = page.locator('.mk-guard .mk'), reveal = page.locator('#revealBtn'), field = page.locator('#queryInput');
    const pose = async (...poses) => {
      await page.waitForFunction(list => list.includes(document.querySelector('.mk-guard .mk').dataset.pose), poses);
      return guard.getAttribute('data-pose');
    };
    await page.mouse.move(2, 2);
    assert.equal(await pose('see'), 'see');
    await field.fill('only a fixture');
    await reveal.click();
    await page.mouse.move(2, 2);
    assert.equal(await pose('open'), 'open');
    assert.deepEqual([await field.getAttribute('type'), await reveal.getAttribute('aria-pressed'), await reveal.getAttribute('aria-label')], ['text', 'true', 'Hide password']);
    await reveal.press('Enter');
    await page.evaluate(() => document.activeElement.blur());
    assert.equal(await pose('see'), 'see');
    assert.deepEqual([await field.getAttribute('type'), await reveal.getAttribute('aria-label')], ['password', 'Show password']);
    assert.equal(await field.inputValue(), 'only a fixture');
    // They cover eyes, ears and mouth one after another, so wait for the last one.
    await page.waitForFunction(() => [...document.querySelectorAll('.mk-oath .mk')].map(mk => mk.dataset.pose).join() === 'see,hear,speak');
    assert.deepEqual(await page.locator('.mk-oath p').allTextContents(), ['The password never leaves this browser.',
      'Only 5 characters of its hash are sent.', 'Never saved, not even in your history.']);
    // The drawings are decoration: the control keeps its own name and size.
    assert.equal(await page.locator('.mk-perch:not([aria-hidden=true])').count(), 0);
    const box = await reveal.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44);
    await page.evaluate(() => { document.getElementById('tool').dataset.mode = 'email'; document.getElementById('revealBtn').hidden = true; });
    await page.waitForFunction(() => !document.querySelector('.mk-guard').offsetWidth && !document.querySelector('.mk-oath').offsetWidth);
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
  });

  test(`one press changes the theme once, both ways (${reducedMotion})`, async t => {
    const browser = await chromium.launch({ channel: 'chrome' });
    t.after(() => browser.close());
    const { page, errors } = await open(browser, { reducedMotion });
    const theme = () => page.evaluate(() => [window.flips, document.documentElement.dataset.theme]);
    const settled = flips => page.waitForFunction(count => window.flips === count && !document.documentElement.className, flips);
    await page.click('#themeToggle');
    await settled(1);
    assert.deepEqual(await theme(), [1, 'light']);
    await page.focus('#themeToggle');
    await page.keyboard.press('Enter');
    await settled(2);
    assert.deepEqual(await theme(), [2, 'dark']);
    // A second press while the first sweep runs still counts once.
    await page.click('#themeToggle');
    await page.click('#themeToggle');
    await settled(4);
    assert.deepEqual(await theme(), [4, 'dark']);
    assert.deepEqual(errors, []);
  });
}

test('the three monkeys rise from behind the ledge, never over what is below it', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const { page, errors } = await open(browser);
  // The rest of this fixture moves by itself, and would differ between two pictures.
  await page.addStyleTag({ content: '#tool ~ *,footer { visibility:hidden }' });
  await page.evaluate(() => window.openPassword());
  // Hold them at the lowest point of the rise, then look at the strip under the panel with and without them.
  const strip = await page.evaluate(() => {
    const rising = document.getAnimations().filter(a => a.animationName === 'mk-rise' && a.effect.target.closest('.mk-oath'));
    rising.forEach(a => { a.pause(); a.currentTime = 0; });
    const ledge = Math.ceil(document.querySelector('.mk-oath').getBoundingClientRect().bottom);
    return { held: rising.length, clip: { x: 0, y: ledge, width: innerWidth, height: 70 } };
  });
  assert.equal(strip.held, 3);
  const rising = await page.screenshot({ clip: strip.clip });
  await page.addStyleTag({ content: '.mk-oath .mk-perch { visibility:hidden }' });
  assert.ok(rising.equals(await page.screenshot({ clip: strip.clip })), 'a monkey shows below the panel');
  assert.deepEqual(errors, []);
});

test('a checklist closes when every step is done, and only real answers are stamped', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const { page, errors } = await open(browser);
  const list = page.locator('.story-checklist'), boxes = list.locator('input');
  const closed = () => list.evaluate(node => node.classList.contains('ms-closed'));
  assert.deepEqual(await list.locator('label').allTextContents(), ['Change the password', 'Turn on two-step sign-in']);
  await boxes.nth(0).check();
  assert.equal(await closed(), false);
  // The pen draws the only line: the article's own strike would show the end result at once.
  assert.deepEqual(await list.locator('label').first().locator('span').evaluateAll(spans => spans.map(span => getComputedStyle(span).textDecorationLine)), ['none', 'none']);
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.ms-strike')).backgroundSize === '100% 1.5px');
  await boxes.nth(1).check();
  assert.equal(await closed(), true);
  await boxes.nth(0).uncheck();
  assert.equal(await closed(), false);

  const verdict = state => page.locator('.bx-check-result').evaluate((node, value) => {
    node.dataset.state = value;
    return getComputedStyle(node, '::after').content;
  }, state);
  assert.match(await verdict('found'), /Match found/);
  assert.match(await verdict('not_found'), /No match/);
  for (const state of ['unavailable', 'unsupported', 'rate_limited']) assert.equal(await verdict(state), 'none');
  assert.deepEqual(errors, []);
});

for (const reducedMotion of ['no-preference', 'reduce']) test(`a fold-out opens to its full height and closes again (${reducedMotion})`, async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const { page, errors } = await open(browser, { reducedMotion });
  await page.evaluate(() => document.querySelector('main').insertAdjacentHTML('beforeend', '<details id="fold"><summary>Question</summary><p style="height:120px">Answer</p></details>'));
  const summary = page.locator('#fold summary');
  const settles = height => page.waitForFunction(want => Math.abs(document.getElementById('fold').getBoundingClientRect().height - want) < 1, height);
  const { closed, slide } = await page.locator('#fold').evaluate(node => ({
    closed: node.getBoundingClientRect().height, slide: getComputedStyle(node, '::details-content').transitionDuration,
  }));
  // It slides only for people who did not ask for less movement.
  assert.equal(slide, reducedMotion === 'reduce' ? '0s' : '0.28s, 0.28s');
  await summary.click();
  await settles(closed + 120);
  await summary.click();
  await settles(closed);
  assert.deepEqual(errors, []);
});

test('no control gains a node, so the site keeps full control of its tabs and options', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const { page, errors } = await open(browser);
  // The workspace collapses "More tools" on any new node in the tabs, which would swallow the click.
  await page.evaluate(() => {
    window.added = [];
    const watch = new MutationObserver(list => list.forEach(change => change.addedNodes.forEach(node => window.added.push(node.className || node.nodeName))));
    for (const control of document.querySelectorAll('#toolTabs, .scope-picker, #runBtn')) watch.observe(control, { subtree: true, childList: true });
  });
  await page.click('#tab-email');
  await page.locator('.ms-air .ms-print').first().waitFor({ state: 'attached' });
  assert.equal(await page.locator('#tab-email').getAttribute('aria-selected'), 'true');
  // The line ends up under the chosen tab.
  await page.waitForFunction(() => {
    const line = document.querySelector('.ms-glide').getBoundingClientRect(), tab = document.querySelector('#tab-email').getBoundingClientRect();
    return Math.abs(line.left - tab.left - 8) < 1.5 && Math.abs(line.right - tab.right + 8) < 1.5;
  });
  await page.locator('.scope-opt').nth(1).click();
  assert.equal(await page.locator('.scope-opt input').nth(1).isChecked(), true);
  await page.click('#runBtn');
  await page.waitForFunction(() => !document.querySelector('.ms-hop, .ms-wait'));
  assert.deepEqual(await page.evaluate(() => window.added), []);
  assert.deepEqual(errors, []);
});

test('nothing the layer moves makes a phone page wider than the screen', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const { page, errors } = await open(browser, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  // Watch every frame: a stamp is only big for a moment, but that is enough to make a phone zoom out.
  await page.evaluate(() => {
    window.widest = 0;
    (function frame() { window.widest = Math.max(window.widest, document.documentElement.scrollWidth); requestAnimationFrame(frame); })();
  });
  for (const box of await page.locator('.story-checklist input').all()) await box.check();
  await page.locator('.scope-opt').nth(1).click();
  for (const state of ['found', 'not_found']) {
    await page.locator('.bx-check-result').evaluate((result, value) => { result.dataset.state = value; }, state);
    await page.waitForTimeout(450);
  }
  assert.equal(await page.evaluate(() => window.widest), 360);
  assert.deepEqual(errors, []);
});
