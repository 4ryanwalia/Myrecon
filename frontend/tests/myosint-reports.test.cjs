const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright');
const { reportsPage } = require('../scripts/site-variants/myosint/reports.cjs');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const variant = 'scripts/site-variants/myosint/';
test('optimized typography preserves all bundled script ranges and font sources', () => {
  const { variableFaces } = require('../scripts/site-variants/myosint/workspace.cjs');
  const css = read('assets/css/fonts.css');
  const faces = variableFaces(css);
  const descriptors = value => new Set(value.match(/(?:src|unicode-range):[^;]+/g));
  assert.deepEqual(descriptors(faces), descriptors(css));
  assert.equal(variableFaces(faces), faces);
  assert.ok(faces.length < css.length);
  assert.match(faces, /font-weight: 400 800/);
  assert.match(faces, /font-weight: 500 600/);
});
const html = reportsPage(read('index.html'));
const demo = html.match(/<!-- investigation-demo:start -->([\s\S]*?)<!-- investigation-demo:end -->/)?.[1];

test('MyOSINT renders fictional evidence without a lookup or a second sample controller', () => {
  assert.equal((html.match(/data-investigation-demo/g) || []).length, 1);
  assert.doesNotMatch(html, /\/investigation-demo\.js/);
  assert.equal((demo.match(/data-demo-step="/g) || []).length, 4);
  assert.match(demo, /All details are fictional/);
  for (const text of ['100 platforms', '560+ platforms', '3,000+ platforms']) assert.ok(demo.includes(text));
  const changed = reportsPage(read('index.html').replaceAll('560+ platforms', '625+ platforms'));
  assert.match(changed, /<dd>625\+ platforms<\/dd>/);
  assert.match(demo, /verify-osint-account-matches/);
  assert.doesNotMatch(demo, /<(form|input|img|script)|href="https?:/);
  assert.doesNotMatch(read(variant + 'reports.js'), /\b(fetch|XMLHttpRequest|localStorage|sessionStorage|innerHTML)\b/);
});

test('Sample and local summary controls work offline and preserve report boundaries', async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
  await page.setContent(`<!doctype html><html lang="en"><body class="home-page" data-ms-site>
    <main>${demo}<div id="results"></div><div id="dsOut" aria-busy="true"></div></main></body></html>`);
  for (const file of ['assets/css/styles.css', 'assets/css/fx.css', 'assets/css/investigation-tools.css', variant + 'shared.css', variant + 'reports.css']) {
    await page.addStyleTag({ content: read(file) });
  }
  await page.evaluate(() => {
    window.events = [];
    window.MyOsintMeasure = { sample: (...args) => window.events.push(args) };
  });
  await page.addScriptTag({ content: read(variant + 'reports.js') });
  assert.deepEqual(await page.evaluate(() => window.events), []);
  const sample = page.locator('#example-investigation');
  for (const width of [360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(w => document.documentElement.dataset.theme = w % 3 ? 'light' : 'dark', width);
    for (const button of await sample.locator('[data-demo-step]').all()) {
      await button.press('Enter');
      assert.equal(await button.getAttribute('aria-pressed'), 'true');
      assert.equal(await sample.locator('.ms-chapter:visible').count(), 1);
      assert.ok(await sample.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'overflow at ' + width);
    }
    await sample.locator('[data-demo-next]').click();
  }
  await sample.locator('summary').first().press('Enter');
  assert.ok(await sample.locator('details').first().evaluate(el => el.open));
  await sample.locator('[data-demo-step="2"]').click();
  await sample.locator('[data-demo-choice="mine"]').click();
  assert.match(await sample.locator('[data-demo-feedback]').innerText(), /can confirm/);
  await sample.locator('[data-demo-next]').press('Enter');
  assert.match(await sample.locator('[data-demo-plan]').innerText(), /photo journal/);
  await sample.locator('[data-demo-next]').click();
  assert.equal(await sample.locator('[data-demo-choice][aria-pressed="true"]').count(), 0);
  assert.deepEqual(await page.evaluate(() => window.events), [['opened'], ['completed']]);

  const render = async (content) => page.locator('#results').evaluate((el, value) => {
    el.innerHTML = '<div class="results-bar"><div class="results-actions"><button>Copy</button></div></div>' + value;
    el.querySelector('button').addEventListener('click', () => { window.originalAction = true; });
  }, content);
  const note = page.locator('#results .ms-report-note');
  const statuses = ['Profile found', 'Possible', 'No match', 'Could not verify', 'Unavailable', 'Unexpected'];
  await render(`<div class="summary-grid"></div><details class="platform-checks"><table>
    ${statuses.map(status => '<tr><td>fictional-only</td><td class="rj-code">' + status + '</td></tr>').join('')}
    </table></details>`);
  const counts = await note.locator('dl > div').evaluateAll(rows =>
    Object.fromEntries(rows.map(row => [row.firstChild.textContent, row.lastChild.textContent])));
  assert.deepEqual(counts, {
    'Logged checks': '6', 'Profile found': '1', Possible: '1',
    'No match': '1', Unavailable: '1', Inconclusive: '2',
  });
  assert.match(await note.textContent(), /4 of 6/);
  assert.doesNotMatch(await note.textContent(), /fictional-only/);
  assert.match(await page.locator('.ms-share-note').textContent(), /links include your input/);
  await page.locator('.ms-action-jump').press('Enter');
  assert.equal(await page.locator('.results-actions button:focus').count(), 1);
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => window.originalAction), true);
  await render('<div class="summary-grid"></div><div class="card-locked"></div>');
  assert.equal(await note.locator('dd').count(), 0);
  await render('<div class="guest-visible-results"></div>');
  assert.match(await note.textContent(), /preview covers only/);
  await render('<div class="guest-visible-results"><span class="tag profile"></span></div>');
  assert.match(await note.textContent(), /usernames alone/);
  await render('<div class="email-summary-pair"><div class="breach incomplete"></div></div>');
  assert.match(await note.textContent(), /incomplete/);
  await render('<div class="email-summary-pair"><div class="breach clean"></div></div>');
  assert.match(await note.textContent(), /sources checked/);
  await render('<div class="email-summary-pair"><div class="breach"></div></div>');
  assert.match(await note.textContent(), /reused passwords/);
  await render('<div class="loading"></div>');
  assert.equal(await note.count(), 0);
  await page.locator('#dsOut').evaluate(el => {
    el.innerHTML = '<div class="ds-summary"></div><div class="ds-source-checks"><span class="ds-chip">Unavailable</span></div>';
  });
  assert.equal(await page.locator('#dsOut .ms-report-note').count(), 0);
  await page.locator('#dsOut').evaluate(el => el.setAttribute('aria-busy', 'false'));
  assert.match(await page.locator('#dsOut .ms-report-note').textContent(), /unavailable/);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});
