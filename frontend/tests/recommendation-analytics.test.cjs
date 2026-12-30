const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { updateGoogleTag, normalizeAnalyticsBootstrap } = require('../scripts/install-google-tag');
const source = fs.readFileSync(require('node:path').join(__dirname, '../assets/js/recommendation-analytics.js'), 'utf8');
function load(url = 'https://www.myrecon.xyz/', referrer = '', storage = new Map(), broken = false, reload = false) {
  const configs = [], events = [], callbacks = [];
  const window = { dataLayer: [], gtag: (...args) => (args[0] === 'config' ? configs : events).push(args) };
  vm.runInNewContext(source, { window, URL, Date, location: new URL(url),
    performance: { getEntriesByType: () => [{type: reload ? 'reload' : 'navigate'}] },
    document: { referrer, readyState: 'loading', title: 'Public title',
      querySelector: () => ({ href: new URL(url).pathname }),
      addEventListener: (name, cb) => { if (name === 'click') window.click = cb; else callbacks.push(cb); } },
    sessionStorage: { getItem(k) { if (broken) throw Error(); return storage.get(k); },
      setItem(k, v) { if (broken) throw Error(); storage.set(k, v); } } });
  callbacks.forEach(cb => cb());
  return { api: window.MyReconAnalytics, configs, events, storage, window,
    consent: value => window.dataLayer.push(['consent', 'update', { analytics_storage: value }]),
    click(href, offer, nudge = false) {
      const link = { href, hasAttribute: () => !!offer, getAttribute: () => offer, classList: { contains: () => nudge } };
      window.click({ target: { closest: () => link } });
    } };
}
test('referral survives internal navigation; reports contain only bounded metadata', () => {
  const a = load('https://www.myrecon.xyz/?q=secret@example.com', 'https://chatgpt.com/c/private');
  assert.equal(a.events[0][1], 'ai_referred_visit');
  const b = load('https://www.myrecon.xyz/?username=private#secret', 'https://www.myrecon.xyz/guide', a.storage);
  assert.equal(b.events.length, 0);
  b.api.scanComplete('username', 'quick', false);
  b.api.signUp(true);
  assert.equal(b.events[0][2].ai_source, 'chatgpt');
  assert.equal(b.events[0][2].scan_outcome, 'complete');
  assert.equal(b.events[1][1], 'sign_up');
  assert.doesNotMatch(JSON.stringify([...a.events, ...b.events]), /secret|private|example.com/);
});
test('refreshing an AI landing page does not duplicate its visit', () => {
  const a = load(undefined, 'https://chatgpt.com/');
  const b = load(undefined, 'https://chatgpt.com/', a.storage, false, true);
  assert.equal(b.events.length, 0);
  b.api.scanComplete('username', 'quick', false);
  assert.equal(b.events[0][2].ai_source, 'chatgpt');
});
test('spoofed hosts, stale attribution and another external source are not attributed', () => {
  assert.equal(load(undefined, 'https://chatgpt.com.evil.test/').events.length, 0);
  const a = load(undefined, 'https://claude.ai/');
  const b = load(undefined, 'https://search.example/', a.storage);
  b.api.scanComplete('email', '', true);
  assert.equal(b.events[0][2].ai_source, 'unattributed');
  const old = new Map([['mr_ai_attribution_v1', JSON.stringify({source:'gemini',method:'utm',at:0})]]);
  assert.equal(load(undefined, '', old).events.length, 0);
});
test('tagged visits are distinct from referrers; restored users do not count as signups', () => {
  const a = load('https://www.myrecon.xyz/?utm_source=gemini');
  assert.equal(a.events[0][2].attribution_method, 'utm');
  a.api.signUp(false); a.api.signUp(undefined); a.api.scanComplete('secret input', 'secret input', false);
  assert.equal(a.events.length, 1);
});
test('Google sign-in separates new accounts, returning logins, cancellations and failures', () => {
  const a = load('https://www.myosintapp.com/');
  a.consent('granted');
  a.api.signUpStart('nav');
  a.api.signUp(true, 'nav');
  a.api.signUp(false, 'results');
  a.api.signUp(undefined, 'standard');
  a.api.signUp('false', 'guide');
  a.api.signInFailure('auth/popup-closed-by-user', 'standard');
  a.api.signInFailure('auth/network-request-failed', 'deepsearch');
  a.api.signInFailure('auth/unauthorized-domain', 'pricing');
  a.api.signInFailure('sdk_unavailable', 'homepage');
  a.api.signInFailure('redirect_incomplete', 'guide');
  a.api.signInFailure('auth/popup-blocked', 'other');
  assert.deepEqual(a.events.map(([, name, fields]) => [name, fields.entry_point, fields.error_category]), [
    ['sign_up_start', 'nav', undefined], ['sign_up', 'nav', undefined], ['login', 'results', undefined],
    ['sign_in_cancelled', 'standard', 'cancelled'], ['sign_in_failed', 'deepsearch', 'network'],
    ['sign_in_failed', 'pricing', 'domain'], ['sign_in_failed', 'homepage', 'sdk_unavailable'],
    ['sign_in_failed', 'guide', 'redirect_incomplete'], ['sign_in_failed', 'other', 'popup_blocked'],
  ]);
  assert.ok(a.events.every(([, , fields]) => fields.method === 'Google'));
  assert.doesNotMatch(JSON.stringify(a.events), /auth\//);
});
test('sign-in diagnostics require consent, reject raw values and suppress benchmark visits', () => {
  function attempt(api) {
    api.signUpStart('secret@example.com');
    api.signUp(false);
    api.signInFailure('auth/private@example.com', 'constructor');
    api.signInFailure({ code: 'secret', message: 'private' }, ['nav']);
  }
  const a = load('https://www.myosintapp.com/');
  attempt(a.api);
  assert.equal(a.events.length, 0);
  a.consent('granted');
  attempt(a.api);
  a.consent('denied');
  attempt(a.api);
  assert.deepEqual(a.events.map(e => e[1]), ['sign_up_start', 'login', 'sign_in_failed', 'sign_in_failed']);
  assert.ok(a.events.every(e => e[2].entry_point === 'unknown'));
  assert.ok(a.events.slice(2).every(e => e[2].error_category === 'unknown'));
  assert.doesNotMatch(JSON.stringify(a.events), /secret|private|constructor|example\.com/);
  const benchmark = load('https://www.myosintapp.com/?mr_benchmark=1');
  benchmark.consent('granted');
  attempt(benchmark.api);
  assert.equal(benchmark.events.length, 0);
});
test('additional assistants preserve the bounded source across internal navigation', () => {
  const first = load(undefined, 'https://www.perplexity.ai/search/private');
  assert.equal(first.events[0][2].ai_source, 'perplexity');
  assert.equal(first.events[0][2].attribution_method, 'referrer');
  const next = load(undefined, 'https://www.myrecon.xyz/about.html', first.storage);
  next.api.scanComplete('email', '', false);
  assert.equal(next.events[0][2].ai_source, 'perplexity');
  const tagged = load('https://www.myrecon.xyz/?utm_source=chat.deepseek.com');
  assert.equal(tagged.events[0][2].ai_source, 'deepseek');
  assert.equal(tagged.events[0][2].attribution_method, 'utm');
  assert.equal(load(undefined, 'https://www.perplexity.ai.example.org/').events.length, 0);
});
test('primary tool CTA records only a predefined tool and surface', () => {
  const state = load('https://www.myrecon.xyz/digital-footprint-checker.html?q=private@example.com');
  state.api.toolCtaSubmit('email', 'landing_form');
  state.api.toolCtaSubmit('username', 'homepage_tool');
  state.api.toolCtaSubmit('github_profile', 'landing_form');
  state.api.toolCtaSubmit('discord_id', 'landing_form');
  state.api.toolCtaSubmit('github_profile', 'homepage_tool');
  state.api.scanComplete('discord_id', '', false);
  state.api.toolCtaSubmit('private@example.com', 'landing_form');
  state.api.toolCtaSubmit('email', 'private@example.com');
  assert.equal(state.events.length, 4);
  assert.equal(state.events[0][1], 'tool_cta_submit');
  assert.equal(state.events[0][2].scan_tool, 'email');
  assert.equal(state.events[1][2].cta_surface, 'homepage_tool');
  assert.equal(state.events[2][2].scan_tool, 'github_profile');
  assert.equal(state.events[3][2].scan_tool, 'discord_id');
  assert.doesNotMatch(JSON.stringify(state.events), /private|example.com/);
  const benchmark = load('https://www.myrecon.xyz/?mr_benchmark=1');
  benchmark.api.toolCtaSubmit('email', 'homepage_tool');
  assert.equal(benchmark.events.length, 0);
});
test('benchmark flag suppresses conversions across internal pages, even without storage', () => {
  const a = load('https://www.myrecon.xyz/?mr_benchmark=1', 'https://chatgpt.com');
  a.api.scanComplete('username', 'quick', false); a.api.signUp(true);
  assert.equal(a.api.isBenchmark(), true); assert.equal(a.events.length, 0);
  const b = load(undefined, '', a.storage); b.api.signUp(true);
  assert.equal(b.events.length, 0);
  const c = load('https://www.myrecon.xyz/?mr_benchmark=1', '', new Map(), true);
  assert.equal(c.api.isBenchmark(), true);
});

test('the inline pageview guard works before deferred attribution is available', () => {
  const html = updateGoogleTag('<head></head>', 'test page');
  assert.match(html, /<script src="[^"]*recommendation-analytics[^"]*" defer>/);
  assert.equal(updateGoogleTag(html, 'test page'), html);
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1];
  function pageView(path, getItem) {
    const window = { location: { href: 'https://www.myrecon.xyz' + path } };
    const scope = { window, URL, URLSearchParams, Date, document: { referrer: 'https://example.org/private?secret=1' }, sessionStorage: { getItem } };
    Object.defineProperty(scope, 'dataLayer', { get: () => window.dataLayer });
    vm.runInNewContext(inline, scope);
    return window.dataLayer.find(item => item[0] === 'config')[2];
  }
  assert.equal(pageView('/free-osint-tool.html?mr_benchmark=1', () => { throw Error(); }).send_page_view, false);
  assert.equal(pageView('/username-checker.html', () => String(Date.now() + 30_000)).send_page_view, false);
  assert.equal(pageView('/username-checker.html', () => String(Date.now() - 30_000)).send_page_view, true);
  const normal = pageView('/?q=private', () => { throw Error(); });
  assert.equal(normal.send_page_view, true);
  assert.equal(normal.page_location, 'https://www.myrecon.xyz/');
  assert.equal(normal.page_referrer, 'https://example.org');
  // GA4 attributes campaigns from page_location, so tags must survive; inputs must not.
  const tagged = pageView('/?q=private@example.com&utm_source=android_app&utm_medium=app&utm_campaign=breach_story&gclid=Cj0K_abc-1.2', () => null);
  assert.equal(tagged.page_location,
    'https://www.myrecon.xyz/?utm_source=android_app&utm_medium=app&utm_campaign=breach_story&gclid=Cj0K_abc-1.2');
  const owned = pageView('/?utm_source=play_store&utm_medium=listing&utm_campaign=play_listing', () => null);
  assert.equal(owned.page_location, 'https://www.myrecon.xyz/?utm_source=play_store&utm_medium=listing&utm_campaign=play_listing');
  const social = pageView('/?utm_source=instagram&utm_medium=bio&utm_campaign=ny2027', () => null);
  assert.equal(social.page_location, 'https://www.myrecon.xyz/?utm_source=instagram&utm_medium=bio&utm_campaign=ny2027');
  const bugsnaps = pageView('/?utm_source=bugsnaps&utm_medium=share&utm_campaign=breaches_tab', () => null);
  assert.equal(bugsnaps.page_location, 'https://www.myrecon.xyz/?utm_source=bugsnaps&utm_medium=share&utm_campaign=breaches_tab');
  const ext = pageView('/?utm_source=chrome_extension&utm_medium=extension&utm_campaign=email_breach_deck', () => null);
  assert.equal(ext.page_location, 'https://www.myrecon.xyz/?utm_source=chrome_extension&utm_medium=extension&utm_campaign=email_breach_deck');
  const xbrand = pageView('/?utm_source=x&utm_medium=social&utm_campaign=x_brand', () => null);
  assert.equal(xbrand.page_location, 'https://www.myrecon.xyz/?utm_source=x&utm_medium=social&utm_campaign=x_brand');
  const ai = pageView('/blog/x.html?utm_source=chatgpt.com', () => null);
  assert.equal(ai.page_location, 'https://www.myrecon.xyz/blog/x.html?utm_source=chatgpt.com');
  const hostile = pageView('/?utm_source=private@example.com&utm_term=a%20b&utm_content=' + 'x'.repeat(101) + '&UTM_SOURCE=x&utm_id=1&gclid=bad/val', () => null);
  assert.equal(hostile.page_location, 'https://www.myrecon.xyz/');
  const plain = pageView('/?utm_source=private&utm_term=secret&utm_content=query&utm_campaign=person&utm_medium=private&gclid=private', () => null);
  assert.equal(plain.page_location, 'https://www.myrecon.xyz/');
  assert.match(updateGoogleTag('<head></head>', '404.html'), /page_location: analyticsPage.origin \+ '\/404.html'/);
});

