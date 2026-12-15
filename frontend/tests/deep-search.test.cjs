const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function load(state = {}) {
  const elements = {};
  for (const id of ["dsAccess", "dsAccessTitle", "dsAccessNote", "dsSignIn", "dsUpgrade", "dsRetryAccess", "dsRun", "dsInvestigate", "dsInput", "dsMode", "dsOut", "dsConsole", "dsBar", "dsCount", "dsStatus", "dsExport", "dsExportCsv", "dsStop"]) {
    elements["#" + id] = { textContent: "", innerHTML: "", style: {}, value: "", focus() {},
      insertAdjacentHTML(position, html) { this.innerHTML = html + this.innerHTML; } };
  }
  const context = { URL, TextDecoder, AbortController, setTimeout, clearTimeout,
    document: { querySelector: (s) => elements[s], querySelectorAll: () => [], addEventListener() {} },
    window: { MYRECON: {}, MyReconAccount: { enabled: true, ready: Promise.resolve(), state: () => state,
      authHeaders: async () => ({ Authorization: "Bearer signed-token" }), refreshAccount: async () => {} } } };
  const script = fs.readFileSync(path.join(__dirname, "../assets/js/deep-search.js"), "utf8");
  vm.runInNewContext(script.replace(/\}\)\(\);\s*$/, "globalThis.adapter = { renderAccess, render, modeHint, handleEvent, run };})();"), context);
  return { elements, api: context.adapter, context };
}

test("guest reports show the real preview and lock additional findings without false zero counts", () => {
  const { api, elements } = load();
  api.handleEvent({ type: "complete", data: { status: "ok", mode: "handle", subject: "example",
    guest_access: { locked: true, complete: true, sections: [
      { label: "Public accounts & recent activity", count: 3, status: "found" }],
      preview: { section: "Public accounts & recent activity", kind: "public_result", data: {
        platform: "GitHub", handle: "example", url: "https://github.com/example", bio: "A returned profile bio" } } } } });
  const html = elements["#dsOut"].innerHTML;
  assert.match(html, /A returned profile bio/);
  assert.match(html, /https:\/\/github.com\/example/);
  assert.match(html, /3 findings returned/);
  assert.match(html, /2 more locked/);
  assert.match(html, /ds-unlock-overlay/);
  assert.doesNotMatch(html, /0 public accounts|No public results were returned/);
  assert.match(elements["#dsStatus"].textContent, /One real finding is shown/);
  assert.equal(elements["#dsExport"].hidden, true);
});

