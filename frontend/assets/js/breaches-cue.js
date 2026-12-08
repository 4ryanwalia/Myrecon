/* Non-blocking, dismissible tutorial cue highlighting the Breaches archive
 * during active scans (opening in a new tab so the live scan continues)
 * and eligible post-scan states. */
(function (root) {
  "use strict";

  const STORAGE_KEY = "myrecon-breaches-cue-seen";
  const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const VISIT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

  let scanning = false;
  let hasCompletedScan = false;
  let scanTool = "username";
  let sessionDismissed = false;
  let resizeBound = false;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));

  function readSeen() {
    try {
      const raw = root.localStorage?.getItem(STORAGE_KEY);
      if (!raw) return null;
      if (raw === "1" || raw === "true") return { status: "seen", until: Infinity };
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && Number.isFinite(parsed.until)) return parsed;
      return null;
    } catch {
      return null;
    }
  }

  function writeSeen(status, ttlMs) {
    try {
      const now = Date.now();
      root.localStorage?.setItem(STORAGE_KEY, JSON.stringify({
        status,
        at: now,
        until: now + ttlMs,
      }));
      return true;
    } catch {
      return false;
    }
  }

  function isSuppressed(now = Date.now()) {
    if (sessionDismissed) return true;
    const seen = readSeen();
    return Boolean(seen && seen.until > now);
  }

  function navBreachesLink() {
    if (typeof document === "undefined") return null;
    return document.querySelector('#navLinks a[href="/breaches/"]')
      || document.querySelector('header.nav a[href="/breaches/"]');
  }

  function updateNavLink() {
    const link = navBreachesLink();
    if (!link) return;
    if (scanning) {
      if (!Object.prototype.hasOwnProperty.call(link.dataset, "origTarget")) {
        link.dataset.origTarget = link.getAttribute("target") || "";
        link.dataset.origRel = link.getAttribute("rel") || "";
      }
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
      if (!link.dataset.breachesCueBound) {
        link.dataset.breachesCueBound = "1";
        link.addEventListener("click", () => {
          if (scanning || !isSuppressed()) markVisited();
        });
      }
    } else if (Object.prototype.hasOwnProperty.call(link.dataset, "origTarget")) {
      if (link.dataset.origTarget) link.setAttribute("target", link.dataset.origTarget);
      else link.removeAttribute("target");
      if (link.dataset.origRel) link.setAttribute("rel", link.dataset.origRel);
      else link.removeAttribute("rel");
    }
    const highlight = Boolean(!isSuppressed() && (scanning || hasCompletedScan));
    link.classList?.toggle("is-breaches-highlighted", highlight);
  }

  function removeElements() {
    if (typeof document === "undefined") return;
    document.getElementById("breachesCueInline")?.remove();
    document.getElementById("breachesCuePopover")?.remove();
  }

  function rectsOverlap(a, b, pad = 6) {
    if (!a || !b || !a.width || !a.height || !b.width || !b.height) return false;
    return a.left < b.right + pad && a.right + pad > b.left
      && a.top < b.bottom + pad && a.bottom + pad > b.top;
  }

  function overlapsProtectedElement(popoverRect) {
    if (typeof document === "undefined") return false;
    const selectors = [
      "#runBtn",
      "#queryInput",
      "#toolTabs",
      ".app-nudge",
      ".fc-consent-root",
      "dialog[open]",
      ".adsbygoogle",
      "[data-ad-slot]",
    ];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        const rect = el.getBoundingClientRect?.();
        if (rectsOverlap(popoverRect, rect, 8)) return true;
      }
    }
    return false;
  }

  function cueMarkup(compact = false) {
    const toolLabel = scanTool === "email" ? "email lookup" : "username scan";
    const arrowSvg = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M9 7h8v8"/></svg>`;
    const title = scanning
      ? "Explore recent breaches while this scan runs"
      : "Explore the Breaches archive";
    const body = scanning
      ? `Your ${esc(toolLabel)} keeps running in this tab. Open verified breach write-ups and case files in a new tab.`
      : "Review recent data breaches, exposed data categories, and real incident case files.";
    const linkAttrs = scanning
      ? 'href="/breaches/" target="_blank" rel="noopener noreferrer"'
      : 'href="/breaches/"';
    const ctaText = scanning ? "Open Breaches in new tab ↗" : "Explore Breaches →";
    return `
      <div class="breaches-cue-row">
        <span class="breaches-cue-arrow" aria-hidden="true">${arrowSvg}</span>
        <div class="breaches-cue-copy">
          <strong>${title}</strong>
          ${compact ? "" : `<p>${body}</p>`}
        </div>
        <button type="button" class="breaches-cue-dismiss" data-breaches-dismiss aria-label="Dismiss breaches tutorial" title="Dismiss">&times;</button>
      </div>
      <div class="breaches-cue-actions">
        <a class="btn btn-sm breaches-cue-cta" data-breaches-cta ${linkAttrs}>${ctaText}</a>
      </div>`;
  }

  function wireCueEvents(el) {
    el.querySelector("[data-breaches-dismiss]")?.addEventListener("click", (e) => {
      e.preventDefault();
      dismiss();
    });
    el.querySelector("[data-breaches-cta]")?.addEventListener("click", () => {
      markVisited();
    });
  }

  function renderInlineCue() {
    if (typeof document === "undefined") return;
    const existing = document.getElementById("breachesCueInline");
    const host = scanning
      ? (document.getElementById("scanProgress") || document.querySelector("#results .loading"))
      : document.getElementById("results");
    if (!host) {
      existing?.remove();
      return;
    }
    const cue = existing || document.createElement("aside");
    cue.id = "breachesCueInline";
    cue.className = "breaches-cue breaches-cue-inline" + (scanning ? " is-scanning" : " is-post-scan");
    cue.setAttribute("role", "region");
    cue.setAttribute("aria-label", "Breaches archive tip");
    cue.innerHTML = cueMarkup(false);
    wireCueEvents(cue);
    if (!existing || existing.parentElement !== host) {
      if (scanning) host.appendChild(cue);
      else host.prepend(cue);
    }
  }

  function renderNavPopover() {
    if (typeof document === "undefined") return;
    const existing = document.getElementById("breachesCuePopover");
    if (isSuppressed() || (!scanning && !hasCompletedScan)) {
      existing?.remove();
      return;
    }
    const link = navBreachesLink();
    const linkRect = link?.getBoundingClientRect?.();
    const vw = root.innerWidth || document.documentElement?.clientWidth || 0;
    if (!link || !linkRect || linkRect.width <= 0 || linkRect.height <= 0 || vw <= 1000 || document.hidden) {
      existing?.remove();
      return;
    }
    const popover = existing || document.createElement("aside");
    popover.id = "breachesCuePopover";
    popover.className = "breaches-cue breaches-cue-popover" + (scanning ? " is-scanning" : "");
    popover.setAttribute("role", "region");
    popover.setAttribute("aria-label", "Pointer to Breaches in navigation");
    popover.innerHTML = `<span class="breaches-cue-pointer" aria-hidden="true"></span>${cueMarkup(true)}`;
    wireCueEvents(popover);
    if (!existing) document.body?.appendChild(popover);

    const width = Math.min(272, Math.max(220, vw - 24));
    popover.style.width = `${width}px`;
    const linkCenter = linkRect.left + linkRect.width / 2;
    const left = Math.max(12, Math.min(vw - width - 12, linkCenter - width / 2));
    const top = Math.max(8, linkRect.bottom + 10);
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
    popover.style.setProperty("--breaches-arrow-x", `${Math.round(Math.max(18, Math.min(width - 18, linkCenter - left)))}px`);

    const popRect = popover.getBoundingClientRect?.();
    if (overlapsProtectedElement(popRect)) {
      popover.remove();
    }
  }

  function sync() {
    updateNavLink();
    if (typeof document === "undefined") return;
    const shouldShow = !isSuppressed() && (scanning || hasCompletedScan);
    if (!shouldShow) {
      removeElements();
      return;
    }
    renderInlineCue();
    renderNavPopover();
    if (!resizeBound && typeof root.addEventListener === "function") {
      resizeBound = true;
      root.addEventListener("resize", () => {
        if (!isSuppressed() && (scanning || hasCompletedScan)) renderNavPopover();
      }, { passive: true });
      root.addEventListener("scroll", () => {
        if (!isSuppressed() && (scanning || hasCompletedScan)) renderNavPopover();
      }, { passive: true });
    }
  }

  function setScanning(isScanning, options = {}) {
    scanning = Boolean(isScanning);
    if (options && options.tool) scanTool = String(options.tool);
    sync();
  }

  function notifyScanComplete(options = {}) {
    scanning = false;
    hasCompletedScan = true;
    if (options && options.tool) scanTool = String(options.tool);
    sync();
  }

  function dismiss() {
    sessionDismissed = true;
    writeSeen("dismissed", DISMISS_TTL_MS);
    removeElements();
    updateNavLink();
  }

  function markVisited() {
    sessionDismissed = true;
    writeSeen("visited", VISIT_TTL_MS);
    removeElements();
    updateNavLink();
  }

  function reset() {
    scanning = false;
    hasCompletedScan = false;
    scanTool = "username";
    sessionDismissed = false;
    removeElements();
    updateNavLink();
  }

  const api = {
    STORAGE_KEY,
    setScanning,
    notifyScanComplete,
    dismiss,
    markVisited,
    isSuppressed,
    reset,
    state: () => ({
      scanning,
      hasCompletedScan,
      scanTool,
      sessionDismissed,
      suppressed: isSuppressed(),
      visible: typeof document !== "undefined" && Boolean(document.getElementById("breachesCueInline") || document.getElementById("breachesCuePopover")),
    }),
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MyReconBreachesCue = api;
})(typeof window !== "undefined" ? window : globalThis);
