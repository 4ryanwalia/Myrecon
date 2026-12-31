// One-time passes in the real page: clear terms, hosted payment, server-confirmed access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { pricingPage } = require('../scripts/site-variants/myosint/pricing.cjs');
const { workspacePage } = require('../scripts/site-variants/myosint/workspace.cjs');

const root = path.resolve(__dirname, '..');
const DAY = 86400000;

async function open(t, { variant = false, query = '?region=intl', signedIn = true, subscription = null, captures = [true], timezoneId } = {}) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce', timezoneId });
  page.setDefaultTimeout(15000);
  const state = { orders: [], confirms: [], errors: [], outcomes: [], subscription, passUntil: null };
  page.on('pageerror', error => state.errors.push(error.message));
  const source = fs.readFileSync(path.join(root, 'pricing.html'), 'utf8');
  const html = (variant ? workspacePage(pricingPage(source), '/pricing.html') : source)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
    .replace('</head>', variant ? '<link rel="stylesheet" href="/assets/css/myosint-pricing.css"></head>' : '</head>')
    .replace('</body>', `<script>
      let user = ${signedIn ? '{ uid: "fixture" }' : 'null'}, account = {};
      window.MyReconAccount = { enabled: true, ready: Promise.resolve(), state: () => ({ user, account }),
        signIn: async () => { user = { uid: "fixture" }; }, authHeaders: async () => ({}), friendly: e => e.message, onChange() {},
        refreshAccount: async () => { account = await (await fetch('/fixture-account')).json(); } };
      window.steps = [];
      window.MyReconAnalytics = { passStep: (...step) => { window.steps.push(step); } };
      window.Razorpay = function (options) { window.options = options; this.on = () => {}; this.open = () => { window.opened = true; }; };
      </script><script src="/assets/js/subscriptions.js"></script></body>`);
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === 'www.paypal.com') return route.fulfill({ contentType: 'text/html', body: 'PayPal' });
    if (url.origin !== 'https://billing.test') return route.abort();
    if (url.pathname === '/pricing') return route.fulfill({ contentType: 'text/html', body: html });
    if (url.pathname === '/fixture-account') return route.fulfill({ json: { pass_until: state.passUntil } });
    if (url.pathname === '/api/plans') return route.fulfill({ json: {
      subscriptions: ['monthly', 'yearly', 'inr_monthly', 'inr_yearly'].map(id => ({ id, enabled: true })),
      passes: ['paypal', 'razorpay'].flatMap(provider => ['pass_week', 'pass_month', 'pass_year'].map(id => ({ id, provider, enabled: true }))) } });
    if (url.pathname === '/api/billing/subscriptions') return route.fulfill({ json: { subscription: state.subscription } });
    if (url.pathname === '/api/billing/pass') {
      const body = request.postDataJSON();
      state.orders.push(body);
      return route.fulfill({ json: body.provider === 'paypal'
        ? { order_id: '5O190127TN364715T', url: 'https://www.paypal.com/checkoutnow?token=5O190127TN364715T' }
        : { order_id: 'order_1', key_id: 'rzp_test_x', amount: 39900, currency: 'INR' } });
    }
    if (url.pathname === '/api/billing/checkout-outcome') {
      state.outcomes.push(request.postDataJSON());
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === '/api/billing/paypal/capture' || url.pathname === '/api/billing/verify') {
      state.confirms.push([url.pathname, request.postDataJSON()]);
      const applied = captures.length > 1 ? captures.shift() : captures[0];
      if (applied) state.passUntil = Date.now() + 30 * DAY;
      return route.fulfill({ json: { applied } });
    }
    const file = url.pathname.startsWith('/assets/css/myosint-')
      ? path.join(root, 'scripts/site-variants/myosint', url.pathname.split('myosint-')[1]) : path.join(root, url.pathname);
    return url.pathname.startsWith('/assets/') && fs.existsSync(file) ? route.fulfill({ path: file }) : route.abort();
  });
  await page.goto('https://billing.test/pricing' + query);
  return { page, state, get: s => page.locator(s) };
}