test('generated pages and existing pages share one campaign-preserving location line', () => {
  const { PAGE_LOCATION } = require('../scripts/install-google-tag');
  const legacy = updateGoogleTag('<head></head><main>Public guide</main>', 'test page')
    .replace(PAGE_LOCATION, 'page_location: analyticsPage.origin + analyticsPage.pathname,');
  assert.doesNotMatch(legacy, /kept\.set/);
  const migrated = updateGoogleTag(legacy, 'test page');
  assert.ok(migrated.includes(PAGE_LOCATION));
  assert.equal(normalizeAnalyticsBootstrap(legacy), normalizeAnalyticsBootstrap(migrated));
  for (const generator of ['build-blog', 'build-breaches', 'build-case-files', 'build-html-sitemap']) {
    const src = fs.readFileSync(require('node:path').join(__dirname, `../scripts/${generator}.js`), 'utf8');
    assert.match(src, /\$\{PAGE_LOCATION\}/, generator);
    assert.doesNotMatch(src, /page_location: analyticsPage\.origin \+ analyticsPage\.pathname,/, generator);
  }
});

test('trial offer views are bounded, once per surface, and skip benchmark traffic', () => {
  const a = load('https://www.myrecon.xyz/?q=private@example.com');
  assert.equal(a.api.trialOfferView('gate_extended', true, true), true);
  assert.equal(a.api.trialOfferView('gate_extended', true, true), false);
  assert.equal(a.api.trialOfferView('pricing_page', false, false), true);
  assert.equal(a.api.trialOfferView('private@example.com', true), false);
  assert.equal(a.api.trialOfferClick('extended_nudge'), true);
  assert.equal(a.api.trialOfferClick('/pricing'), false);
  assert.deepEqual(a.events.map(e => e[1]), ['trial_offer_view', 'trial_offer_view', 'trial_offer_click']);
  assert.equal(a.events[0][2].offer_surface, 'gate_extended');
  assert.equal(a.events[0][2].signed_in, 'yes');
  assert.equal(a.events[0][2].offer_kind, 'trial');
  assert.equal(a.events[1][2].signed_in, 'no');
  assert.equal(a.events[1][2].offer_kind, 'subscribe');
  assert.doesNotMatch(JSON.stringify(a.events), /private|example\.com/);
  const b = load('https://www.myrecon.xyz/pricing?mr_benchmark=1');
  assert.equal(b.api.trialOfferView('pricing_page', true, true), false);
  assert.equal(b.events.length, 0);
});

