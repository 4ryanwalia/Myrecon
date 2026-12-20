const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { measurePage } = require('../scripts/site-variants/myosint/measurement.cjs');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const policy = require('../vercel.json').headers.flatMap(rule => rule.headers)
  .find(header => header.key === 'Content-Security-Policy').value;
const variant = 'scripts/site-variants/myosint/';
const origin = 'https://fixture.test';
const settings = '#ms-measure-choice';
const preference = 'ms_tool_analytics_v1';

test('tool pages preserve the bounded campaign config and replace the eager tag only once', () => {
  for (const file of ['index.html', 'pricing.html', 'cookies.html', 'deep-search.html', 'link-checker.html',
    'breaches/1win.html', 'username-checker.html', 'dns-lookup.html']) {
    const source = read(file);
    const html = measurePage(source, '/' + file);
    assert.equal(html, measurePage(html, '/' + file));
    assert.doesNotMatch(html, /<script[^>]+googletagmanager\.com/);
    assert.equal(html.split('myosint-measurement.js').length, 2, file);
    assert.equal(html.split('id="ms-measure-choice"').length, 2, file);
    assert.match(html, /analytics_storage:'denied'/);
    assert.match(html, /utm_campaign/);
  }
  assert.equal(measurePage(read('about.html'), '/about.html'), read('about.html'));
});

function fixture(pricing) {
  const source = read(pricing ? 'pricing.html' : 'index.html');
  const bootstrap = source.slice(source.indexOf('<script src="/assets/js/recommendation-analytics'),
    source.indexOf('<meta charset'));
  const controls = pricing
    ? '<button data-subscribe="razorpay" onclick="document.querySelector(\'dialog\').showModal()">Review</button>' +
      '<dialog id="subscriptionDialog"><input type="hidden" id="basicPlan" value="inr_yearly"><div id="trialTimeline"></div></dialog>'
    : '<input name="scope" type="radio" value="full"><div id="results"><p>private-text</p><button data-export="private-file">Test</button>' +
      '<a href="https://example.test/private-link">private-text</a></div><input value="private-input">';
  return measurePage('<!doctype html><html><head><title>Public page</title>' + bootstrap +
    '<link rel="canonical" href="' + origin + (pricing ? '/pricing' : '/') + '"></head><body>' + controls +
    '<footer><div class="site-footer__bottom"></div></footer></body></html>', pricing ? '/pricing.html' : '/index.html');
}

test('account steps require explicit permission and distinguish real clicks from opening a review', async t => {
  const browser = await chromium.launch({ channel:'chrome', headless:true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const steps = [];
  await page.addInitScript(() => {
    window.MyReconAccount = {
      state: () => ({ user:{ uid:'private-id' } }), canTryPro: () => true,
      authHeaders: async () => ({ Authorization:'Bearer fixture' })
    };
  });
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'www.googletagmanager.com') return route.fulfill({ body:'', contentType:'text/javascript' });
    if (url.pathname === '/api/trial-steps') {
      assert.equal(req.headers().authorization, 'Bearer fixture');
      assert.equal(req.headers().referer, undefined);
      assert.deepEqual(Object.keys(req.postDataJSON()), ['step']);
      steps.push(req.postDataJSON().step);
      return route.fulfill({status:204});
    }
    if (url.pathname === '/pricing') return route.fulfill({contentType:'text/html',body:fixture(true)
      .replace('</dialog>', '<input id="basicConsent" type="checkbox"></dialog>')});
    if (url.pathname === '/assets/js/myosint-measurement.js') return route.fulfill({
      contentType:'text/javascript',body:read(variant + 'measurement.js')});
    return route.fulfill({contentType:'text/javascript',body:''});
  });
  await page.goto(origin + '/pricing#trial');
  await page.locator('[data-subscribe]').click();
  await page.keyboard.press('Escape');
  assert.deepEqual(steps, []);
  await page.locator('summary').click();
  await page.locator(settings).check();
  await page.evaluate(() => document.querySelector('[data-subscribe]').click());
  await page.locator('#basicConsent').check();
  await page.evaluate(() => MyOsintMeasure.continuing());
  await page.keyboard.press('Escape');
  await page.waitForLoadState('networkidle');
  assert(!steps.includes('trial_clicked'));
  await page.locator('[data-subscribe]').click();
  const handoff = page.waitForResponse(response => response.url().endsWith('/api/trial-steps')
    && response.request().postDataJSON().step === 'provider_opened');
  await page.evaluate(() => MyOsintMeasure.provider('opened','monthly'));
  await handoff;
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog').open);
  const dismissal = page.waitForResponse(response => response.url().endsWith('/api/trial-steps')
    && response.request().postDataJSON().step === 'provider_dismissed');
  await page.evaluate(() => MyOsintMeasure.provider('dismissed','monthly'));
  await dismissal;
  assert.deepEqual(steps.sort(), ['eligible','pricing_viewed','trial_landed','offer_seen','review_opened',
    'terms_checked','continue_clicked','review_closed','trial_clicked','provider_opened','provider_dismissed'].sort());
});

