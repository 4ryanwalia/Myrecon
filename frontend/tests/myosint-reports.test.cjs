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

test('Actual cards preserve source links, uncertainty, guest locks and page-only ownership', async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
  await page.setContent('<!doctype html><html lang="en"><body data-ms-site><main><div id="results" class="results"></div><div id="dsOut"></div></main></body></html>');
  for (const file of ['assets/css/styles.css', 'assets/css/fx.css', 'assets/css/deep-search.css', 'assets/css/result-cards.css', variant + 'shared.css', variant + 'reports.css']) {
    await page.addStyleTag({ content: read(file) });
  }
  await page.evaluate(() => { window.MYRECON = { endpoints: {} }; });
  // The cards come from the shared renderer, so a change there is tested here.
  const app = read('assets/js/app.js').replace(/\}\)\(\);\s*$/, 'window.renderCard = profileCard;})();');
  for (const content of [read('assets/js/platform-brand.js'), read('assets/js/match-choices.js'), app, read(variant + 'reports.js')]) {
    await page.addScriptTag({ content });
  }
  await page.evaluate(() => {
    const url = 'https://photo.example/sam_lens?token=not-shown#private';
    const card = confidence => window.renderCard({ platform: 'Photo journal', platform_category: 'Photo & Art',
      category: 'profile', url, confidence, bio: 'Photography', followers: 12, evidence: 'Fictional source evidence' });
    const root = document.getElementById('results');
    root.innerHTML = '<div class="results-bar"></div><div class="summary-grid"></div><div class="card-grid">' +
      card('high') + card('medium') + card('low') + '<div class="card card-locked"></div></div>';
    window.originalLink = root.querySelector('.card-open');
    window.originalSelect = root.querySelector('[data-match-choice]');
    window.originalLink.addEventListener('click', e => { e.preventDefault(); window.linkHandled = true; });
  });
  const cards = page.locator('#results .ms-profile');
  const first = cards.first();
  assert.equal(await cards.count(), 3);
  assert.equal(await page.locator('.card-locked :is(button, a, details)').count(), 0);
  assert.deepEqual(await cards.locator('.ms-profile-title .meta-tag').allTextContents(), ['Account found', 'Possible match', 'Unconfirmed']);
  assert.equal(await cards.last().locator('.ms-open-source').innerText().then(s => s.startsWith('Check source page')), true);
  // This site's own styles must not paint the platform colours grey again.
  const paints = await cards.evaluateAll(rows => rows.map(row => ({
    band: getComputedStyle(row, '::before').backgroundImage,
    ring: getComputedStyle(row.querySelector('.avatar')).backgroundImage,
    button: getComputedStyle(row.querySelector('.card-open')).backgroundImage,
  })));
  for (const paint of paints) assert.match(paint.ring, /rgb\(168, 85, 247\)/);
  for (const paint of paints.slice(0, 2)) {
    assert.match(paint.band, /rgb\(168, 85, 247\)/);
    assert.match(paint.button, /linear-gradient/);
  }
  assert.doesNotMatch(paints[2].band, /rgb\(168, 85, 247\)/);
  assert.equal(paints[2].button, 'none', 'an unconfirmed address never gets the colour of a found account');
  assert.match(await first.innerText(), /identity unverified/);
  assert.match(await first.innerText(), /12 followers/);
  assert.doesNotMatch(await first.innerText(), /token=|#private/);
  assert.match(await first.innerText(), /Open on Photo journal/);
  assert.equal(await first.locator('.card-url').innerText(), 'photo.example/sam_lens');
  const link = first.locator('.ms-open-source');
  assert(await link.evaluate(a => a === window.originalLink && a.target === '_blank' && a.relList.contains('noopener')));
  assert.equal(await link.getAttribute('href'), 'https://photo.example/sam_lens?token=not-shown#private');
  await link.press('Enter');
  assert(await page.evaluate(() => window.linkHandled));
  await first.locator('summary').press('Enter');
  assert.match(await first.innerText(), /Fictional source evidence/);
  assert(await first.locator('[data-match-choice]').evaluate(el => el === window.originalSelect));
  const mine = first.getByRole('button', { name: 'Mine', exact: true });
  await mine.press('Space');
  assert.equal(await cards.locator('[data-own][aria-pressed="true"]').count(), 3, 'all three duplicate URL controls use the original handler');
  assert.equal(await mine.evaluate(b => document.activeElement === b), true);
  assert.equal(await first.locator('[data-match-choice]').inputValue(), 'mine');
  assert.equal(await first.locator('[data-match-status]').innerText(), 'Your choice stays on this page only.');
  assert(await first.locator('[data-cleanup]').isVisible());
  await first.locator('[data-cleanup]').selectOption('keep');
  assert.equal(await page.evaluate(() => window.MyReconMatchChoices.choice(window.originalLink.href).cleanup), 'keep');
  await mine.press('Enter');
  assert.equal(await first.locator('[data-match-choice]').inputValue(), '');
  assert(await first.locator('[data-cleanup]').isHidden());
  await first.getByRole('button', { name: 'Unsure' }).click();
  await page.evaluate(() => window.MyReconMatchChoices.refresh());
  assert.equal(await cards.locator('[aria-pressed="true"]').count(), 0);
  for (const width of [320, 360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    assert(await cards.evaluateAll(rows => rows.every(c => c.scrollWidth <= c.clientWidth + 1)), 'card overflow at ' + width);
    assert(await first.locator('.match-own button, summary, .ms-open-source').evaluateAll(
      controls => controls.every(c => c.getBoundingClientRect().height >= 44)));
  }
  await cards.evaluateAll(rows => rows.slice(1).forEach(row => row.remove()));
  await page.locator('.card-locked').evaluate(el => el.remove());
  assert(await first.evaluate(card => card.querySelector('.ms-profile-body').getBoundingClientRect().right <=
    card.querySelector('.ms-profile-actions').getBoundingClientRect().left), 'wide single card places actions beside the evidence');
  await page.locator('#results').evaluate(root => {
    root.innerHTML = '<div class="results-bar"></div><div class="guest-visible-results"><div class="guest-visible-card">' +
      window.renderCard({ platform: 'Photo journal', category: 'profile', url: 'https://photo.example/demo',
        confidence: 'high', evidence: 'Review this public source.' }, true) + '</div></div>';
  });
  assert.equal(await page.locator('a.ms-profile').count(), 1);
  assert.equal(await page.locator('a.ms-profile :is(a, details, button, select)').count(), 0);
  assert.match(await first.innerText(), /Review this public source/);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});