test('migrates existing fingerprinted attribution without changing editorial content', () => {
  const html = updateGoogleTag('<head></head><main>Public guide</main>', 'test page');
  const legacy = html.replace('/assets/js/recommendation-analytics.js?v=1" defer',
    '/assets/optimized/js/recommendation-analytics.40ae747792aa.js"')
    .replace(/send_page_view:[\s\S]*?\n\s*\}\);/, 'send_page_view: !window.MyReconAnalytics?.isBenchmark()\n  });');
  const changed = updateGoogleTag(legacy, 'test page');
  assert.match(changed, /recommendation-analytics\.40ae747792aa\.js" defer/);
  assert.doesNotMatch(changed, /window\.MyReconAnalytics/);
  assert.equal(normalizeAnalyticsBootstrap(legacy), normalizeAnalyticsBootstrap(changed));
  assert.notEqual(normalizeAnalyticsBootstrap(changed), normalizeAnalyticsBootstrap(changed.replace('Public guide', 'New guide')));
});

test('subscription funnel accepts bounded steps and plans and suppresses benchmark traffic', () => {
  const a = load('https://www.myrecon.xyz/pricing?email=private@example.com');
  a.api.subscriptionStep('checkout_review', 'yearly');
  a.api.subscriptionStep('provider_handoff', 'inr_monthly');
  a.api.subscriptionStep('purchase', 'yearly');
  a.api.subscriptionStep('checkout_review', 'private@example.com');
  assert.equal(a.events.length, 2);
  assert.equal(a.events[0][1], 'subscription_checkout_review');
  assert.equal(a.events[1][1], 'subscription_provider_handoff');
  assert.doesNotMatch(JSON.stringify(a.events), /private|email|purchase/);
  const b = load('https://www.myrecon.xyz/pricing?mr_benchmark=1');
  b.api.subscriptionStep('checkout_submit', 'monthly');
  assert.equal(b.events.length, 0);
});

