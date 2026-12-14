const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { createDocument } = require('@mixmark-io/domino');
const { pricingPage } = require('../scripts/site-variants/myosint/pricing.cjs');
const { workspacePage } = require('../scripts/site-variants/myosint/workspace.cjs');

const root = path.resolve(__dirname, '..');
const variant = path.join(root, 'scripts/site-variants/myosint');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('pricing.html');
const html = pricingPage(source);

test('pricing keeps all controls, legal links, Android review attribution and metadata', () => {
  const before = createDocument(source);
  const after = createDocument(html);
  assert.equal(after.documentElement.getAttribute('data-theme'), 'dark');
  assert.match(read('terms.html'), /120 monthly or 10 yearly charges/);
  for (const { id } of before.querySelectorAll('[id]')) {
    assert.equal(after.querySelectorAll(`[id="${id}"]`).length, 1, id);
  }
  for (const selector of ['head script[type="application/ld+json"]', '.pricing-faq details', '.play-reviews', '.subscription-consent a']) {
    const values = doc => Array.from(doc.querySelectorAll(selector), n => [n.textContent, n.getAttribute('href')]);
    assert.deepEqual(values(after), values(before), selector);
  }
  assert.equal(after.querySelector('#basicConsent').hasAttribute('checked'), false);
  assert.equal(after.querySelector('.pricing-sample a').getAttribute('href'), '/#example-investigation');
});

