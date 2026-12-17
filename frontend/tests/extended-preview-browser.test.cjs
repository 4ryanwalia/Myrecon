// The one free Extended scan on both sites: offered, run, and shown with a truthful count.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const card = (platform, confidence = 'high') => ({ platform, url: `https://${platform.toLowerCase()}.example/sam`,
  category: 'profile', confidence, exists: true, verdict: 'found', username: 'sam' });

async function open(t, { preview, width = 1280 }) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 900 } });
  page.setDefaultTimeout(15000);
  const state = { scans: [], errors: [] };
  page.on('pageerror', error => state.errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== 'https://preview.test') return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(root, 'index.html'), 'utf8') });
    if (url.pathname.endsWith('/js/account.js')) {
      return route.fulfill({ contentType: 'application/javascript', body: `(() => {
        const state = { user: { uid: 'u' }, account: { standard_scans_left: 4, standard_scans_unlimited: false,
          extended_scans_left: 0, trial_eligible: true, extended_preview_available: true } };
        window.MyReconAccount = { enabled: true, ready: Promise.resolve(), state: () => state, onChange() {},
          refreshAccount: async () => {}, load: async () => {}, authHeaders: async () => ({ Authorization: 'Bearer x' }),
          signIn: async () => {}, friendly: e => e.message, avatarHtml: () => '', wireAvatar() {} };
      })();` });
    }
    if (url.pathname.endsWith('/js/config.js')) {
      return route.fulfill({ contentType: 'application/javascript',
        body: 'window.MYRECON_API_BASE=location.origin;\n' + fs.readFileSync(path.join(root, 'assets/js/config.js'), 'utf8') });
    }
    if (url.pathname.startsWith('/api/username')) {
      const body = request.postDataJSON();
      state.scans.push(body.scope);
      const extended = body.scope === 'extended';
      const shown = extended ? preview.shown : 0;
      const profiles = [card('GitHub'), card('Reddit'), ...['Alpha', 'Beta', 'Gamma'].slice(0, shown).map(p => card(p))];
      const data = { status: 'ok', query: body, errors: [], partial: false, identity_clusters: [], exposures: [],
        coverage: { total: extended ? 3175 : 561, found: 8, not_found: 400 },
        summary: { total: profiles.length, profiles: profiles.length, checked: extended ? 3175 : 561 },
        platform_checks: [{ platform: 'GitHub', verdict: 'found', url: 'https://github.example/sam' }],
        results: { profiles, documents: [], mentions: [] }, ...(extended ? { extended_preview: preview } : {}) };
      const events = [...profiles.slice(0, 2).map(result => ({ type: 'found', result })),
        ...(extended ? [{ type: 'found_locked', count: 2 }] : []), { type: 'complete', data }];
      return route.fulfill({ contentType: 'application/x-ndjson', body: events.map(e => JSON.stringify(e)).join('\n') + '\n' });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
    const file = path.join(root, url.pathname);
    return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({ path: file }) : route.abort();
  });
  await page.goto('https://preview.test/');
  await page.locator('#queryInput').fill('sam');
  await page.evaluate(() => { const full = document.querySelector('input[name="scope"][value="full"]'); full.checked = true; full.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.locator('#runBtn').click();
  const offer = page.locator('.extended-offer-card [data-gate="extended"]');
  await offer.waitFor();
  return { page, state, offer, get: s => page.locator(s) };
}

for (const width of [1280, 360]) {
  test(`a free account runs one Extended scan and sees how many matches stay locked (${width}px)`, async t => {
    const { page, state, offer, get } = await open(t, { preview: { shown: 3, hidden: 5, unconfirmed: 2 }, width });
    assert.equal(await offer.innerText(), 'Run one Extended scan free');
    assert.match(await get('.extended-offer-card').innerText(), /One free preview, no card needed/);
    if (process.env.SHOTS) await get('.extended-offer-card').screenshot({ path: path.join(process.env.SHOTS, `offer-${width}.png`) });
    await offer.click();
    const panel = get('section.extended-preview');
    await panel.waitFor();
    assert.deepEqual(state.scans, ['full', 'extended']);
    const text = await panel.innerText();
    assert.match(text, /5 more matches are locked/);
    assert.match(text, /found 8 matches outside the Standard platforms\. You can see 3 below/);
    assert.match(text, /2 weak matches we could not confirm are not counted/);
    assert.match(text, /not proof of the same person/);
    assert.match(text, /paid once, no renewal/);
    assert.match(text, /run the scan again after you unlock Pro/);
    assert.ok((await panel.boundingBox()).y < (await get('#results .card-grid').boundingBox()).y, 'seen before the cards');
    assert.equal(await panel.locator('a').getAttribute('href'), '/pricing#plans');
    assert.equal(await get('.extended-offer-card').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
    if (process.env.SHOTS) await get('#results').screenshot({ path: path.join(process.env.SHOTS, `preview-${width}.png`) });
    assert.deepEqual(state.errors, []);
  });
}

test('nothing is offered for sale when nothing was locked', async t => {
  const { offer, get } = await open(t, { preview: { shown: 0, hidden: 0, unconfirmed: 0 } });
  await offer.click();
  const panel = get('section.extended-preview');
  await panel.waitFor();
  assert.match(await panel.innerText(), /Nothing is locked in this report/);
  assert.equal(await panel.locator('a').count(), 0);
});
