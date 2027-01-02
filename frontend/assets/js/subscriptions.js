/* Recurring checkout: all entitlements come from provider-verified server state. */
(function () {
  "use strict";
  const A = window.MyReconAccount;
  const base = (window.MYRECON || {}).apiBase || "";
  const $ = (s) => document.querySelector(s);
  let offers = [], passes = [], busy = false, subscription = null, userId = null, period = "monthly", weekPass = false;
  let awaitingApproval = false, returnAfterSignIn = false;
  let paypalClientId = "", sdkPromise, sdkClientId, card;
  const say = (s) => { $("#subscriptionStatus").textContent = s; if ($("#checkoutStatus")) $("#checkoutStatus").textContent = s; };
  const date = (ms) => new Date(ms).toLocaleString();
  const selected = () => $("#basicPlan").value;
  const labels = { monthly: "US$3.99/month", yearly: "US$22.99/year", inr_monthly: "₹399/month", inr_yearly: "₹2,299/year" };
  const TRIAL_DAYS = 3;
  const isRazorpay = (key) => String(key || "").startsWith("inr_");
  const money = (amount, inr) => inr ? "₹" + (amount / 100).toLocaleString("en-IN") : "US$" + (amount / 100).toFixed(2);
  // Subscriptions keep the price they started at, so describe an existing one
  // by its own amount and never by today's price list.
  const labelOf = (sub) => sub?.amount ? money(sub.amount, isRazorpay(sub.plan)) + (sub.plan.endsWith("yearly") ? "/year" : "/month") : labels[sub?.plan] || "";
  const providerKey = (provider) => provider === "paypal" ? period : (period === "yearly" ? "inr_yearly" : "inr_monthly");
  // Card copy per visitor region: "intl" pays in USD through PayPal, "in" pays
  // in INR through Razorpay. The yearly anchor is 12 monthly payments.
  const COPY = {
    intl: {
      week: { pass: "US$1.99" },
      monthly: { price: "$3.99", period: "/ month", anchor: "", discount: "", summary: "US$3.99/month", zero: "$0",
        caption: "Or US$22.99/year (about US$1.92/month)", charge: "Pro continues at $3.99/mo.", pass: "US$3.99" },
      yearly: { price: "$22.99", period: "/ year", anchor: "$47.88", discount: "52% OFF", summary: "US$22.99/year", zero: "$0",
        caption: "About US$1.92/month · US$22.99 billed annually", charge: "Pro continues at $22.99/yr.", pass: "US$22.99" },
    },
    in: {
      week: { pass: "₹149" },
      monthly: { price: "₹399", period: "/ month", anchor: "", discount: "", summary: "₹399/month", zero: "₹0",
        caption: "Or ₹2,299/year (about ₹192/month)", charge: "Pro continues at ₹399/mo.", pass: "₹399" },
      yearly: { price: "₹2,299", period: "/ year", anchor: "₹4,788", discount: "52% OFF", summary: "₹2,299/year", zero: "₹0",
        caption: "About ₹192/month · ₹2,299 billed annually", charge: "Pro continues at ₹2,299/yr.", pass: "₹2,299" },
    },
  };

  // The one-time 30-day pass remains ₹399 even when monthly billing is ₹299.
  if (document.body?.hasAttribute?.("data-ms-site") || /^(www\.)?myosintapp\.com$/.test(location.hostname)) {
    labels.inr_monthly = "₹299/month";
    COPY.in.week.pass = "₹99";
    Object.assign(COPY.in.monthly, {
      price: "₹299", summary: labels.inr_monthly, charge: "Pro continues at ₹299/mo."
    });
    Object.assign(COPY.in.yearly, { anchor: "₹3,588", discount: "36% OFF" });
  }

  // One checkout per visitor. The country comes from /api/geo (Vercel's
  // x-vercel-ip-country); without it, India's time zone is the fallback.
  // The visitor's own switch wins and is remembered in this browser only.
  const REGION_KEY = "mr_pricing_region";
  let explicitRegion = null;
  try { const saved = localStorage.getItem(REGION_KEY); if (saved === "in" || saved === "intl") explicitRegion = saved; } catch {}
  const queryRegion = new URLSearchParams(location.search).get("region");
  if (queryRegion === "in" || queryRegion === "intl") explicitRegion = queryRegion;
  const timeZoneRegion = () => {
    try { return /^Asia\/(Kolkata|Calcutta)$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone) ? "in" : "intl"; }
    catch { return "intl"; }
  };
  let detectedRegion = timeZoneRegion();
  const region = () => explicitRegion || detectedRegion;
  const provider = () => region() === "in" ? "razorpay" : "paypal";
  // PayPal refuses a payment from India to a business in India, and only says
  // so on its own page ("The merchant isn't able to accept PayPal payments").
  const paypalFromIndia = () => detectedRegion === "in" && region() === "intl";
  const pricingReview = $("[data-pricing-review]");
  let regionReady = !pricingReview || Boolean(explicitRegion);
  let checkedUserId = null;

  // Only surface a shortcut after both account and subscription are known.
  // Pending checkouts belong to the existing recovery UI, even if resumable.
  function reviewButton(intent) {
    if (!pricingReview || !regionReady || busy || !checkedUserId || checkedUserId !== A?.state().user?.uid
        || !A.canTryPro?.() || passUntil() || overdue() || checkoutConflict()
        || (subscription && !["expired", "completed", "cancelled"].includes(subscription.status))) return null;
    if (intent === "#trial" && subscription?.trial_eligible === false) return null;
    const button = intent === "#week-pass" ? $("#buyWeek") : $("[data-subscribe]:not([hidden])");
    return button && !button.hidden && !button.disabled ? button : null;
  }
  // Measurement must never block a payment or expose a provider response.
  function measureProvider(step, key) {
    if (!pricingReview) return;
    try { window.MyOsintMeasure?.provider?.(step, key); } catch {}
  }
  // The server records its own part of a checkout. This adds what only the
  // browser sees: the payment window closed, failed or could not open.
  // MyOSINT asks before measuring checkout (measureProvider), so this never
  // runs there, and the server refuses it from that site too.
  async function reportOutcome(outcome, plan, method) {
    const uid = A?.state().user?.uid;
    if (pricingReview || !uid || !plan) return;
    try {
      const headers = await A.authHeaders();
      if (A.state().user?.uid !== uid) return;
      await fetch(base + "/api/billing/checkout-outcome", {
        method: "POST", keepalive: true, headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ plan, method, outcome }),
      });
    } catch { /* A lost report must never affect a payment. */ }
  }

  async function detectRegion() {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const response = await fetch("/api/geo", { signal: controller.signal, cache: "no-store" }).finally(() => clearTimeout(timer));
      if (!response.ok) return;
      const country = (await response.json())?.country;
      if (typeof country === "string" && /^[A-Z]{2}$/.test(country)) detectedRegion = country === "IN" ? "in" : "intl";
    } catch {} // Local previews have no /api/geo; the time zone answer stands.
  }

  // A Razorpay checkout the customer never authorized can be closed by the
  // server and replaced; anything authorized or paid cannot.
  const replaceable = () => subscription?.provider === "razorpay" && subscription?.status === "created" && !subscription?.active;

  function checkoutConflict() {
    if (!subscription) return false;
    const terminal = ["cancelled", "expired", "completed"].includes(subscription.status);
    const resumable = ["pending", "approval_pending", "created"].includes(subscription.status);
    if (subscription.active) return true;
    if (terminal) return false;
    if (resumable && subscription.id && subscription.plan === selected()) return false;
    return !replaceable() && !switchable();
  }

  // Approved earlier, but the payment due was never collected. Pro is off and
  // the provider may still retry, so paying once closes this one first.
  const overdue = () => Boolean(subscription?.overdue) && !passUntil();

  // PayPal reports approval_pending only while nothing is authorized, so this
  // is the one state where "nothing was charged" is certain.
  const unapproved = () => subscription?.provider === "paypal" && subscription?.status === "approval_pending" && !subscription?.active;

  // An unapproved PayPal free trial can be left for another plan. Without a
  // trial, approving the old link later would charge at once, so it cannot.
  const switchable = () => unapproved() && subscription?.trial_eligible !== false;

  function approvalLink() {
    if (!unapproved() || !subscription.approval_url) return "";
    const url = new URL(subscription.approval_url);
    return url.protocol === "https:" && ["www.paypal.com", "www.sandbox.paypal.com"].includes(url.hostname) && !url.username && !url.password
      && (!url.port || url.port === "443") ? url.href : "";
  }

  function conflictMessage() {
    if (unapproved()) return `Your PayPal checkout for ${labelOf(subscription)} was not finished and nothing was charged. Close this, then finish that checkout or pay once instead.`;
    if (overdue()) return "Your last subscription payment did not go through. Close this and choose a one-time pass to get back in.";
    return `You already have ${subscription?.provider === "razorpay" ? "a Razorpay" : "a PayPal"} ${labelOf(subscription)} checkout or subscription. Manage it first, or resume that same plan. A second subscription has not been created.`;
  }

  // Said before PayPal opens, because PayPal's own page gives no way forward.
  const indiaNotice = () => paypalFromIndia()
    ? "You seem to be in India. PayPal cannot take this payment from an Indian account or card. Close this and switch to INR to pay with Razorpay. A PayPal account from another country still works." : "";

  function replacementNotice() {
    if (switchable() && subscription.plan !== selected()) {
      return `Your PayPal ${labelOf(subscription)} checkout was never approved and nothing was charged. Continuing starts this plan instead.`;
    }
    if (!replaceable() || subscription.plan === selected()) return "";
    return `Your unfinished Razorpay ${labelOf(subscription)} checkout was never authorized and nothing was charged. Continuing closes it and starts this plan instead.`;
  }

  const api = (path, body) => request("/api/billing/subscriptions" + path, body);

  async function request(path, body) {
    const controller = new AbortController();
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("Checkout took too long to respond. Check subscription status before retrying. An unfinished checkout may already exist; do not start a second subscription."));
      }, 30000);
    });
    try {
      return await Promise.race([timeout, (async () => {
        const headers = await A.authHeaders();
        controller.signal.throwIfAborted();
        const response = await fetch(base + path, {
          method: body === undefined ? "GET" : "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw Object.assign(new Error(result.error || "Could not reach checkout. Check subscription status before retrying."),
          { status: response.status });
        return result;
      })()]);
    } finally { clearTimeout(timer); }
  }

  // MyOSINT keeps the report someone paid from in this tab, so it can go back
  // and run the full scan. Everywhere else this adds nothing to the message.
  function startPaidScan() {
    try {
      if (!window.MyOsintCheckout?.paid?.()) return "";
      // The page is about to change, so put the reason on the screen first.
      setTimeout(() => $("#subscriptionStatus").scrollIntoView({ block: "center" }));
      return " Taking you back to run your full scan…";
    } catch { return ""; }
  }
  const sayReady = () => {
    const next = startPaidScan();
    say(next ? `Pro is ready.${next}` : "Pro is ready. Manage or cancel your subscription below.");
  };

  function render() {
    const offer = offers.find((o) => o.id === selected());
    const active = Boolean(subscription?.active);
    const trial = !active && !overdue() && !passUntil() && subscription?.trial_eligible !== false;
    $("#basicTerms").textContent = active ? "You already have Pro access. Check your next charge or cancellation status in Manage Pro." : trial
      ? `${TRIAL_DAYS} days free, then ${labels[selected()]} automatically until cancelled. Cancel before the first charge to pay no subscription fee. One trial per account. Your exact first charge date is shown by the payment provider.`
      : `${labels[selected()]} starting today, automatically renewing until cancelled. Your account has already used its free trial.`;
    $("#basicAllowance").textContent = active ? "" : `Unlimited Standard scans, Extended scans and Deep Search${trial ? ", including during your free trial" : ""}.`;
    $("#startBasic").hidden = active;
    if ($(".subscription-consent")) $(".subscription-consent").hidden = active;
    $("#startBasic").disabled = busy || checkoutConflict() || !A?.enabled || !offer?.enabled || !$("#basicConsent").checked;
    $("#startBasic").textContent = busy ? "Please wait…" : trial ? `Start ${TRIAL_DAYS}-day free trial` : "Subscribe to Pro";
    // A greyed-out button must say why. Only shown when the tick is all that is missing.
    if ($("#consentHint")) {
      $("#consentHint").hidden = active || busy || $("#basicConsent").checked || checkoutConflict() || !A?.enabled || !offer?.enabled;
    }
    $("#basicConsent").disabled = busy;
    $("#basicPlan").disabled = busy;
    if ($("#checkoutManage")) {
      $("#checkoutManage").hidden = !checkoutConflict();
      $("#checkoutManage").textContent = active ? "Manage Pro" : "Manage existing checkout";
    }
    if ($("#checkoutNotice")) {
      const notice = [isRazorpay(selected()) ? "" : indiaNotice(), replacementNotice()].filter(Boolean).join(" ");
      $("#checkoutNotice").textContent = notice;
      $("#checkoutNotice").hidden = !notice;
    }
    if ($("#cardInstead")) {
      // PayPal's "account optional" setting covers one-time payments, not subscriptions.
      $("#cardInstead").hidden = region() === "in" || paypalFromIndia() || Boolean(active) || checkoutConflict()
        || !passes.some((p) => p.id === "pass_week" && p.provider === "paypal" && p.enabled);
      $("#cardInsteadPass").textContent = `7 days for ${passPrice(true)} with a card`;
      $("#cardInsteadPass").disabled = busy;
    }
    if ($("#resumeRazorpay")) {
      $("#resumeRazorpay").hidden = !(subscription?.provider === "razorpay" && subscription?.id && ["pending", "created"].includes(subscription.status));
      $("#resumeRazorpay").disabled = busy;
    }
    const yearly = period === "yearly";
    const billingSwitch = $(".billing-switch");
    if (billingSwitch) billingSwitch.dataset.period = period;
    const copy = COPY[region()][yearly ? "yearly" : "monthly"];
    document.querySelectorAll("[data-billing]").forEach((button) => {
      button.disabled = busy;
      button.setAttribute("aria-pressed", String(button.dataset.billing === period));
    });
    const setText = (id, text) => { if ($(id)) $(id).textContent = text; };
    setText("#pricingHeading", active ? "Your Pro subscription" : pricingReview ? "Choose your coverage" : "Compare Free and Pro");
    setText("#pricingIntroCopy", active ? "Review your current access and manage renewal below."
      : !trial ? "Choose your billing period for Deep Search and unlimited Standard and Extended scans."
      : pricingReview ? `Try Pro free for ${TRIAL_DAYS} days, or pay once for a pass that never renews.`
      : `Subscribe with a ${TRIAL_DAYS}-day free trial, or pay once for a pass that never renews.`);
    const inIndia = region() === "in";
    setText("#yearlyBadge", COPY[region()].yearly.discount);
    setText("#freePrice", copy.zero);
    setText("#pricingReassurance", (pricingReview && trial ? "" : "Payment authorization required. ")
      + "Review the price and first charge date at checkout."
      + (inIndia ? " Razorpay may require a refundable payment-method authorization." : ""));
    setText("#proPrice", copy.price);
    setText("#proPeriod", copy.period);
    if ($("#proAnchor")) { $("#proAnchor").textContent = copy.anchor; $("#proAnchor").hidden = !copy.anchor; }
    if ($("#proDiscount")) { $("#proDiscount").textContent = copy.discount || ""; $("#proDiscount").hidden = !copy.discount; }
    setText("#proPriceCaption", copy.caption);
    if (pricingReview) $("#timelineCharge").hidden = !trial;
    else setText("#timelineCharge", copy.charge);
    if ($("#trialTimeline")) $("#trialTimeline").hidden = !trial;
    if ($("#trialPill")) $("#trialPill").hidden = !trial;
    if ($(".trial-guide")) $(".trial-guide").hidden = !trial;
    document.querySelectorAll("[data-provider-cta]").forEach((el) => { el.textContent = active ? "Review subscription" : trial ? `Try Pro free for ${TRIAL_DAYS} days` : "Subscribe"; });
    setText("#trialSummary", trial ? `${TRIAL_DAYS} days free, then ${copy.summary}. Auto-renews until cancelled. New subscribers only.` : subscription?.active ? "Manage your current plan and renewal below." : `Billing starts today at ${copy.summary} and renews automatically until cancelled.`);
    setText("#checkoutHeading", active ? "Your Pro subscription" : trial ? `Start your ${TRIAL_DAYS}-day free trial` : "Subscribe to Pro");
    const reviewedPlan = active ? subscription.plan : selected();
    setText("#checkoutProvider", `${isRazorpay(reviewedPlan) ? "Razorpay" : "PayPal"} · ${(active ? labelOf(subscription) : labels[reviewedPlan]) || "Pro"}`);
    const shown = provider();
    if ($(".provider-buttons")) $(".provider-buttons").dataset.region = region();
    document.querySelectorAll("[data-subscribe]").forEach((button) => {
      const key = providerKey(button.dataset.subscribe);
      button.hidden = button.dataset.subscribe !== shown;
      button.disabled = !regionReady || busy || !A?.enabled || !offers.find((o) => o.id === key)?.enabled;
      button.title = !regionReady ? "Checking your billing region" : active ? "Review your existing subscription" : `${trial ? "Start your free trial" : "Subscribe"}: ${labels[key]}`;
    });
    setText("#regionSwitchLead", region() === "in" ? "Paying from outside India?" : "Paying from India?");
    const switchLabel = inIndia ? "Switch to USD" : "Switch to INR";
    setText("#regionSwitch", pricingReview ? switchLabel : (inIndia ? "Pay in USD with PayPal" : "Pay in INR with Razorpay"));
    if ($("#regionSwitch")) $("#regionSwitch").disabled = busy || !regionReady;
    if (pricingReview) {
      if (regionReady) pricingReview.removeAttribute("data-region-pending");
      $("#regionSwitch").setAttribute("aria-label", switchLabel + (inIndia ? " with PayPal" : " with Razorpay"));
      $("#basicConsent").setAttribute("aria-describedby", (trial ? "timelineCharge " : "") + "basicTerms authorizationNote");
      const unavailable = regionReady && offers.some(o => o.enabled) && !offers.find(o => o.id === providerKey(shown))?.enabled;
      setText("#planAvailability", unavailable ? "Checkout is unavailable for this billing option. Try another period or region." : "");
      const gateway = isRazorpay(reviewedPlan) ? "Razorpay" : "PayPal";
      const signedIn = Boolean(A?.state().user);
      if (trial) {
        setText("#trialSummary", `${TRIAL_DAYS} days free, then ${copy.summary}. Payment authorization required. Renews automatically until cancelled.`);
        setText("#checkoutHeading", `Your ${TRIAL_DAYS}-day Pro trial`);
        setText("#basicTerms", `Auto-renews at ${labels[reviewedPlan]} until cancelled. ${gateway} shows the first charge date. One trial per account.`);
      }
      if (active) {
        if (subscription.period === "trial") setText("#pricingHeading", "Your Pro trial");
        if (subscription.status === "cancelled") {
          setText("#pricingIntroCopy", "Renewal is off. Check when your current access ends in Manage Pro.");
        } else if (labels[reviewedPlan]) {
          const current = subscription.period === "trial" ? "After your trial" : "Your current plan";
          setText("#pricingIntroCopy", `${current} · ${labelOf(subscription)} with ${gateway}. Compare available rates below.`);
        }
        setText("#pricingReassurance", "Check your access and billing status in Manage Pro.");
      }
      // Match the authorization schedule disclosed in the subscription terms.
      const schedule = reviewedPlan === "inr_yearly" ? "10 annual" : "120 monthly";
      setText("#authorizationNote", active ? "" : (signedIn ? "" : "Sign in with Google to check eligibility. ")
        + (isRazorpay(reviewedPlan) ? `Razorpay may require a refundable authorization. Up to ${schedule} charges per authorization.` : "PayPal requires payment authorization."));
      if (!busy && isRazorpay(reviewedPlan)) setText("#startBasic", "Continue to Razorpay");
    }
    renderPass();
    if ($("#ms-account-trial")) $("#ms-account-trial").hidden = !reviewButton("#trial");
    renderCard();
    $("#manageSubscription").hidden = !A?.state().user;
    $("#refreshSubscription").disabled = busy;
    $("#cancelSubscription").hidden = !subscription?.id || ["cancelled", "expired", "completed", "approval_pending"].includes(subscription.status);
    if (!$("#cancelSubscription").hidden) {
      $("#cancelSubscription").textContent = replaceable() ? "Cancel unfinished checkout" : "Cancel subscription";
    }
    const resume = $("#resumeSubscription");
    if (resume) {
      resume.hidden = true; resume.removeAttribute("href");
      if (approvalLink() && !passUntil()) { resume.href = approvalLink(); resume.hidden = false; }
    }
    $("#cancelSubscription").disabled = busy;
    $("#subscriptionDetails").textContent = !subscription ? "No Pro subscription on this account."
      : `Pro ${labelOf(subscription)} · ${subscription.status}. `
      + (subscription.active ? `Unlimited scans and Deep Search. Access until ${date(subscription.until)}. ` : "")
      + (subscription.status === "cancelled" ? "Automatic billing is cancelled."
        : subscription.status === "expired" && !subscription.active ? "This subscription has ended or its checkout was never completed. Nothing more will be charged. Choose a plan above to subscribe."
        : overdue() ? `Your last payment did not go through, so Pro is paused. ${subscription.provider === "razorpay" ? "Razorpay may try it again."
          : subscription.status === "suspended" ? "PayPal has stopped trying to charge it."
          : "PayPal tries again automatically, so check the card or balance in your PayPal account."} To get back in now, choose a one-time pass above and we close this subscription first. You can also cancel it here.`
        : subscription.active && subscription.status === "suspended" ? "PayPal has paused renewals, so nothing more is due on this subscription. You can cancel it here."
        : subscription.active ? `Next charge: ${date(subscription.until)}. Cancel before then to stop renewal.`
        : replaceable() ? "Unfinished Razorpay checkout: never authorized, nothing charged. Resume it, or choose another plan above and it will be closed for you."
        : unapproved() ? (awaitingApproval ? "PayPal has not confirmed your approval yet. Check the status again in a minute."
          : passUntil() ? "This PayPal checkout was not finished. Nothing was charged for it."
          : `This PayPal checkout was not finished and nothing was charged. Finish it, or choose ${switchable() ? "another plan or " : ""}a one-time pass above.`)
        : "Your checkout is still being confirmed. Check the status again in a minute.");
    renderUnfinished();
  }

  // Shown to anyone who opened PayPal and came back without approving.
  function renderUnfinished() {
    const panel = $("#unfinishedCheckout");
    if (!panel) return;
    const link = approvalLink();
    panel.hidden = !link || awaitingApproval || Boolean(passUntil());
    if (panel.hidden) return;
    const trial = subscription.trial_eligible !== false;
    const week = passes.some((p) => p.id === "pass_week" && p.provider === provider() && p.enabled);
    $("#unfinishedCopy").textContent = trial
      ? `You left PayPal before approving, so your ${TRIAL_DAYS}-day free trial has not started and is still yours to use.`
      : "You left PayPal before approving, so your subscription has not started.";
    $("#unfinishedResume").href = link;
    $("#unfinishedResume").textContent = trial ? "Finish my free trial" : "Finish on PayPal";
    $("#unfinishedPass").hidden = !week;
    $("#unfinishedPass").disabled = busy || !regionReady;
    $("#unfinishedPass").textContent = `Pay ${passPrice(true)} once for 7 days`;
    $("#unfinishedTerms").textContent = (trial ? `Free trial: ${TRIAL_DAYS} days free, then ${labelOf(subscription)} until you cancel.`
      : `Subscription: ${labelOf(subscription)} until you cancel.`) + (week ? " One-time pass: no renewal." : "");
  }

  // PayPal returns here with ?subscription=return or ?subscription=cancel.
  async function finishSubscriptionReturn() {
    const outcome = new URLSearchParams(location.search).get("subscription");
    if (!outcome) return;
    if (!userId) {
      returnAfterSignIn = true;
      say(outcome === "cancel" ? "You left PayPal before approving. Nothing was charged. Sign in to finish, or pay once instead."
        : "Sign in to the same account to confirm your subscription.");
      return;
    }
    if (outcome === "return") {
      // Approval can take a moment to reach us. Do not call it unfinished yet.
      for (let attempt = 0; unapproved() && attempt < 3; attempt++) {
        say("Confirming your approval with PayPal…");
        await new Promise((resolve) => setTimeout(resolve, 2500));
        await refresh().catch(() => {});
      }
    }
    if (subscription?.active && outcome === "return") sayReady();
    else if (subscription?.active) say("Pro is ready. Manage or cancel your subscription below.");
    else if (outcome === "return") say("PayPal has not confirmed your approval yet. Wait a minute, then choose Check subscription status below. Please do not subscribe again.");
    else say(unapproved() || !subscription ? "You left PayPal before approving. Nothing was charged." : "Check your subscription status below.");
    history.replaceState(history.state, "", location.pathname + location.hash);
    const unfinished = $("#unfinishedCheckout");
    if (outcome === "cancel" && unfinished && !unfinished.hidden) unfinished.scrollIntoView({ block: "center" });
  }

  // ---- One-time passes ------------------------------------------------
  // One payment, no trial and no renewal. PayPal can take a card without a
  // PayPal account here, which it does not do for subscriptions; it decides
  // that for each buyer, so the copy never promises it.
  const passId = (week = weekPass) => week ? "pass_week" : period === "yearly" ? "pass_year" : "pass_month";
  const passLength = (week = weekPass) => week ? "7 days" : period === "yearly" ? "1 year" : "30 days";
  const passPrice = (week = weekPass) => COPY[region()][week ? "week" : period].pass;
  const passUntil = () => {
    const until = A?.state().account?.pass_until || 0;
    return until > Date.now() ? until : 0;
  };
  const renewing = () => ["active", "authenticated"].includes(subscription?.status) && !overdue();
  const sayPass = (text) => { $("#passStatus").textContent = text; say(text); };

  function renderPass() {
    if (!$("#buyPass")) return;
    const inIndia = region() === "in";
    const until = passUntil(), unpaid = overdue();
    [["#buyWeek", true], ["#buyPass", false]].forEach(([id, week]) => {
      const button = $(id);
      button.hidden = renewing() || !passes.some((p) => p.id === passId(week) && p.provider === provider() && p.enabled);
      button.disabled = busy || !regionReady || !A?.enabled;
      button.textContent = `${until ? "Add " : ""}${passLength(week)} for ${passPrice(week)}`;
    });
    $("#passLead").hidden = $("#passNote").hidden = $("#buyWeek").hidden && $("#buyPass").hidden;
    $("#passLead").textContent = until ? "Add more time" : unpaid ? "Pay once to get back in" : "Or pay once. No renewal.";
    $("#passNote").textContent = until ? `Your pass is active until ${date(until)}. It does not renew.`
      : inIndia ? "Full Pro access, charged today. UPI, cards or netbanking."
      : "Full Pro access, charged today. Pay by card without a PayPal account where PayPal offers it.";
    const trialNote = $(".provider-buttons .provider-note");
    if (trialNote) trialNote.hidden = Boolean(until || unpaid);
    if (unpaid) {
      document.querySelectorAll("[data-subscribe]").forEach((b) => { b.hidden = true; });
      $("#pricingHeading").textContent = "Your last payment did not go through";
      $("#pricingIntroCopy").textContent = "Pro is paused. Pay once to get back in now. We close the unpaid subscription first, so it cannot charge you as well.";
      $("#trialSummary").textContent = "Nothing renews after a one-time pass.";
      $("#pricingReassurance").textContent = "You can also cancel the unpaid subscription in Manage Pro.";
    }
    // A second, renewing payment on top of a paid pass would be charged twice.
    if (until) {
      document.querySelectorAll("[data-subscribe]").forEach((b) => { b.hidden = true; });
      $("#pricingHeading").textContent = "Your Pro pass";
      $("#pricingIntroCopy").textContent = `Unlimited scans until ${date(until)}. Nothing renews.`;
      $("#trialSummary").textContent = "You can subscribe after your pass ends.";
    }
    $("#passHeading").textContent = `Pro for ${passLength()}`;
    $("#passTerms").textContent = `One payment of ${passPrice()} today. There is no free trial and nothing renews. `
      + (unpaid ? `Your unpaid ${labelOf(subscription)} subscription is closed first. Pro ends ${passLength()} after payment.`
        : until ? `${passLength()} will be added to your current pass.`
        : subscription?.active ? `${passLength()} will be added after your current access ends on ${date(subscription.until)}.`
        : `Pro ends ${passLength()} after payment.`);
    $("#passCardNote").textContent = inIndia ? "Secure checkout with Razorpay." : indiaNotice() ? indiaNotice()
      : "PayPal opens next. Choose the debit or credit card option to pay without an account. PayPal decides when that option is available.";
    $("#payPass").disabled = busy;
    $("#payPass").textContent = busy ? "Please wait…" : A?.state().user ? `Pay ${passPrice()}` : "Sign in with Google";
  }

  async function confirmPass(path, body) {
    // The provider can take a moment to settle. Ask again before giving up.
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, 2500));
      if ((await request(path, body)).applied) {
        await refresh();
        const bought = readStore(PENDING_PASS_KEY);
        writeStore(PENDING_PASS_KEY, null);
        window.MyReconAnalytics?.passStep?.("confirmed", bought);
        sayPass(`Payment confirmed. Pro is active until ${date(passUntil())}. It does not renew.${startPaidScan()}`);
        return;
      }
    }
    sayPass("Your payment is not confirmed yet. If the card was declined, nothing was charged and you can try again. If you were charged, Pro turns on by itself once the provider confirms it. Do not pay twice.");
  }

  async function buyPass() {
    if (busy) return;
    busy = true; render();
    try {
      if (!A.state().user) {
        sayPass("Finish signing in with Google, then review and pay.");
        await A.signIn("pricing");
        await refresh();
        sayPass(renewing() ? "You already have a Pro subscription. Manage it below."
          : overdue() ? "Signed in. Your last subscription payment did not go through. Review the updated terms, then pay."
          : "Signed in. Review the price, then pay.");
        return;
      }
      sayPass("Opening secure checkout…");
      const usingRazorpay = region() === "in";
      if (usingRazorpay) await loadRazorpay();
      const key = (usingRazorpay ? "inr_" : "") + passId();
      // Sent only after the dialog has said the unpaid subscription is closed.
      const order = await request("/api/billing/pass", { plan: passId(), provider: provider(),
        ...(overdue() ? { replace_overdue: true } : {}) });
      writeStore(PENDING_PASS_KEY, key);
      window.MyReconAnalytics?.passStep?.("handoff", key);
      if (!usingRazorpay) {
        const url = new URL(order.url);
        if (url.protocol !== "https:" || !["www.paypal.com", "www.sandbox.paypal.com"].includes(url.hostname)
            || url.username || url.password || url.port) throw new Error("Invalid payment link.");
        window.location.assign(url.href);
        return;
      }
      const checkout = new window.Razorpay({
        key: order.key_id, order_id: order.order_id, amount: order.amount, currency: order.currency,
        name: "MyRecon Pro", description: `${passLength()}, one-time payment`, theme: { color: "#6d001a" },
        handler: (payment) => confirmPass("/api/billing/verify", payment).catch((e) => sayPass(e.message)),
        modal: { ondismiss: () => {
          reportOutcome("dismissed", passId(), "razorpay");
          sayPass("Checkout closed. Pro turns on only after a confirmed payment.");
        } },
      });
      $("#passDialog").close(); // release the dialog layer so Razorpay can take focus
      checkout.open();
    } catch (e) {
      // The server has already recorded anything it refused.
      if (!e.status) reportOutcome("error", passId(), provider());
      sayPass(A.friendly(e));
    }
    finally { busy = false; render(); }
  }

  // PayPal returns here with ?pass=return&token=<order id>.
  async function finishPassReturn() {
    const query = new URLSearchParams(location.search);
    const outcome = query.get("pass"), orderId = query.get("token");
    if (!outcome) return;
    if (outcome === "cancel") {
      reportOutcome("dismissed", String(readStore(PENDING_PASS_KEY) || "").replace("inr_", ""), "paypal");
      sayPass("Checkout closed. Nothing was charged.");
    }
    else if (!/^[A-Z0-9]{10,32}$/.test(orderId || "")) return;
    else if (!A.state().user) return sayPass("Sign in to the same account, then reload this page to confirm your payment.");
    else {
      sayPass("Confirming your payment with PayPal…");
      try { await confirmPass("/api/billing/paypal/capture", { order_id: orderId }); }
      catch (e) { return sayPass(`${e.message} Reload this page to check again.`); }
    }
    history.replaceState(history.state, "", location.pathname + location.hash);
  }

  const PENDING_SUB_KEY = "mr_pending_sub_id";
  const PENDING_PASS_KEY = "mr_pending_pass";
  const TRACKED_SUBS_KEY = "mr_tracked_sub_ids";
  const trackedSubsMemory = new Set();
  function readStore(key) { try { return localStorage.getItem(key); } catch { return null; } }
  function writeStore(key, val) { try { if (val == null) localStorage.removeItem(key); else localStorage.setItem(key, val); } catch {} }
  function trackedSubs() {
    const out = new Set(trackedSubsMemory);
    try {
      const parsed = JSON.parse(readStore(TRACKED_SUBS_KEY) || "[]");
      if (Array.isArray(parsed)) parsed.forEach((id) => out.add(id));
    } catch {}
    return out;
  }
  function maybeTrackSubscription(sub) {
    // A return parameter alone can be reloaded on any existing account.
    // Only count an active, provider-confirmed checkout started in this browser.
    if (!sub?.active || !sub?.id || !["active", "authenticated"].includes(sub.status)) return;
    const pendingId = readStore(PENDING_SUB_KEY);
    if (pendingId !== sub.id) return;
    const phase = sub.period === "trial" ? "trial" : /^paid:\d+$/.test(sub.period) ? "paid" : null;
    if (!phase) return;
    const seen = trackedSubs();
    if (seen.has(sub.id)) {
      if (pendingId === sub.id) writeStore(PENDING_SUB_KEY, null);
      return;
    }
    if (window.MyReconAnalytics?.subscriptionConversion?.(sub.plan, phase)) {
      trackedSubsMemory.add(sub.id);
      seen.add(sub.id);
      writeStore(TRACKED_SUBS_KEY, JSON.stringify([...seen].slice(-20)));
      if (pendingId === sub.id) writeStore(PENDING_SUB_KEY, null);
    }
  }

  async function refresh(includeAccount = true) {
    const uid = A?.state().user?.uid;
    if (!uid) { subscription = null; render(); return; }
    const result = await api("");
    if (A.state().user?.uid !== uid) return;
    const wasTrial = subscription?.trial_eligible !== false;
    subscription = result.subscription;
    checkedUserId = uid;
    if ($("#subscriptionDialog")?.open && !subscription?.active && $("#basicConsent").checked
        && wasTrial !== (subscription?.trial_eligible !== false)) {
      $("#basicConsent").checked = false;
      say("Your trial eligibility changed. Review the updated terms and confirm again.");
    }
    paypalClientId = result.paypal_client_id || "";
    maybeTrackSubscription(subscription);
    render();
    if (includeAccount) {
      await A.refreshAccount();
      render(); // pass dates come from the account, not the subscription
    }
  }

  async function loadRazorpay() {
    if (window.Razorpay) return;
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://checkout.razorpay.com/v1/checkout.js";
      s.onload = resolve;
      s.onerror = () => reject(new Error("Could not load Razorpay. Check your connection."));
      document.head.appendChild(s);
    });
  }

  // PayPal's own card button, offered below the PayPal button and never instead
  // of it: hiding the PayPal button on 14 Dec 2026 left buyers who have a
  // PayPal account with no way to use it. Eligibility is specific to this buyer and
  // subscription flow. No order, card data or subscription is created on render.
  function loadCardSDK(clientId) {
    if (sdkPromise) {
      if (sdkClientId !== clientId) throw new Error("Checkout configuration changed.");
      return sdkPromise;
    }
    sdkClientId = clientId;
    sdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const query = new URLSearchParams({
        "client-id": clientId, components: "buttons,funding-eligibility",
        currency: "USD", vault: "true", intent: "subscription",
      });
      script.src = "https://www.paypal.com/sdk/js?" + query;
      script.onload = () => resolve(window.paypal);
      script.onerror = () => reject(new Error("Card checkout did not load."));
      document.head.appendChild(script);
    });
    return sdkPromise;
  }

  // Without a popup (blocked, or an app's built-in browser) PayPal shows its card
  // form inside this page. A modal review covers it and makes it unclickable, so
  // the review stays open but stops being modal while PayPal has the attempt.
  function holdReview(modal) {
    const review = $("#subscriptionDialog");
    if (!review?.open || review.matches(":modal") === modal) return;
    review.close();
    if (modal) review.showModal(); else review.show();
  }

  function removeCard() {
    const old = card;
    card = null;
    if (!old) return;
    clearTimeout(old.timer);
    old.mount.remove();
    if (old.button) Promise.resolve().then(() => old.button.close()).catch(() => {});
  }

  function renderCard() {
    const slot = $("#paypalCardButton");
    if (!slot) return;
    const startButton = $("#startBasic");
    const uid = A?.state().user?.uid;
    const international = !isRazorpay(selected());
    if (!busy) {
      const canOffer = international && !paypalFromIndia() && uid && paypalClientId && $("#subscriptionDialog").open
        && !checkoutConflict() && offers.some(o => o.id === selected() && o.enabled);
      if (card && (!canOffer || card.uid !== uid || card.key !== selected() || card.clientId !== paypalClientId)) {
        removeCard();
      }
      if (international && !subscription?.active) {
        const trial = !overdue() && !passUntil() && subscription?.trial_eligible !== false;
        startButton.textContent = !uid ? "Sign in with Google" : trial ? "Start free trial with PayPal" : "Continue to PayPal";
      }
      if (canOffer && !card) {
        const mount = document.createElement("div");
        slot.replaceChildren(mount);
        card = { uid, key: selected(), clientId: paypalClientId, mount, phase: "loading" };
        mountCard(card);
      }
    }
    const ready = card?.phase === "ready";
    const loading = card?.phase === "loading";
    slot.hidden = !ready && !loading;
    $("#cardProcessor").hidden = !ready;
    // Keep any hosted form interactive while the SDK owns this attempt.
    slot.inert = !ready || (startButton.disabled && !card.attempt);
    slot.dataset.loading = String(loading);
    if (ready) {
      const trial = subscription?.trial_eligible !== false;
      $("#checkoutHeading").textContent = trial ? `Your ${TRIAL_DAYS}-day Pro trial` : "Subscribe to Pro";
      $("#checkoutProvider").textContent = trial ? `US$0 today, then ${labels[card.key]}` : `${labels[card.key]} starting today`;
      if (!pricingReview && trial) {
        $("#basicTerms").textContent = "Your plan renews automatically. Cancel before the trial ends to avoid the first charge. PayPal shows the first billing date. One trial per account.";
      }
      if ($("#authorizationNote")) $("#authorizationNote").textContent = "";
    }
  }

  function fallback(session) {
    if (card !== session || session.phase === "fallback") return;
    clearTimeout(session.timer);
    session.phase = "fallback";
    session.mount.remove();
    render();
  }

  async function mountCard(session) {
    session.timer = setTimeout(() => fallback(session), 12000);
    try {
      const sdk = await loadCardSDK(session.clientId);
      if (card !== session || session.phase !== "loading") return;
      const canStart = () => card === session && session.phase === "ready" && !busy
        && A.state().user?.uid === session.uid && selected() === session.key
        && $("#subscriptionDialog").open && $("#basicConsent").checked && !checkoutConflict();
      const button = session.button = sdk.Buttons({
        fundingSource: sdk.FUNDING.CARD,
        // PayPal's single-button layout keeps the processor credit in our
        // accessible, theme-aware footer instead of a second iframe row.
        style: {
          layout: "horizontal", tagline: false, shape: "rect", borderRadius: 10, height: 50,
          color: pricingReview && document.documentElement.dataset.theme === "light" ? "black" : "white",
        },
        onClick: (_data, actions) => {
          if (!canStart()) return actions.reject();
          window.MyOsintMeasure?.continuing?.();
          session.rejected = false;
          return actions.resolve();
        },
        createSubscription: async () => {
          if (!canStart()) throw new Error("Review this subscription before continuing.");
          const attempt = session.attempt = {};
          const trial = subscription?.trial_eligible !== false;
          busy = true;
          render();
          holdReview(false);
          try {
            const result = await prepareCheckout(session.uid, session.key, trial, { session });
            if (attempt !== session.attempt || attempt.finishing || !result || !$("#subscriptionDialog").open) {
              throw new Error("Check Manage Pro before trying again.");
            }
            if (result.provider !== "paypal" || !/^I-[A-Z0-9]{6,32}$/.test(result.id)
                || result.trial !== trial) throw new Error("Check your subscription status before trying again.");
            attempt.id = result.id;
            measureProvider("opened", session.key);
            say("Complete card authorization in the PayPal window.");
            return result.id;
          } catch (error) {
            if (session.attempt === attempt && !attempt.finishing) {
              session.rejected = true;
              session.attempt = null;
              busy = false;
              holdReview(true);
              if (session.uid === A.state().user?.uid && $("#basicConsent").checked && !checkoutConflict()) say(A.friendly(error));
              render();
            }
            throw new Error("Card checkout could not start.");
          }
        },
        onApprove: data => finishCard(session, "approved", data?.subscriptionID),
        onCancel: () => finishCard(session, "dismissed"),
        onError: () => {
          if (session.attempt) return finishCard(session, "error");
          // A popup can be blocked before createSubscription is called.
          // A server or terms rejection must stay on the review, however.
          if (!session.rejected) {
            reportOutcome("error", session.key, "card");
            fallback(session);
          }
        },
      });
      if (!button.isEligible()) return fallback(session);
      await button.render(session.mount);
      if (card !== session || session.phase !== "loading") return;
      clearTimeout(session.timer);
      session.phase = "ready";
      render();
    } catch { fallback(session); }
  }

  async function finishCard(session, outcome, id) {
    const attempt = session.attempt;
    if (!attempt || card !== session || attempt.finishing) return;
    attempt.finishing = true;
    const sameUser = () => A.state().user?.uid === session.uid;
    try {
      if (!sameUser()) return;
      if (outcome !== "approved") {
        measureProvider(outcome, session.key);
        reportOutcome(outcome, session.key, "card");
      }
      // Only the authenticated server lookup can confirm the bound contract.
      await refresh();
      if (!sameUser()) return;
      if (subscription?.active && subscription.id === attempt.id && subscription.plan === session.key
          && subscription.provider === "paypal" && (outcome !== "approved" || id === attempt.id)) {
        $("#subscriptionDialog").close();
        sayReady();
      } else if (outcome === "approved") {
        say("Authorization is being confirmed. Check Manage Pro before trying again.");
      } else if (outcome === "dismissed") {
        say("Card checkout closed. Nothing was charged. If PayPal could not take your card, choose the PayPal button, or close this and pay once for a pass.");
      } else {
        say("Card checkout is unavailable. Check Manage Pro or continue with PayPal.");
      }
    } catch {
      if (sameUser()) say("Could not confirm authorization. Check Manage Pro before trying again.");
    } finally {
      session.attempt = null;
      busy = false;
      holdReview(true);
      if (outcome === "error") fallback(session);
      render();
    }
  }

  // Both checkout paths reuse the server's plan, trial, binding and pending
  // subscription. The SDK receives only the subscription ID, never a plan ID.
  async function prepareCheckout(uid, key, offeredTrial, { session = null, newSignIn = false } = {}) {
    say("Checking your account and existing checkout…");
    await refresh(false);
    if (A.state().user?.uid !== uid || selected() !== key) return;
    if (checkoutConflict()) { say(conflictMessage()); return; }
    if (offeredTrial !== (subscription?.trial_eligible !== false)) {
      $("#basicConsent").checked = false;
      say(offeredTrial ? "Your account has already used its trial. Review the updated terms and confirm again."
        : "Your trial eligibility changed. Review the updated terms and confirm again.");
      return;
    }
    if (!$("#basicConsent").checked) return;
    if (!isRazorpay(key) && $("#paypalCardButton")) {
      if (!$("#subscriptionDialog").open) return;
      if (session && (session !== card || !session.attempt || session.attempt.finishing || paypalClientId !== session.clientId)) return;
      // Someone who has just signed in has not yet seen both ways to pay.
      if (newSignIn && paypalClientId) {
        say("Signed in. Choose how to continue.");
        return;
      }
    }
    window.MyReconAnalytics?.subscriptionStep?.("checkout_submit", key);
    if (isRazorpay(key)) await loadRazorpay();
    say(replaceable() && subscription.plan !== key ? "Closing your unfinished Razorpay checkout and preparing this plan…" : "Preparing your subscription approval…");
    const timer = setTimeout(() => say("Still waiting for the payment provider. Please keep this page open. Approval can take up to 30 seconds."), 8000);
    try {
      const method = session ? "card" : isRazorpay(key) ? "razorpay" : "paypal";
      const result = await api("", { plan: key, consent: true, method });
      if (A.state().user?.uid !== uid) return;
      if (result?.id) writeStore(PENDING_SUB_KEY, result.id);
      window.MyReconAnalytics?.subscriptionStep?.("provider_handoff", key);
      return result;
    } finally { clearTimeout(timer); }
  }

  async function start() {
    if (busy || !$("#basicConsent").checked || $("#startBasic").hidden) return;
    if (checkoutConflict()) { say(conflictMessage()); return; }
    const offeredTrial = subscription?.trial_eligible !== false;
    const key = selected();
    busy = true; render();
    say("Checking your account and existing checkout…");
    try {
      const newSignIn = !A.state().user;
      if (newSignIn) {
        try { await A.signIn("pricing"); }
        catch (e) { say(A.friendly(e)); return; }
      }
      const uid = A.state().user?.uid;
      if (!uid) return;
      const result = await prepareCheckout(uid, key, offeredTrial, { newSignIn });
      if (!result) return;
      if (result.provider === "paypal") {
        const url = new URL(result.url);
        if (url.protocol !== "https:" || !["www.paypal.com", "www.sandbox.paypal.com"].includes(url.hostname) || url.username || url.password || (url.port && url.port !== "443")) throw new Error("Invalid approval link.");
        measureProvider("opened", key);
        window.location.assign(url.href);
        return;
      }
      const price = money(result.amount, true);
      const every = key === "inr_yearly" ? "yearly" : "monthly";
      say(result.trial_until ? `First subscription charge: ${price} on ${date(result.trial_until)}, then ${every}. Razorpay may require a refundable payment-method authorization.` : `${price} ${every}. Review and authorize recurring billing in Razorpay.`);
      let providerResponded = false;
      const checkout = new window.Razorpay({
        key: result.key_id, subscription_id: result.id, name: "MyRecon Pro",
        description: result.trial ? `${labels[key]} after a ${result.trial_days || TRIAL_DAYS}-day free trial` : labels[key],
        theme: { color: "#6d001a" },
        handler: async () => {
          providerResponded = true;
          try {
            await refresh();
            if (subscription?.active) sayReady();
            else say("Authorization is being confirmed. Check status shortly; do not subscribe again.");
          }
          catch (e) { say(e.message); }
        },
        modal: { ondismiss: () => {
          if (!providerResponded) {
            measureProvider("dismissed", key);
            reportOutcome("dismissed", key, "razorpay");
            if (pricingReview) say("Razorpay closed. Check Manage Pro for the latest status before trying again.");
          }
          refresh().catch((e) => say(e.message));
        } },
      });
      checkout.on("payment.failed", () => {
        providerResponded = true;
        measureProvider("failed", key);
        reportOutcome("failed", key, "razorpay");
        say("Authorization failed. Check subscription status before trying again.");
      });
      // Release the native dialog top layer so Razorpay can receive focus.
      $("#subscriptionDialog")?.close();
      checkout.open();
      measureProvider("opened", key);
    } catch (e) {
      measureProvider("error", selected());
      // The server has already recorded anything it refused.
      if (!e.status) reportOutcome("error", key, isRazorpay(key) ? "razorpay" : "paypal");
      say(A.friendly(e));
    }
    finally { busy = false; render(); }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    if (!$("#startBasic")) return;
    $("#startBasic").addEventListener("click", () => window.MyOsintMeasure?.continuing?.());
    $("#regionSwitch")?.addEventListener("click", () => {
      if (busy) return;
      explicitRegion = region() === "in" ? "intl" : "in";
      try { localStorage.setItem(REGION_KEY, explicitRegion); } catch {}
      render();
      $("[data-subscribe]:not([hidden])")?.focus({ preventScroll: true });
    });
    const regionCheck = detectRegion().then(() => {
      regionReady = true;
      if (!busy && !$("#subscriptionDialog")?.open) render();
    });
    $("#ms-account-trial")?.addEventListener("click", () => reviewButton("#trial")?.click());
    // A report link asks to review one option. Never interpret a provider
    // return as a request, or interrupt another choice during a slow load.
    const intent = pricingReview && !location.search && ["#trial", "#week-pass"].includes(location.hash) ? location.hash : "";
    let interacted = false;
    if (intent) document.addEventListener("click", () => { interacted = true; }, { once:true, capture:true });
    document.querySelectorAll("[data-billing]").forEach((button) => button.addEventListener("click", () => {
      if (busy) return;
      period = button.dataset.billing;
      window.MyReconAnalytics?.subscriptionStep?.("billing_select", period);
      $("#basicPlan").value = period;
      $("#basicConsent").checked = false;
      render();
    }));
    document.querySelectorAll("[data-subscribe]").forEach((button) => button.addEventListener("click", () => {
      if (busy || button.disabled) return;
      $("#basicPlan").value = providerKey(button.dataset.subscribe);
      $("#basicConsent").checked = false;
      if ($("#checkoutStatus")) $("#checkoutStatus").textContent = "";
      render();
      if (checkoutConflict()) say(conflictMessage());
      $("#subscriptionDialog").showModal();
      renderCard();
      if (!checkoutConflict()) window.MyReconAnalytics?.subscriptionStep?.("checkout_review", selected());
    }));
    $("#checkoutManage")?.addEventListener("click", () => {
      $("#subscriptionDialog").close();
      $("#manageSubscription").scrollIntoView({ block: "center" });
      $("#refreshSubscription").focus({ preventScroll: true });
    });
    $("#resumeRazorpay")?.addEventListener("click", () => {
      const plan = subscription?.plan === "inr_yearly" ? "inr_yearly" : "inr_monthly";
      period = plan === "inr_yearly" ? "yearly" : "monthly";
      $("#basicPlan").value = plan;
      $("#basicConsent").checked = false;
      say("Resume your existing Razorpay checkout. Review the terms, then continue; this will reuse the same subscription.");
      render();
      $("#subscriptionDialog").showModal();
    });
    [["#buyWeek", true], ["#buyPass", false]].forEach(([id, week]) => $(id)?.addEventListener("click", () => {
      weekPass = week;
      $("#passStatus").textContent = "";
      render();
      $("#passDialog").showModal();
      window.MyReconAnalytics?.passStep?.("review", (region() === "in" ? "inr_" : "") + passId());
    }));
    $("#payPass")?.addEventListener("click", buyPass);
    $("#unfinishedPass")?.addEventListener("click", () => $("#buyWeek").click());
    $("#cardInsteadPass")?.addEventListener("click", () => {
      $("#subscriptionDialog").close();
      $("#buyWeek").click();
    });
    // The browser's Back button restores this page as it was before PayPal.
    window.addEventListener("pageshow", (event) => {
      if (!event.persisted || !userId) return;
      $("#subscriptionDialog")?.close();
      refresh().then(() => { if (unapproved()) say("You left PayPal before approving. Nothing was charged."); }).catch((e) => say(e.message));
    });
    $("#closePass")?.addEventListener("click", () => $("#passDialog").close());
    $("#closeSubscription")?.addEventListener("click", () => $("#subscriptionDialog").close());
    $("#subscriptionDialog")?.addEventListener("close", () => {
      if ($("#subscriptionDialog").open) return; // holdReview reopened it
      // A closed popup may never call onCancel. Recover through server status.
      if (card?.attempt?.id) finishCard(card, "dismissed");
      else if (!busy) renderCard();
    });
    render();
    $("#basicPlan").addEventListener("change", () => { $("#basicConsent").checked = false; render(); });
    $("#basicConsent").addEventListener("change", render);
    $("#startBasic").addEventListener("click", start);
    $("#refreshSubscription").addEventListener("click", async () => {
      busy = true; awaitingApproval = false; render();
      try {
        const before = subscription?.active;
        await refresh();
        // The provider confirmed late: this is the moment Pro starts.
        if (!before && subscription?.active) sayReady();
        else say("Subscription status updated.");
      }
      catch (e) { say(e.message); }
      finally { busy = false; render(); }
    });
    const cancelButton = $("#cancelSubscription");
    const cancelDialog = $("#cancelSubscriptionDialog");
    const cancelInput = $("#cancelSubscriptionInput");
    const confirmCancel = $("#confirmCancelSubscription");
    const cancelStatus = $("#cancelSubscriptionStatus");
    const confirmed = () => cancelInput.value.trim().toLowerCase() === "cancel";
    let cancellation = null;

    async function cancelSubscription({ uid, id }) {
      busy = true; render();
      cancelStatus.textContent = "Cancelling…";
      try {
        const wasActive = subscription?.active;
        const result = await api("/cancel", { subscription_id: id });
        if (A.state().user?.uid !== uid) return;
        subscription = result.subscription;
        if (wasActive && subscription?.id === id && subscription.status === "cancelled") {
          window.MyReconAnalytics?.subscriptionCancelled?.(subscription.plan);
        }
        cancelStatus.textContent = "Subscription cancelled. Automatic renewal is off.";
        await A.refreshAccount();
      } catch (e) {
        if (A.state().user?.uid === uid) cancelStatus.textContent = e.message;
      }
      finally { busy = false; render(); }
    }

    cancelButton.addEventListener("click", () => {
      const uid = A?.state().user?.uid;
      if (busy || cancelButton.hidden || !uid || !subscription?.id) return;
      const target = { uid, id: subscription.id };
      if (replaceable()) {
        if (confirm("Cancel this unfinished Razorpay checkout? Nothing has been charged.")) cancelSubscription(target);
        return;
      }
      cancellation = target;
      $("#cancelSubscriptionSummary").textContent = subscription.active && subscription.until > Date.now()
        ? `Automatic renewal will stop. Your Pro access ends on ${date(subscription.until)}.`
        : "Automatic renewal will stop. Any confirmed Pro access continues until the current trial or paid period ends.";
      cancelInput.value = "";
      confirmCancel.disabled = true;
      cancelDialog.showModal();
    });
    cancelInput?.addEventListener("input", () => { confirmCancel.disabled = !confirmed(); });
    $("#keepSubscription")?.addEventListener("click", () => cancelDialog.close());
    cancelDialog?.addEventListener("submit", (event) => {
      event.preventDefault();
      if (busy || !cancelDialog.open || !confirmed() || !cancellation) return;
      if (cancellation.uid !== A.state().user?.uid || cancellation.id !== subscription?.id || cancelButton.hidden) {
        cancelDialog.close();
        return;
      }
      cancelDialog.close();
      cancelSubscription(cancellation);
    });
    if (!A) { say("Sign-in is temporarily unavailable."); return; }
    await A.ready;
    try {
      const response = await fetch(base + "/api/plans");
      if (!response.ok) throw new Error("Could not load subscription prices.");
      const catalog = await response.json();
      offers = catalog.subscriptions || [];
      passes = catalog.passes || [];
      say(offers.some((o) => o.enabled) ? (pricingReview ? "" : "Select your plan to review it before checkout.") : "Subscription checkout is temporarily unavailable.");
    } catch (e) { say(e.message); }
    A.onChange((state) => {
      const uid = state.user?.uid || null;
      if (uid !== userId) {
        if (userId) $("#basicConsent").checked = false;
        if (cancelDialog?.open) cancelDialog.close();
        if (cancelStatus) cancelStatus.textContent = "";
        userId = uid; checkedUserId = null; subscription = null; paypalClientId = "";
        if (uid) refresh().then(() => {
          if (!returnAfterSignIn) return;
          returnAfterSignIn = false;
          return finishSubscriptionReturn();
        }).catch((e) => say(e.message));
      }
      render();
    });
    userId = A.state().user?.uid || null;
    awaitingApproval = new URLSearchParams(location.search).get("subscription") === "return";
    if (userId) await refresh().catch((e) => say(e.message));
    await finishSubscriptionReturn();
    render();
    if ($("#buyPass")) await finishPassReturn();
    if (intent) {
      if (!regionReady) await regionCheck;
      if (location.hash === intent) {
        history.replaceState(history.state, "", location.pathname + "#plans");
        if (!interacted && !$("dialog[open]")) {
          $("#plans")?.scrollIntoView({ block:"start" });
          // Reuse the normal review handler, which starts with consent off.
          const review = reviewButton(intent);
          if (review) review.click();
          else if (intent === "#trial") window.MyOsintMeasure?.unavailable?.();
        }
      }
    }
    // Sent once sign-in state is known, so signed_in is truthful.
    if (!checkoutConflict() && subscription?.trial_eligible !== false) {
      window.MyReconAnalytics?.trialOfferView?.("pricing_page", !!userId, subscription?.trial_eligible);
    }
  });
})();