test("guest Google review preview escapes source text and rejects unsafe links", () => {
  const { api, elements } = load();
  api.render({ mode: "email", subject: "owner@example.com", guest_access: { locked: true,
    sections: [{ label: "Google Reviews", count: 2, status: "found" }], preview: {
      section: "Google Reviews", kind: "email_review", data: { name: "Real place", rating: 4,
        text: '<script>alert("unsafe")</script>', maps_url: 'javascript:alert(1)' } } } });
  const html = elements["#dsOut"].innerHTML;
  assert.match(html, /Real place/);
  assert.match(html, /4 \/ 5/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>|href="javascript:/);
});

test("guest, free and pending accounts cannot run Deep Search", async () => {
  for (const state of [{ user: { uid: "u" }, account: { deep_search_enabled: false } }, { user: { uid: "u" } }]) {
    const { api, elements, context } = load(state);
    assert.equal(api.renderAccess(state), false);
    assert.equal(elements["#dsRun"].disabled, true);
    context.fetch = () => { throw new Error("unpaid request must not run"); };
    await api.run();
  }
});

test("spent pack retains paid access and name mode ignores context whitespace", () => {
  const state = { user: { uid: "u" }, account: { deep_search_enabled: true, extended_scans_left: 0 } };
  const { api, elements } = load(state);
  assert.equal(api.renderAccess(state), true);
  assert.equal(elements["#dsRun"].disabled, false);
  assert.equal(elements["#dsUpgrade"].hidden, true);
  assert.match(elements["#dsAccessNote"].textContent, /does not spend Extended/);
  elements["#dsInput"].value = "@torvalds, Linux kernel";
  api.modeHint();
  assert.match(elements["#dsMode"].textContent, /Handle search/);
  elements["#dsInput"].value = "Satya Nadella, Microsoft";
  api.modeHint();
  assert.match(elements["#dsMode"].textContent, /Name search/);
});

test("split NDJSON sends auth and displays partial source evidence", async () => {
  const state = { user: { uid: "u" }, account: { deep_search_enabled: true } };
  const { api, elements, context } = load(state);
  elements["#dsInput"].value = "octocat";
  const data = { status: "ok", mode: "handle", subject: "octocat", activity: [], source_checks: [{ source: "Reddit", state: "unavailable" }], notes: ["A source could not be checked."], partial: true };
  const text = JSON.stringify({ type: "partial", data }) + "\n" + JSON.stringify({ type: "complete", data });
  const bytes = new TextEncoder().encode(text);
  const chunks = [bytes.slice(0, 13), bytes.slice(13, 61), bytes.slice(61)];
  let called = false;
  context.fetch = async (url, options) => {
    called = true;
    assert.equal(options.headers.Authorization, "Bearer signed-token");
    assert.equal(url, "/api/investigate/stream");
    return { ok: true, body: { getReader: () => ({ read: async () => chunks.length ? { value: chunks.shift(), done: false } : { done: true }, cancel: async () => {} }) } };
  };
  await api.run();
  assert.equal(called, true);
  assert.match(elements["#dsOut"].innerHTML, /Unavailable/);
  assert.match(elements["#dsStatus"].textContent, /source limits/);
  assert.equal(elements["#dsExport"].hidden, false);
  assert.equal(elements["#dsRun"].disabled, false);
});

test("server rejection removes paid access and incomplete streams stay incomplete", async () => {
  const state = { user: { uid: "u" }, account: { deep_search_enabled: true } };
  const rejected = load(state);
  rejected.elements["#dsInput"].value = "octocat";
  rejected.context.fetch = async () => ({ ok: false, json: async () => ({ error: "Paid plan required", account: { deep_search_enabled: false } }) });
  await rejected.api.run();
  assert.equal(rejected.elements["#dsRun"].disabled, true);
  assert.equal(rejected.elements["#dsUpgrade"].hidden, false);
  const interrupted = load(state);
  interrupted.elements["#dsInput"].value = "octocat";
  interrupted.context.fetch = async () => ({ ok: true, body: { getReader: () => ({ read: async () => ({ done: true }), cancel: async () => {} }) } });
  await interrupted.api.run();
  assert.match(interrupted.elements["#dsStatus"].textContent, /ended before completion/);
  assert.equal(interrupted.elements["#dsExport"].hidden, true);
});

test("result groups preserve provenance, candidate status and safe links", () => {
  const { api, elements } = load();
  api.render({ subject: "<script>", mode: "name", people: [{ name: "<img>", description: "Candidate", url: "javascript:evil", links: [] }],
    accounts: [{ platform: "GitHub", handle: "candidate", detail: "Same name", source: "Registry", url: "https://github.com/candidate" }],
    owner_links: [{ label: "Owner link", url: "https://example.com", declared_on: "GitHub · candidate" }], sections: [] });
  const html = elements["#dsOut"].innerHTML;
  assert.match(html, /candidate/);
  assert.match(html, /Published on GitHub/);
  assert.doesNotMatch(html, /<script>|<img>|href="javascript:/);
});

test("connections render separate evidence, original sources and explicit actions", () => {
  const { api, elements } = load({ user: { uid: "u" }, account: { deep_search_enabled: true } });
  const edge = {
    source: { platform: "GitHub", handle: "first", url: "https://github.com/first", source: "GitHub public API" },
    destination: { platform: "X", handle: "second", url: "https://x.com/second" },
    explanation: "Published link",
    can_follow: true,
    action: { method: "POST", endpoint: "/api/investigate/stream", body: { follow_token: "signed" }, requires_user_action: true },
  };
  api.render({ subject: "second", connections: [
    { ...edge, evidence_type: "same_username", can_follow: false },
    { ...edge, evidence_type: "profile_link" },
    { ...edge, evidence_type: "platform_verified", verification: { provider: "Mastodon", verified_at: "2026-10-05", proof_url: "javascript:evil" } },
  ], connection_trail: [{ ...edge, evidence_type: "profile_link" }] });
  const html = elements["#dsOut"].innerHTML;
  for (const text of ["Explore linked profiles", "Same username", "Linked from this profile", "Platform-verified connection", "Profiles followed in this search", "GitHub · first", "2026-10-05"]) {
    assert.ok(html.includes(text));
  }
  assert.equal((html.match(/data-ds-follow=/g) || []).length, 3);
  assert.doesNotMatch(html, /href="javascript:/);
  api.render({ subject: "second", connections: [{ ...edge, evidence_type: "profile_link" }] }, true);
  assert.match(elements["#dsOut"].innerHTML, /data-ds-follow="0" disabled/);
});

test("explicit follow sends only the signed backend action", async () => {
  const state = { user: { uid: "u" }, account: { deep_search_enabled: true } };
  const { api, elements, context } = load(state);
  elements["#dsInput"].value = "@second";
  context.fetch = async (url, options) => {
    assert.deepEqual(JSON.parse(options.body), { follow_token: "signed-token" });
    const bytes = new TextEncoder().encode(JSON.stringify({ type: "complete", data: { status: "ok", subject: "second", connections: [] } }));
    let sent = false;
    return { ok: true, body: { getReader: () => ({ read: async () => sent ? { done: true } : (sent = true, { value: bytes, done: false }), cancel: async () => {} }) } };
  };
  await api.run({ follow_token: "signed-token" });
  assert.equal(elements["#dsExport"].hidden, false);
});


test("empty search queries are not findings and source cards explain their destination", () => {
  const { api, elements } = load();
  api.render({ mode: "handle", subject: "example", plan: [
    { executed: true, label: "Empty query", text: "site:instagram.com example", google: "https://www.google.com/search?q=example" }
  ], sections: [{ label: "Instagram", hits: [
    { url: "https://www.instagram.com/p/abc/", title: "A public post", snippet: "Preview text", query: "raw query" },
    { url: "javascript:alert(1)", title: "Unsafe result" }
  ] }] });
  const html = elements["#dsOut"].innerHTML;
  assert.match(html, /Open Instagram post/);
  assert.match(html, /<h3>Instagram<\/h3>/);
  assert.match(html, /Preview text/);
  assert.doesNotMatch(html, /Empty query|google.com\/search|raw query|Unsafe result/);
  api.render({ mode: "handle", subject: "example", sections: [], plan: [{ text: "empty", google: "https://www.google.com/search?q=empty" }] });
  assert.match(elements["#dsOut"].innerHTML, /No public results were returned/);
  assert.doesNotMatch(elements["#dsOut"].innerHTML, /google.com\/search/);
});