test('regional loading, yearly totals, eligibility changes and mock authorization recovery', async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ timezoneId: 'America/New_York', reducedMotion: 'reduce' });
  page.setDefaultTimeout(15000);
  const errors = [], creates = [];
  page.on('pageerror', error => errors.push(error.message));
  let releaseRegion, current = null;
  const pending = new Promise(resolve => { releaseRegion = resolve; });
  const scripts = `<script>
      let user = null;
      window.events = [];
      window.MyOsintMeasure = {provider: (...args) => events.push(args)};
      window.MyReconAccount = {
        enabled: true, ready: Promise.resolve(), state: () => ({ user }),
        signIn: async () => { user = { uid: "fixture" }; },
        authHeaders: async () => ({}), refreshAccount: async () => {},
        friendly: e => e.message, onChange: () => {}
      };
      window.Razorpay = function(options) {
        this.on = (_, callback) => { window.failCheckout = callback };
        this.open = () => { window.dismissCheckout = options.modal.ondismiss };
      };
    </script><script src="/assets/js/subscriptions.js"></script>`;
  const fixture = workspacePage(html, '/pricing.html')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
    .replace('</head>', '<link rel="stylesheet" href="/assets/css/myosint-pricing.css"></head>')
    .replace('</body>', scripts + '</body>');
  await page.route('**/*', async route => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    if (origin !== 'https://billing.test') return route.abort();
    if (pathname === '/pricing') return route.fulfill({ contentType: 'text/html', body: fixture });
    if (pathname === '/api/geo') {
      await pending;
      return route.fulfill({ json: { country: 'IN' } });
    }
    if (pathname === '/api/plans') return route.fulfill({ json: {
      subscriptions: ['monthly', 'yearly', 'inr_monthly', 'inr_yearly'].map(id => ({ id, enabled: true }))
    } });
    if (pathname === '/api/billing/subscriptions') {
      if (request.method() === 'GET') return route.fulfill({ json: { subscription: current } });
      const body = request.postDataJSON();
      creates.push(body);
      if (body.plan.startsWith('inr_')) return route.fulfill({ json: { provider: 'razorpay', id: 'test' } });
      return route.fulfill({ status: 503, json: { error: 'Test provider unavailable.' } });
    }
    if (pathname.startsWith('/assets/')) {
      const file = pathname.startsWith('/assets/css/myosint-')
        ? path.join(variant, path.basename(pathname).slice('myosint-'.length))
        : path.join(root, pathname);
      if (fs.existsSync(file)) return route.fulfill({ path: file });
    }
    return route.abort();
  });
  const get = selector => page.locator(selector);
  const pro = get('[data-subscribe]:visible');
  const snap = async name => {
    if (process.env.MYOSINT_PRICING_SHOTS) await page.screenshot({
      path: path.join(process.env.MYOSINT_PRICING_SHOTS, name + '.png'), animations: 'disabled'
    });
  };
  await page.goto('https://billing.test/pricing');
  assert.ok(await get('#proPrice').isHidden());
  assert.ok(await pro.isDisabled());
  releaseRegion();
  await get('[data-subscribe="razorpay"]:enabled').waitFor();
  assert.equal(await get('#proPrice').innerText(), '₹299');
  assert.equal(await pro.count(), 1);
  await pro.click();
  assert.match(await get('#checkoutBenefits').innerText(), /Unlimited Standard scans/);
  assert.match(await get('#trialTimeline').innerText(), /3 Extended scans/);
  assert.ok(await get('#basicAllowance').isHidden());
  await get('#extendedAllowance summary').focus();
  await page.keyboard.press('Enter');
  assert.ok(await get('#basicAllowance').isVisible());
  assert.match(await get('#basicAllowance').innerText(), /10 Extended scans per paid month.*expire/);
  await page.keyboard.press('Escape');
  const slider = get('.billing-slider');
  const checkSelection = async period => {
    const button = get(`[data-billing="${period}"]`);
    const [bar, target] = await Promise.all([slider.boundingBox(), button.boundingBox()]);
    assert.ok(Math.abs(bar.x - target.x) < 1 && Math.abs(bar.width - target.width) < 1);
    assert.ok(bar.height >= 44);
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal(await button.evaluate(n => getComputedStyle(n).color), 'rgb(20, 24, 33)');
    assert.equal(await slider.evaluate(n => getComputedStyle(n).backgroundColor), 'rgb(255, 255, 255)');
  };
  assert.ok(await slider.evaluate(n => parseFloat(getComputedStyle(n).transitionDuration) <= .001));
  for (const width of [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: width < 390 ? 640 : 900 });
    for (const theme of ['dark', 'light']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} ${theme}`);
      assert.ok(await pro.evaluate(button => button.getBoundingClientRect().height >= 44));
      assert.equal(await get('#proHeading').evaluate(n => getComputedStyle(n).color),
        theme === 'dark' ? 'rgb(255, 207, 106)' : 'rgb(136, 89, 9)');
      await checkSelection('monthly');
      if (width === 390 || width === 1440) await snap(`plan-${theme}-${width}`);
    }
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.ok(await slider.evaluate(n => parseFloat(getComputedStyle(n).transitionDuration) > 0));
  await get('[data-billing="yearly"]').press('Enter');
  await slider.evaluate(n => Promise.all(n.getAnimations().map(a => a.finished)));
  await checkSelection('yearly');
  assert.ok(await get('[data-billing="yearly"]').evaluate(n =>
    document.activeElement === n && getComputedStyle(n).outlineStyle !== 'none'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 360, height: 740 });
  await checkSelection('yearly');
  await snap('plan-annual-360');
  assert.equal(await get('#proPrice').innerText(), '₹1,999');
  assert.match(await get('#proCredits').innerText(), /120/);
  await pro.press('Enter');
  assert.ok(await get('#closeSubscription').evaluate(button => button === document.activeElement));
  assert.match(await get('#basicTerms').innerText(), /₹1,999\/year/);
  assert.match(await get('#checkoutBenefits').innerText(), /Unlimited Standard scans/);
  assert.ok(await get('#basicAllowance').isHidden());
  await get('#extendedAllowance summary').click();
  assert.match(await get('#basicAllowance').innerText(), /120 Extended scans per paid year.*expire/);
  await get('#extendedAllowance summary').click();
  assert.match(await get('#authorizationNote').innerText(), /refundable/);
  assert.match(await get('#authorizationNote').innerText(), /10 annual/);
  assert.equal(await get('#startBasic').innerText(), 'Continue to Razorpay');
  assert.ok(await get('#startBasic').isDisabled());
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 480 : 844 });
    const fits = await get('#subscriptionDialog').evaluate(node =>
      node.scrollWidth <= node.clientWidth && node.getBoundingClientRect().height < innerHeight);
    assert.ok(fits, `review fits at ${width}`);
    await snap(`review-${width}`);
  }
  await get('#basicConsent').check();
  await page.keyboard.press('Escape');
  assert.ok(await get('#subscriptionDialog').isHidden());
  assert.ok(await pro.evaluate(button => button === document.activeElement));
  await get('#regionSwitch').press('Enter');
  assert.equal(await get('#proPrice').innerText(), '$19.99');
  await pro.click();
  assert.equal(await get('#startBasic').innerText(), 'Sign in with Google');
  assert.equal(await get('#basicConsent').isChecked(), false);
  current = { plan: 'yearly', status: 'expired', active: false, trial_eligible: false };
  await get('#basicConsent').check();
  await get('#startBasic').click();
  await get('#checkoutStatus').filter({ hasText: 'used its trial' }).waitFor();
  assert.deepEqual(creates, []);
  assert.equal(await get('#basicConsent').isChecked(), false);
  assert.ok(await get('#trialTimeline').isHidden());
  await get('#extendedAllowance summary').click();
  assert.ok(await get('#basicAllowance').isVisible());
  assert.match(await get('#basicAllowance').innerText(), /120 Extended scans per paid year.*expire/);
  assert.match(await get('#basicTerms').innerText(), /starting today/);
  await get('#basicConsent').check();
  await get('#startBasic').click();
  await get('#checkoutStatus').filter({ hasText: 'Test provider unavailable' }).waitFor();
  await get('#closeSubscription').click();
  await get('#regionSwitch').click();
  await pro.click();
  await get('#basicConsent').check();
  await get('#startBasic').click();
  await get('#subscriptionDialog').waitFor({ state: 'hidden' });
  await page.evaluate(() => { window.failCheckout(); window.dismissCheckout(); });
  assert.match(await get('#subscriptionStatus').innerText(), /Authorization failed/);
  await pro.click();
  await get('#basicConsent').check();
  await get('#startBasic').click();
  await get('#subscriptionDialog').waitFor({ state: 'hidden' });
  await page.evaluate(() => window.dismissCheckout());
  assert.match(await get('#subscriptionStatus').innerText(), /Razorpay closed/);
  assert.deepEqual(creates, [{ plan: 'yearly', consent: true }, { plan: 'inr_yearly', consent: true }, { plan: 'inr_yearly', consent: true }]);
  assert.deepEqual(await page.evaluate(() => window.events), [
    ['error', 'yearly'], ['opened', 'inr_yearly'], ['failed', 'inr_yearly'],
    ['opened', 'inr_yearly'], ['dismissed', 'inr_yearly']
  ]);
  // A confirmed trial and a paid subscriber may review and cancel, never
  // approve another order from the comparison cards.
  for (const [period, plan, heading, charge] of [
    ['trial', 'inr_monthly', 'Your Pro trial', /₹299\/month with Razorpay/],
    ['paid:1', 'yearly', 'Your Pro subscription', /US\$19\.99\/year with PayPal/],
  ]) {
    current = { id: 'fixture', plan, provider: plan.startsWith('inr_') ? 'razorpay' : 'paypal',
      period, status: 'active', active: true, until: Date.now() + 86400000, trial_eligible: false };
    await get('#refreshSubscription').press('Enter');
    await get('#pricingIntroCopy').filter({ hasText: charge }).waitFor();
    assert.equal(await get('#pricingHeading').innerText(), heading);
    await pro.press('Space');
    assert.ok(await get('#basicConsent').isHidden());
    assert.ok(await get('#startBasic').isHidden());
    await get('#checkoutManage').press('Enter');
    assert.ok(await get('#refreshSubscription').evaluate(button => button === document.activeElement));
    await get('#cancelSubscription').press('Enter');
    assert.ok(await get('#cancelSubscriptionInput').evaluate(input => input === document.activeElement));
    assert.ok(await get('#confirmCancelSubscription').isDisabled());
    await page.keyboard.press('Escape');
    assert.ok(await get('#cancelSubscription').evaluate(button => button === document.activeElement));
  }
  assert.equal(creates.length, 3);
  assert.deepEqual(errors, []);
});
