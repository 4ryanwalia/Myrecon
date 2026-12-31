const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { pricingPage } = require('../scripts/site-variants/myosint/pricing.cjs');
const { workspacePage } = require('../scripts/site-variants/myosint/workspace.cjs');

const root = path.resolve(__dirname, '..');
const policy = require('../vercel.json').headers.find(rule => rule.source.startsWith('/pricing'))
  .headers.find(header => header.key === 'Content-Security-Policy').value;
const source = fs.readFileSync(path.join(root, 'pricing.html'), 'utf8');
const pages = {
  MyRecon: source,
  MyOSINT: workspacePage(pricingPage(source), '/pricing.html')
    .replace('</head>', '<link rel="stylesheet" href="/assets/css/myosint-pricing.css"></head>'),
};
const id = 'I-TEST123456789';
const approval = 'https://www.paypal.com/webapps/billing/subscriptions?ba_token=test';
let browser;
before(async () => { browser = await chromium.launch({ channel: 'chrome', headless: true }); });
after(async () => { await browser?.close(); });

// Run the subscription SDK callbacks separately from the provider state. A popup
// saying "approved" must never be sufficient to start a trial or report a sale.
function mockSDK() {
  window.paypal = {
    FUNDING: { CARD: 'card', PAYPAL: 'paypal' },
    Buttons(options) {
      window.options = options;
      const button = document.createElement('button');
      button.textContent = 'Debit or Credit Card';
      const actions = {
        enable() { button.disabled = false; },
        disable() { button.disabled = true; },
        resolve: () => true, reject: () => false,
      };
      button.onclick = async () => {
        const data = { fundingSource: options.fundingSource };
        if (await options.onClick?.(data, actions) === false) return;
        if (window.mode === 'popup-blocked') return options.onError(new Error('Test popup blocked'));
        try { window.createdID = await options.createSubscription(data, {}); }
        catch (error) { await options.onError(error); }
      };
      return {
        isEligible: () => window.mode !== 'ineligible',
        async render(target) {
          if (window.mode === 'render-error') throw new Error('Test SDK could not render');
          (typeof target === 'string' ? document.querySelector(target) : target).append(button);
          await options.onInit?.({}, actions);
        },
        async close() { button.remove(); },
      };
    },
  };
}

// Reports are sent without waiting, so allow the request a moment to arrive.
async function expectOutcomes(state, expected) {
  for (let i = 0; i < 50 && state.outcomes.length < expected.length; i++) await new Promise(done => setTimeout(done, 20));
  await new Promise(done => setTimeout(done, 100));
  assert.deepEqual(state.outcomes, expected);
}