for (const variant of [false, true]) {
  test(`${variant ? 'MyOSINT' : 'MyRecon'} explains the pass, then opens PayPal for the chosen length`, async t => {
    const { page, state, get } = await open(t, { variant });
    await get('#buyPass:enabled').waitFor();
    assert.equal(await get('#passLead').innerText(), 'Or pay once. No renewal.');
    assert.equal(await get('#buyWeek').innerText(), '7 days for US$1.99');
    assert.equal(await get('#buyPass').innerText(), '30 days for US$3.99');
    assert.match(await get('#passNote').innerText(), /charged today.*card without a PayPal account where PayPal offers it/);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('main *')].filter(n => n.getBoundingClientRect().right > innerWidth + 1 && n.checkVisibility()).map(n => n.id || n.className || n.tagName).slice(0, 5)), [], `${width} overflow`);
    }
    await get('[data-billing="yearly"]').click();
    await get('#buyPass').click();
    assert.equal(await get('#passHeading').innerText(), 'Pro for 1 year');
    assert.match(await get('#passTerms').innerText(), /One payment of US\$22\.99 today.*no free trial and nothing renews/);
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 740 });
      assert.ok(await get('#passDialog').evaluate(n => n.scrollWidth <= n.clientWidth), `dialog fits ${width}`);
    }
    assert.deepEqual(state.orders, [], 'Opening the review creates no order');
    await get('#payPass').click();
    await page.waitForURL(/www\.paypal\.com\/checkoutnow/);
    assert.deepEqual(state.orders, [{ plan: 'pass_year', provider: 'paypal' }]);
    assert.deepEqual(state.errors, []);
  });
}

test('a PayPal return is confirmed by the server once and the order id leaves the address bar', async t => {
  const { page, state, get } = await open(t, { query: '?region=intl&pass=return&token=5O190127TN364715T&PayerID=X', captures: [false, true] });
  await get('#subscriptionStatus').filter({ hasText: 'Payment confirmed' }).waitFor();
  assert.deepEqual(state.confirms, Array(2).fill(['/api/billing/paypal/capture', { order_id: '5O190127TN364715T' }]));
  assert.equal(new URL(page.url()).search, '');
  assert.equal(await get('#pricingHeading').innerText(), 'Your Pro pass');
  assert.equal(await get('[data-subscribe]:visible').count(), 0, 'No renewing plan on top of a paid pass');
  assert.match(await get('#buyPass').innerText(), /^Add 30 days/);
});

test('an unconfirmed payment never claims access or invites a second payment', async t => {
  const { get } = await open(t, { query: '?region=intl&pass=return&token=5O190127TN364715T', captures: [false] });
  await get('#subscriptionStatus').filter({ hasText: 'not confirmed yet' }).waitFor({ timeout: 20000 });
  assert.match(await get('#subscriptionStatus').innerText(), /Do not pay twice/);
  assert.equal(await get('#pricingHeading').innerText(), 'Compare Free and Pro');
});

test('a cancelled PayPal checkout says nothing was charged', async t => {
  const { state, get } = await open(t, { query: '?region=intl&pass=cancel&token=5O190127TN364715T' });
  await get('#subscriptionStatus').filter({ hasText: 'Nothing was charged' }).waitFor();
  assert.deepEqual(state.confirms, []);
});

for (const variant of [false, true]) {
  test(`${variant ? 'MyOSINT never reports' : 'MyRecon reports'} a pass payment window that was closed`, async t => {
    const { page, state, get } = await open(t, { variant, query: '?region=in' });
    await get('#buyPass:enabled').click();
    await get('#payPass').click();
    await page.waitForFunction(() => window.opened);
    assert.deepEqual(state.outcomes, []);
    await page.evaluate(() => options.modal.ondismiss());
    // Coming back from PayPal without paying, in the same browser.
    await page.evaluate(() => localStorage.setItem('mr_pending_pass', 'pass_week'));
    await page.goto('https://billing.test/pricing?region=intl&pass=cancel&token=5O190127TN364715T');
    await get('#subscriptionStatus').filter({ hasText: 'Nothing was charged' }).waitFor();
    await page.waitForTimeout(300);
    assert.deepEqual(state.outcomes, variant ? [] : [
      { plan: 'pass_month', method: 'razorpay', outcome: 'dismissed' },
      { plan: 'pass_week', method: 'paypal', outcome: 'dismissed' }]);
  });
}

