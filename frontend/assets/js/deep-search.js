/* Deep Search: public records, recent activity and indexed pages. */
(function () {
  "use strict";
  const CFG = { apiBase: "", ...window.MYRECON }, A = window.MyReconAccount;
  const $ = (s) => document.querySelector(s);
  const embedded = !!$("#ds[data-embedded]");
  let embeddedActive = false;
  const inputNode = () => $(embedded ? "#queryInput" : "#dsInput");
  const runNode = () => $(embedded ? "#runBtn" : "#dsRun");
  const hintNode = () => $(embedded ? "#panelSub" : "#dsMode");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function safeUrl(raw) {
    if (typeof raw !== "string" || raw.length > 2048 || /[\u0000-\u0020\\]/.test(raw)) return "";
    try {
      const u = new URL(raw), host = u.hostname.toLowerCase();
      const local = !host.includes(".") || host.endsWith(".localhost") || host.endsWith(".local") ||
        host.startsWith("[") || /^(?:127|10|0)\./.test(host) || /^169\.254\./.test(host) ||
        /^192\.168\./.test(host) || /^172\.(?:1[6-9]|2\d|3[01])\./.test(host);
      return ["https:", "http:"].includes(u.protocol) && !u.username && !u.password && !local &&
        (!u.port || ["80", "443"].includes(u.port)) ? u.href : "";
    }
    catch { return ""; }
  }
  function link(url, label) {
    const href = safeUrl(url);
    return href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow">${esc(label || href)} ↗</a>` : esc(label || "Unavailable link");
  }
  let running = false, lastReport = null, activeUid = null, controller = null, renderedReport = null, stoppedByUser = false;
  let guestReport = null, guestLive = false, restoring = false, restoreAttempt = "", reportVersion = 0;
  let linkedNotice = "", renderedLive = false;
  const GUEST_STORAGE = "myrecon-deep-search-guest-v1";
  const accountState = () => A?.state?.() || { user: null, account: null };
  const hasAccess = (state = accountState()) => !!(state.user && state.account?.deep_search_enabled);
  const isLocked = (data) => !!data?.guest_access?.locked;
  function saveGuestReport(data, live = false) {
    guestReport = data;
    guestLive = live;
    try {
      // The server permits one preview finding; all other details stay redacted.
      sessionStorage.removeItem(GUEST_STORAGE);
    } catch {}
  }
  function forgetGuestReport() {
    guestReport = null;
    guestLive = false;
    restoreAttempt = "";
    try { sessionStorage.removeItem(GUEST_STORAGE); } catch {}
  }
  const connectionLabels = {
    same_username: "Same username: handle matches; ownership is unverified.",
    profile_link: "Linked from this profile: the source profile contains this account link.",
    platform_verified: "Platform-verified connection: the platform provides verification evidence.",
  };
  function evidenceType(row) {
    // A backend verification record must accompany the stronger label.
    const v = row.verification;
    const verified = v && ((v.provider === "Mastodon" && v.verified_at) ||
      (v.provider === "Keybase" && v.state === 1 && safeUrl(v.proof_url)));
    return row.evidence_type === "platform_verified" ? (verified ? "platform_verified" : "profile_link") :
      Object.hasOwn(connectionLabels, row.evidence_type) ? row.evidence_type : "unknown";
  }
  function existence(row, data) {
    const url = safeUrl(row.destination?.url);
    const account = url && (data.activity || []).find((a) => safeUrl(a.url) === url);
    return account ? { status: "found", confidence: "Platform returned this public account", source: account.source || account.platform } :
      { status: "unverified", confidence: "Destination account has not been confirmed by this report", source: "" };
  }
  function followBody(row) {
    const a = row?.action, token = a?.body?.follow_token;
    return row?.can_follow === true && safeUrl(row.destination?.url) && a?.method === "POST" &&
      a.endpoint === "/api/investigate/stream" && a.requires_user_action === true &&
      typeof token === "string" && token.length > 0 && token.length <= 20000 ? { follow_token: token } : null;
  }
  function profileLabel(p) { return [p?.platform, p?.handle].filter(Boolean).join(" · ") || "Unknown profile"; }
  function connectionDetails(row) {
    const v = row.verification;
    return `<p class="hint">Connection strength: ${esc(connectionLabels[evidenceType(row)] || "Connection evidence unavailable.")}</p>` +
      `<p class="hint">Source profile: ${link(row.source?.url, profileLabel(row.source))}</p>` +
      `<details class="ds-connection-details"><summary>Connection evidence</summary><p>${esc(row.explanation || "No explanation returned.")}</p>` +
      `<p class="hint">Source: ${esc(row.source?.source || "Not returned")}</p>` +
      (evidenceType(row) === "platform_verified" ? `<p class="hint">Verification provider: ${esc(v.provider)}${v.verified_at ? ` · ${esc(v.verified_at)}` : ""}${v.state === 1 ? " · successful proof state" : ""}</p>${v.proof_url ? link(v.proof_url, "View verification evidence") : ""}` : "") + `</details>`;
  }
  function linkedProfiles(data, live) {
    const rows = Array.isArray(data.connections) ? data.connections : null;
    const paid = hasAccess();
    let body = linkedNotice ? `<p class="hint" role="status">${esc(linkedNotice)}</p>` : "";
    if (!rows) body += `<p class="hint">${live ? "Loading linked-profile evidence…" : "Linked-profile discovery is unavailable in this response. Existing source results remain below."}</p>`;
    else if (!rows.length) body += `<p class="hint">${live ? "Looking for explicit account links…" : (data.source_checks || []).some((s) => s.state === "unavailable") ? "No linked-profile suggestions returned. Some sources were unavailable; this does not establish absence." : "No linked-profile suggestions returned. This does not prove that no linked accounts exist."}</p>`;
    else body += rows.map((row, i) => {
      const found = existence(row, data), available = !!followBody(row);
      return `<article class="ds-evidence ds-linked-profile"><h3>${link(row.destination?.url, profileLabel(row.destination))}</h3>` +
        `<p class="hint">Account existence (${esc(found.status)}): ${esc(found.confidence)}${found.source ? ` · ${esc(found.source)}` : ""}</p>` + connectionDetails(row) + (window.MyReconMatchChoices?.controls(row.destination?.url) || "") +
        `<div class="ds-links"><button class="btn btn-ghost btn-sm" type="button" data-ds-follow="${i}"${live || running || !paid || !available ? " disabled" : ""} aria-label="${esc("Check this handle: " + profileLabel(row.destination))}">Check this handle</button>` +
        `<span class="hint">${live ? "Available after this search completes." : !available ? "Unavailable: follow limit reached, already followed, or action not returned." : !paid ? "Your paid access is required." : "Starts a separate handle search with source attribution."}</span></div></article>`;
    }).join("");
    if (data.connection_trail?.length) body += `<details class="ds-connection-details"><summary>Profiles followed in this search (${data.connection_trail.length})</summary>${data.connection_trail.map((row) => `<article class="ds-evidence"><h3>${link(row.destination?.url, profileLabel(row.destination))}</h3>${connectionDetails(row)}${window.MyReconMatchChoices?.controls(row.destination?.url) || ""}</article>`).join("")}</details>`;
    return block("Explore linked profiles", "Account existence and connection strength are separate. Found accounts may belong to different people. Each check requires your action.", body);
  }
  function exportReport(data) {
    // Signed follow actions are temporary account-bound credentials, not evidence.
    const report = JSON.parse(JSON.stringify(data, (key, value) =>
      key === "action" || key === "follow_token" ? undefined : value));
    if (Array.isArray(report.connections)) report.connections = report.connections.map((row) => ({
      ...row, connection_strength: evidenceType(row),
      connection_label: connectionLabels[evidenceType(row)] || "Connection evidence unavailable.",
      account_existence: existence(row, data),
    }));
    return window.MyReconMatchChoices?.annotate(report) || report;
  }
  function download(content, type, extension) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a"); a.href = url; a.download = "myrecon-deep-search." + extension; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function reportCsv(data) {
    const columns = ["record_type", "platform", "handle", "url", "source_platform", "source_handle", "source_url", "source",
      "account_existence_status", "account_existence_confidence", "connection_strength", "connection_label", "explanation", "verification", "details"];
    const rows = [{ record_type: "report", handle: data.subject, details: JSON.stringify({
      status: data.status, mode: data.mode, subject: data.subject, context: data.context,
      partial: data.partial, queries_run: data.queries_run,
    }) }];
    for (const type of ["activity", "accounts", "people", "owner_links", "source_checks", "plan", "notes"]) {
      for (const item of data[type] || []) rows.push({ record_type: type, platform: item.platform,
        handle: item.handle || item.name, url: item.url, source: item.source, details: JSON.stringify(item) });
    }
    if (data.identity) rows.push({ record_type: "identity", details: JSON.stringify(data.identity) });
    const google = data.google_public_profiles;
    if (google) {
      rows.push({ record_type: "google_lookup", platform: "Google", handle: data.subject,
        details: JSON.stringify({ query: google.query, status: google.status }) });
      for (const source of google.sources || []) rows.push({ record_type: "google_source", platform: "Google",
        source: source.name || source.provider, details: JSON.stringify(source) });
      for (const profile of google.profiles || []) {
        rows.push({ record_type: "google_profile", platform: "Google", handle: profile.display_name || data.subject,
          url: profile.url, source: profile.source, details: JSON.stringify({ ...profile, reviews: undefined, photos: undefined }) });
        for (const photo of profile.photos || []) rows.push({ record_type: "google_photo", platform: "Google",
          handle: profile.display_name || data.subject, url: photo.maps_url, source_url: photo.source_url,
          source: profile.review_source || "Google Maps public contributions",
          details: JSON.stringify({ contributor_id: profile.fields?.ID, ...photo }) });
        for (const review of profile.reviews || []) rows.push({ record_type: "google_review", platform: "Google",
          handle: profile.display_name || data.subject, url: review.maps_url, source_url: review.source_url,
          source: profile.review_source || profile.review_coverage?.source,
          details: JSON.stringify({ contributor_id: profile.fields?.ID, ...review }) });
      }
    }
    for (const section of data.sections || []) for (const hit of section.hits || []) rows.push({
      record_type: "indexed_page", url: hit.url, source: hit.engine, details: JSON.stringify({ section: section.label, ...hit }),
    });
    for (const type of ["connections", "connection_trail"]) for (const row of data[type] || []) {
      const found = row.account_existence || existence(row, data);
      rows.push({ record_type: type, platform: row.destination?.platform, handle: row.destination?.handle,
        url: row.destination?.url, source_platform: row.source?.platform, source_handle: row.source?.handle,
        source_url: row.source?.url, source: row.source?.source, account_existence_status: found.status,
        account_existence_confidence: found.confidence, connection_strength: evidenceType(row),
        connection_label: connectionLabels[evidenceType(row)], explanation: row.explanation,
        verification: row.verification ? JSON.stringify(row.verification) : "", details: JSON.stringify(row) });
    }
    const cell = (value) => {
      let s = String(value ?? "");
      // Quoting alone does not prevent spreadsheet formula execution.
      if (/^[\s\u0000-\u001f]*[=+@-]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    };
    return "\ufeff" + [columns.map(cell).join(","), ...rows.map((row) => columns.map((key) => cell(row[key])).join(","))].join("\r\n");
  }

  function initChrome() {
    const apply = (theme) => {
      document.documentElement.setAttribute("data-theme", theme);
      const meta = $('meta[name="theme-color"]');
      if (meta) meta.content = theme === "light" ? "#f7f7f4" : "#111111";
      $("#themeToggle")?.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
    };
    let saved;
    try { saved = window.localStorage.getItem("myrecon-theme"); } catch {}
    apply(["dark", "light"].includes(saved) ? saved : "dark");
    $("#themeToggle")?.addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      try { window.localStorage.setItem("myrecon-theme", next); } catch {}
      apply(next);
    });
    const toggle = $("#navToggle");
    if (toggle && !toggle.dataset.navBound) toggle.addEventListener("click", () => $("#navLinks")?.classList.toggle("open"));
  }

  function renderAccess(state) {
    state ||= accountState();
    const paid = hasAccess(state);
    const guest = !state.user;
    const pending = !!(state?.user && !state.account);
    const preview = $("#dsPreview");
    if (preview) preview.hidden = paid || guest;
    $("#dsAccess").className = "ds-access" + (paid ? " is-paid" : "");
    const workspace = !!document.body?.hasAttribute?.("data-ms-site");
    $("#dsAccessTitle").textContent = paid ? "Deep Search is ready" : pending ? "Checking your plan" : guest ? (workspace ? "Guest preview" : "Run a guest investigation") : workspace ? "Deep Search requires Pro" : "Deep Search requires the ₹299/month paid plan";
    $("#dsAccessNote").textContent = paid
      ? "Your paid account includes name, handle and public Google email research. Deep Search does not spend Extended scan credits."
      : pending ? "Waiting for your account details. Retry if your connection was interrupted."
      : guest ? "Investigate public sources now. Preview one returned finding free; sign in with an eligible paid account to unlock the rest."
      : guestReport ? "Your investigation is retained temporarily. The Pro plan is required to reveal Deep Search findings. After upgrading, refresh access to open the retained results."
      : "The Pro plan includes Deep Search, unlimited standard scans and 10 Extended scans. Try Pro free for 7 days. Then automatic renewal until cancelled. Deep Search does not spend Extended credits.";
    $("#dsSignIn").hidden = !!state.user || !A?.enabled;
    $("#dsUpgrade").hidden = paid || pending || guest;
    if (workspace) {
      $("#dsUpgrade").textContent = state.account?.trial_eligible === false ? "Review Pro plans" : "Review Pro and trial terms";
      if (guest) $("#dsAccessNote").textContent = "Preview up to one finding if available. A Pro account is required to see the full report.";
      else if (!paid && !pending && !guestReport) $("#dsAccessNote").textContent = "Review public mentions and their sources with Pro. Deep Search doesn’t use Extended credits.";
      else if (paid) $("#dsAccessNote").textContent = "Your plan includes Deep Search. It doesn’t use Extended credits.";
    }
    $("#dsRetryAccess").hidden = !pending && !(state.user && guestReport);
    $("#dsRetryAccess").textContent = pending ? "Retry plan check" : paid && guestReport ? "Refresh retained results" : "Refresh access";
    if (!embedded || embeddedActive) runNode().disabled = running || restoring || (!guest && !paid);
    $("#dsExport").disabled = !paid || !lastReport || isLocked(lastReport);
    $("#dsExportCsv").disabled = $("#dsExport").disabled;
    if (!paid) { $("#dsExport").hidden = true; $("#dsExportCsv").hidden = true; }
    document.querySelectorAll("[data-ds-follow]").forEach((button) => {
      button.disabled = running || restoring || renderedLive || !paid || !followBody(renderedReport?.connections?.[Number(button.dataset.dsFollow)]);
    });
    return guest || paid;
  }

  function modeHint() {
    if (embedded && !embeddedActive) return;
    const subject = inputNode().value.trim().split(",")[0].trim();
    hintNode().textContent = !subject ? "Enter a name, handle or exact email. Add context after a comma for names and handles."
      : subject.includes("@") && !subject.startsWith("@")
        ? "Email search: public Google contributor profile and available Maps reviews. Use an exact email you own or have permission to check; no context is needed."
      : !subject.startsWith("@") && /\s/.test(subject)
        ? "Name search: public records and pages naming this person. Matches stay candidates."
        : "Handle search: public accounts, recent activity and links published by their owners.";
  }
  const aliasButton = (h) => h && /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(h) ? `<button class="btn btn-ghost btn-sm" type="button" data-ds-alias="${esc(h)}">Search ${esc(h)}</button>` : "";
  const block = (title, subtitle, body) => `<section class="ds-panel"><h2 class="ds-ptitle">${esc(title)}</h2><p class="ds-psub">${esc(subtitle)}</p>${body}</section>`;
  const googleStates = {
    pending: ["Checking", "Checking the public Google profile and available Maps reviews…"],
    ok: ["Responded", "The public Google source responded. Review the original contributor profile and sources below."],
    found: ["Profile returned", "A public Google contributor profile was returned for this exact email."],
    partial: ["Partial results", "Some public data was returned, but the review collection or source coverage is incomplete."],
    no_match: ["No profile returned", "The configured source returned no public Google profile. This does not prove that no Google account exists."],
    not_found: ["No profile returned", "The configured source returned no public Google profile. This does not prove that no Google account exists."],
    disabled: ["Unavailable", "The public Google lookup is disabled. No conclusion can be drawn about this email."],
    unconfigured: ["Unavailable", "The public Google lookup is not configured. No conclusion can be drawn about this email."],
    authentication_required: ["Unavailable", "The public Google lookup needs its source connection restored. No conclusion can be drawn about this email."],
    rate_limited: ["Try later", "The public source limited this request. Try again later; no conclusion can be drawn about this email."],
    timeout: ["Timed out", "The public lookup exceeded its time limit. No conclusion can be drawn about this email."],
    unavailable: ["Unavailable", "The public source could not return usable data. No conclusion can be drawn about this email."],
    unknown: ["Inconclusive", "The public response was inconclusive. No conclusion can be drawn about this email."],
    skipped: ["Not checked", "This source was not checked."],
    credits_exhausted: ["Unavailable", "The optional review source is temporarily unavailable. Returned profile data can still be reviewed."],
  };
  const googleState = (status) => Object.prototype.hasOwnProperty.call(googleStates, status) ? googleStates[status] : googleStates.unknown;
  const googleSourceState = (status, name) => /reviews/i.test(name || "") && ["no_match", "not_found"].includes(status)
    ? ["No reviews returned", "The configured source returned no public reviews for this contributor."] : googleState(status);
  const count = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
  function lockedAction() {
    const state = accountState();
    if (!state.user) return A?.enabled
      ? `<strong>Unlock the remaining findings</strong><p>One returned finding is shown free. Sign in with an eligible paid account to view the rest.</p><button class="btn btn-sm" type="button" data-ds-unlock>Sign in to unlock the rest</button>`
      : `<strong>Sign in to view the findings</strong><p>Sign-in is temporarily unavailable. The investigation can still run; try signing in again shortly.</p>`;
    if (!state.account) return `<strong>Checking your Deep Search access</strong><p>Your findings stay locked while your plan is checked.</p><button class="btn btn-ghost btn-sm" type="button" data-ds-refresh>Retry plan check</button>`;
    if (!hasAccess(state)) return `<strong>The Pro plan is required to view findings</strong><p>You are signed in. Upgrade your account, then refresh access to reveal this investigation.</p><a class="btn btn-sm" href="/pricing">${document.body?.hasAttribute?.("data-ms-site") ? "Compare Pro plans" : "Try Pro free for 7 days"}</a><button class="btn btn-ghost btn-sm" type="button" data-ds-refresh>Refresh access</button>`;
    return `<strong>${restoring ? "Opening your findings…" : "View the retained findings"}</strong><p>Open the investigation already completed by the server.</p><button class="btn btn-sm" type="button" data-ds-reveal ${restoring ? "disabled" : ""}>View findings</button>`;
  }
  function renderLocked(data, live) {
    renderedReport = data; renderedLive = live;
    const access = data.guest_access;
    const preview = access.preview;
    const sections = (Array.isArray(access.sections) ? [...access.sections] : [])
      .sort((a, b) => Number(b.label === preview?.section) - Number(a.label === preview?.section));
    const total = sections.reduce((n, section) => n + (count(section.count) || 0), 0);
    const out = [`<div class="ds-summary"><div><span class="ds-chip">${data.mode === "email" ? "Email" : data.mode === "name" ? "Name" : "Handle"} search${live ? " · live" : ""}</span><h2>${esc(data.subject)}</h2>${data.context ? `<p>Context: ${esc(data.context)}</p>` : ""}</div><p>${total} finding${total === 1 ? "" : "s"} returned${live ? " so far" : ""}${preview ? ` · 1 shown free · ${Math.max(0, total - 1)} more locked` : ""}</p></div>`];
    for (const section of sections) {
      const findings = count(section.count) || 0;
      const shown = preview?.section === section.label ? 1 : 0;
      const hidden = Math.max(0, findings - shown);
      const status = section.status || (live ? "pending" : "unknown");
      const description = findings ? `${findings} finding${findings === 1 ? "" : "s"} returned${live ? " so far" : ""}.${shown ? " One real finding is shown below." : ""}${hidden ? ` ${hidden} locked.` : ""}`
        : ["no_match", "not_found", "empty", "ok", "found"].includes(status)
          ? "No public findings were returned for this section. This does not establish absence."
          : ["partial", "unknown"].includes(status)
            ? "The source response was incomplete or inconclusive. No conclusion can be drawn."
            : status === "pending" ? live ? "This section is still being checked." : "This section had not finished when the last results were returned."
              : "This source could not return usable findings. No conclusion can be drawn.";
      const body = (shown ? renderGuestPreview(preview) : "") + (hidden
        ? `<div class="ds-locked-findings"><div class="ds-locked-placeholders" aria-hidden="true" inert>${Array.from({ length: Math.min(hidden, 3) }, () => `<div class="ds-locked-placeholder"><span></span><span></span><span></span></div>`).join("")}</div><div class="ds-unlock-overlay">${lockedAction()}</div></div>`
        : findings ? "" : `<p class="hint">${esc(live && status === "pending" ? "This section is still being checked." : description)}</p>`);
      out.push(block(section.label, findings ? description : "Public source availability and returned findings.", body));
    }
    if (!sections.length) out.push(`<div class="ds-panel"><p>${live ? "Checking public sources. Sections appear when the server returns them." : "No public findings were returned. This does not prove that no account or record exists."}</p></div>`);
    if (data.partial) out.push(`<aside class="ds-panel" role="status"><strong>Partial investigation</strong><p>Some public sources could not finish or returned limited data. ${preview ? "One returned finding is shown; additional findings stay locked." : "Available findings stay locked until the preview is ready."} Unavailable checks do not establish absence.</p></aside>`);
    if (total) out.push(`<p class="ds-retained-note">Results are not saved. Sign in with eligible access, then run a new search to see the full findings.</p>`);
    $("#dsOut").innerHTML = out.join("");
    $("#dsExport").hidden = true;
    $("#dsExport").disabled = true;
    $("#dsExportCsv").hidden = true;
    $("#dsExportCsv").disabled = true;
  }
  function renderGuestPreview(preview) {
    const row = preview.data || {};
    const title = row.name || row.title || row.display_name || row.label ||
      [row.platform, row.handle || row.username].filter(Boolean).join(" · ") || preview.title;
    if (preview.kind === "email_review") {
      const rating = typeof row.rating === "number" && row.rating >= 1 && row.rating <= 5 ? `★ ${row.rating} / 5` : "";
      return `<article class="ds-evidence ds-google-review"><span class="ds-chip">Free preview · Google review</span><h3>${googleLink(row.maps_url, title || "Reviewed place")}</h3>${row.address ? `<p class="hint">${esc(row.address)}</p>` : ""}<p class="hint">${esc([rating, row.date_label || row.date].filter(Boolean).join(" · "))}</p><p class="ds-google-text">${esc(row.text || "Rating only; no review text returned.")}</p><p>${googleLink(row.source_url || row.maps_url, "View public source")}</p></article>`;
    }
    if (preview.kind === "email_profile" || (row.platform === "Google" && googleHref(row.url))) return googleCard(row, true);
    return brandCard({ platform: row.platform || "Public result", url: row.url, subtitle: title,
      status: "Free preview", quote: row.bio || row.description || row.detail || row.snippet || row.evidence,
      pills: [pill(row.source || row.platform || "Public source")] });
  }
  // Only Google Maps pages on google.com pass; anything else renders as text.
  function googleHref(url) {
    const href = safeUrl(url);
    if (!href) return "";
    const u = new URL(href);
    return u.protocol === "https:" && !u.port && ["google.com", "www.google.com", "maps.google.com"].includes(u.hostname) && u.pathname.startsWith("/maps/") ? href : "";
  }
  function googleLink(url, label) {
    const href = googleHref(url);
    return href ? link(href, label) : esc(label);
  }

  /* App-style cards (ported from the Android app's Deep Search, 2026-12-11):
     a brand band, a ringed logo, a status pill, the quote and one full-width
     "Open on X" button. Colours are the app's PlatformBrand values, constants
     only, so nothing from a response ever reaches a style attribute. */
  const BRAND_COLORS = {
    instagram: ["#F58529", "#DD2A7B", "#8134AF"], x: ["#14171A", "#3A3F45"], pinterest: ["#E60023", "#B8001C"],
    facebook: ["#1877F2", "#0D5BC6"], youtube: ["#FF0000", "#C40000"], tiktok: ["#25F4EE", "#000000", "#FE2C55"],
    reddit: ["#FF4500", "#D93A00"], github: ["#24292F", "#57606A"], linkedin: ["#0A66C2", "#084E96"],
    twitch: ["#9146FF", "#6A2FD1"], spotify: ["#1DB954", "#168D40"], soundcloud: ["#FF7700", "#FF3300"],
    discord: ["#5865F2", "#3F4BD1"], telegram: ["#2AABEE", "#1E8BC3"], threads: ["#101010", "#404040"],
    tumblr: ["#36465D", "#243142"], medium: ["#121212", "#3D3D3D"], vimeo: ["#1AB7EA", "#138FB8"],
    steam: ["#1B2838", "#2A475E"], mastodon: ["#6364FF", "#563ACC"], bluesky: ["#0085FF", "#0060D0"],
    quora: ["#B92B27", "#8F1F1C"], google: ["#4285F4", "#34A853"], hackernews: ["#FF6600", "#E05A00"],
    dev: ["#0A0A0A", "#3D3D3D"], keybase: ["#FF6F21", "#33A0FF"], wikidata: ["#990000", "#339966"],
    orcid: ["#A6CE39", "#7FA12A"], gitlab: ["#FC6D26", "#E24329"], stackoverflow: ["#F48024", "#BCBBBB"],
    wordpress: ["#21759B", "#135A7A"], gravatar: ["#1E8CBE", "#0F6A94"], snapchat: ["#FFFC00", "#F5D800"],
    patreon: ["#FF424D", "#D9333D"], behance: ["#1769FF", "#0050D8"], dribbble: ["#EA4C89", "#C32361"],
  };
  const BRAND_ALIASES = { twitter: "x", "hacker news": "hackernews", ycombinator: "hackernews", "dev.to": "dev",
    bsky: "bluesky", youtu: "youtube", "stack overflow": "stackoverflow", "news.ycombinator.com": "hackernews" };
  function brandKey(platform, url) {
    const known = (k) => BRAND_COLORS[k] ? k : BRAND_COLORS[BRAND_ALIASES[k]] ? BRAND_ALIASES[k] : "";
    const p = String(platform || "").toLowerCase().trim();
    const byName = known(p) || known(p.split(/[\s·(]/)[0]);
    if (byName) return byName;
    const href = safeUrl(url);
    if (!href) return "";
    const host = new URL(href).hostname.replace(/^www\./, "");
    return known(host) || known(host.split(".").slice(-2, -1)[0] || "");
  }
  const luminance = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.2126 * (n >> 16 & 255) + 0.7152 * (n >> 8 & 255) + 0.0722 * (n & 255)) / 255; };
  function brandStyle(key) {
    const c = BRAND_COLORS[key];
    if (!c) return "";
    const average = c.reduce((sum, hex) => sum + luminance(hex), 0) / c.length;
    // Near-black brands (X, GitHub, Threads) would vanish in dark mode, so
    // their accent follows the text colour, as in the app.
    const accent = luminance(c[0]) < 0.2 ? "var(--text)" : c[0];
    return ` style="--brand-grad:linear-gradient(90deg,${c.join(",")});--brand-accent:${accent};--brand-on:${average > 0.6 ? "#111214" : "#fff"}"`;
  }
  const pill = (text, tone = "") => text ? `<span class="ds-pill${tone ? ` is-${tone}` : ""}">${esc(text)}</span>` : "";
  function brandCard({ platform, url, subtitle = "", status = "Found", quote = "", pills = [], extra = "", action = "" }) {
    const href = safeUrl(url), key = brandKey(platform, href);
    const host = href ? new URL(href).hostname.replace(/^www\./, "") : "";
    const shortUrl = href ? href.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : "";
    const name = platform || host || "Public source";
    const face = host
      ? `<img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&amp;sz=64" alt="${esc(name)} logo" width="32" height="32" loading="lazy" referrerpolicy="no-referrer">`
      : `<span aria-hidden="true">${esc(name.slice(0, 1).toUpperCase())}</span>`;
    const text = String(quote || "").trim();
    return `<article class="ds-evidence ds-brand-card"${brandStyle(key)}><div class="ds-brand-band" aria-hidden="true"></div>` +
      `<div class="ds-brand-head"><span class="ds-brand-avatar">${face}</span><div class="ds-brand-meta"><div class="ds-brand-title"><h3>${esc(name)}</h3>${pill(status, "ok")}</div>` +
      `${subtitle ? `<p class="ds-brand-sub">${esc(subtitle)}</p>` : ""}${shortUrl ? `<p class="ds-brand-url">${esc(shortUrl)}</p>` : ""}</div></div>` +
      `${text ? `<blockquote class="ds-brand-quote">“${esc(text.length > 400 ? text.slice(0, 400) + "…" : text)}”</blockquote>` : ""}` +
      `${pills.filter(Boolean).length ? `<div class="ds-pills">${pills.join("")}</div>` : ""}${extra}` +
      `${href ? `<a class="ds-brand-open" href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow">${esc(action || `Open on ${name}`)} <span aria-hidden="true">↗</span></a>` : ""}</article>`;
  }
  // "What we found": one tile per public account, so the next step is a click.
  function foundTiles(rows) {
    const seen = new Set(), tiles = [];
    for (const row of rows) {
      const href = safeUrl(row.url), key = (row.platform || "").toLowerCase();
      if (!href || seen.has(key)) continue;
      seen.add(key);
      const host = new URL(href).hostname.replace(/^www\./, "");
      tiles.push(`<a class="ds-found-tile" href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow"${brandStyle(brandKey(row.platform, href))}><img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&amp;sz=64" alt="" width="28" height="28" loading="lazy" referrerpolicy="no-referrer"><span><strong>${esc(row.platform || host)}</strong><small>${esc(row.label || host)}</small></span><b>Open →</b></a>`);
      if (tiles.length === 6) break;
    }
    return tiles.length ? `<section class="ds-found"><h2 class="ds-found-title">What we found</h2><div class="ds-found-grid">${tiles.join("")}</div></section>` : "";
  }
  function googlePhotoUrl(url) {
    const href = safeUrl(url);
    if (!href) return "";
    const u = new URL(href);
    return u.protocol === "https:" && !u.port && /^lh[3-6]\.googleusercontent\.com$/.test(u.hostname) ? href : "";
  }
  function photoMonth(value) {
    const m = /^(\d{4})-(\d{2})$/.exec(value || "");
    if (!m) return "";
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, 1));
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en", { month: "short", year: "numeric", timeZone: "UTC" });
  }
  function googlePhotos(profile) {
    const coverage = profile.photo_coverage;
    if (!coverage && !Array.isArray(profile.photos)) return "";
    const photos = (Array.isArray(profile.photos) ? profile.photos : []).filter((photo) => googlePhotoUrl(photo.image_url));
    const reported = count(coverage?.total_reported ?? profile.stats?.Photos);
    const label = photos.length
      ? `Preview: ${photos.length}${reported !== null ? ` of ${reported}` : ""} public photos`
      : "Public photos";
    const items = photos.map((photo) => {
      const month = photoMonth(photo.date);
      return `<li class="ds-google-photo"><a href="${esc(googlePhotoUrl(photo.image_url))}" target="_blank" rel="noopener noreferrer nofollow"><img src="${esc(googlePhotoUrl(photo.image_url))}" alt="${esc(`Photo shared at ${photo.name || "a place"}`)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="400" height="300"></a><div>${googleLink(photo.maps_url, photo.name || "Photographed place")}${photo.address ? `<p class="hint">${esc(photo.address)}</p>` : ""}${month ? `<p class="hint">${esc(month)}</p>` : ""}</div></li>`;
    }).join("");
    const reason = coverage?.reason || "Google returns a short photo preview with the profile, not the full set.";
    const sourceUrl = photos[0]?.source_url || (profile.fields?.ID ? `https://www.google.com/maps/contrib/${profile.fields.ID}/photos` : "");
    return `<section class="ds-google-photos-block"><h4>${esc(label)}</h4><p class="hint">${esc(reason)}</p>${items ? `<ul class="ds-google-photos">${items}</ul>` : `<p class="hint">No public photo records were returned. This does not establish that the contributor has never shared a photo.</p>`}${sourceUrl ? `<p>${googleLink(sourceUrl, "View all public photos on Google Maps")}</p>` : ""}</section>`;
  }
  function reviewRow(review) {
    const rating = typeof review.rating === "number" && Number.isFinite(review.rating) && review.rating >= 1 && review.rating <= 5 ? review.rating : null;
    const date = [...new Set([review.date_label, review.date].filter(Boolean))].join(" · ");
    return `<li class="ds-google-review"><h4>${googleLink(review.maps_url, review.name || "Reviewed place")}</h4>${review.address ? `<p class="hint">${esc(review.address)}</p>` : ""}<div class="ds-links">${rating !== null ? `<span class="ds-google-rating" aria-label="${rating} out of 5 stars">★ ${rating} / 5</span>` : ""}${date ? `<span class="hint">${esc(date)}</span>` : ""}</div>${review.text ? `<p class="ds-google-text">${esc(review.text)}</p>` : `<p class="hint">Rating only; no review text returned.</p>`}${review.owner_reply ? `<div class="ds-google-reply"><strong>Reply from the owner</strong>${review.owner_reply_date ? `<span class="hint"> · ${esc(review.owner_reply_date)}</span>` : ""}<p class="ds-google-text">${esc(review.owner_reply)}</p></div>` : ""}<p>${googleLink(review.source_url, "View public source")}</p></li>`;
  }
  // The Google Maps contributor card, built like the app's (2026-12-10): one
  // clear action. Google stopped letting other sites load a contributor's
  // review list (Dec 2026), so the button opens their reviews on Google Maps.
  function googleCard(profile, preview = false) {
    const id = String(profile.fields?.ID || profile.review_coverage?.contributor_id || "");
    const reviewsUrl = googleHref(/^\d{15,25}$/.test(id) ? `https://www.google.com/maps/contrib/${id}/reviews` : profile.url);
    const avatar = googlePhotoUrl(profile.avatar_url);
    const reviews = Array.isArray(profile.reviews) ? profile.reviews : [];
    const reported = count(profile.stats?.Reviews ?? profile.review_coverage?.total_reported);
    const total = reported || reviews.length;
    const name = profile.display_name || "Google profile";
    const face = avatar
      ? `<img src="${esc(avatar)}" alt="" width="58" height="58" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
      : `<span class="ds-google-g" aria-hidden="true">G</span>`;
    const pills = [pill("Account found", "ok"), total ? pill(`${total} review${total === 1 ? "" : "s"}`, "blue") : "", preview ? pill("Free preview") : ""].join("");
    const list = reviews.length ? `<ul class="ds-google-reviews">${reviews.slice(0, 2).map(reviewRow).join("")}</ul>` +
      (reviews.length > 2 ? `<details class="ds-connection-details"><summary>Show ${reviews.length - 2} more reviews</summary><ul class="ds-google-reviews">${reviews.slice(2).map(reviewRow).join("")}</ul></details>` : "") : "";
    const photos = (Array.isArray(profile.photos) ? profile.photos : []).some((photo) => googlePhotoUrl(photo?.image_url)) ? googlePhotos(profile) : "";
    const stats = Object.entries(profile.stats || {}).filter(([, value]) => count(value) !== null).map(([key, value]) => `<span class="ds-chip">${esc(key)}: ${value}</span>`).join(" ");
    const coverage = profile.review_coverage || {};
    const how = [
      id ? `<p class="hint">Google ID: <span class="mono">${esc(id)}</span></p>` : "",
      `<p class="hint">${esc(profile.evidence || "Returned by the exact-email Google lookup. Review the original source before linking identities.")}</p>`,
      stats ? `<div class="ds-links">${stats}</div>` : "",
      !reviews.length ? `<p class="hint">Google no longer lets other sites load a contributor's review list, so the reviews open on Google Maps.${coverage.reason ? ` ${esc(coverage.reason)}` : ""}</p>` : "",
      `<p class="hint">Source: ${esc(profile.review_source || coverage.source || profile.source || "Google public contributions")}</p>`,
    ].join("");
    return `<article class="ds-evidence ds-google-card"><div class="ds-google-band" aria-hidden="true"></div>` +
      `<div class="ds-brand-head"><span class="ds-google-avatar">${face}</span><div class="ds-brand-meta"><h3>${esc(name)}</h3><p class="ds-brand-sub">Google Maps contributor</p><div class="ds-pills">${pills}</div></div></div>` +
      (window.MyReconMatchChoices?.controls(profile.url) || "") + list + photos +
      (reviewsUrl ? `<a class="ds-google-open" href="${esc(reviewsUrl)}" target="_blank" rel="noopener noreferrer nofollow">See their reviews on Google Maps <span aria-hidden="true">↗</span></a>` : "") +
      `<details class="ds-connection-details ds-how"><summary>How we found this</summary>${how}</details></article>`;
  }
  function googleProfiles(data, live) {
    const lookup = data.google_public_profiles || {};
    const profiles = Array.isArray(lookup.profiles) ? lookup.profiles : [];
    const sources = Array.isArray(lookup.sources) ? lookup.sources : [];
    const status = lookup.status || (live ? "pending" : "unavailable"), [label, message] = googleState(status);
    const checks = sources.length ? `<div class="ds-source-checks">${sources.map((source) => {
      const [sourceLabel, sourceMessage] = googleSourceState(source.status, source.name);
      return `<div><span>${esc(source.name || source.provider || "Google source")}</span><span class="ds-chip">${esc(sourceLabel)}</span></div><p class="hint">${esc(sourceMessage)}</p>`;
    }).join("")}</div>` : "";
    if (profiles.length) return block("Google Maps reviews", "The public Google Maps profile behind this exact email.",
      profiles.map((profile) => googleCard(profile)).join("") + (checks ? `<details class="ds-connection-details"><summary>Source status</summary>${checks}</details>` : ""));
    return block("Google Maps reviews", "Exact-email public Google research. Only public contributor data returned by the source is shown.", `<p class="ds-google-status" role="status"><span class="ds-chip">${esc(label)}</span> ${esc(message)}</p>${checks}`);
  }
  function render(data, live = false) {
    if (isLocked(data)) { saveGuestReport(data, live); renderLocked(data, live); return; }
    renderedReport = data; renderedLive = live;
    const activity = data.activity || [], accounts = data.accounts || [], people = data.people || [], sections = (data.sections || []).map(s => ({ ...s, hits: (s.hits || []).filter(h => safeUrl(h.url)) }));
    const pages = sections.reduce((n, s) => n + (s.hits || []).length, 0);
    const emailMode = data.mode === "email";
    const google = data.google_public_profiles || {}, googleRows = Array.isArray(google.profiles) ? google.profiles : [];
    const reviewCount = googleRows.reduce((n, profile) => n + (Array.isArray(profile.reviews) ? profile.reviews.length : 0), 0);
    const photoCount = googleRows.reduce((n, profile) => n + (Array.isArray(profile.photos) ? profile.photos.filter((photo) => googlePhotoUrl(photo?.image_url)).length : 0), 0);
    const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
    const reportedReviews = googleRows.reduce((n, profile) => n + (count(profile.stats?.Reviews ?? profile.review_coverage?.total_reported) || 0), 0);
    const summary = emailMode ? [plural(googleRows.length, "Google profile"), Math.max(reviewCount, reportedReviews) ? plural(Math.max(reviewCount, reportedReviews), "review") : "", photoCount ? plural(photoCount, "photo") : ""].filter(Boolean).join(" · ") + ` found${live ? " so far" : ""}` : `${plural(activity.length, "public account")} · ${plural(accounts.length + people.length, "name candidate")} · ${plural(pages, "indexed page")}`;
    const out = [`<div class="ds-summary"><div><span class="ds-chip">${emailMode ? "Email" : data.mode === "name" ? "Name" : "Handle"} search${live ? " · live" : ""}</span><h2>${esc(data.subject)}</h2>${data.context ? `<p>Context: ${esc(data.context)}</p>` : ""}</div><p>${esc(summary)}</p></div>`];
    if (!emailMode && activity.length) out.push(foundTiles(activity.map((a) => ({ platform: a.platform, url: a.url, label: a.handle ? `@${a.handle}` : a.display_name }))));
    if (emailMode || data.google_public_profiles) out.push(googleProfiles(data, live));
    if (people.length) out.push(block("Public figure records", "Wikidata candidates. Check each record's description before making a connection.", people.map((p) =>
      `<article class="ds-evidence"><h3>${link(p.url, p.name)}</h3>${window.MyReconMatchChoices?.controls(p.url) || ""}<p>${esc(p.description)}</p><div class="ds-links">${Object.entries(p.facts || {}).map(([k, v]) => `<span class="ds-chip">${esc(k)}: ${esc(v)}</span>`).join(" ")}</div><div class="ds-links">${(p.links || []).map((l) => link(l.url, l.label)).join(" ")}</div><p class="hint">${esc(p.source)} · candidate</p></article>`).join("")));
    if (accounts.length) out.push(block("Name matches", "Records carrying this name. A shared name does not confirm identity.", accounts.map((a) =>
      brandCard({ platform: a.platform, url: a.url, subtitle: a.handle || data.subject, status: "Candidate", quote: a.detail,
        pills: [pill(a.source)], extra: window.MyReconMatchChoices?.controls(a.url) || "" })).join("")));
    if (activity.length) out.push(block("Public accounts & recent activity", "Each account was returned by its platform. Accounts using the same handle may belong to different people.", activity.map((a) => {
      const posts = a.posts || [];
      const extra = (window.MyReconMatchChoices?.controls(a.url) || "") +
        (posts.length ? `<ul class="ds-posts">${posts.map((p) => `<li><p>${esc(p.text)}</p><span class="hint">${esc([p.context, p.date].filter(Boolean).join(" · "))}</span> ${link(p.url, "View source")}</li>`).join("")}</ul>` : "") +
        (a.activity_available === false ? `<p class="hint">The account responded, but its recent activity could not be checked.</p>` : !posts.length ? `<p class="hint">No recent public posts were returned by this source.</p>` : "") +
        `<p class="hint">Source: ${esc(a.source)}</p>`;
      return brandCard({ platform: a.platform, url: a.url, subtitle: [a.display_name, a.handle ? `@${a.handle}` : ""].filter(Boolean).join(" · "),
        quote: a.bio, extra, pills: [...Object.entries(a.stats || {}).filter(([, v]) => v != null).map(([k, v]) => pill(`${k}: ${v}`)), a.since ? pill(`Since ${a.since}`) : ""] });
    }).join("")));
    if (!emailMode) out.push(linkedProfiles(data, live));
    if (data.owner_links?.length) out.push(block("Links declared by account owners", "These links were published on the source profile. They are owner statements, not independently confirmed identities.", data.owner_links.map((l) =>
      `<article class="ds-evidence">${link(l.url, l.label)} ${Array.isArray(data.connections) ? "" : aliasButton(l.alias)}<p class="hint">Published on ${esc(l.declared_on)}</p></article>`).join("")));
    if (data.identity) out.push(block("Keybase published proofs", "Proofs reported by Keybase. MyRecon has not independently revalidated the signatures.", (data.identity.proofs || []).map((p) =>
      `<article class="ds-evidence">${link(p.url, p.platform + " · " + p.handle)}${!Array.isArray(data.connections) && p.is_alias && /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(p.handle) ? `<span class="ds-chip">Different handle</span><button class="btn btn-ghost btn-sm" type="button" data-ds-alias="${esc(p.handle)}">Search this handle</button>` : ""}</article>`).join("") || `<p class="hint">No public account proofs returned.</p>`));
    for (const section of sections) if (section.hits?.length) out.push(block(section.label, "Tap a result to open the original page. Previews come from search engines; a mention does not confirm ownership.", section.hits.map((h) => {
      const url = new URL(safeUrl(h.url)), host = url.hostname.replace(/^www\./, "");
      const brands = { "instagram.com": "Instagram", "reddit.com": "Reddit", "youtube.com": "YouTube", "facebook.com": "Facebook", "x.com": "X", "twitter.com": "X", "tiktok.com": "TikTok" };
      const domain = Object.keys(brands).find(d => host === d || host.endsWith("." + d));
      const platform = brands[domain] || host;
      const kind = h.profile ? "profile" : platform === "Instagram" && url.pathname.startsWith("/p/") ? "post" : platform === "Instagram" && url.pathname.startsWith("/reel/") ? "reel" : platform === "Reddit" && url.pathname.includes("/comments/") ? "discussion" : "page";
      return brandCard({ platform, url: h.url, subtitle: h.title || host, status: kind.charAt(0).toUpperCase() + kind.slice(1),
        quote: h.snippet || "Open the original page to read this result.", action: `Open ${platform} ${kind}`,
        pills: [pill("Search preview"), h.matches_context ? pill("Matches context", "ok") : ""], extra: window.MyReconMatchChoices?.controls(h.url) || "" });
    }).join("")));
    if (!live) {
      if (!emailMode && !activity.length && !accounts.length && !people.length && !pages && !data.connections?.length) out.push(`<div class="ds-panel"><p>No public results were returned. Review source availability or try again later; this does not prove that no account or record exists.</p></div>`);
      out.push(block("Sources & limits", "Unavailable sources could not be checked. An empty response is not a conclusion about a person.", `<div class="ds-source-checks">${(data.source_checks || []).map((s) => `<div><span>${esc(s.source)}</span><span class="ds-chip">${esc(emailMode ? googleSourceState(s.state, s.source)[0] : s.state === "unavailable" ? "Unavailable" : s.state === "not_found" ? "No account returned" : "Responded")}</span></div>`).join("")}</div><ul class="ds-notes">${(data.notes || []).map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`));

    }
    $("#dsOut").innerHTML = out.join("");
  }
  async function revealGuestReport(force = false) {
    const state = accountState(), token = guestReport?.guest_access?.report_token;
    if (!token || !hasAccess(state) || running || restoring) return;
    const attempt = `${state.user.uid}:${token}:${guestReport.guest_access.complete ? "complete" : "partial"}`;
    if (!force && restoreAttempt === attempt) return;
    restoreAttempt = attempt;
    const uid = state.user.uid, version = reportVersion;
    let errorMessage = "";
    const restoreController = new AbortController();
    const restoreTimer = setTimeout(() => restoreController.abort(), 20000);
    restoring = true;
    renderAccess(state);
    renderLocked(guestReport, guestLive);
    try {
      const headers = await A.authHeaders();
      if (accountState().user?.uid !== uid) return;
      const res = await fetch(CFG.apiBase + "/api/guest-reports/reveal", {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ report_token: token }), signal: restoreController.signal,
      });
      const report = await res.json().catch(() => ({}));
      if (version !== reportVersion || accountState().user?.uid !== uid) return;
      if (!res.ok || report.tool !== "deep_search" || !report.data) {
        if (report.account) renderAccess({ ...accountState(), account: report.account });
        throw new Error(res.status === 410
          ? "This retained investigation has expired or the server restarted. Investigate again to obtain fresh results."
          : report.error || "Could not open the retained investigation. Try again shortly.");
      }
      if (!hasAccess()) return;
      const failed = report.data.status === "error";
      const complete = !!report.complete && !failed && report.data.status !== "pending";
      lastReport = complete ? report.data : null;
      render({ ...report.data, partial: !!report.data.partial || !complete });
      $("#dsConsole").hidden = false;
      $("#dsConsole").className = complete ? "ds-console done" : "ds-console failed";
      $("#dsStatus").textContent = complete
        ? report.data.partial ? "Retained investigation opened with source limits. Review unavailable sources below." : "Retained investigation opened. The scan was not repeated."
        : failed ? "The retained investigation failed. Available partial findings are shown; the scan was not repeated."
          : "Retained partial results opened. This snapshot is incomplete; refresh retained results to check for updates.";
      if (failed) $("#dsOut").insertAdjacentHTML("afterbegin", `<div class="error-box" role="alert">${esc(report.data.error || "The investigation could not finish. Available partial findings are shown below.")}</div>`);
      $("#dsBar").style.width = complete ? "100%" : "0%";
      $("#dsCount").textContent = complete ? "100%" : "Partial";
      $("#dsExport").hidden = !complete;
      $("#dsExportCsv").hidden = !complete;
    } catch (err) {
      if (version === reportVersion && accountState().user?.uid === uid) {
        errorMessage = err.name === "AbortError" ? "Opening the retained investigation timed out. Try View findings again." : err.message || "Could not open the retained investigation.";
      }
    } finally {
      clearTimeout(restoreTimer);
      restoring = false;
      renderAccess(accountState());
      if (isLocked(renderedReport)) renderLocked(renderedReport, guestLive);
      if (errorMessage) {
        $("#dsAccessNote").textContent = errorMessage;
        $("#dsOut").insertAdjacentHTML("afterbegin", `<div class="error-box" role="alert">${esc(errorMessage)}</div>`);
      }
    }
  }
  function resetConsole() {
    reportVersion++;
    forgetGuestReport();
    $("#dsConsole").hidden = false;
    $("#dsConsole").className = "ds-console running";
    $("#dsBar").style.width = "0%";
    $("#dsStatus").textContent = "Starting Deep Search…";
    $("#dsCount").textContent = "";
    $("#dsOut").innerHTML = "";
    $("#dsOut").setAttribute?.("aria-busy", "true");
    $("#dsExport").hidden = true;
    $("#dsExportCsv").hidden = true;
    lastReport = null;
    renderedReport = null;
  }
  function handleEvent(ev) {
    if (ev.type === "progress") {
      const percent = Math.max(0, Math.min(100, Math.round(Number(ev.percent) || 0)));
      $("#dsBar").style.width = percent + "%";
      $("#dsCount").textContent = percent + "%";
      $("#dsStatus").textContent = ev.detail || ev.phase || "Checking sources…";
    } else if (ev.type === "partial") render(ev.data, true);
    else if (ev.type === "error") throw new Error(ev.error || "Deep Search failed.");
    else if (ev.type === "complete") {
      if (!ev.data || ev.data.status === "error") throw new Error(ev.data?.error || "Deep Search failed.");
      lastReport = isLocked(ev.data) ? null : ev.data;
      render(ev.data);
      $("#dsConsole").className = "ds-console done";
      $("#dsBar").style.width = "100%";
      $("#dsCount").textContent = "100%";
      const hasGuestFindings = ev.data.guest_access?.sections?.some((section) => (count(section.count) || 0) > 0);
      $("#dsStatus").textContent = isLocked(ev.data)
        ? !hasGuestFindings ? "Investigation finished without returned findings. Review source availability below; this does not establish absence."
          : ev.data.guest_access.preview ? "Investigation complete. One real finding is shown below; sign in with an eligible paid account to unlock any remaining findings."
            : "Investigation complete. Sign in with an eligible paid account to view the returned findings."
        : ev.data.mode === "email"
        ? `Google lookup finished: ${googleState(ev.data.google_public_profiles?.status || ev.data.status)[0].toLowerCase()}.`
        : ev.data.partial ? "Complete with source limits. Review unavailable sources below." : "Deep Search complete.";
      $("#dsExport").hidden = isLocked(ev.data) || !hasAccess();
      $("#dsExportCsv").hidden = $("#dsExport").hidden;
      return true;
    }
    return false;
  }
  async function run(requestBody = null) {
    if (running || restoring || (embedded && !embeddedActive)) return;
    await A?.ready;
    if (running || restoring || (embedded && !embeddedActive)) return;
    if (!renderAccess(accountState())) return;
    if (requestBody && !hasAccess()) return;
    const input = inputNode(), query = input.value.trim();
    if (!requestBody && !query) { input.focus(); return; }
    const previousReport = requestBody && !isLocked(lastReport) ? lastReport : null;
    running = true;
    stoppedByUser = false;
    linkedNotice = "";
    const uid = accountState().user?.uid || null;
    runNode().disabled = true;
    $("#dsStop").hidden = false;
    resetConsole();
    if (previousReport) {
      linkedNotice = "Checking this handle… Source evidence remains visible while the new check runs.";
      render(previousReport);
    }
    controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 100000);
    let reader, completed = false, deniedAccount = null, rateLimited = false;
    try {
      // Bind request authorization to the identity captured above. Signing in
      // during a guest run must never turn that run into a private stream.
      const authHeaders = uid && A ? await A.authHeaders() : {};
      if (uid && accountState().user?.uid !== uid) throw new Error("Your account changed. Run a new search with your current account.");
      window.MyReconAnalytics?.scanStart?.("deepsearch", null, !!uid);
      const res = await fetch(CFG.apiBase + "/api/investigate/stream", {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify(requestBody || { query }), signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const failure = await res.json().catch(() => ({}));
        deniedAccount = failure.account || null;
        rateLimited = res.status === 429;
        throw new Error(failure.error || `Deep Search failed (HTTP ${res.status}).`);
      }
      reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const line = (s) => {
        if (uid && accountState().user?.uid !== uid) throw new Error("Your account changed. Run a new search with your current account.");
        if (s.trim()) {
          const event = JSON.parse(s);
          const done = handleEvent(event);
          if (done && !completed) window.MyReconAnalytics?.scanComplete("deepsearch", null, !!event.data.partial);
          completed = done || completed;
        }
      };
      for (;;) {
        const { done, value } = await reader.read();
        // A guest may sign in while the redacted stream continues. Private streams
        // stop as soon as their authenticated account changes.
        if (uid && accountState().user?.uid !== uid) throw new Error("Your account changed. Run a new search with your current account.");
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const entry of lines) line(entry);
      }
      buffer += decoder.decode();
      line(buffer);
      if (!completed) throw new Error("The search ended before completion. Results shown so far may be incomplete.");
    } catch (err) {
      $("#dsConsole").className = "ds-console failed";
      if (!completed) window.MyOsintMeasure?.failed?.("deepsearch", err.name === "AbortError"
        ? (stoppedByUser ? "cancelled" : "timeout") : rateLimited ? "rate_limit" : "unavailable");
      const message = err.name === "AbortError"
        ? (stoppedByUser ? "Search cancelled. Results shown so far may be incomplete." : "Search timed out. Results shown so far may be incomplete.") : err.message;
      if (uid && accountState().user?.uid !== uid) return;
      if (previousReport) {
        lastReport = previousReport;
        linkedNotice = "Handle check did not complete. The source report is shown; you can retry the check.";
        render(previousReport);
        $("#dsExport").hidden = !hasAccess();
        $("#dsExportCsv").hidden = !hasAccess();
      } else if (!completed && renderedReport?.mode === "email" && !isLocked(renderedReport) && accountState().user?.uid === uid) {
        const status = err.name === "AbortError" ? (stoppedByUser ? "unknown" : "timeout") : "unavailable";
        render({ ...renderedReport, status, partial: true,
          google_public_profiles: { ...renderedReport.google_public_profiles, status } });
      }
      if (!previousReport && !completed && renderedReport && (isLocked(renderedReport) || renderedReport.mode !== "email")) render({ ...renderedReport, partial: true });
      $("#dsStatus").textContent = message || "Deep Search failed.";
      $("#dsOut").insertAdjacentHTML("afterbegin", `<div class="error-box" role="alert">${esc(message)}</div>`);
    } finally {
      clearTimeout(timer);
      if (reader) await reader.cancel().catch(() => {});
      running = false;
      $("#dsOut").setAttribute?.("aria-busy", "false");
      controller = null;
      $("#dsStop").hidden = true;
      if (A) await A.refreshAccount().catch(() => {});
      renderAccess(deniedAccount ? { ...accountState(), account: deniedAccount } : accountState());
      if (guestReport && hasAccess()) await revealGuestReport();
    }
  }
  function initEmbedded() {
    const section = $("#ds[data-embedded]");
    if (!section) return false;
    window.MyReconDeepSearch = {
      run,
      select(active) {
        const wasActive = embeddedActive;
        embeddedActive = active;
        section.hidden = !active;
        const lookupResults = $("#results")?.closest("section");
        if (lookupResults) lookupResults.hidden = active;
        if (active) {
          if (!inputNode().value && typeof renderedReport?.subject === "string") {
            inputNode().value = renderedReport.subject + (renderedReport.context ? ", " + renderedReport.context : "");
          }
          modeHint(); renderAccess(accountState());
        }
        else {
          $("#dsStop").hidden = true;
          if (running) { stoppedByUser = true; controller?.abort(); }
          if (wasActive) runNode().disabled = false;
        }
      },
    };
    return true;
  }
  document.addEventListener("DOMContentLoaded", async () => {
    if (!inputNode()) return;
    if (!initEmbedded()) initChrome();
    modeHint();
    try {
      sessionStorage.removeItem("myrecon.deep-search.launch");
      sessionStorage.removeItem(GUEST_STORAGE);
    } catch {}
    inputNode()?.addEventListener("input", modeHint);
    if (!embedded) {
      inputNode()?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); run(); } });
      runNode()?.addEventListener("click", () => run());
    }
    $("#dsStop")?.addEventListener("click", () => { stoppedByUser = true; controller?.abort(); });
    const signIn = async () => {
      if (!A?.enabled) { $("#dsAccessNote").textContent = "Sign-in is temporarily unavailable. Try again shortly."; return; }
      try { await A.signIn("deepsearch"); }
      catch (e) {
        const message = A.friendly(e);
        if (message) $("#dsAccessNote").textContent = message;
        return;
      }
      await refreshAccess();
    };
    const refreshAccess = async () => {
      try { await A?.refreshAccount(); onState(accountState()); await revealGuestReport(true); }
      catch { $("#dsAccessNote").textContent = "Could not check your plan. Try again shortly."; }
    };
    $("#dsSignIn")?.addEventListener("click", signIn);
    $("#dsRetryAccess")?.addEventListener("click", refreshAccess);
    $("#dsOut")?.addEventListener("click", (e) => {
      if (e.target.closest("[data-ds-unlock]")) { signIn(); return; }
      if (e.target.closest("[data-ds-refresh]")) { refreshAccess(); return; }
      if (e.target.closest("[data-ds-reveal]")) { revealGuestReport(true); return; }
      if (isLocked(renderedReport) || !hasAccess()) return;
      const follow = e.target.closest("[data-ds-follow]");
      if (follow) {
        if (follow.disabled || running || restoring || renderedLive) return;
        const row = renderedReport?.connections?.[Number(follow.dataset.dsFollow)], body = followBody(row);
        if (!body) return;
        inputNode().value = "@" + row.destination.handle;
        modeHint(); run(body);
        $("#dsConsole").scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      const b = e.target.closest("[data-ds-alias]");
      if (b && /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(b.dataset.dsAlias)) {
        inputNode().value = "@" + b.dataset.dsAlias;
        modeHint(); run();
        inputNode().scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
    $("#dsExport")?.addEventListener("click", () => {
      if (!lastReport || isLocked(lastReport) || !hasAccess() || running || restoring) return;
      download(JSON.stringify(exportReport(lastReport), null, 2), "application/json", "json");
    });
    $("#dsExportCsv")?.addEventListener("click", () => {
      if (!lastReport || isLocked(lastReport) || !hasAccess() || running || restoring) return;
      download(reportCsv(exportReport(lastReport)), "text/csv;charset=utf-8", "csv");
    });
    const onState = (state) => {
      const uid = state?.user?.uid || null;
      if (activeUid && activeUid !== uid) {
        reportVersion++;
        controller?.abort(); lastReport = null; renderedReport = null; linkedNotice = "";
        forgetGuestReport();
        $("#dsOut").innerHTML = ""; $("#dsExport").hidden = true; $("#dsExportCsv").hidden = true;
      } else if (!hasAccess(state) && renderedReport && !isLocked(renderedReport)) {
        lastReport = null;
        if (guestReport) { renderedReport = guestReport; renderLocked(guestReport, guestLive); }
        else { renderedReport = null; $("#dsOut").innerHTML = ""; }
      }
      activeUid = uid; renderAccess(state);
      if (isLocked(renderedReport)) renderLocked(renderedReport, guestLive);
      if (hasAccess(state)) revealGuestReport();
    };
    if (A) { A.onChange(onState); await A.ready; }
    onState(accountState());
  });
})();