async function checkout(t, site, { mode = 'card', signedIn = true, country = 'US', plan = 'monthly' } = {}) {
  const page = await browser.newPage({ reducedMotion: 'reduce', timezoneId: 'America/New_York' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(10000);
  const state = { creates: [], reads: 0, subscription: null, scripts: [], outcomes: [] };
  if (site === 'MyOSINT') t.after(() => assert.deepEqual(state.outcomes, [], 'MyOSINT asks before measuring checkout'));
  const html = pages[site].replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
    .replace('</body>', '<script src="/assets/js/subscriptions.js"></script></body>');
  await page.addInitScript(({ mode, signedIn }) => {
    window.mode = mode;
    window.conversions = [];
    let user = signedIn ? { uid: 'test' } : null, notify;
    window.signOut = () => { user = null; notify({ user }); };
    window.MyReconAccount = {
      enabled: true, ready: Promise.resolve(), state: () => ({ user }),
      signIn: async () => { user = { uid: 'test' }; notify({ user }); },
      onChange: fn => { notify = fn; }, friendly: e => e.message,
      authHeaders: async () => ({ Authorization: 'Bearer fixture' }),
      refreshAccount: async () => { window.refreshed = true; },
    };
    window.MyReconAnalytics = { subscriptionConversion: (...args) => conversions.push(args) };
    window.Razorpay = function (options) {
      window.razorpayEvents = {};
      window.razorpayClosed = options.modal.ondismiss;
      this.on = (name, fn) => { razorpayEvents[name] = fn; };
      this.open = () => { window.razorpayID = options.subscription_id; };
    };
  }, { mode, signedIn });
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === 'https://www.paypal.com' && url.pathname === '/sdk/js') {
      state.scripts.push(url.searchParams);
      if (mode === 'blocked') return route.abort();
      if (mode === 'slow') return; // never answers
      return route.fulfill({ contentType: 'application/javascript', body: '(' + mockSDK + ')()' });
    }
    if (url.href === approval) return route.fulfill({ contentType: 'text/html', body: 'Mock PayPal approval' });
    if (url.origin !== 'https://billing.test') return route.abort();
    const { pathname } = url;
    if (pathname === '/pricing') return route.fulfill({ contentType: 'text/html', body: html,
      headers: { 'Content-Security-Policy': policy } });
    if (pathname === '/api/geo') return route.fulfill({ json: { country } });
    if (pathname === '/api/plans') return route.fulfill({ json: {
      subscriptions: ['monthly', 'yearly', 'inr_monthly', 'inr_yearly'].map(id => ({ id, enabled: true })),
    } });
    if (pathname === '/api/billing/subscriptions') {
      if (request.headers().authorization !== 'Bearer fixture') return route.fulfill({ status: 401 });
      if (request.method() === 'GET') {
        state.reads++;
        return route.fulfill({ json: { subscription: state.subscription, paypal_client_id: 'mock-client-id' } });
      }
      const body = request.postDataJSON();
      state.creates.push(body);
      if (body.plan.startsWith('inr_')) return route.fulfill({ json: { provider: 'razorpay', id: 'sub_Test123456' } });
      const trial = state.subscription?.trial_eligible !== false;
      state.subscription = { id, plan: body.plan, provider: 'paypal', active: false,
        trial_eligible: trial, status: 'approval_pending', approval_url: approval };
      return route.fulfill({ json: { id, provider: 'paypal', trial, url: approval } });
    }
    if (pathname === '/api/billing/checkout-outcome') {
      if (request.headers().authorization !== 'Bearer fixture') return route.fulfill({ status: 401 });
      state.outcomes.push(request.postDataJSON());
      return route.fulfill({ status: 204 });
    }
    if (pathname.startsWith('/assets/')) {
      const file = pathname.startsWith('/assets/css/myosint-')
        ? path.join(root, 'scripts/site-variants/myosint', path.basename(pathname).slice('myosint-'.length))
        : path.join(root, pathname);
      if (fs.existsSync(file)) return route.fulfill({ path: file });
    }
    return route.abort();
  });
  await page.goto('https://billing.test/pricing');
  const get = selector => page.locator(selector);
  const provider = country === 'IN' ? 'razorpay' : 'paypal';
  const review = get('[data-subscribe="' + provider + '"]:enabled');
  await review.waitFor();
  if (signedIn) await page.waitForFunction(() => window.refreshed);
  assert.equal(state.scripts.length, 0, 'Loading the pricing page does not contact PayPal');
  if (plan === 'yearly') await get('[data-billing="yearly"]').click();
  await review.click();
  return { page, state, get, consent: get('#basicConsent'), card: get('#paypalCardButton button'), start: get('#startBasic') };
}

