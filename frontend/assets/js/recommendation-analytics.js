/* Bounded referral attribution. Never pass search inputs, results or account IDs. */
(function () {
  'use strict';
  const KEY = 'mr_ai_attribution_v1';
  const TEST_KEY = 'mr_benchmark_until';
  const TTL = 30 * 60 * 1000;
  const SOURCES = new Map(Object.entries({
    'chatgpt.com': 'chatgpt',
    'chat.openai.com': 'chatgpt',
    'gemini.google.com': 'gemini',
    'claude.ai': 'claude',
    'perplexity.ai': 'perplexity',
    'chat.deepseek.com': 'deepseek',
    'copilot.microsoft.com': 'copilot',
    'grok.com': 'grok',
    'meta.ai': 'meta_ai',
    'chat.mistral.ai': 'mistral',
    'you.com': 'you',
  }));
  const SOURCE_NAMES = new Set(SOURCES.values());
  const TOOLS = new Set(['username', 'email', 'deepsearch', 'ip', 'domain', 'dns', 'password']);
  const LANDING_CTA_TOOLS = new Set(['github_profile', 'discord_id']);
  const SIGN_IN_SOURCES = new Set(['nav', 'results', 'standard', 'deepsearch', 'pricing', 'other', 'homepage', 'guide']);
  const SIGN_IN_ERRORS = new Map([
    ['auth/popup-closed-by-user', 'cancelled'], ['auth/cancelled-popup-request', 'cancelled'],
    ['auth/redirect-cancelled-by-user', 'cancelled'], ['auth/popup-blocked', 'popup_blocked'],
    ['auth/network-request-failed', 'network'], ['auth/unauthorized-domain', 'domain'],
    ['auth/operation-not-allowed', 'provider_disabled'], ['auth/too-many-requests', 'rate_limit'],
    ['auth/operation-not-supported-in-this-environment', 'unsupported_browser'],
    ['auth/web-storage-unsupported', 'storage'], ['auth/timeout', 'timeout'],
    ['sdk_unavailable', 'sdk_unavailable'], ['redirect_incomplete', 'redirect_incomplete'], ['timeout', 'timeout'],
  ]);
  const signInFields = source => ({
    method: 'Google', entry_point: SIGN_IN_SOURCES.has(source) ? source : 'unknown',
  });
  // Every place the web offers the Pro trial. One view per surface per page
  // load answers "did this visitor ever see the offer", not how often.
  const TRIAL_SURFACES = new Set(['gate_standard_limit', 'gate_extended', 'extended_nudge', 'guest_results', 'quick_results', 'scope_link', 'extended_preview', 'locked_teaser', 'pricing_page']);
  const trialViews = new Set();
  // Where the link to the BugSnaps website check was shown.
  const SITE_CHECK_PLACES = new Set(['domain_lookup_result', 'footer']);
  const page = new URL(location.href);
  // Never report a request path from a 404, a live search URL or a title
  // that briefly includes a search while the user prints their report.
  const canonical = document.querySelector?.('link[rel="canonical"]')?.href;
  const publicPage = {
    page_location: page.origin + (canonical ? new URL(canonical, page).pathname : '/404.html'),
    page_referrer: '',
    page_title: document.title || '',
  };
  try { publicPage.page_referrer = new URL(document.referrer).origin; } catch {}
  // Preserve the existing event set. Additional measurements require a
  // positive Analytics update, never an ad consent or a regional default.
  // Recheck on each action so withdrawal takes effect without a reload.
  function analyticsConsent() {
    if (window['ga-disable-G-3L8YYC6NKF']) return false;
    const queue = window.dataLayer;
    for (let i = (queue?.length || 0) - 1; i >= 0; i--) {
      const cmd = queue[i];
      if (cmd?.[0] !== 'consent' || !cmd[2]?.analytics_storage) continue;
      return cmd[1] === 'update' && cmd[2].analytics_storage === 'granted';
    }
    return null;
  }
  function canSend() {
    return !isBenchmark() && analyticsConsent() !== false && typeof window.gtag === 'function';
  }
  let referral = null;
  let testUntil = 0;
  function read(key) { try { return sessionStorage.getItem(key); } catch { return null; } }
  function write(key, value) { try { sessionStorage.setItem(key, value); } catch {} }
  function host(value) { try { return new URL(value).hostname.toLowerCase(); } catch { return ''; } }
  function sourceForHost(hostname) { return SOURCES.get(hostname.replace(/^www\./, '')); }
  const sourceHost = host(document.referrer);
  try { referral = JSON.parse(read(KEY)); } catch {}
  if (!referral || !SOURCE_NAMES.has(referral.source)
      || !['referrer', 'utm'].includes(referral.method) || !(referral.at > Date.now() - TTL)) referral = null;
  const referrerSource = sourceForHost(sourceHost);
  const tag = (page.searchParams.get('utm_source') || '').toLowerCase();
  const source = referrerSource || (SOURCE_NAMES.has(tag) ? tag : sourceForHost(tag));
  const reload = typeof performance !== 'undefined'
    && performance.getEntriesByType?.('navigation')[0]?.type === 'reload';
  if (source && !(reload && referral?.source === source)) {
    // A fresh external entrance starts another visit, even within the same tab.
    referral = { source, method: referrerSource ? 'referrer' : 'utm', at: Date.now(), visited: false };
  } else if (!source && sourceHost && sourceHost !== location.hostname.toLowerCase()) {
    referral = null;
    write(KEY, 'null');
  }
  testUntil = Number(read(TEST_KEY)) || 0;
  if (page.searchParams.get('mr_benchmark') === '1') {
    testUntil = Date.now() + TTL;
    write(TEST_KEY, String(testUntil));
  }
  function isBenchmark() { return testUntil > Date.now(); }
  function context() {
    if (referral && referral.at > Date.now() - TTL) {
      referral.at = Date.now();
      write(KEY, JSON.stringify(referral));
      return { ai_source: referral.source, attribution_method: referral.method };
    }
    return { ai_source: 'unattributed', attribution_method: 'none' };
  }
  function send(name, fields) {
    try {
      if (!canSend()) return false;
      window.gtag('event', name, { send_to: 'G-3L8YYC6NKF', ...context(), ...fields, ...publicPage });
      return true;
    } catch { return false; }
  }
  function optedInEvent(name, fields) {
    return analyticsConsent() === true && send(name, fields);
  }
  const scopeName = scope => ['quick', 'standard', 'full', 'extended'].includes(scope) ? scope : 'not_applicable';
  const ADS_ID = 'AW-815111814';
  const ADS_SUBSCRIPTION_SEND_TO = 'AW-815111814/keomCMi5pb4dEIa91oQD';
  const PLAN_VALUES = {
    monthly: { value: 3.99, currency: 'USD' },
    yearly: { value: 22.99, currency: 'USD' },
    inr_monthly: { value: 399, currency: 'INR' },
    inr_yearly: { value: 2299, currency: 'INR' },
  };
  const PASS_VALUES = {
    pass_week: { value: 1.99, currency: 'USD' },
    pass_month: { value: 3.99, currency: 'USD' },
    pass_year: { value: 22.99, currency: 'USD' },
    inr_pass_week: { value: 149, currency: 'INR' },
    inr_pass_month: { value: 399, currency: 'INR' },
    inr_pass_year: { value: 2299, currency: 'INR' },
  };
  const isPlan = plan => typeof plan === 'string' && Object.prototype.hasOwnProperty.call(PLAN_VALUES, plan);
  let adsConfigured = false;
  function configureAds() {
    try {
      if (adsConfigured || !canSend()) return false;
      window.gtag('config', ADS_ID, { ...publicPage, send_page_view: false });
      adsConfigured = true;
      return true;
    } catch { return false; }
  }
  window.MyReconAnalytics = Object.freeze({
    isBenchmark,
    subscriptionStep(step, plan) {
      if (!['billing_select', 'checkout_review', 'checkout_submit', 'provider_handoff'].includes(step)
          || !isPlan(plan)) return;
      send('subscription_' + step, { subscription_plan: plan,
        pricing_version: window.MyOsintMeasure ? 'myosint_workspace_v1' : 'trial_clarity_v1' });
    },
    // One-time passes. `confirmed` is sent only after the server applied it.
    passStep(step, pass) {
      if (!['review', 'handoff', 'confirmed'].includes(step)
          || typeof pass !== 'string' || !Object.prototype.hasOwnProperty.call(PASS_VALUES, pass)) return false;
      return send('pass_' + step, { pass_plan: pass, ...(step === 'confirmed' ? PASS_VALUES[pass] : {}) });
    },
    subscriptionConversion(plan, phase) {
      if (!isPlan(plan) || !['trial', 'paid'].includes(phase)) return false;
      try {
        if (!canSend()) return false;
        configureAds();
        const price = PLAN_VALUES[plan];
        const amount = { value: phase === 'trial' ? 0 : price.value, currency: price.currency };
        window.gtag('event', 'conversion', { send_to: ADS_SUBSCRIPTION_SEND_TO, ...amount, ...publicPage });
        send('subscription_confirmed', { subscription_plan: plan, ...amount,
          ...(analyticsConsent() === true ? { subscription_phase: phase } : {}) });
        return true;
      } catch { return false; }
    },
    subscriptionCancelled(plan) {
      if (isPlan(plan)) optedInEvent('subscription_cancelled', { subscription_plan: plan });
    },
    signUpStart(source) { optedInEvent('sign_up_start', signInFields(source)); },
    // These are explicit provider results. Restoring an existing session is not a login.
    signUp(isNewUser, source) {
      if (isNewUser === true) {
        // Keep the existing sign_up event on publications with their own consent setup.
        send('sign_up', analyticsConsent() === true ? signInFields(source) : { method: 'Google' });
      } else if (isNewUser === false) optedInEvent('login', signInFields(source));
    },
    signInFailure(code, source) {
      const category = SIGN_IN_ERRORS.get(code) || 'unknown';
      optedInEvent(category === 'cancelled' ? 'sign_in_cancelled' : 'sign_in_failed',
        { ...signInFields(source), error_category: category });
    },
    scanStart(tool, scope, signedIn) {
      if (!TOOLS.has(tool)) return;
      optedInEvent('scan_start', { scan_tool: tool, scan_scope: scopeName(scope),
        signed_in: typeof signedIn === 'boolean' ? (signedIn ? 'yes' : 'no') : 'unknown' });
    },
    appNudge(name, platform) {
      if (['app_nudge_view', 'app_nudge_click', 'app_nudge_dismiss'].includes(name)
          && ['android', 'desktop'].includes(platform)) send(name, { nudge_platform: platform });
    },
    toolCtaSubmit(tool, surface) {
      if (!['homepage_tool', 'landing_form'].includes(surface)) return;
      if (!TOOLS.has(tool) && !(surface === 'landing_form' && LANDING_CTA_TOOLS.has(tool))) return;
      send('tool_cta_submit', { scan_tool: tool, cta_surface: surface });
    },
    scanComplete(tool, scope, partial) {
      if (!TOOLS.has(tool)) return;
      send('scan_complete', { scan_tool: tool,
        scan_scope: scopeName(scope),
        scan_outcome: partial ? 'partial' : 'complete' });
      window.MyOsintMeasure?.completed?.(tool, scopeName(scope));
    },
    trialOfferView(surface, signedIn, trialEligible) {
      if (!TRIAL_SURFACES.has(surface) || trialViews.has(surface)) return false;
      if (!send('trial_offer_view', { offer_surface: surface,
        signed_in: signedIn === true ? 'yes' : 'no',
        offer_kind: trialEligible === false ? 'subscribe' : 'trial' })) return false;
      trialViews.add(surface);
      return true;
    },
    trialOfferClick(surface) {
      if (!TRIAL_SURFACES.has(surface)) return false;
      return send('trial_offer_click', { offer_surface: surface });
    }
  });
  // Delegation covers dynamically rendered links. Classify the destination
  // locally and never transmit href, link text, query strings or query hashes.
  const toolPages = new Map([
    ['/username-checker.html', 'username'], ['/reverse-username-lookup.html', 'reverse_username'],
    ['/digital-footprint-checker.html', 'footprint_checker'], ['/footprint', 'footprint'],
    ['/email-breach-checker.html', 'email'], ['/reverse-email-lookup.html', 'email'],
    ['/deep-search.html', 'deepsearch'], ['/link-checker.html', 'link_checker'],
    ['/field/check-website-for-spam-links.html', 'link_list'],
  ]);
  document.addEventListener('click', event => {
    const link = event?.target?.closest?.('a[href]');
    if (!link) return;
    if (link.hasAttribute('data-trial-offer')) {
      window.MyReconAnalytics.trialOfferClick(link.getAttribute('data-trial-offer'));
      return;
    }
    if (analyticsConsent() !== true) return;
    let dest;
    try { dest = new URL(link.href, page); } catch { return; }
    if (dest.origin === 'https://play.google.com' && dest.pathname === '/store/apps/details'
        && dest.searchParams.get('id') === 'com.Myrecon.osint') {
      // The floating Play card already sends app_nudge_click.
      if (!link.classList.contains('app-nudge-cta')) send('android_app_click', { destination: 'play' });
      return;
    }
    if (dest.origin === 'https://bugsnaps.in' && dest.pathname === '/free-website-security-check') {
      const place = dest.searchParams.get('utm_campaign');
      if (SITE_CHECK_PLACES.has(place)) send('site_check_click', { link_place: place });
      return;
    }
    if (dest.origin !== page.origin) return;
    const path = dest.pathname;
    if (path === '/app.html') return send('android_app_click', { destination: 'app_page' });
    if (path === '/pricing' && page.pathname !== '/pricing') {
      const entry = link.closest?.('#results,#dsOut,#ds') ? 'results' : link.closest?.('#example-investigation') ? 'sample'
        : link.closest?.('header') ? 'navigation' : 'other';
      return send('pricing_link_click', window.MyOsintMeasure ? { entry_point: entry } : {});
    }
    if (/^\/(?:guides|blog|field|research)\//.test(page.pathname)) {
      const tool = path === '/' && /^#(?:tool(?:$|=)|deep-search$)/.test(dest.hash) ? 'home' : toolPages.get(path);
      if (tool) return send('guide_to_tool', { destination: tool });
    }
    const dataset = path === '/data/us-ic3-2024-2025.csv' ? 'us_ic3'
      : path === '/data/link-inventory-2026-12-12.csv' ? 'link_inventory'
      : path === '/data/us-ic3-2024-2025.json' ? 'us_ic3_json'
      : path === '/data/username-benchmark.json' ? 'benchmark'
      : /^\/assets\/downloads\/username-controls-2026-11-01\/(?:checks\.csv|study\.json|evidence\.zip|controls\.json|SHA256SUMS\.txt)$/.test(path) ? 'controls'
      : path === '/assets/downloads/username-tool-repeatability-november-2026.csv' ? 'repeatability'
      : path === '/assets/downloads/username-http-status-controls-november-2026.csv' ? 'http_status' : null;
    if (dataset) send('research_download_click', { dataset });
  }, true);
  if (referral && analyticsConsent() !== false) write(KEY, JSON.stringify(referral));
  function visit() {
    configureAds();
    if (referral && !referral.visited && send('ai_referred_visit', {})) {
      referral.visited = true;
      write(KEY, JSON.stringify(referral));
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', visit, { once: true });
  else visit();
})();