test('signing in returns to the review before any payment opens', async t => {
  const { state, get } = await open(t, { signedIn: false });
  await get('#buyPass:enabled').click();
  assert.equal(await get('#payPass').innerText(), 'Sign in with Google');
  await get('#payPass').click();
  await get('#passStatus').filter({ hasText: 'Review the price' }).waitFor();
  assert.deepEqual(state.orders, []);
  assert.equal(await get('#payPass').innerText(), 'Pay US$3.99');
});

test('India pays the pass through Razorpay and the server verifies it', async t => {
  const { page, state, get } = await open(t, { query: '?region=in' });
  await get('#buyPass:enabled').click();
  assert.match(await get('#passTerms').innerText(), /₹399 today/);
  await get('#payPass').click();
  await page.waitForFunction(() => window.opened);
  assert.deepEqual(state.orders, [{ plan: 'pass_month', provider: 'razorpay' }]);
  await page.evaluate(() => options.handler({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 's' }));
  assert.equal(state.confirms[0][0], '/api/billing/verify');
  assert.equal(await get('#pricingHeading').innerText(), 'Your Pro pass');
  assert.deepEqual(await page.evaluate(() => steps), [['review', 'inr_pass_month'], ['handoff', 'inr_pass_month'], ['confirmed', 'inr_pass_month']]);
});

for (const region of ['intl', 'in']) {
  test(`the 7-day pass keeps its own price in every billing period (${region})`, async t => {
    const { page, state, get } = await open(t, { query: '?region=' + region });
    const price = region === 'in' ? '₹149' : 'US$1.99';
    await get('#buyWeek:enabled').waitFor();
    await get('[data-billing="yearly"]').click();
    await get('#buyWeek').click();
    assert.equal(await get('#passHeading').innerText(), 'Pro for 7 days');
    assert.ok((await get('#passTerms').innerText()).includes(`One payment of ${price} today`));
    assert.equal(await get('#payPass').innerText(), `Pay ${price}`);
    await get('#payPass').click();
    if (region === 'in') await page.waitForFunction(() => window.opened);
    else await page.waitForURL(/www\.paypal\.com/);
    assert.deepEqual(state.orders, [{ plan: 'pass_week', provider: region === 'in' ? 'razorpay' : 'paypal' }]);
  });
}

for (const variant of [false, true]) {
  test(`${variant ? 'MyOSINT' : 'MyRecon'} lets a customer whose charge failed pay once, saying the old subscription closes`, async t => {
    const { page, state, get } = await open(t, { variant, subscription: { id: 'I-UNPAID', provider: 'paypal', plan: 'monthly', amount: 399,
      status: 'active', active: false, overdue: true, period: 'trial', until: Date.now() - 2 * DAY, trial_eligible: false } });
    await get('#pricingHeading').filter({ hasText: 'did not go through' }).waitFor();
    assert.equal(await get('[data-subscribe]:visible').count(), 0, 'No second subscription beside an unpaid one');
    assert.equal(await get('#passLead').innerText(), 'Pay once to get back in');
    assert.match(await get('#subscriptionDetails').innerText(), /did not go through, so Pro is paused\. PayPal tries again automatically/);
    assert.ok(await get('#cancelSubscription').isVisible());
    assert.ok(!/free for 3 days|free trial/i.test(await get('[data-plan-card="basic"]').innerText()), 'The used trial is not offered again');
    await get('#buyPass').click();
    assert.match(await get('#passTerms').innerText(), /unpaid US\$3\.99\/month subscription is closed first/);
    await get('#payPass').click();
    await page.waitForURL(/www\.paypal\.com/);
    assert.deepEqual(state.orders, [{ plan: 'pass_month', provider: 'paypal', replace_overdue: true }]);
    assert.deepEqual(state.errors, []);
  });
}

test('a paused PayPal subscription is never described as renewing or being retried', async t => {
  const paused = { id: 'I-PAUSED', provider: 'paypal', plan: 'monthly', amount: 399, status: 'suspended', trial_eligible: false };
  const unpaid = await open(t, { subscription: { ...paused, active: false, overdue: true, period: 'trial', until: Date.now() - 12 * DAY } });
  await unpaid.get('#subscriptionDetails').filter({ hasText: 'PayPal has stopped trying to charge it' }).waitFor();
  const paid = await open(t, { subscription: { ...paused, active: true, overdue: false, period: 'paid:1', until: Date.now() + 20 * DAY } });
  await paid.get('#subscriptionDetails').filter({ hasText: 'PayPal has paused renewals' }).waitFor();
  assert.ok(!/Next charge/.test(await paid.get('#subscriptionDetails').innerText()));
  assert.ok(await paid.get('#cancelSubscription').isVisible());
});