for (const [site, plan] of [['MyRecon', 'monthly'], ['MyOSINT', 'yearly']]) {
  test(site + ' offers the card button beside PayPal and verifies ' + plan + ' approval on the server', async t => {
    const { page, state, get, consent, card, start } = await checkout(t, site, { plan });
    assert.equal(await consent.isChecked(), false);
    await card.waitFor();
    assert.ok(await card.evaluate(el => el.disabled || Boolean(el.closest('[inert]'))));
    assert.ok(await start.isDisabled());
    assert.equal(await get('#consentHint').innerText(), 'Tick the box above to continue.');
    await consent.check();
    assert.ok(await get('#consentHint').isHidden());
    assert.equal(await start.innerText(), 'Start free trial with PayPal');
    assert.ok(await start.isEnabled(), 'The card button must never replace PayPal');
    assert.ok(await start.evaluate((el, id) => el.getBoundingClientRect().bottom <= document.querySelector(id).getBoundingClientRect().top, '#paypalCardButton'));
    assert.equal(state.scripts.length, 1);
    const [params] = state.scripts;
    assert.equal(params.get('client-id'), 'mock-client-id');
    assert.equal(params.get('vault'), 'true');
    assert.equal(params.get('intent'), 'subscription');
    assert.equal(params.get('currency'), 'USD');
    assert.equal(await page.evaluate(() => options.fundingSource), 'card');
    const style = await page.evaluate(() => options.style);
    assert.equal(style.layout, 'horizontal');
    assert.equal(style.tagline, false);
    assert.equal(style.color, 'white');
    assert.ok(await get('#cardProcessor').isVisible());
    assert.equal(await get('#cardProcessor').innerText(), 'Secure checkout with PayPal');
    assert.equal(await get('#checkoutProvider').innerText(), 'US$0 today, then ' +
      (plan === 'yearly' ? 'US$22.99/year' : 'US$3.99/month'));
    assert.deepEqual(state.creates, [], 'No subscription before the buyer clicks the card button');
    await card.click();
    await page.waitForFunction(() => window.createdID);
    assert.equal(await page.evaluate(() => window.createdID), id);
    assert.deepEqual(state.creates, [{ plan, consent: true, method: 'card' }]);
    const reads = state.reads;
    const active = { ...state.subscription, status: 'active', active: true, period: 'trial',
      until: Date.now() + 604800000, trial_eligible: false, scans_left: 3 };
    if (plan === 'monthly') state.subscription = active;
    await page.evaluate(id => options.onApprove({ subscriptionID: id }), id);
    assert.ok(state.reads > reads);
    if (plan === 'yearly') {
      // The first request can come back pending even after the buyer approves.
      assert.deepEqual(await page.evaluate(() => conversions), []);
      state.subscription = active;
      if (await get('#subscriptionDialog').isVisible()) await page.keyboard.press('Escape');
      await get('#refreshSubscription').click();
    } else assert.ok(await get('#subscriptionDialog').isHidden());
    await get('#subscriptionDetails').filter({ hasText: 'active' }).waitFor();
    assert.deepEqual(await page.evaluate(() => conversions), [[plan, 'trial']]);
    assert.equal(state.creates.length, 1);
  });
}

for (const [site, mode] of [['MyRecon', 'card'], ['MyOSINT', 'card'], ['MyRecon', 'slow'], ['MyOSINT', 'slow']]) {
  test(site + ' continues to PayPal when the card button is ' + (mode === 'slow' ? 'still loading' : 'ready'), async t => {
    const { page, state, consent, card, start } = await checkout(t, site, { mode });
    if (mode === 'card') await card.waitFor();
    await consent.check();
    await start.filter({ hasText: 'Start free trial with PayPal' }).click();
    await page.waitForURL(approval);
    assert.deepEqual(state.creates, [{ plan: 'monthly', consent: true, method: 'paypal' }]);
  });
}

for (const mode of ['ineligible', 'blocked', 'render-error', 'popup-blocked']) {
  test('Hosted PayPal checkout remains usable when card button is ' + mode, async t => {
    const { page, state, consent, card, start } = await checkout(t, 'MyOSINT', { mode });
    await consent.check();
    if (mode === 'popup-blocked') await card.click();
    await start.filter({ hasText: 'Start free trial with PayPal' }).waitFor();
    assert.ok(await card.isHidden());
    assert.ok(await page.locator('#cardProcessor').isHidden());
    assert.equal(state.scripts.length, 1);
    assert.deepEqual(state.creates, []);
    await start.click();
    await page.waitForURL(approval);
    assert.deepEqual(state.creates, [{ plan: 'monthly', consent: true, method: 'paypal' }]);
  });
}

test('India keeps Razorpay without requesting the PayPal SDK', async t => {
  const { page, state, consent, start } = await checkout(t, 'MyRecon', { country: 'IN' });
  assert.ok(await page.locator('#cardProcessor').isHidden());
  await consent.check();
  await start.click();
  await page.waitForFunction(() => window.razorpayID === 'sub_Test123456');
  assert.deepEqual(state.creates, [{ plan: 'inr_monthly', consent: true, method: 'razorpay' }]);
  assert.deepEqual(state.outcomes, []);
  await page.evaluate(() => { razorpayEvents['payment.failed']({ error: { description: 'Card 4111 declined' } }); });
  await page.locator('#subscriptionStatus').filter({ hasText: 'Authorization failed' }).waitFor();
  await page.evaluate(() => razorpayClosed());
  await expectOutcomes(state, [{ plan: 'inr_monthly', method: 'razorpay', outcome: 'failed' }]);
  assert.equal(state.scripts.length, 0);
});

