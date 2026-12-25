/* One checkout round trip. Only the original history entry holds the
 * non-exportable key. Neither the URL nor the billing page needs the report. */
(() => {
  "use strict";
  const slot = "myosint.checkout-return.v1";
  const lifetime = 30 * 60 * 1000;
  const handlers = new Map();
  const owner = () => window.MyReconAccount?.state().user?.uid || null;
  window.MyOsintCheckout = {
    // `full` starts the scan that payment unlocks: { can(report), run(report) }.
    register(kind, read, restore, full) { handlers.set(kind, { read, restore, full }); }
  };

  function clear() {
    try { sessionStorage.removeItem(slot); } catch {}
  }
  function pending() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(slot));
      const left = saved?.expires - Date.now();
      if (left > 0 && left <= lifetime && saved.id && saved.payload) return saved;
    } catch {}
    clear();
  }

  // Encode in chunks so large reports don't overflow the argument stack.
  function encode(buffer) {
    const bytes = new Uint8Array(buffer);
    let text = "";
    for (let i = 0; i < bytes.length; i += 8192) {
      text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return btoa(text);
  }
  function decode(text) {
    return Uint8Array.from(atob(text), c => c.charCodeAt(0));
  }

  function pricing() {
    const button = document.createElement("button");
    button.type = "button";
    button.id = "ms-back-results";
    button.setAttribute("aria-label", "Back to results");
    button.innerHTML = '← <span>Back to </span>results';
    button.hidden = true;
    document.querySelector(".ms-header #navToggle")?.before(button);
    let timer;
    const forget = () => {
      clearTimeout(timer);
      clear();
      button.hidden = true;
    };
    const check = () => {
      const saved = pending();
      clearTimeout(timer);
      button.hidden = !saved;
      if (!saved) return;
      // Measure from the first pricing page, after forward history was
      // replaced. A cross-origin provider can hide the original navigation
      // entry even after returning to this origin.
      if (!saved.pricingDepth) {
        saved.pricingDepth = history.length;
        try { sessionStorage.setItem(slot, JSON.stringify(saved)); } catch {}
      }
      timer = setTimeout(forget, saved.expires - Date.now());
    };
    function goBack() {
      const saved = pending();
      if (!saved) { check(); return; }
      // A PayPal round trip can add other entries between pricing and results.
      const nav = window.navigation;
      if (saved.entry && nav?.entries().some(entry => entry.key === saved.entry)) {
        nav.traverseTo(saved.entry);
      } else if (Number.isInteger(saved.pricingDepth) && saved.pricingDepth > 0 && saved.pricingDepth < history.length) {
        history.go(saved.pricingDepth - history.length - 1);
      } else history.back();
    }
    button.addEventListener("click", goBack);
    // Called once Pro is confirmed. Goes back to the report this person paid
    // from, where the full scan starts. False when there is nothing to run.
    let returning = false;
    window.MyOsintCheckout.paid = () => {
      if (returning) return true;
      const saved = pending();
      if (!saved?.full) return false;
      saved.paid = true;
      try { sessionStorage.setItem(slot, JSON.stringify(saved)); } catch { return false; }
      returning = true;
      setTimeout(goBack, 2500); // long enough to read the confirmation
      return true;
    };
    document.querySelector(".ms-header .brand")?.addEventListener("click", event => {
      if (button.hidden || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !pending()) return;
      event.preventDefault();
      goBack();
    });
    document.querySelector("#signOutBtn")?.addEventListener("click", forget);
    let account = owner();
    window.MyReconAccount?.onChange(state => {
      const uid = state.user?.uid || null;
      if (!button.hidden && ((account && account !== uid) || (!uid && pending()?.signedIn))) forget();
      account = uid;
    });
    window.addEventListener("pageshow", check);
    window.addEventListener("pagehide", () => clearTimeout(timer));
    check();
  }

  if (document.querySelector("[data-pricing-review]")) {
    pricing();
    return;
  }

  let leaving = false, interacted = false;
  document.addEventListener("input", () => { interacted = true; }, { once:true, capture:true });
  document.addEventListener("click", async event => {
    interacted = true;
    const link = event.target.closest("a[href]");
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || link.hasAttribute("download") || (link.target && link.target !== "_self") ||
        link.origin !== location.origin || !["/pricing", "/pricing.html", "/pricing/"].includes(link.pathname)) return;
    if (leaving) { event.preventDefault(); return; }

    for (const [kind, handler] of handlers) {
      const report = handler.read();
      if (!report) continue;
      event.preventDefault();
      leaving = true;
      const url = link.href, uid = owner();
      try {
        const key = await crypto.subtle.generateKey({ name:"AES-GCM", length:256 }, false, ["encrypt","decrypt"]);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const id = crypto.randomUUID();
        const expires = Date.now() + lifetime;
        const json = JSON.stringify({ kind, uid, report }, (name, value) =>
          name === "report_token" || name === "follow_token" ? undefined : value);
        const cipher = await crypto.subtle.encrypt({ name:"AES-GCM", iv }, key, new TextEncoder().encode(json));
        if (owner() !== uid || handler.read() !== report) { leaving = false; return; }
        sessionStorage.setItem(slot, JSON.stringify({
          id, expires, signedIn:!!uid, full:!!handler.full?.can(report), entry:window.navigation?.currentEntry?.key, iv:encode(iv), payload:encode(cipher)
        }));
        history.replaceState({ ...history.state, msCheckout:{ key, id, expires } }, "");
        location.assign(url);
      } catch {
        // Storage blocked, quota exceeded or Web Crypto unavailable. Keep the
        // report in this tab and let the browser open pricing separately.
        clear();
        leaving = false;
        window.open(url, "_blank", "noopener,noreferrer");
      }
      return;
    }
  });

  // A browser back/forward cache may resurrect the old signed-in DOM even
  // after sign-out on pricing. Recheck auth before exposing any prior results.
  window.addEventListener("pagehide", event => {
    if (event.persisted && leaving) document.documentElement.hidden = true;
  });
  window.addEventListener("pageshow", async event => {
    if (event.persisted && leaving) { location.reload(); return; }
    const { msCheckout, ...rest } = history.state || {};
    if (!msCheckout) return;
    history.replaceState(rest, "");
    const saved = pending();
    if (!saved || saved.id !== msCheckout.id) return;
    clear();
    try {
      const plain = await crypto.subtle.decrypt({ name:"AES-GCM", iv:decode(saved.iv) }, msCheckout.key, decode(saved.payload));
      const { kind, uid, report } = JSON.parse(new TextDecoder().decode(plain));
      await window.MyReconAccount?.ready;
      // A guest can sign in at checkout. Never restore a member's report
      // under a different identity, even when the new account has Pro.
      if (interacted || (uid && uid !== owner()) || Date.now() >= msCheckout.expires) return;
      const handler = handlers.get(kind);
      const output = handler?.restore(report);
      if (!output) return;
      if (saved.paid && owner() && handler.full?.run(report)) {
        requestAnimationFrame(() => output.scrollIntoView({ block:"start", behavior:"instant" }));
        return;
      }
      const notice = document.createElement("p");
      notice.className = "ms-return-note";
      notice.setAttribute("role", "status");
      notice.textContent = "Results restored in this tab. No new scan was used.";
      output.prepend(notice);
      requestAnimationFrame(() => notice.scrollIntoView({ block:"start", behavior:"instant" }));
    } catch {
      // A corrupt or unavailable copy must never trigger a new scan. Only a
      // confirmed payment does, once, because the saved copy is cleared first.
    }
  });
})();
