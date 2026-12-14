/* Recurring checkout: all entitlements come from provider-verified server state. */
(function () {
  "use strict";
  const A = window.MyReconAccount;
  const base = (window.MYRECON || {}).apiBase || "";
  const $ = (s) => document.querySelector(s);
  let offers = [], busy = false, subscription = null, userId = null, period = "monthly";
  let paypalClientId = "", sdkPromise, sdkClientId, card;
  const say = (s) => { $("#subscriptionStatus").textContent = s; if ($("#checkoutStatus")) $("#checkoutStatus").textContent = s; };
  const date = (ms) => new Date(ms).toLocaleString();
  const selected = () => $("#basicPlan").value;
  const labels = { monthly: "US$3.99/month", yearly: "US$19.99/year", inr_monthly: "₹299/month", inr_yearly: "₹1,999/year" };
  const isRazorpay = (key) => String(key || "").startsWith("inr_");
  const providerKey = (provider) => provider === "paypal" ? period : (period === "yearly" ? "inr_yearly" : "inr_monthly");
  // Card copy per visitor region: "intl" pays in USD through PayPal, "in"
  // pays in INR through Razorpay. The ₹3,588 anchor is 12 × ₹299 monthly.
  const COPY = {
    intl: {
      monthly: {
        price: "$3.99", period: "/ month", anchor: "", discount: "", credits: "10 Extended scans per paid month",
        caption: "Or US$19.99/year (about US$1.67/month)", charge: "Pro continues at $3.99/mo.",
        summary: "US$3.99/month", zero: "$0",
      },
      yearly: {
        price: "$19.99", period: "/ year", anchor: "$47.88", discount: "58% OFF", credits: "120 Extended scans per paid year",
        caption: "About US$1.67/month · US$19.99 billed annually", charge: "Pro continues at $19.99/yr.",
        summary: "US$19.99/year", zero: "$0",
      },
    },
    in: {
      monthly: {
        price: "₹299", period: "/ month", anchor: "", discount: "", credits: "10 Extended scans per paid month",
        caption: "Or ₹1,999/year (about ₹167/month)", charge: "Pro continues at ₹299/mo.",
        summary: "₹299/month", zero: "₹0",
      },
      yearly: {
        price: "₹1,999", period: "/ year", anchor: "₹3,588", discount: "44% OFF", credits: "120 Extended scans per paid year",
        caption: "About ₹167/month · ₹1,999 billed annually", charge: "Pro continues at ₹1,999/yr.",
        summary: "₹1,999/year", zero: "₹0",
      },
    },
  };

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
  const pricingReview = $("[data-pricing-review]");
  let regionReady = !pricingReview || Boolean(explicitRegion);
  const copyForPlan = key => COPY[isRazorpay(key) ? "in" : "intl"][key.endsWith("yearly") ? "yearly" : "monthly"];
  // Measurement must never block a payment or expose a provider response.
  function measureProvider(step, key) {
    if (!pricingReview) return;
    try { window.MyOsintMeasure?.provider?.(step, key); } catch {}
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
  // server and replaced; anything authorized, paid or PayPal-pending cannot.
  const replaceable = () => subscription?.provider === "razorpay" && subscription?.status === "created" && !subscription?.active;

  function checkoutConflict() {
    if (!subscription) return false;
    const terminal = ["cancelled", "expired", "completed"].includes(subscription.status);
    const resumable = ["pending", "approval_pending", "created"].includes(subscription.status);
    if (subscription.active) return true;
    if (terminal) return false;
    if (resumable && subscription.id && subscription.plan === selected()) return false;
    return !replaceable();
  }

  function conflictMessage() {
    return `You already have ${subscription?.provider === "razorpay" ? "a Razorpay" : "a PayPal"} ${labels[subscription?.plan] || ""} checkout or subscription. Manage it first, or resume that same plan. A second subscription has not been created.`;
  }

  function replacementNotice() {
    if (!replaceable() || subscription.plan === selected()) return "";
    return `Your unfinished Razorpay ${labels[subscription.plan] || ""} checkout was never authorized and nothing was charged. Continuing closes it and starts this plan instead.`;
  }

  async function api(path, body) {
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
        const response = await fetch(base + "/api/billing/subscriptions" + path, {
          method: body === undefined ? "GET" : "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Could not reach checkout. Check subscription status before retrying.");
        return result;
      })()]);
    } finally { clearTimeout(timer); }
  }

  function render() {
    const offer = offers.find((o) => o.id === selected());
    const active = Boolean(subscription?.active);
    const trial = !active && subscription?.trial_eligible !== false;
    $("#basicTerms").textContent = active ? "You already have Pro access. Check your next charge or cancellation status in Manage Pro." : trial
      ? `7 days free, then ${labels[selected()]} automatically until cancelled. Cancel before the first charge to pay no subscription fee. One trial per account. Your exact first charge date is shown by the payment provider.`
      : `${labels[selected()]} starting today, automatically renewing until cancelled. Your account has already used its free trial.`;
    $("#basicAllowance").textContent = active ? "" : `${selected().endsWith("yearly") ? "120 Extended scans per paid year" : "10 Extended scans per paid month"}. ${trial ? "3 during your free trial. " : ""}Unused subscription scans expire at the end of their period.`;
    $("#startBasic").hidden = active;
    if ($(".subscription-consent")) $(".subscription-consent").hidden = active;
    $("#startBasic").disabled = busy || checkoutConflict() || !A?.enabled || !offer?.enabled || !$("#basicConsent").checked;
    $("#startBasic").textContent = busy ? "Please wait…" : trial ? "Start 7-day free trial" : "Subscribe to Pro";
    $("#basicConsent").disabled = busy;
    $("#basicPlan").disabled = busy;
    if ($("#checkoutManage")) {
      $("#checkoutManage").hidden = !checkoutConflict();
      $("#checkoutManage").textContent = active ? "Manage Pro" : "Manage existing checkout";
    }
    if ($("#checkoutNotice")) {
      const notice = replacementNotice();
      $("#checkoutNotice").textContent = notice;
      $("#checkoutNotice").hidden = !notice;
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
      : !trial ? "Choose your billing period for Deep Search, unlimited Standard scans and Extended scan credits."
      : pricingReview ? "Try Pro for 7 days with 3 Extended scans. One trial per account."
      : "Try 3 Extended scans over 7 days. Cancel before the trial ends to avoid the first charge.");
    const inIndia = region() === "in";
    setText("#yearlyBadge", inIndia ? "44% OFF" : "58% OFF");
    setText("#freePrice", copy.zero);
    setText("#pricingReassurance", (pricingReview && trial ? "" : "Payment authorization required. ")
      + "Review the price and first charge date at checkout."
      + (inIndia ? " Razorpay may require a refundable payment-method authorization." : ""));
    setText("#proPrice", copy.price);
    setText("#proPeriod", copy.period);
    if ($("#proAnchor")) { $("#proAnchor").textContent = copy.anchor; $("#proAnchor").hidden = !copy.anchor; }
    if ($("#proDiscount")) { $("#proDiscount").textContent = copy.discount || ""; $("#proDiscount").hidden = !copy.discount; }
    setText("#proPriceCaption", copy.caption);
    setText("#proCredits", copy.credits);
    if (pricingReview) $("#timelineCharge").hidden = !trial;
    else setText("#timelineCharge", copy.charge);
    if ($("#trialTimeline")) $("#trialTimeline").hidden = !trial;
    if ($("#trialPill")) $("#trialPill").hidden = !trial;
    if ($(".trial-guide")) $(".trial-guide").hidden = !trial;
    document.querySelectorAll("[data-provider-cta]").forEach((el) => { el.textContent = active ? "Review subscription" : trial ? "Try Pro free for 7 days" : "Subscribe"; });
    setText("#trialSummary", trial ? `7 days free, then ${copy.summary}. Auto-renews until cancelled. New subscribers only.` : subscription?.active ? "Manage your current plan and renewal below." : `Billing starts today at ${copy.summary} and renews automatically until cancelled.`);
    setText("#checkoutHeading", active ? "Your Pro subscription" : trial ? "Start your 7-day free trial" : "Subscribe to Pro");
    const reviewedPlan = active ? subscription.plan : selected();
    setText("#checkoutProvider", `${isRazorpay(reviewedPlan) ? "Razorpay" : "PayPal"} · ${labels[reviewedPlan] || "Pro"}`);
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
        setText("#trialSummary", `7 days free, then ${copy.summary}. Payment authorization required. Renews automatically until cancelled.`);
        setText("#checkoutHeading", "Your 7-day Pro trial");
        setText("#basicTerms", `Auto-renews at ${labels[reviewedPlan]} until cancelled. ${gateway} shows the first charge date. One trial per account.`);
      }
      if ($("#extendedAllowance")) $("#extendedAllowance").hidden = active;
      if (!active) setText("#basicAllowance", copyForPlan(reviewedPlan).credits + ". Unused Extended scans expire at period end.");
      if (active) {
        if (subscription.period === "trial") setText("#pricingHeading", "Your Pro trial");
        if (subscription.status === "cancelled") {
          setText("#pricingIntroCopy", "Renewal is off. Check when your current access ends in Manage Pro.");
        } else if (labels[reviewedPlan]) {
          const current = subscription.period === "trial" ? "After your trial" : "Your current plan";
          setText("#pricingIntroCopy", `${current} · ${labels[reviewedPlan]} with ${gateway}. Compare available rates below.`);
        }
        setText("#pricingReassurance", "Check your access and billing status in Manage Pro.");
      }
      // Match the authorization schedule disclosed in the subscription terms.
      const schedule = reviewedPlan === "inr_yearly" ? "10 annual" : "120 monthly";
      setText("#authorizationNote", active ? "" : (signedIn ? "" : "Sign in with Google to check eligibility. ")
        + (isRazorpay(reviewedPlan) ? `Razorpay may require a refundable authorization. Up to ${schedule} charges per authorization.` : "PayPal requires payment authorization."));
      if (!busy && isRazorpay(reviewedPlan)) setText("#startBasic", "Continue to Razorpay");
    }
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
      if (subscription?.approval_url && subscription.status === "approval_pending") {
        const url = new URL(subscription.approval_url);
        if (url.protocol === "https:" && ["www.paypal.com", "www.sandbox.paypal.com"].includes(url.hostname) && !url.username && !url.password && (!url.port || url.port === "443")) {
          resume.href = url.href; resume.hidden = false;
        }
      }
    }
    $("#cancelSubscription").disabled = busy;
    $("#subscriptionDetails").textContent = !subscription ? "No Pro subscription on this account."
      : `Pro ${labels[subscription.plan] || ""} · ${subscription.status}. `
      + (subscription.active ? `${subscription.scans_left || 0} Extended scans left. Access until ${date(subscription.until)}. ` : "")
      + (subscription.status === "cancelled" ? "Automatic billing is cancelled."
        : subscription.status === "expired" && !subscription.active ? "This subscription has ended or its checkout was never completed. Nothing more will be charged. Choose a plan above to subscribe."
        : subscription.active ? `Next charge: ${date(subscription.until)}. Cancel before then to stop renewal.`
        : replaceable() ? "Unfinished Razorpay checkout: never authorized, nothing charged. Resume it, or choose another plan above and it will be closed for you."
        : "Check status after completing checkout. If checkout was interrupted, contact support before starting another subscription.");
  }

  const PENDING_SUB_KEY = "mr_pending_sub_id";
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
    if ($("#subscriptionDialog")?.open && !subscription?.active && $("#basicConsent").checked
        && wasTrial !== (subscription?.trial_eligible !== false)) {
      $("#basicConsent").checked = false;
      say("Your trial eligibility changed. Review the updated terms and confirm again.");
    }
    paypalClientId = result.paypal_client_id || "";
    maybeTrackSubscription(subscription);
    render();
    if (includeAccount) await A.refreshAccount();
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

  // Use PayPal's own card button. Eligibility is specific to this buyer and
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
      const canOffer = international && uid && paypalClientId && $("#subscriptionDialog").open
        && !checkoutConflict() && offers.some(o => o.id === selected() && o.enabled);
      if (card && (!canOffer || card.uid !== uid || card.key !== selected() || card.clientId !== paypalClientId)) {
        removeCard();
      }
      if (!canOffer && international && !subscription?.active) {
        startButton.textContent = uid ? "Continue to PayPal" : "Sign in with Google";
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
      startButton.hidden = true;
      startButton.disabled = true;
      const trial = subscription?.trial_eligible !== false;
      $("#checkoutHeading").textContent = trial ? "Your 7-day Pro trial" : "Subscribe to Pro";
      $("#checkoutProvider").textContent = trial ? `US$0 today, then ${labels[card.key]}` : `${labels[card.key]} starting today`;
      if (!pricingReview && trial) {
        $("#basicTerms").textContent = "Your plan renews automatically. Cancel before the trial ends to avoid the first charge. PayPal shows the first billing date. One trial per account.";
      }
      if ($("#authorizationNote")) $("#authorizationNote").textContent = "";
    } else if (loading) {
      startButton.textContent = "Checking card availability…";
      startButton.disabled = true;
    } else if (card?.phase === "fallback" && !busy) {
      startButton.textContent = "Continue to PayPal";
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
          session.rejected = false;
          return actions.resolve();
        },
        createSubscription: async () => {
          if (!canStart()) throw new Error("Review this subscription before continuing.");
          const attempt = session.attempt = {};
          const trial = subscription?.trial_eligible !== false;
          busy = true;
          render();
          try {
            const result = await prepareCheckout(session.uid, session.key, trial, session);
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
          if (!session.rejected) fallback(session);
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
      if (outcome !== "approved") measureProvider(outcome, session.key);
      // Only the authenticated server lookup can confirm the bound contract.
      await refresh();
      if (!sameUser()) return;
      if (subscription?.active && subscription.id === attempt.id && subscription.plan === session.key
          && subscription.provider === "paypal" && (outcome !== "approved" || id === attempt.id)) {
        $("#subscriptionDialog").close();
        say("Pro is ready. Manage or cancel your subscription below.");
      } else if (outcome === "approved") {
        say("Authorization is being confirmed. Check Manage Pro before trying again.");
      } else if (outcome === "dismissed") {
        say("Card checkout closed. Check Manage Pro before trying again.");
      } else {
        say("Card checkout is unavailable. Check Manage Pro or continue with PayPal.");
      }
    } catch {
      if (sameUser()) say("Could not confirm authorization. Check Manage Pro before trying again.");
    } finally {
      session.attempt = null;
      busy = false;
      if (outcome === "error") fallback(session);
      render();
    }
  }

  // Both checkout paths reuse the server's plan, trial, binding and pending
  // subscription. The SDK receives only the subscription ID, never a plan ID.
  async function prepareCheckout(uid, key, offeredTrial, session) {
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
      // A Google popup must finish before a separate, user-initiated card click.
      if (!session && paypalClientId && card?.phase !== "fallback") {
        say("");
        return;
      }
    }
    window.MyReconAnalytics?.subscriptionStep?.("checkout_submit", key);
    if (isRazorpay(key)) await loadRazorpay();
    say(replaceable() && subscription.plan !== key ? "Closing your unfinished Razorpay checkout and preparing this plan…" : "Preparing your subscription approval…");
    const timer = setTimeout(() => say("Still waiting for the payment provider. Please keep this page open. Approval can take up to 30 seconds."), 8000);
    try {
      const result = await api("", { plan: key, consent: true });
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
      if (!A.state().user) {
        try { await A.signIn("pricing"); }
        catch (e) { say(A.friendly(e)); return; }
      }
      const uid = A.state().user?.uid;
      if (!uid) return;
      const result = await prepareCheckout(uid, key, offeredTrial);
      if (!result) return;
      if (result.provider === "paypal") {
        const url = new URL(result.url);
        if (url.protocol !== "https:" || !["www.paypal.com", "www.sandbox.paypal.com"].includes(url.hostname) || url.username || url.password || (url.port && url.port !== "443")) throw new Error("Invalid approval link.");
        measureProvider("opened", key);
        window.location.assign(url.href);
        return;
      }
      const price = key === "inr_yearly" ? "₹1,999" : "₹299";
      const every = key === "inr_yearly" ? "yearly" : "monthly";
      say(result.trial_until ? `First subscription charge: ${price} on ${date(result.trial_until)}, then ${every}. Razorpay may require a refundable payment-method authorization.` : `${price} ${every}. Review and authorize recurring billing in Razorpay.`);
      let providerResponded = false;
      const checkout = new window.Razorpay({
        key: result.key_id, subscription_id: result.id, name: "MyRecon Pro",
        description: `${labels[key]} after a 7-day trial for eligible accounts`,
        theme: { color: "#6d001a" },
        handler: async () => {
          providerResponded = true;
          try { await refresh(); say(subscription?.active ? "Pro is ready. Manage or cancel your subscription below." : "Authorization is being confirmed. Check status shortly; do not subscribe again."); }
          catch (e) { say(e.message); }
        },
        modal: { ondismiss: () => {
          if (!providerResponded) {
            measureProvider("dismissed", key);
            if (pricingReview) say("Razorpay closed. Check Manage Pro for the latest status before trying again.");
          }
          refresh().catch((e) => say(e.message));
        } },
      });
      checkout.on("payment.failed", () => {
        providerResponded = true;
        measureProvider("failed", key);
        say("Authorization failed. Check subscription status before trying again.");
      });
      // Release the native dialog top layer so Razorpay can receive focus.
      $("#subscriptionDialog")?.close();
      checkout.open();
      measureProvider("opened", key);
    } catch (e) { measureProvider("error", selected()); say(A.friendly(e)); }
    finally { busy = false; render(); }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    if (!$("#startBasic")) return;
    $("#regionSwitch")?.addEventListener("click", () => {
      if (busy) return;
      explicitRegion = region() === "in" ? "intl" : "in";
      try { localStorage.setItem(REGION_KEY, explicitRegion); } catch {}
      render();
      $("[data-subscribe]:not([hidden])")?.focus({ preventScroll: true });
    });
    detectRegion().then(() => {
      regionReady = true;
      if (!busy && !$("#subscriptionDialog")?.open) render();
    });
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
      if (pricingReview && $("#extendedAllowance")) $("#extendedAllowance").open = false;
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
    $("#closeSubscription")?.addEventListener("click", () => $("#subscriptionDialog").close());
    $("#subscriptionDialog")?.addEventListener("close", () => {
      // A closed popup may never call onCancel. Recover through server status.
      if (card?.attempt?.id) finishCard(card, "dismissed");
      else if (!busy) renderCard();
    });
    render();
    $("#basicPlan").addEventListener("change", () => { $("#basicConsent").checked = false; render(); });
    $("#basicConsent").addEventListener("change", render);
    $("#startBasic").addEventListener("click", start);
    $("#refreshSubscription").addEventListener("click", async () => {
      busy = true; render();
      try { await refresh(); say("Subscription status updated."); }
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
      offers = (await response.json()).subscriptions || [];
      say(offers.some((o) => o.enabled) ? (pricingReview ? "" : "Select your plan to review it before checkout.") : "Subscription checkout is temporarily unavailable.");
    } catch (e) { say(e.message); }
    A.onChange((state) => {
      const uid = state.user?.uid || null;
      if (uid !== userId) {
        if (userId) $("#basicConsent").checked = false;
        if (cancelDialog?.open) cancelDialog.close();
        if (cancelStatus) cancelStatus.textContent = "";
        userId = uid; subscription = null; paypalClientId = "";
        if (uid) refresh().catch((e) => say(e.message));
      }
      render();
    });
    userId = A.state().user?.uid || null;
    if (userId) await refresh().catch((e) => say(e.message));
    if (new URLSearchParams(location.search).has("subscription")) say(userId ? "Check your subscription status below. Returning from checkout alone does not confirm authorization." : "Sign in to the same account to confirm your subscription.");
    render();
    // Sent once sign-in state is known, so signed_in is truthful.
    if (!checkoutConflict() && subscription?.trial_eligible !== false) {
      window.MyReconAnalytics?.trialOfferView?.("pricing_page", !!userId, subscription?.trial_eligible);
    }
  });
})();