test('An account that already used a trial must accept the changed price after sign-in', async t => {
  const { page, state, consent, card, start, get } = await checkout(t, 'MyOSINT', { signedIn: false });
  assert.equal(state.scripts.length, 0);
  state.subscription = { plan: 'monthly', status: 'expired', active: false, trial_eligible: false };
  await consent.check();
  await start.click();
  await get('#checkoutStatus').filter({ hasText: 'used its trial' }).waitFor();
  assert.match(await get('#basicTerms').innerText(), /starting today/);
  await card.waitFor();
  assert.equal(await get('#checkoutProvider').innerText(), 'US$3.99/month starting today');
  assert.equal(await consent.isChecked(), false);
  assert.ok(await card.isHidden() || await card.evaluate(el => el.disabled || Boolean(el.closest('[inert]'))));
  await consent.check();
  await card.waitFor();
  assert.ok(await start.isEnabled());
  assert.deepEqual(state.creates, []);
  await card.click();
  await page.waitForFunction(() => window.createdID);
  assert.deepEqual(state.creates, [{ plan: 'monthly', consent: true, method: 'card' }]);
  assert.equal(state.subscription.trial_eligible, false);
});

test('A new Google sign-in waits for the buyer to choose how to pay', async t => {
  const { page, state, consent, card, start } = await checkout(t, 'MyRecon', { signedIn: false });
  await consent.check();
  await start.click();
  await card.waitFor();
  await start.filter({ hasText: 'Start free trial with PayPal' }).waitFor();
  assert.ok(await start.isEnabled());
  assert.equal(state.creates.length, 0);
  await card.click();
  await page.waitForFunction(() => window.createdID);
  assert.equal(state.creates.length, 1);
});

test('A subscription update while the review is open invalidates the previous consent', async t => {
  const { state, consent, card, get } = await checkout(t, 'MyOSINT');
  await card.waitFor();
  await consent.check();
  state.subscription = { plan: 'monthly', status: 'expired', active: false, trial_eligible: false };
  await get('#refreshSubscription').evaluate(node => node.click());
  await get('#basicTerms').filter({ hasText: 'starting today' }).waitFor();
  assert.equal(await consent.isChecked(), false);
  assert.ok(await card.evaluate(el => Boolean(el.closest('[inert]'))));
  assert.equal(state.creates.length, 0);
});

test('Closing review recovers a pending checkout even if the popup callback never arrives', async t => {
  const { page, state, consent, card, get } = await checkout(t, 'MyOSINT');
  await consent.check();
  await card.click();
  await page.waitForFunction(() => window.createdID);
  assert.ok(await card.evaluate(el => !el.closest('[inert]')));
  await get('#closeSubscription').click();
  await get('#refreshSubscription:enabled').waitFor();
  await get('#resumeSubscription').waitFor();
  assert.equal(await get('#resumeSubscription').getAttribute('href'), approval);
  assert.deepEqual(await page.evaluate(() => conversions), []);
  assert.equal(state.creates.length, 1);
});

test('A card callback cannot create a subscription after sign-out', async t => {
  const { page, state, consent, card } = await checkout(t, 'MyOSINT');
  await card.waitFor();
  await consent.check();
  const blocked = await page.evaluate(async () => {
    const previous = options;
    window.signOut();
    try { await previous.createSubscription(); return false; }
    catch { return true; }
  });
  assert.ok(blocked);
  assert.equal(await consent.isChecked(), false);
  assert.ok(await card.isHidden());
  assert.deepEqual(state.creates, []);
});

for (const callback of ['onCancel', 'onError']) {
  test('Card ' + callback + ' restores checkout without silently resubmitting', async t => {
    const { page, state, consent, card, start } = await checkout(t, 'MyRecon');
    await consent.check();
    await card.click();
    await page.waitForFunction(() => window.createdID);
    await page.evaluate(callback => options[callback](new Error('Test popup closed')), callback);
    if (!await consent.isChecked()) await consent.check();
    if (callback === 'onCancel') {
      await card.click({ trial: true });
      await start.filter({ hasText: 'Start free trial with PayPal' }).click({ trial: true });
    } else {
      await start.filter({ hasText: 'Start free trial with PayPal' }).click({ trial: true });
      assert.ok(await card.isHidden());
    }
    assert.equal(page.url(), 'https://billing.test/pricing');
    assert.deepEqual(await page.evaluate(() => conversions), []);
    assert.equal(state.creates.length, 1);
    await expectOutcomes(state, [{ plan: 'monthly', method: 'card', outcome: callback === 'onCancel' ? 'dismissed' : 'error' }]);
  });
}

