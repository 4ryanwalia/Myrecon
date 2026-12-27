// Optional tool analytics. No selectors for input text, attributes of result
// links, error strings, IDs, receipts or report contents belong in this module.
(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const control = $('#ms-measure-choice');
  const panel = control?.closest('details');
  const id = 'G-3L8YYC6NKF';
  const key = 'ms_tool_analytics_v1';
  const initial = window.dataLayer?.find(cmd => cmd[0] === 'config' && cmd[1] === id)?.[2];
  if (window.MyOsintMeasure || !panel || !initial || typeof window.gtag !== 'function') return;
  const status = panel.querySelector('[role="status"]');
  const canonical = $('link[rel="canonical"]')?.href;
  const path = canonical && new URL(canonical).pathname;
  const home = path === '/';
  const pricing = path === '/pricing';
  const title = document.title;
  const priorChoice = window.dataLayer.slice().reverse().find(cmd =>
    cmd?.[0] === 'consent' && cmd[1] === 'update' && cmd[2]?.analytics_storage);
  const blocked = () => priorChoice?.[2]?.analytics_storage === 'denied'
    || navigator.globalPrivacyControl || navigator.doNotTrack === '1'
    || window['ga-disable-' + id] || initial.send_page_view !== true
    || window.MyReconAnalytics?.isBenchmark?.();
  const plans = ['monthly', 'yearly', 'inr_monthly', 'inr_yearly'];
  const tools = ['username', 'email', 'deepsearch', 'photo', 'ip', 'domain', 'dns', 'password'];
  const fields = plan => ({
    payment_provider: plan.startsWith('inr_') ? 'razorpay' : 'paypal',
    billing_interval: plan.endsWith('yearly') ? 'annual' : 'monthly'
  });

  // A new about:blank document inherits the parent's URL as its referrer.
  // Fail closed on any unfamiliar query, hash or path, including provider IDs.
  function publicAddress() {
    if (!path || (location.pathname !== path && location.pathname !== path + '.html'
        && location.pathname !== path + 'index.html')) return false;
    const allowed = new URL(initial.page_location).searchParams;
    const query = new URLSearchParams(location.search);
    for (const [name, value] of query) {
      if (allowed.get(name) === value) continue;
      if (pricing && name === 'region' && ['in', 'intl'].includes(value)) continue;
      if (pricing && name === 'subscription' && ['return', 'cancel'].includes(value)) continue;
      return false;
    }
    return !location.hash || ['#example-investigation', '#tool', '#plans', '#trial', '#week-pass', '#account', '#manage', '#consent', '#deep-search',
      '#tab-password', '#benchmarks', '#dsHelp', '#free-account'].includes(location.hash)
      || tools.some(tool => location.hash === '#tool=' + tool);
  }

  // Separate the tag's automatic form, history, file and link listeners from
  // the product DOM. This is event isolation, not a sandbox for untrusted JS.
  // Only explicitly issued analytics commands reach the empty document.
  const original = window.gtag;
  let frame = null, viewed = false, observer, report;
  const engagement = new Set();
  const accepted = () => {
    if (!frame || blocked()) return false;
    const queue = window.dataLayer;
    for (let i = queue.length - 1; i >= 0; i--) {
      const cmd = queue[i];
      if (cmd?.[0] === 'consent' && cmd[2]?.analytics_storage) {
        return cmd[1] === 'update' && cmd[2].analytics_storage === 'granted';
      }
    }
    return false;
  };
  function disable() {
    observer?.disconnect();
    report = null;
    frame?.remove();
    frame = null;
    window.gtag = original;
    original('consent', 'update', { analytics_storage: 'denied' });
  }

  function enable() {
    if (frame || blocked() || !publicAddress()) return;
    try {
      frame = document.createElement('iframe');
      frame.hidden = true;
      frame.title = 'Optional analytics';
      frame.setAttribute('aria-hidden', 'true');
      frame.referrerPolicy = 'no-referrer';
      document.body.append(frame);
      const child = frame.contentWindow;
      const doc = child.document;
      child.dataLayer = [];
      function forward() { child.dataLayer.push(arguments); }
      window.gtag = function(command, name, params) {
        original.apply(window, arguments);
        if (command === 'consent' && params?.analytics_storage === 'denied') {
          disable();
          control.checked = false;
          status.textContent = 'Analytics permission was withdrawn.';
          try { localStorage.removeItem(key); } catch {}
        } else if (accepted() && (command === 'config' || command === 'event')) {
          try { forward(command, name, params); } catch { disable(); }
        }
      };
      original('consent', 'update', { analytics_storage: 'granted' });
      // Tool analytics permission never implies advertising consent.
      forward('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied',
        ad_user_data: 'denied', ad_personalization: 'denied' });
      forward('js', new Date());
      forward('config', id, { ...initial, page_title: title, send_page_view: !viewed });
      const script = doc.createElement('script');
      script.async = true;
      script.referrerPolicy = 'no-referrer';
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
      script.onerror = () => {
        if (frame?.contentWindow === child) {
          disable();
          status.textContent = 'Analytics is unavailable. Your tools still work.';
        }
      };
      doc.head.append(script);
      if (!viewed && (home || pricing)) send(home ? 'homepage_view' : 'pricing_viewed');
      viewed = true;
    } catch {
      disable();
      status.textContent = 'Analytics is unavailable. Your tools still work.';
    }
  }

  function send(name, properties = {}) {
    try {
      if (!accepted()) return false;
      window.gtag('event', name, {
        send_to: id, page_location: location.origin + path, page_referrer: '', page_title: title,
        ...properties
      });
      return true;
    } catch { return false; }
  }

  // A previous analytics-only choice never authorizes account-linked events.
  let accountConsent = false;
  const recorded = new Set();
  const visibleOffers = new Set();
  const trialEntry = pricing && location.hash === '#trial';
  async function step(name) {
    try {
      const account = window.MyReconAccount;
      const uid = account?.state?.().user?.uid;
      if (!uid || !accountConsent || !accepted() || !publicAddress()) return;
      const key = uid + ':' + name;
      if (recorded.has(key)) return;
      recorded.add(key);
      const headers = await account.authHeaders();
      if (!headers.Authorization || !accountConsent || !accepted() || uid !== account.state().user?.uid) return;
      const response = await fetch((window.MYRECON?.apiBase || '') + '/api/trial-steps', {
        method:'POST', keepalive:true, credentials:'omit', referrerPolicy:'no-referrer',
        headers:{ ...headers, 'Content-Type':'application/json' }, body:JSON.stringify({step:name})
      });
      if (!response.ok) recorded.delete(key);
    } catch { /* Measurement cannot block navigation or payment. */ }
  }
  function accountReady() {
    if (!window.MyReconAccount?.canTryPro?.()) return;
    step('eligible');
    for (const el of visibleOffers) if (el.isConnected && isTrial(el)) step('offer_seen');
    if (pricing) step('pricing_viewed');
    if (trialEntry) step('trial_landed');
  }
  function sync(value) {
    accountConsent = value === 'yes-checkout';
    control.checked = accountConsent || value === 'yes';
    control.disabled = Boolean(blocked());
    status.textContent = control.disabled ? 'Analytics is disabled by privacy or testing preferences.'
      : !publicAddress() ? 'Analytics is paused for this address.' : '';
    if (control.checked && !control.disabled) { enable(); accountReady(); }
    else if (frame) disable();
  }
  panel.hidden = false;
  try { sync(localStorage.getItem(key)); } catch { sync(null); }
  control.addEventListener('change', () => {
    const value = control.checked ? 'yes-checkout' : 'no';
    sync(value);
    try { localStorage.setItem(key, value); }
    catch { status.textContent = 'This choice applies only to this page. Browser storage is unavailable.'; }
  });
  window.addEventListener('storage', e => {
    if (e.key === key || e.key === null) sync(e.newValue);
  });

  const offer = 'a[href="/pricing#trial"], #ms-account-trial, [data-subscribe], [data-trial-offer^="gate_"]';
  function isTrial(el) {
    return window.MyReconAccount?.canTryPro?.() && !el.disabled &&
      (!pricing || $('#trialTimeline')?.hidden === false);
  }
  document.addEventListener('DOMContentLoaded', () => {
    const account = window.MyReconAccount;
    account?.onChange?.(accountReady);
    Promise.resolve(account?.ready).then(accountReady);
    if (!window.IntersectionObserver) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.intersectionRatio >= .5 && entry.isIntersecting) {
          visibleOffers.add(entry.target);
          if (isTrial(entry.target)) step('offer_seen');
        } else visibleOffers.delete(entry.target);
      }
    }, { threshold:.5 });
    const watch = node => {
      if (node.matches?.(offer)) observer.observe(node);
      node.querySelectorAll?.(offer).forEach(el => observer.observe(el));
    };
    watch(document);
    new MutationObserver(changes => {
      for (const change of changes) {
        if (change.type === 'attributes') watch(change.target);
        else change.addedNodes.forEach(watch);
      }
      for (const el of visibleOffers) if (!el.isConnected) visibleOffers.delete(el);
    }).observe(document.body, { childList:true, subtree:true, attributes:true, attributeFilter:['href'] });
  });
  document.addEventListener('click', event => {
    const target = event.target.closest(offer);
    // Pricing also opens reviews programmatically on arrival. Those are
    // review impressions, never a second human button click.
    if (!event.isTrusted) return;
    if (target && isTrial(target)) step('trial_clicked');
    else if (event.target.closest('.ms-header .ms-pro') && window.MyReconAccount?.canTryPro?.()) step('plans_clicked');
  }, true);

  let sampleOpened = false, sampleComplete = false, firstPro = false;
  let reviewPlan, handedOff = false, dismissed = false, failed = false;
  let trialReview = false;
  window.MyOsintMeasure = Object.freeze({
    unavailable() { if (trialEntry) step('review_unavailable'); },
    continuing() { if (trialReview) step('continue_clicked'); },
    sample(step) {
      if (step === 'opened' && !sampleOpened) sampleOpened = send('sample_report_opened');
      if (step === 'completed' && sampleOpened && !sampleComplete) sampleComplete = send('sample_report_completed');
    },
    selected(tool) {
      if (tools.includes(tool)) send('tool_selected', { scan_tool: tool });
    },
    failed(tool, reason) {
      if (!tools.includes(tool)) return;
      const error = ['sign_in_required', 'upgrade_required', 'guest_limit', 'standard_daily_limit', 'timeout',
        'rate_limit', 'cancelled', 'network'].includes(reason) ? reason : 'unavailable';
      send(error === 'cancelled' ? 'search_cancelled' : 'search_failed', { scan_tool: tool, error_category: error });
    },
    completed(tool, scope) {
      if (!accepted() || !tools.includes(tool)) return;
      try {
        const result = $(tool === 'deepsearch' ? '#dsOut' : '#results')?.firstElementChild;
        if (!result || result.matches('.error-box')) return;
        report = { tool, elements: new WeakSet([result]) };
        engagement.clear();
        if (!firstPro && (tool === 'deepsearch' || (tool === 'username' && scope === 'extended')) &&
            window.MyReconAccount?.state?.().account?.plan === 'basic') {
          firstPro = send('first_pro_feature_used', { scan_tool: tool });
        }
        observer?.disconnect();
        observer = new IntersectionObserver((entries, current) => {
          if (current !== observer || !entries.some(entry => entry.isIntersecting && entry.target.isConnected)) return;
          current.disconnect();
          observer = null;
          send('results_viewed', { scan_tool: tool });
        });
        observer.observe(result);
      } catch { /* No visibility signal means no impression. */ }
    },
    provider(step, plan) {
      if (!pricing || !plans.includes(plan)) return;
      if (trialReview) providerStep(step);
      if (step === 'opened') {
        handedOff = true;
        failed = dismissed = false;
        send('payment_provider_opened', fields(plan));
      } else if (step === 'error') {
        send('checkout_failed', fields(plan));
      } else if (step === 'dismissed' && handedOff && !dismissed && !failed) {
        dismissed = true;
        send('payment_provider_dismissed', fields(plan));
      } else if (step === 'failed' && handedOff && !failed) {
        failed = true;
        send('payment_provider_failed', fields(plan));
      }
    }
  });

  // One action per kind on the current report. Never inspect any link,
  // filename, user-provided text, data attribute value or result count.
  if (home || path === '/deep-search.html') document.addEventListener('click', event => {
    if (!report) return;
    const target = event.target;
    const deep = report.tool === 'deepsearch';
    if (!target.closest(deep ? '#dsOut,#dsExport,#dsExportCsv' : '#results')) return;
    if (!report.elements.has($(deep ? '#dsOut' : '#results')?.firstElementChild)) return;
    const action = target.closest('[data-export],#dsExport,#dsExportCsv') ? 'export'
      : target.closest('[data-view]') ? 'view_change' : target.closest('summary') ? 'details' : null;
    if (action && !engagement.has(action) && send('result_action', { scan_tool: report.tool, result_action: action })) {
      engagement.add(action);
    }
  });

  if (home) document.addEventListener('change', event => {
    if (!event.target.matches('input[name="scope"]')) return;
    const value = event.target.value;
    if (['standard', 'full', 'extended', 'quick'].includes(value)) {
      send('coverage_selected', { coverage: value === 'full' ? 'standard' : value === 'standard' ? 'quick' : value });
    }
  });
  function providerStep(action) {
    if (['opened', 'failed', 'dismissed'].includes(action)) step('provider_' + action);
    else if (action === 'error') step('checkout_error');
  }
  if (pricing) {
    const dialog = $('#subscriptionDialog');
    $('#basicConsent')?.addEventListener('change', event => {
      if (trialReview && dialog?.open) step(event.target.checked ? 'terms_checked' : 'terms_unchecked');
    });
    document.addEventListener('click', event => {
      if (event.target.closest('.pricing-sample a')) send('sample_report_link_clicked');
      if (event.target.closest('#regionSwitch')) {
        const region = $('.provider-buttons')?.dataset.region;
        if (['in', 'intl'].includes(region)) send('payment_region_switched', {
          payment_provider: region === 'in' ? 'razorpay' : 'paypal'
        });
      }
      if (!event.target.closest('[data-subscribe]') || !dialog?.open || $('#checkoutManage')?.hidden === false) return;
      const plan = $('#basicPlan')?.value;
      if (!plans.includes(plan)) return;
      reviewPlan = plan;
      handedOff = false;
      trialReview = $('#trialTimeline')?.hidden === false;
      if (trialReview) {
        step('review_opened');
        if (event.isTrusted) send('trial_cta_clicked', fields(plan));
      }
    });
    dialog?.addEventListener('close', () => {
      if (trialReview && !handedOff) step('review_closed');
      // Razorpay closes the native dialog before reporting its own outcome.
      if (!handedOff) trialReview = false;
      if (reviewPlan && !handedOff) send('checkout_review_closed', fields(reviewPlan));
      reviewPlan = null;
    });
  }
})();