test('a renewing subscriber sees their own price and is not offered a second payment', async t => {
  const { get } = await open(t, { subscription: { id: 'I-OLD', provider: 'paypal', plan: 'yearly', amount: 1999, status: 'active',
    active: true, period: 'paid:1', until: Date.now() + 90 * DAY, trial_eligible: false } });
  await get('#subscriptionDetails').filter({ hasText: 'US$19.99/year' }).waitFor();
  assert.match(await get('#subscriptionDetails').innerText(), /Unlimited scans/);
  assert.ok(await get('#buyPass').isHidden());
});

const unapproved = (extra = {}) => ({ id: 'I-OPEN', provider: 'paypal', plan: 'monthly', amount: 399, status: 'approval_pending',
  active: false, overdue: false, until: 0, trial_eligible: true, approval_url: 'https://www.paypal.com/webapps/billing/subscriptions?ba_token=BA-1', ...extra });

for (const variant of [false, true]) {
  test(`${variant ? 'MyOSINT' : 'MyRecon'} tells someone back from PayPal that nothing was charged and what they can do`, async t => {
    const { page, state, get } = await open(t, { variant, query: '?region=intl&subscription=cancel&ba_token=BA-1', subscription: unapproved() });
    await get('#unfinishedCheckout').waitFor();
    assert.equal(await get('#unfinishedHeading').innerText(), 'Nothing was charged');
    assert.match(await get('#unfinishedCopy').innerText(), /3-day free trial has not started and is still yours/);
    assert.match(await get('#unfinishedTerms').innerText(), /3 days free, then US\$3\.99\/month until you cancel.*no renewal/);
    assert.equal(await get('#unfinishedResume').getAttribute('href'), unapproved().approval_url);
    assert.match(await get('#subscriptionStatus').innerText(), /Nothing was charged/);
    assert.ok(!/contact support/i.test(await get('#subscriptionDetails').innerText()));
    assert.equal(new URL(page.url()).search, '');
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await get('#unfinishedCheckout').evaluate(n => n.scrollWidth <= n.clientWidth + 1 && n.getBoundingClientRect().right <= innerWidth), `${width} overflow`);
    }
    assert.equal(await get('#unfinishedPass').innerText(), 'Pay US$1.99 once for 7 days');
    await get('#unfinishedPass').click();
    assert.equal(await get('#passHeading').innerText(), 'Pro for 7 days');
    assert.deepEqual(state.orders, [], 'Opening the review creates no order');
    await get('#payPass').click();
    await page.waitForURL(/www\.paypal\.com\/checkoutnow/);
    assert.deepEqual(state.orders, [{ plan: 'pass_week', provider: 'paypal' }]);
    assert.deepEqual(state.errors, []);
  });
}

test('a used trial is not described as unused after an unfinished checkout', async t => {
  const { get } = await open(t, { subscription: unapproved({ trial_eligible: false }) });
  await get('#unfinishedCheckout').waitFor();
  assert.ok(!/trial/i.test(await get('#unfinishedCheckout').innerText()));
  assert.equal(await get('#unfinishedResume').innerText(), 'Finish on PayPal');
});

test('a late approval is waited for, never called unfinished', async t => {
  const { state, get } = await open(t, { query: '?region=intl&subscription=return', subscription: unapproved() });
  await get('#subscriptionStatus').filter({ hasText: 'Confirming your approval' }).waitFor();
  assert.ok(await get('#unfinishedCheckout').isHidden());
  state.subscription = { ...unapproved(), approval_url: undefined, status: 'active', active: true, period: 'trial', until: Date.now() + 3 * DAY };
  await get('#subscriptionStatus').filter({ hasText: 'Pro is ready' }).waitFor();
  assert.ok(await get('#unfinishedCheckout').isHidden());
});

test('an approval that never arrives asks for a status check, which then shows the options', async t => {
  const { get } = await open(t, { query: '?region=intl&subscription=return', subscription: unapproved() });
  await get('#subscriptionStatus').filter({ hasText: 'not confirmed your approval yet' }).waitFor();
  assert.ok(await get('#unfinishedCheckout').isHidden());
  await get('#refreshSubscription').click();
  await get('#unfinishedCheckout').waitFor();
});