test('Ads and GA4 receive only the confirmed plan, safe page and amount, never IDs', () => {
  const a = load('https://www.myosintapp.com/pricing?subscription=return&token=private', 'https://example.org/private');
  assert.equal(a.configs.length, 1);
  assert.equal(a.configs[0][1], 'AW-815111814');
  assert.equal(a.configs[0][2].send_page_view, false);
  assert.equal(a.api.subscriptionConversion('monthly', 'paid'), true);
  assert.equal(a.api.subscriptionConversion('yearly', 'I-BW4222222222'), false);
  assert.equal(a.api.subscriptionConversion('free', 'trial'), false);
  assert.equal(a.api.subscriptionConversion('constructor', 'trial'), false);
  assert.equal(a.events.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(a.events[0])), ['event', 'conversion', {
    send_to: 'AW-815111814/keomCMi5pb4dEIa91oQD', value: 3.99, currency: 'USD',
    page_location: 'https://www.myosintapp.com/pricing', page_referrer: 'https://example.org', page_title: 'Public title',
  }]);
  assert.equal(a.events[1][1], 'subscription_confirmed');
  assert.equal(a.events[1][2].subscription_phase, undefined);
  a.consent('granted');
  assert.equal(a.api.subscriptionConversion('inr_yearly', 'trial'), true);
  assert.equal(a.events[2][2].value, 0);
  assert.equal(a.events[3][2].currency, 'INR');
  assert.equal(a.events[3][2].subscription_phase, 'trial');
  assert.doesNotMatch(JSON.stringify([a.events, a.configs]), /private|token=|I-BW|transaction_id|subscription=return/);
  const b = load('https://www.myrecon.xyz/pricing?mr_benchmark=1');
  b.consent('granted');
  assert.equal(b.configs.length, 0);
  assert.equal(b.api.subscriptionConversion('monthly', 'paid'), false);
  assert.equal(b.events.length, 0);
});