test('A blocked card window is reported, and a refusal the server already recorded is not', async t => {
  const blocked = await checkout(t, 'MyRecon', { mode: 'popup-blocked' });
  await blocked.consent.check();
  await blocked.card.click();
  await expectOutcomes(blocked.state, [{ plan: 'monthly', method: 'card', outcome: 'error' }]);

  const refused = await checkout(t, 'MyRecon');
  await refused.card.waitFor();
  await refused.page.route('**/api/billing/subscriptions', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 502, json: { error: 'The payment provider is unavailable.' } }) : route.fallback());
  await refused.consent.check();
  await refused.start.click();
  await refused.get('#checkoutStatus').filter({ hasText: 'provider is unavailable' }).waitFor();
  await refused.card.click();
  await refused.get('#checkoutStatus').filter({ hasText: 'provider is unavailable' }).waitFor();
  await expectOutcomes(refused.state, []);

  // The connection failing on the way is something only the browser knows.
  await refused.page.route('**/api/billing/subscriptions', route => route.request().method() === 'POST'
    ? route.abort() : route.fallback());
  await refused.start.click();
  await expectOutcomes(refused.state, [{ plan: 'monthly', method: 'paypal', outcome: 'error' }]);
});

test('A report that cannot be delivered never reaches the buyer', async t => {
  const { page, state, consent, card, get } = await checkout(t, 'MyRecon');
  await page.route('**/api/billing/checkout-outcome', route => route.abort());
  await consent.check();
  await card.click();
  await page.waitForFunction(() => window.createdID);
  await page.evaluate(() => options.onCancel());
  await get('#checkoutStatus').filter({ hasText: 'Card checkout closed' }).waitFor();
  assert.deepEqual(state.outcomes, []);
});

for (const site of ['MyRecon', 'MyOSINT']) {
  test(site + ' keeps the PayPal card form reachable when no popup can open', async t => {
    const { page, consent, card, start } = await checkout(t, site);
    // PayPal's stand-in for a blocked popup: a full-page layer on the body.
    await page.evaluate(() => {
      const layer = document.createElement('button');
      layer.id = 'paypalLayer';
      layer.style.cssText = 'position:fixed;inset:0;z-index:2147483647';
      layer.onclick = () => { layer.remove(); options.onCancel(); };
      window.openLayer = () => document.body.append(layer);
    });
    const modal = () => page.locator('#subscriptionDialog').evaluate(d => d.open && d.matches(':modal'));
    await consent.check();
    assert.equal(await modal(), true);
    await card.click();
    await page.waitForFunction(() => window.createdID);
    await page.evaluate(() => openLayer());
    assert.equal(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2).id), 'paypalLayer');
    await page.locator('#paypalLayer').click();
    await page.waitForFunction(() => document.querySelector('#subscriptionDialog').matches(':modal'));
    await start.filter({ hasText: 'Start free trial with PayPal' }).waitFor();
    assert.equal(await modal(), true);
    assert.ok(await start.isEnabled());
    assert.ok(await card.isVisible());
  });
}

for (const site of ['MyRecon', 'MyOSINT']) {
  test(site + ' warns a visitor in India before PayPal refuses the payment', async t => {
    const { page, state, consent, card, start, get } = await checkout(t, site, { country: 'IN' });
    assert.ok(!(await get('#checkoutNotice').textContent()).includes('PayPal'));
    await get('#closeSubscription').click();
    await get('#regionSwitch').click();
    await get('[data-subscribe="paypal"]:enabled').click();
    await get('#checkoutNotice').filter({ hasText: 'switch to INR' }).waitFor();
    await consent.check();
    assert.equal(state.scripts.length, 0, 'the card button can only fail from India');
    assert.equal(await card.count(), 0);
    // Someone with a PayPal account from another country can still use it.
    await start.click();
    await page.waitForURL(approval);
  });
}
