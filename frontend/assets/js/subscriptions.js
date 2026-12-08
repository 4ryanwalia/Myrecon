/* Recurring checkout: all entitlements come from provider-verified server state. */
(function () {
  "use strict";
  const A = window.MyReconAccount;
  const base = (window.MYRECON || {}).apiBase || "";
  const $ = (s) => document.querySelector(s);
  let offers = [], busy = false, subscription = null, userId = null, period = "monthly";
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
        price: "$3.99", period: "/ month", anchor: "$4.99", discount: "20% OFF", credits: "10 Extended scans per paid month",
        caption: "Cyber Monday deal (was $4.99/mo)", charge: "Pro continues at $3.99/mo (Cyber Monday rate).",
        summary: "US$3.99/month", zero: "$0",
      },
      yearly: {
        price: "$19.99", period: "/ year", anchor: "$39.99", discount: "50% OFF", credits: "120 Extended scans per paid year",
        caption: "$1.67/month equivalent · $19.99/yr (was $39.99)", charge: "Pro continues at $19.99/yr (Cyber Monday rate).",
        summary: "US$19.99/year", zero: "$0",
      },
    },
    in: {
      monthly: {
        price: "₹299", period: "/ month", anchor: "", discount: "", credits: "10 Extended scans per paid month",
        caption: "Billed in INR · UPI, cards and netbanking", charge: "Pro continues at ₹299/mo.",
        summary: "₹299/month", zero: "₹0",
      },
      yearly: {
        price: "₹1,999", period: "/ year", anchor: "₹3,588", discount: "44% OFF", credits: "120 Extended scans per paid year",
        caption: "₹167/month equivalent · ₹1,999/yr vs ₹3,588 paying monthly", charge: "Pro continues at ₹1,999/yr.",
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
    const trial = subscription?.trial_eligible !== false;
    $("#basicTerms").textContent = trial
      ? `7 days free, then ${labels[selected()]} automatically until cancelled. Cancel before the first charge to pay no subscription fee. One trial per account. Your exact first charge date is shown by the payment provider.`
      : `${labels[selected()]} starting today, automatically renewing until cancelled. Your account has already used its free trial.`;
    $("#basicAllowance").textContent = `${selected().endsWith("yearly") ? "120 Extended scans per paid year" : "10 Extended scans per paid month"}; 3 during your free trial. Unused subscription scans expire at the end of their period.`;
    $("#startBasic").disabled = busy || checkoutConflict() || !A?.enabled || !offer?.enabled || !$("#basicConsent").checked;
    $("#startBasic").textContent = busy ? "Please wait…" : trial ? "Start 7-day free trial" : "Subscribe to Pro";
    $("#basicPlan").disabled = busy;
    if ($("#checkoutManage")) $("#checkoutManage").hidden = !checkoutConflict();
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
    setText("#pricingHeading", trial ? "Follow more public leads. Try Pro free." : "Follow more public leads with Pro.");
    setText("#pricingIntroCopy", trial ? `Explore Deep Search and 3,000+ platforms for 7 days. Cancel before trial ends to pay ${copy.zero}.` : "Choose your billing period for Deep Search, unlimited Standard scans and Extended scan credits.");
    const inIndia = region() === "in";
    if ($("#bfCopy")) $("#bfCopy").innerHTML = inIndia
      ? "<strong>Limited-time drop:</strong> Pro Annually <s>₹3,588</s> <strong>₹1,999/yr</strong> (44% off) &middot; Monthly <strong>₹299/mo</strong>"
      : "<strong>Limited-time drop:</strong> Pro Monthly <s>$4.99</s> <strong>$3.99/mo</strong> &middot; Annually <s>$39.99</s> <strong>$19.99/yr</strong> (50% off)";
    setText("#yearlyBadge", inIndia ? "44% OFF" : "50% OFF");
    setText("#freePrice", copy.zero);
    setText("#pricingReassurance", inIndia
      ? "Payment authorization required. Review the price and first charge date at checkout. Razorpay may require a refundable payment-method authorization."
      : "Payment authorization required. Review the price and first charge date at checkout.");
    setText("#proPrice", copy.price);
    setText("#proPeriod", copy.period);
    if ($("#proAnchor")) { $("#proAnchor").textContent = copy.anchor; $("#proAnchor").hidden = !copy.anchor; }
    if ($("#proDiscount")) { $("#proDiscount").textContent = copy.discount || ""; $("#proDiscount").hidden = !copy.discount; }
    setText("#proPriceCaption", copy.caption);
    setText("#proCredits", copy.credits);
    setText("#timelineCharge", copy.charge);
    if ($("#trialTimeline")) $("#trialTimeline").hidden = !trial;
    if ($("#trialPill")) $("#trialPill").hidden = !trial;
    document.querySelectorAll("[data-provider-cta]").forEach((el) => { el.textContent = trial ? "Try Pro free for 7 days" : "Subscribe"; });
    setText("#trialSummary", trial ? `7 days free, then ${copy.summary}. Auto-renews until cancelled. New subscribers only.` : "Your free trial has been used. Billing starts today and renews automatically until cancelled. Cancel anytime from this page.");
    setText("#checkoutHeading", trial ? "Start your 7-day free trial" : "Subscribe to Pro");
    setText("#checkoutProvider", `${isRazorpay(selected()) ? "Razorpay" : "PayPal"} · ${labels[selected()]}`);
    const shown = provider();
    if ($(".provider-buttons")) $(".provider-buttons").dataset.region = region();
    document.querySelectorAll("[data-subscribe]").forEach((button) => {
      const key = providerKey(button.dataset.subscribe);
      button.hidden = button.dataset.subscribe !== shown;
      button.disabled = busy || !A?.enabled || !offers.find((o) => o.id === key)?.enabled;
      button.title = `${trial ? "Start your free trial" : "Subscribe"}: ${labels[key]}`;
    });
    setText("#regionSwitchLead", region() === "in" ? "Paying from outside India?" : "Paying from India?");
    setText("#regionSwitch", region() === "in" ? "Pay in USD with PayPal" : "Pay in INR with Razorpay");
    if ($("#regionSwitch")) $("#regionSwitch").disabled = busy;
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
  const returnedFromCheckout = new URLSearchParams(location.search).get("subscription") === "return";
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
    if (!sub?.active || !sub?.id) return;
    const pendingId = readStore(PENDING_SUB_KEY);
    if (!returnedFromCheckout && pendingId !== sub.id) return;
    const seen = trackedSubs();
    if (seen.has(sub.id)) {
      if (pendingId === sub.id) writeStore(PENDING_SUB_KEY, null);
      return;
    }
    if (window.MyReconAnalytics?.subscriptionConversion?.(sub.plan, sub.id)) {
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
    subscription = result.subscription;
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

  async function start() {
    if (busy || !$("#basicConsent").checked) return;
    if (checkoutConflict()) { say(conflictMessage()); return; }
    busy = true; render();
    say("Checking your account and existing checkout…");
    let progressTimer;
    try {
      if (!A.state().user) await A.signIn();
      const uid = A.state().user?.uid;
      if (!uid) return;
      // Sign-in may reveal that this account has already used its trial.
      // Reconfirm the displayed terms before creating a billable contract.
      const offeredTrial = subscription?.trial_eligible !== false;
      await refresh(false);
      if (A.state().user?.uid !== uid) return;
      if (checkoutConflict()) { say(conflictMessage()); return; }
      if (offeredTrial !== (subscription?.trial_eligible !== false)) {
        $("#basicConsent").checked = false;
        say("Your account has already used its trial. Review the updated billing terms and select Subscribe to Pro to continue.");
        return;
      }
      const key = selected();
      window.MyReconAnalytics?.subscriptionStep?.("checkout_submit", key);
      if (isRazorpay(key)) await loadRazorpay();
      say(replaceable() && subscription.plan !== key ? "Closing your unfinished Razorpay checkout and preparing this plan…" : "Preparing your subscription approval…");
      progressTimer = setTimeout(() => say("Still waiting for the payment provider. Please keep this page open; this can take up to 30 seconds."), 8000);
      const result = await api("", { plan: key, consent: true });
      if (result?.id) writeStore(PENDING_SUB_KEY, result.id);
      window.MyReconAnalytics?.subscriptionStep?.("provider_handoff", key);
      if (A.state().user?.uid !== uid) return;
      clearTimeout(progressTimer);
      if (result.provider === "paypal") {
        const url = new URL(result.url);
        if (url.protocol !== "https:" || !["www.paypal.com", "www.sandbox.paypal.com"].includes(url.hostname) || url.username || url.password || (url.port && url.port !== "443")) throw new Error("Invalid approval link.");
        window.location.assign(url.href);
        return;
      }
      const price = key === "inr_yearly" ? "₹1,999" : "₹299";
      const every = key === "inr_yearly" ? "yearly" : "monthly";
      say(result.trial_until ? `First subscription charge: ${price} on ${date(result.trial_until)}, then ${every}. Razorpay may require a refundable payment-method authorization.` : `${price} ${every}. Review and authorize recurring billing in Razorpay.`);
      const checkout = new window.Razorpay({
        key: result.key_id, subscription_id: result.id, name: "MyRecon Pro",
        description: `${labels[key]} after a 7-day trial for eligible accounts`,
        theme: { color: "#6d001a" },
        handler: async () => {
          try { await refresh(); say(subscription?.active ? "Pro is ready. Manage or cancel your subscription below." : "Authorization is being confirmed. Check status shortly; do not subscribe again."); }
          catch (e) { say(e.message); }
        },
        modal: { ondismiss: () => { refresh().catch((e) => say(e.message)); } },
      });
      checkout.on("payment.failed", () => say("Authorization failed. Check subscription status before trying again."));
      // Release the native dialog top layer so Razorpay can receive focus.
      $("#subscriptionDialog")?.close();
      checkout.open();
    } catch (e) { say(A.friendly(e)); }
    finally { clearTimeout(progressTimer); busy = false; render(); }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    if (!$("#startBasic")) return;
    $("#bfTryNow")?.addEventListener("click", (e) => {
      e.preventDefault();
      const card = $('[data-plan-card="basic"]');
      if (card) {
        card.scrollIntoView({ behavior: "smooth", block: "nearest" });
        card.classList.remove("bf-highlight");
        void card.offsetWidth;
        card.classList.add("bf-highlight");
      }
      $("[data-subscribe]:not([hidden]):not(:disabled)")?.focus({ preventScroll: true });
    });
    $("#regionSwitch")?.addEventListener("click", () => {
      if (busy) return;
      explicitRegion = region() === "in" ? "intl" : "in";
      try { localStorage.setItem(REGION_KEY, explicitRegion); } catch {}
      render();
      $("[data-subscribe]:not([hidden])")?.focus({ preventScroll: true });
    });
    detectRegion().then(() => { if (!busy && !$("#subscriptionDialog")?.open) render(); });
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
      window.MyReconAnalytics?.subscriptionStep?.("checkout_review", selected());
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
        const result = await api("/cancel", { subscription_id: id });
        if (A.state().user?.uid !== uid) return;
        subscription = result.subscription;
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
      say(offers.some((o) => o.enabled) ? "Select your plan to review it before checkout." : "Subscription checkout is temporarily unavailable.");
    } catch (e) { say(e.message); }
    A.onChange((state) => {
      const uid = state.user?.uid || null;
      if (uid !== userId) {
        if (cancelDialog?.open) cancelDialog.close();
        if (cancelStatus) cancelStatus.textContent = "";
        userId = uid; subscription = null;
        if (uid) refresh().catch((e) => say(e.message));
      }
      render();
    });
    userId = A.state().user?.uid || null;
    if (userId) await refresh().catch((e) => say(e.message));
    if (new URLSearchParams(location.search).has("subscription")) say(userId ? "Check your subscription status below. Returning from checkout alone does not confirm authorization." : "Sign in to the same account to confirm your subscription.");
    render();
    // Sent once sign-in state is known, so signed_in is truthful.
    window.MyReconAnalytics?.trialOfferView?.("pricing_page", !!userId, subscription?.trial_eligible);
  });
})();