test('new actions require affirmative Analytics consent and stop immediately on withdrawal', () => {
  const a = load('https://www.myosintapp.com/?q=secret#private');
  function actions() {
    a.api.signUpStart();
    a.api.scanStart('username', 'quick', false);
    a.api.scanStart('username', 'private', 'secret');
    a.api.scanStart('private', 'quick', true);
    a.api.subscriptionCancelled('monthly');
    a.api.subscriptionCancelled('private');
    a.click('/app.html');
  }
  actions();
  a.window.dataLayer.push(['consent', 'update', { ad_storage: 'granted' }]);
  actions();
  assert.equal(a.events.length, 0);
  a.consent('granted');
  actions();
  assert.deepEqual(a.events.map(e => e[1]), ['sign_up_start','scan_start','scan_start','subscription_cancelled','android_app_click']);
  assert.equal(a.events[1][2].signed_in, 'no');
  assert.equal(a.events[2][2].signed_in, 'unknown');
  assert.equal(a.events[2][2].scan_scope, 'not_applicable');
  a.consent('denied');
  actions();
  a.api.signUp(true);
  a.api.scanComplete('username', 'quick', false);
  assert.equal(a.api.subscriptionConversion('yearly', 'paid'), false);
  assert.equal(a.events.length, 5);
  assert.doesNotMatch(JSON.stringify(a.events), /private|secret/);
});

