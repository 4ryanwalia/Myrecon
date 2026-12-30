/* Account summary and status of purchases made before pack retirement.
 * Recurring checkout and subscription management live in subscriptions.js.
 */
(function () {
  "use strict";

  const CFG = window.MYRECON || { apiBase: "" };
  const A = window.MyReconAccount;
  const $ = (s) => document.querySelector(s);
  const note = (msg) => { const n = $("#payNote"); if (n) n.textContent = msg || ""; };
  // A customer may return with a code issued by an older deployment.
  // Keep only the owner and code for reconciliation. Never restore the shop URL.
  const savedKey = "mr_bmc_checkout";
  function restorePayment(uid) {
    const box = $("#priorPayment");
    if (!box) return;
    box.hidden = true;
    $("#activationCode").value = "";
    $("#paymentStatus").textContent = "";
    try {
      sessionStorage.removeItem("mr_bmc_signin_intent");
      const saved = JSON.parse(sessionStorage.getItem(savedKey));
      if (!saved) return;
      if (!/^MR-[a-f0-9]{32}$/.test(saved.activation_code) || !saved.uid || (uid && saved.uid !== uid)) {
        sessionStorage.removeItem(savedKey);
        return;
      }
      sessionStorage.setItem(savedKey, JSON.stringify({ uid: saved.uid, activation_code: saved.activation_code }));
      if (!uid) return;
      $("#activationCode").value = saved.activation_code;
      box.hidden = false;
      checkPayment();
    } catch { /* Storage is optional. Account balances still come from the server. */ }
  }

  async function post(path, body) {
    const controller = new AbortController();
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error("This is taking too long. Check your connection and try again.")); }, 30000);
    });
    try {
      return await Promise.race([(async () => {
        const headers = await A.authHeaders();
        controller.signal.throwIfAborted();
        const res = await fetch(CFG.apiBase + path, {
          method: "POST", signal: controller.signal,
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.status === "error") throw new Error(data.error || `Request failed (${res.status})`);
        return data;
      })(), timeout]);
    } finally { clearTimeout(timer); }
  }

  async function checkPayment() {
    const uid = A.state().user?.uid;
    const code = $("#activationCode").value;
    if (!uid || !code || $("#priorPayment").hidden) return;
    const current = () => A.state().user?.uid === uid && $("#activationCode").value === code;
    const button = $("#checkPriorPayment");
    const status = $("#paymentStatus");
    button.disabled = true;
    status.textContent = "Checking your previous payment…";
    try {
      const result = await post("/api/billing/buymeacoffee/status", { activation_code: code });
      if (!current()) return;
      if (result.payment_status === "applied") {
        status.textContent = "Payment confirmed. Your account includes the purchased credits.";
        await A.refreshAccount();
        if (current()) renderAccount(A.state());
      } else {
        status.textContent = result.payment_status === "expired"
          ? "This code has expired. If you paid, contact support with your receipt."
          : "Confirmation is pending. If you already paid, check that you submitted your code with your purchase.";
      }
    } catch (e) {
      if (current()) status.textContent = A.friendly(e) || "Could not confirm your payment. Please check again.";
    } finally { if (current()) button.disabled = false; }
  }

  function renderAccount(st) {
    const box = $("#account");
    if (!box) return;
    renderPlanButtons(st);
    if (!st || !st.user) { box.hidden = true; return; }
    box.hidden = false;
    const acct = st.account;
    const who = $("#acctWho");
    who.innerHTML = A.avatarHtml(st.user, "acct-avatar")
      + `<span>Signed in as ${escHtml(st.user.email || st.user.name || "you")}</span>`;
    A.wireAvatar(who);
    if (!acct) {
      $("#acctPlan").textContent = "Account";
      $("#acctUsage").textContent = "";
      return;
    }
    $("#acctPlan").textContent = acct.plan === "basic" ? "Pro subscription" : acct.plan === "pass" ? "Pro pass (one-time)" : acct.standard_scans_unlimited ? "Previously purchased access" : "Free standard account";
    const pack = Number(acct.extended_pack_scans_left) || 0;
    const legacy = Number(acct.extended_legacy_scans_left) || 0;
    $("#acctUsage").textContent = (acct.standard_scans_unlimited
      ? (acct.extended_scans_unlimited ? "Unlimited Standard scans, Extended scans and Deep Search. " : "Unlimited standard 560+ platform scans and Deep Search included with your paid plan. ")
        + (acct.plan === "pass" ? `Pass ends ${new Date(acct.pass_until).toLocaleString()} and does not renew. ` : "")
      : `${acct.standard_scans_left} of ${acct.standard_scans_per_day || 3} free standard scans left today. Resets at midnight UTC (${new Date(acct.standard_resets_at).toLocaleString()}). `)
      + (pack ? `${pack} Extended pack scans left, no expiry. ` : "")
      + (legacy ? `${legacy} scans from a previous pass, until ${new Date(acct.extended_legacy_until).toLocaleDateString()}.` : "");
  }

  // The Free account card: a sign-in button for visitors, and a status once
  // signed in, so nobody is asked to sign in again after they already have.
  function renderPlanButtons(st) {
    const signedIn = !!(st && st.user);
    const pro = signedIn && st.account && st.account.standard_scans_unlimited;
    document.querySelectorAll("[data-signin]").forEach((b) => {
      b.disabled = signedIn;
      b.classList.toggle("is-current", signedIn);
      b.textContent = !signedIn ? "Sign in with Google" : pro ? "Unlimited scans included" : `Standard: ${st.account?.standard_scans_per_day || 3} scans a day`;
    });
    document.querySelectorAll("[data-plan-card]").forEach((card) => {
      const current = card.dataset.planCard === (["basic", "pass"].includes(st?.account?.plan) ? "basic" : pro ? null : signedIn ? "free" : "guest");
      card.classList.toggle("current", current);
    });
  }

  const escHtml = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---- saved scans --------------------------------------------------

  async function api(method, path) {
    const res = await fetch(CFG.apiBase + path, { method, headers: await A.authHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status === "error") throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  async function loadScans() {
    const box = $("#scans"), list = $("#scanList");
    if (!box || !list) return;
    const st = A.state();
    if (!st.user) { box.hidden = true; return; }
    box.hidden = false;
    $("#clearScans").hidden = true;
    const storage = window.MyOsintCheckout ? "This tab can restore your last report for up to 30 minutes during checkout. No search history is saved on our servers." : "Searches are not saved. Results stay on the current page.";
    list.innerHTML = `<p class="hint">${storage} Scan count: ${Number(st.account?.scan_count) || 0}.</p>`;
  }

  document.addEventListener("DOMContentLoaded", async () => {
    $("#checkPriorPayment")?.addEventListener("click", checkPayment);
    document.querySelectorAll("[data-signin]").forEach((b) => {
      const status = document.createElement("p");
      status.className = "hint";
      status.setAttribute("role", "status");
      status.hidden = true;
      b.parentNode.insertBefore(status, b.nextSibling);
      b.addEventListener("click", async () => {
        status.hidden = true;
        try { await A.signIn("pricing"); }
        catch (e) {
          const message = A ? A.friendly(e) : "Sign-in is unavailable. Please refresh this page and try again.";
          if (message) { status.textContent = message; status.hidden = false; }
        }
      });
      A?.onChange(st => { if (st?.user) status.hidden = true; });
    });
    $("#signOutBtn")?.addEventListener("click", () => {
      try { sessionStorage.removeItem(savedKey); } catch {}
      restorePayment(null);
      A && A.signOut();
    });

    if (A) await A.ready;
    if (!A || !A.enabled) {
      note("Sign-in is temporarily unavailable. Guest Quick scans and other free tools still work.");
      return;
    }
    let lastUid;
    const onState = (st) => {
      renderAccount(st);
      const uid = st?.user?.uid || null;
      if (uid !== lastUid) {
        lastUid = uid;
        loadScans();
        restorePayment(uid);
      }
    };
    A.onChange(onState);
    onState(A.state());
    $("#scanList")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-del-scan]");
      if (!btn) return;
      btn.disabled = true;
      try { await api("DELETE", `/api/history/${encodeURIComponent(btn.dataset.delScan)}`); }
      catch (err) { note(err.message); }
      loadScans();
    });
    $("#clearScans")?.addEventListener("click", async () => {
      if (!confirm("Delete all your saved scans? This cannot be undone.")) return;
      try { await api("DELETE", "/api/history"); } catch (err) { note(err.message); }
      loadScans();
    });
  });
})();
