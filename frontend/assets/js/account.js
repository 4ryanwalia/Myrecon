/* MyRecon, accounts (Google sign-in through Firebase Auth).
 *
 * Exposes window.MyReconAccount. Everything else on the page asks this module
 * for the signed-in state and for the Authorization header to send; nothing
 * else touches Firebase.
 *
 * Where the config comes from, first match wins:
 *   1. window.MYRECON_FIREBASE, written into env.js at build time
 *   2. the API's /api/plans, from FIREBASE_WEB_API_KEY on Render
 * Neither present: accounts are off and the page behaves as it always did.
 * On localhost only, a dev backend with DEV_TEST_ACCOUNT=true stands in a
 * fixed test user so checkout can be tried without Google.
 *
 * Popups: a browser only lets a page open a window in direct response to a
 * click. If the ~150 KB SDK were fetched after the click, the Google window
 * would open after an await and be blocked. So once accounts are known to be
 * on, the SDK is fetched in the background at idle, and signIn() opens the
 * popup synchronously when it is ready. If it is not, or the popup is blocked
 * anyway, it falls back to a full-page redirect.
 */
(function () {
  "use strict";

  const SDK = "https://www.gstatic.com/firebasejs/10.14.1/";
  const HINT = "mr_signed_in";
  const REDIRECT_KEY = "mr_sign_in_redirect_v1";
  const REDIRECT_TTL = 10 * 60 * 1000;
  const sources = new Set(["nav", "results", "standard", "deepsearch", "pricing", "other", "homepage", "guide"]);
  const CFG = window.MYRECON || { apiBase: "" };
  const isLocal = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

  let FB = null;
  let enabled = false;
  let devMode = false;
  let mod = null;        // firebase-auth module, once loaded
  let auth = null;
  let user = null;
  let account = null;    // /api/me payload
  let loading = null;
  let pendingRedirect = takeRedirect();
  const listeners = new Set();

  let markReady;
  const ready = new Promise((r) => { markReady = r; });

  function hint(v) {
    try { v ? localStorage.setItem(HINT, "1") : localStorage.removeItem(HINT); } catch {}
  }

  function emit() {
    renderNav();
    listeners.forEach((fn) => { try { fn(state()); } catch {} });
  }

  function state() {
    return {
      enabled,
      user: user && { uid: user.uid, email: user.email, name: user.displayName, photo: user.photoURL },
      account,
    };
  }

  function validConfig(c) {
    return !!(c && c.apiKey && c.appId && c.projectId);
  }

  // The redirect crosses a page load. Keep only its entry point and expiry
  // in this tab, and consume it once even if storage contains invalid data.
  function takeRedirect() {
    try {
      const raw = sessionStorage.getItem(REDIRECT_KEY);
      sessionStorage.removeItem(REDIRECT_KEY);
      const pending = JSON.parse(raw);
      const remaining = pending?.expires - Date.now();
      if (remaining > 0 && remaining <= REDIRECT_TTL && sources.has(pending.source)) return pending.source;
    } catch {}
    return null;
  }

  function record(event, ...args) {
    try { window.MyReconAnalytics?.[event]?.(...args); } catch { /* Sign-in works without analytics. */ }
  }

  function failure(code, source) {
    record("signInFailure", code, source);
    return Object.assign(new Error(friendly({ code }) || "Sign-in cancelled."), { code });
  }

  function showError(error) {
    const message = friendly(error);
    if (!message) return;
    let host = document.querySelector(".toasts");
    if (!host) {
      host = document.createElement("div");
      host.className = "toasts";
      document.body.appendChild(host);
    }
    const notice = document.createElement("div");
    notice.className = "toast err";
    notice.style.maxWidth = "min(26rem, calc(100vw - 40px))";
    notice.setAttribute("role", "alert");
    notice.textContent = message;
    host.appendChild(notice);
    setTimeout(() => notice.remove(), 12000);
  }

  function redirectFailed(code) {
    const source = pendingRedirect;
    pendingRedirect = null;
    if (source) showError(failure(code, source));
  }

  function signedIn(cred, source) {
    record("signUp", mod.getAdditionalUserInfo(cred)?.isNewUser, source);
    // Only a deliberate account entry should change the workspace. A restored
    // session or sign-in for a particular report must leave the selection alone.
    if (["homepage", "guide", "nav"].includes(source)) {
      document.getElementById("free-account")?.dispatchEvent(new Event("account-entry"));
    }
  }

  async function finishRedirect() {
    try {
      const cred = await mod.getRedirectResult(auth);
      if (cred?.user) {
        signedIn(cred, pendingRedirect || "unknown");
        pendingRedirect = null;
      } else {
        // An ordinary page load has no pending attempt, even with a restored session.
        redirectFailed("redirect_incomplete");
      }
    } catch (e) {
      redirectFailed(e?.code || "redirect_incomplete");
    }
  }

  // ---- SDK ------------------------------------------------------------
  function load() {
    if (!enabled || devMode) return Promise.resolve();
    if (loading) return loading;
    loading = (async () => {
      const [appMod, authMod] = await Promise.all([
        import(SDK + "firebase-app.js"),
        import(SDK + "firebase-auth.js"),
      ]);
      auth = authMod.getAuth(appMod.initializeApp({
        apiKey: FB.apiKey, authDomain: FB.authDomain || `${FB.projectId}.firebaseapp.com`,
        projectId: FB.projectId, appId: FB.appId,
      }));
      mod = authMod;
      finishRedirect();
      await new Promise((resolve) => {
        authMod.onAuthStateChanged(auth, async (u) => {
          user = u || null;
          hint(!!user);
          account = null;
          if (user) await refreshAccount();
          resolve();
          emit();
        });
      });
    })().catch(() => {
      redirectFailed("sdk_unavailable");
      mod = auth = null;
      loading = null;
    });
    return loading;
  }

  async function token() {
    if (!enabled || devMode) return null;
    await load();
    return user ? user.getIdToken() : null;
  }

  async function authHeaders() {
    const t = await token();
    return t ? { Authorization: "Bearer " + t } : {};
  }

  async function refreshAccount() {
    if (!user) { account = null; return null; }
    try {
      const headers = devMode ? {} : { Authorization: "Bearer " + (await user.getIdToken()) };
      const res = await fetch(CFG.apiBase + "/api/me", { headers });
      const data = await res.json().catch(() => ({}));
      account = res.ok ? data.account : null;
    } catch {
      account = null;
    }
    return account;
  }

  function provider() {
    const p = new mod.GoogleAuthProvider();
    p.setCustomParameters({ prompt: "select_account" });
    return p;
  }

  // Must be called straight from a click handler, before any await, so the
  // popup counts as user-initiated. See the header comment.
  function signIn(source = "other") {
    return authenticate(source, false);
  }

  function signInRedirect(source = "other") {
    return authenticate(source, true);
  }

  async function authenticate(source, redirect) {
    if (devMode) return;
    if (!sources.has(source)) source = "other";
    record("signUpStart", source);
    if (!redirect && mod && auth) {
      try {
        const cred = await mod.signInWithPopup(auth, provider());
        if (!cred?.user) throw new Error();
        // A caller may need the token before the first auth-state notification.
        user = cred.user;
        hint(true);
        signedIn(cred, source);
        return cred;
      } catch (e) {
        // Falling back is still the same attempt, not a terminal failure.
        if (e?.code !== "auth/popup-blocked" && e?.code !== "auth/operation-not-supported-in-this-environment") {
          throw failure(e?.code || "unknown", source);
        }
      }
    }
    // A click before initialization loses browser activation while we wait.
    if (!mod || !auth) {
      // Limit only the wait for initialization. Never time out an open
      // Google window, or redirect a visitor after they have seen an error.
      let timer;
      try {
        const initializing = enabled ? load() : ready.then(load);
        await Promise.race([initializing, new Promise((_, reject) => {
          timer = setTimeout(() => reject(failure("timeout", source)), 10000);
        })]);
      } finally { clearTimeout(timer); }
    }
    if (!mod || !auth) throw failure("sdk_unavailable", source);
    try {
      sessionStorage.setItem(REDIRECT_KEY, JSON.stringify({ source, expires: Date.now() + REDIRECT_TTL }));
    } catch {}
    try {
      return await mod.signInWithRedirect(auth, provider());
    } catch (e) {
      try { sessionStorage.removeItem(REDIRECT_KEY); } catch {}
      throw failure(e?.code || "unknown", source);
    }
  }

  async function signOut() {
    if (!mod || !auth) return;
    await mod.signOut(auth);
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  // ---- nav button -----------------------------------------------------
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function friendly(err) {
    const code = err && err.code;
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request"
        || code === "auth/redirect-cancelled-by-user") return "";
    if (code === "auth/unauthorized-domain") {
      return "Sign-in is not enabled for this address yet. Please try again later.";
    }
    if (code === "auth/network-request-failed") return "Network error. Check your connection and try again.";
    if (code === "sdk_unavailable") return "Google sign-in could not load. Check your connection and try again.";
    if (code === "timeout") return "Google sign-in is taking too long. Check your connection and try again.";
    if (code === "auth/too-many-requests") return "Too many sign-in attempts. Please wait a few minutes and try again.";
    if (code === "redirect_incomplete" || code === "auth/web-storage-unsupported"
        || code === "auth/operation-not-supported-in-this-environment" || code === "auth/popup-blocked") {
      return "Google sign-in didn’t finish. Try again in a browser that allows pop-ups and site storage.";
    }
    if (code) return "Google sign-in failed. Please try again.";
    // Existing non-authentication callers also use this for payment status.
    return (err && err.message) || "Sign-in failed. Please try again.";
  }

  // Profile picture from the Google account; if there is none, or it fails to
  // load, a coloured initial. The colour is picked from the uid, so it looks
  // random but stays the same for one person on every page and device. Drawn
  // locally rather than fetched from an avatar service, so no identifier
  // leaves the page.
  function avatarHue(seed) {
    let h = 0;
    for (const c of String(seed || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return h % 360;
  }

  function avatarHtml(u, cls) {
    if (!u) return "";
    const initial = (u.name || u.email || "?").trim().charAt(0).toUpperCase();
    const hue = avatarHue(u.uid || u.email);
    const letter = `<span class="${cls || "nav-avatar"}" aria-hidden="true" `
      + `style="background:hsl(${hue} 55% 42%)">${esc(initial)}</span>`;
    if (!u.photo || !/^https:\/\//.test(u.photo)) return letter;
    return `<img class="${cls || "nav-avatar"}" src="${esc(u.photo)}" alt="" aria-hidden="true" `
      + `referrerpolicy="no-referrer" loading="lazy" data-fallback="${esc(letter)}">`;
  }

  // Swap a broken profile photo for the initial.
  function wireAvatar(root) {
    root.querySelectorAll("img[data-fallback]").forEach((img) => {
      img.addEventListener("error", () => { img.outerHTML = img.dataset.fallback; }, { once: true });
    });
  }

  function renderNav() {
    if (!enabled) return;
    const host = document.querySelector(".nav-inner");
    if (!host) return;
    let btn = document.getElementById("navAccount");
    if (!btn) {
      btn = document.createElement("a");
      btn.id = "navAccount";
      btn.className = "nav-account";
      const theme = document.getElementById("themeToggle");
      host.insertBefore(btn, theme || null);
    }
    if (user) {
      const pro = account && account.standard_scans_unlimited;
      const tier = pro ? (host.closest?.(".ms-header") ? "Pro" : "Extended") : "Free";
      btn.href = "/pricing#account";
      btn.removeAttribute("role");
      btn.onclick = null;
      btn.innerHTML = avatarHtml(state().user)
        + `<span class="nav-tier${pro ? " pro" : ""}">${tier}</span>`;
      wireAvatar(btn);
      btn.setAttribute("aria-label", `Account: ${tier} plan`);
    } else {
      btn.href = "#";
      btn.setAttribute("role", "button");
      btn.textContent = "Sign in";
      btn.setAttribute("aria-label", "Sign in with Google");
      btn.onclick = (e) => {
        e.preventDefault();
        signIn("nav").catch(showError);
      };
    }
  }

  // The pricing page also checks the subscription and provider before review.
  function canTryPro() {
    return !!user && account?.trial_eligible === true && !account.standard_scans_unlimited
      && !account.payment_overdue && !account.extended_scans_unlimited && !account.pass_until;
  }

  window.MyReconAccount = {
    get enabled() { return enabled; },
    ready, load, signIn, signInRedirect, signOut, authHeaders, token, refreshAccount, onChange, state,
    friendly, avatarHtml, wireAvatar, canTryPro,
  };

  // ---- start-up -------------------------------------------------------
  async function planInfo() {
    try {
      const res = await fetch(CFG.apiBase + "/api/plans");
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }

  function whenIdle(fn) {
    if ("requestIdleCallback" in window) requestIdleCallback(fn, { timeout: 3000 });
    else setTimeout(fn, 1500);
  }

  async function start() {
    if (validConfig(window.MYRECON_FIREBASE)) {
      FB = window.MYRECON_FIREBASE;
    } else {
      const info = await planInfo();
      if (info && validConfig(info.firebase)) {
        FB = info.firebase;
      } else if (info && info.dev_test_account && isLocal) {
        enabled = true;
        devMode = true;
        user = { uid: "dev-test-user", email: "dev@localhost (test account)",
          displayName: "Dev Test", photoURL: null };
        await refreshAccount();
        console.info("[account] local test account active (DEV_TEST_ACCOUNT)");
        return;
      }
    }
    if (!FB) { redirectFailed("sdk_unavailable"); return; }
    enabled = true;
    renderNav();
    // A returning signed-in visitor needs the SDK now to know who they are;
    // anyone else gets it at idle so the sign-in popup can open on click.
    let signedInBefore = false;
    try { signedInBefore = localStorage.getItem(HINT) === "1"; } catch {}
    if (signedInBefore || pendingRedirect) await load();
    // First-time visitors can keep using guest tools while Google loads.
    else if (location.hash === "#free-account") void load();
    else whenIdle(() => load());
  }

  const begin = () => start().finally(() => { markReady(); emit(); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", begin);
  else begin();
})();