test('analytics consent, privacy signals, report visibility, checkout and redaction with a local mock tag', async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  const tagLoads = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'www.googletagmanager.com') {
      tagLoads.push(route.request().headers().referer);
      return route.fulfill({
        contentType: 'application/javascript',
        body: 'window.testTag = { refers: document.referrer, url: location.href, links: document.links.length, inputs: document.querySelectorAll("input").length };'
      });
    }
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/' || url.pathname === '/pricing') return route.fulfill({
      contentType: 'text/html', body: fixture(url.pathname === '/pricing'),
      headers: { 'Content-Security-Policy': policy, 'X-Frame-Options': 'DENY' }
    });
    if (url.pathname === '/assets/js/myosint-measurement.js') return route.fulfill({
      contentType: 'text/javascript', body: read(variant + 'measurement.js')
    });
    if (url.pathname === '/assets/js/recommendation-analytics.js') return route.fulfill({
      contentType: 'text/javascript', body: read('assets/js/recommendation-analytics.js')
    });
    return route.abort();
  });

  const sent = () => page.evaluate(() => document.querySelector('iframe')?.contentWindow.dataLayer
    ?.filter(c => c[0] === 'event').map(c => [c[1], c[2]]) || []);
  const waitForTag = () => page.waitForFunction(() => document.querySelector('iframe')?.contentWindow.testTag);
  await page.goto(origin);
  await page.evaluate(() => {
    MyOsintMeasure.sample('opened');
    MyReconAnalytics.scanComplete('email', null, false);
    gtag('consent', 'update', { ad_storage: 'granted' });
    MyOsintMeasure.selected('email');
  });
  assert.equal(tagLoads.length, 0);
  await page.locator('summary').click();
  assert.equal(await page.locator(settings).isChecked(), false);
  await page.locator(settings).check();
  await waitForTag();
  assert.deepEqual(await page.evaluate(() => document.querySelector('iframe').contentWindow.testTag),
    { refers: origin + '/', url: 'about:blank', links: 0, inputs: 0 });
  await page.locator('[name="scope"]').check();
  await page.evaluate(() => {
    document.title = 'private-print-title';
    MyOsintMeasure.selected('private-tool');
    MyOsintMeasure.selected('email');
    MyOsintMeasure.failed('username', 'private-query');
    MyOsintMeasure.failed('deepsearch', 'cancelled');
    MyOsintMeasure.sample('completed');
    for (const step of ['opened', 'opened', 'completed', 'completed']) MyOsintMeasure.sample(step);
    MyReconAnalytics.scanStart('username', 'extended', true);
    window.MyReconAccount = { state: () => ({ account: { plan: 'basic' } }) };
    MyReconAnalytics.scanComplete('username', 'extended', true);
  });
  await page.waitForFunction(() => dataLayer.some(c => c[1] === 'results_viewed'));
  await page.locator('[data-export]').dblclick();
  let events = await sent();
  assert.deepEqual(events.map(e => e[0]), ['homepage_view', 'coverage_selected', 'tool_selected', 'search_failed',
    'search_cancelled', 'sample_report_opened', 'sample_report_completed', 'scan_start', 'scan_complete',
    'first_pro_feature_used', 'results_viewed', 'result_action']);
  assert.equal(events[1][1].coverage, 'standard');
  assert.equal(events[3][1].error_category, 'unavailable');
  assert.doesNotMatch(JSON.stringify(events), /private/);
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), [preference]);

  await page.goto(origin + '/pricing?region=in');
  await waitForTag();
  await page.locator('[data-subscribe]').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => dataLayer.some(c => c[1] === 'checkout_review_closed'));
  await page.evaluate(() => {
    const m = window.MyOsintMeasure;
    m.provider('opened','private-order');
    m.provider('error','yearly');
    for (const step of ['opened','failed','failed','dismissed']) m.provider(step, 'inr_yearly');
    for (const step of ['opened','dismissed','dismissed']) m.provider(step, 'inr_yearly');
  });
  events = await sent();
  assert.deepEqual(events.map(e => e[0]), ['pricing_viewed', 'trial_cta_clicked', 'checkout_review_closed',
    'checkout_failed', 'payment_provider_opened', 'payment_provider_failed', 'payment_provider_opened', 'payment_provider_dismissed']);
  assert.equal(events[1][1].payment_provider, 'razorpay');
  assert.equal(events[1][1].billing_interval, 'annual');
  assert.doesNotMatch(JSON.stringify(events), /private|subscription_confirmed|conversion/);
  assert.deepEqual(tagLoads, [undefined, undefined]);

  await page.goto(origin + '/#free-account');
  await waitForTag();
  await page.evaluate(() => {
    MyReconAnalytics.signUpStart('guide');
    MyReconAnalytics.signUp(false, 'guide');
  });
  events = await sent();
  assert.deepEqual(events.map(e => e[0]), ['homepage_view', 'sign_up_start', 'login']);
  assert.equal(events.at(-1)[1].entry_point, 'guide');
  assert.equal(events.at(-1)[1].page_location, origin + '/');

  for (const unsafe of ['/?email=private', '/#tool=email&q=private', '/pricing?subscription=return&token=private']) {
    await page.goto(origin + unsafe);
    assert.equal(await page.locator('iframe').count(), 0);
    await page.evaluate(() => { MyOsintMeasure.selected('email'); });
    assert.equal(await page.evaluate(() => dataLayer.some(c => c[0] === 'event')), false);
  }
  await page.goto(origin + '/pricing?subscription=return');
  await waitForTag();
  assert.deepEqual((await sent()).map(e => e[0]), ['pricing_viewed']);
  await page.locator('summary').click();
  await page.locator(settings).uncheck();
  assert.equal(await page.locator('iframe').count(), 0);
  await page.evaluate(() => MyOsintMeasure.provider('opened', 'monthly'));
  assert.equal(await page.evaluate(() => dataLayer.some(c => c[1] === 'payment_provider_opened')), false);
  await page.locator(settings).check();
  await waitForTag();
  await page.evaluate(() => gtag('consent', 'update', { analytics_storage: 'denied' }));
  assert.equal(await page.locator('iframe').count(), 0);
  assert.equal(await page.locator(settings).isChecked(), false);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), preference), null);
  await page.evaluate(key => localStorage.setItem(key, 'yes'), preference);
  await page.goto(origin + '/?mr_benchmark=1');
  assert.equal(await page.locator(settings).isDisabled(), true);
  await page.evaluate(() => sessionStorage.clear());
  await page.addInitScript(() => {
    if (location.pathname === '/pricing') Object.defineProperty(navigator, 'doNotTrack', { value: '1' });
    else Object.defineProperty(navigator, 'globalPrivacyControl', { value: true });
  });
  await page.goto(origin);
  assert.equal(await page.locator(settings).isDisabled(), true);
  await page.goto(origin + '/pricing');
  assert.equal(await page.locator(settings).isDisabled(), true);
  assert.equal(tagLoads.length, 5);
  assert.deepEqual(errors, []);
});