test('an untrusted or missing approval link never reaches the panel, and others do not see it', async t => {
  for (const subscription of [unapproved({ approval_url: 'https://www.paypal.com.evil.test/x' }), unapproved({ approval_url: undefined }), null]) {
    const { get } = await open(t, { subscription });
    await get('#buyPass:enabled').waitFor();
    await get('#subscriptionDetails').filter({ hasText: subscription ? 'not finished' : 'No Pro subscription' }).waitFor();
    assert.ok(await get('#unfinishedCheckout').isHidden());
  }
});

test('signed out after leaving PayPal still hears that nothing was charged', async t => {
  const { get } = await open(t, { signedIn: false, query: '?region=intl&subscription=cancel' });
  await get('#subscriptionStatus').filter({ hasText: 'Nothing was charged. Sign in' }).waitFor();
});

test('the browser Back button from PayPal shows the unfinished checkout instead of a stale page', async t => {
  const { page, state, get } = await open(t);
  await get('[data-subscribe="paypal"]:enabled').click();
  assert.ok(await get('#subscriptionDialog').evaluate(n => n.open));
  state.subscription = unapproved();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await get('#unfinishedCheckout').waitFor();
  await get('#subscriptionStatus').filter({ hasText: 'Nothing was charged' }).waitFor();
  assert.ok(!await get('#subscriptionDialog').evaluate(n => n.open));
  assert.deepEqual(state.errors, []);
});

test('an unapproved PayPal trial can be left for another plan, but not once the trial is used', async t => {
  const { get } = await open(t, { subscription: unapproved() });
  await get('#unfinishedCheckout').waitFor();
  assert.match(await get('#subscriptionDetails').innerText(), /Finish it, or choose another plan or a one-time pass above/);
  await get('[data-billing="yearly"]').click();
  await get('[data-subscribe="paypal"]:enabled').click();
  assert.match(await get('#checkoutNotice').innerText(), /US\$3\.99\/month checkout was never approved and nothing was charged\. Continuing starts this plan instead/);
  assert.ok(await get('#checkoutManage').isHidden());
  await get('#basicConsent').check();
  assert.ok(await get('#startBasic').isEnabled());

  const used = await open(t, { subscription: unapproved({ trial_eligible: false }) });
  await used.get('#unfinishedCheckout').waitFor();
  assert.doesNotMatch(await used.get('#subscriptionDetails').innerText(), /another plan/);
  await used.get('[data-billing="yearly"]').click();
  await used.get('[data-subscribe="paypal"]:enabled').click();
  assert.ok(await used.get('#startBasic').isDisabled(), 'a second approval would charge at once');
});

for (const variant of [false, true]) {
  test(`${variant ? 'MyOSINT' : 'MyRecon'} offers a one-time card payment to people without PayPal`, async t => {
    const { page, state, get } = await open(t, { variant, timezoneId: 'America/New_York' });
    await get('[data-subscribe="paypal"]:enabled').click();
    await get('#cardInstead').waitFor();
    assert.equal(await get('#startBasic').innerText(), 'Start free trial with PayPal');
    assert.match(await get('#cardInstead').innerText(), /or pay once, no renewal\s+7 days for US\$1\.99 with a card\s+No PayPal account needed where PayPal offers card payment/);
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await get('#subscriptionDialog').evaluate(n => n.scrollWidth <= n.clientWidth), `fits ${width}`);
    }
    if (process.env.SHOT) await get('#subscriptionDialog').screenshot({ path: process.env.SHOT + (variant ? '-mo.png' : '-mr.png') });
    await get('#cardInsteadPass').click();
    await get('#passDialog[open]').waitFor();
    assert.equal(await get('#subscriptionDialog').evaluate(n => n.open), false);
    assert.match(await get('#passHeading').innerText(), /7 days/);
    assert.deepEqual(state.orders, []);
    await get('#payPass').click();
    await page.waitForURL(/www\.paypal\.com\/checkoutnow/);
    assert.deepEqual(state.orders, [{ plan: 'pass_week', provider: 'paypal' }]);
    assert.deepEqual(state.errors, []);
  });
}

test('India is not sent to PayPal for a card payment', async t => {
  const { get } = await open(t, { query: '?region=in' });
  await get('[data-subscribe="razorpay"]:enabled').click();
  assert.ok(await get('#cardInstead').isHidden());
});