test('delegated clicks classify only known destinations and avoid duplicate offer and Play events', () => {
  const a = load('https://www.myosintapp.com/guides/check.html?token=secret');
  a.consent('granted');
  a.click('https://evil.test/username-checker.html');
  a.click('https://play.google.com/store/apps/details?id=secret');
  a.click('/#tool=username&q=private');
  a.click('/username-checker.html?email=private');
  a.click('/pricing', 'gate_extended');
  a.click('/pricing#plans');
  const play = 'https://play.google.com/store/apps/details?id=com.Myrecon.osint&referrer=secret';
  a.click(play, null, true);
  a.api.appNudge('app_nudge_click', 'desktop');
  a.api.appNudge('private', 'desktop');
  a.click(play);
  a.click('/data/username-benchmark.json');
  a.click('/assets/downloads/username-controls-2026-11-01/evidence.zip');
  a.click('/assets/downloads/username-controls-2026-11-01/private.csv');
  assert.deepEqual(a.events.map(e => e[1]), ['guide_to_tool', 'guide_to_tool', 'trial_offer_click', 'pricing_link_click',
    'app_nudge_click', 'android_app_click', 'research_download_click', 'research_download_click']);
  assert.doesNotMatch(JSON.stringify(a.events), /secret|private|evil|token=|\.zip|play\.google/);
});

test('US research and guide clicks use fixed labels with consent', () => {
  const guide = load('https://www.myosintapp.com/field/unpaid-toll-text.html');
  guide.click('/link-checker.html');
  assert.equal(guide.events.length,0);
  guide.consent('granted');
  guide.click('/link-checker.html?x=private');
  assert.equal(guide.events[0][2].destination, 'link_checker');
  const study = load('https://www.myosintapp.com/research/us-internet-crime.html');
  study.consent('granted');
  study.click('/data/us-ic3-2024-2025.csv');
  study.click('/data/us-ic3-2024-2025.json');
  study.click('/data/another.csv');
  study.click('/data/link-inventory-2026-12-12.csv');
  assert.deepEqual(study.events.map(e=>e[2].dataset), ['us_ic3','us_ic3_json','link_inventory']);
  study.click('/field/check-website-for-spam-links.html#private');
  assert.equal(study.events.at(-1)[2].destination, 'link_list');
  assert.doesNotMatch(JSON.stringify(study.events), /private/);
  assert.doesNotMatch(JSON.stringify(guide.events), /private/);
});

test('website check clicks report only the place, and only with consent', () => {
  const check = 'https://bugsnaps.in/free-website-security-check?utm_source=myrecon&utm_medium=referral&utm_campaign=';
  const a = load('https://www.myosintapp.com/whois-lookup.html?q=private');
  a.click(check + 'footer');
  assert.equal(a.events.length, 0);
  a.consent('granted');
  a.click(check + 'domain_lookup_result');
  a.click(check + 'footer');
  a.click(check + 'private.example');
  a.click('https://bugsnaps.in/');
  a.click('https://bugsnaps.in.evil.test/free-website-security-check?utm_campaign=footer');
  a.consent('denied');
  a.click(check + 'footer');
  assert.deepEqual(a.events.map(e => [e[1], e[2].link_place]),
    [['site_check_click', 'domain_lookup_result'], ['site_check_click', 'footer']]);
  assert.doesNotMatch(JSON.stringify(a.events), /private|bugsnaps|evil/);
});
