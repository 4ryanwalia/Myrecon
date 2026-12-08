const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const script = (file) => fs.readFileSync(path.join(__dirname, "../assets/js", file), "utf8");

function partial() {
  const context = { window: {} };
  vm.runInNewContext(script("partial-results.js"), context);
  return context.window.MyReconPartial;
}

test("source failure notices stay specific, deduplicate errors and escape provider text", () => {
  const html = partial().notice({ partial: true, errors: [
    { source: "LeakCheck", code: "unavailable" },
    { source: "google_dork", message: "<script>unsafe</script>" },
    { source: "google_dork", message: "<script>unsafe</script>" },
  ] });
  assert.match(html, /LeakCheck API currently unreachable, displaying other results/);
  assert.match(html, /Unavailable checks do not mean no match/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.equal(html.split("unsafe").length - 1, 1);
  assert.equal(partial().notice({ partial: false, errors: [] }), "");
});

function appRenderer() {
  const results = { innerHTML: "", querySelectorAll: () => [] };
  const context = { window: { MYRECON: { endpoints: {} }, MyReconPartial: partial(), matchMedia: () => ({ matches: true }) }, URL,
    location: { href: "https://myrecon.xyz/" },
    document: { addEventListener() {}, querySelector: (s) => s === "#results" ? results : null, querySelectorAll: () => [] } };
  vm.runInNewContext(script("app.js").replace(/\}\)\(\);\s*$/,
    "globalThis.adapter = { renderUsername, renderSafely, buildTextSummary, profileCard };})();"), context);
  return { results, api: context.adapter, window: context.window };
}

test("username results keep completed profiles beside an outage warning and in copied reports", () => {
  const { api, results } = appRenderer();
  const data = { query: { username: "fixture" }, summary: { total: 1, profiles: 1 },
    results: { profiles: [{ platform: "Fixture", url: "https://example.com/fixture", confidence: "high" }] },
    partial: true, errors: [{ source: "google_dork", message: "Google web search unavailable" }] };
  api.renderUsername(data);
  assert.match(results.innerHTML, /Search partially completed/);
  assert.match(results.innerHTML, /https:\/\/example.com\/fixture/);
  assert.match(api.buildTextSummary({ tool: "username", query: "fixture", data }), /Google web search unavailable/);
});

test("a malformed result view offers recovery and JSON download", () => {
  const { api, results } = appRenderer();
  api.renderSafely(() => { throw new Error("render failure"); }, {});
  assert.match(results.innerHTML, /could not be displayed/);
  assert.match(results.innerHTML, /data-export="json"/);
});

test("guest report keeps two card details, locked placeholders and an honest copied preview", () => {
  const { api, results } = appRenderer();
  const data = { query: { username: "guest-fixture", scope: "standard", deep: true },
    summary: { total: 5, profiles: 5, checked: 100 },
    results: { profiles: [
      { platform: "First", url: "https://first.example/fixture", confidence: "high" },
      { platform: "Second", url: "https://second.example/fixture", confidence: "high" },
    ] }, guest_preview: { visible_cards: 2, hidden_cards: 3, requires_sign_in: true } };
  api.renderUsername(data);
  assert.equal((results.innerHTML.match(/>Open profile /g) || []).length, 2);
  assert.equal((results.innerHTML.match(/class="card card-locked"/g) || []).length, 3);
  assert.match(results.innerHTML, /Guest preview:<\/strong> you can see up to 2 result cards. 3 more results are locked./);
  // The guest note and the confirm-your-accounts note sit below the cards.
  const grid = results.innerHTML.indexOf('class="card-grid"');
  assert.ok(grid >= 0 && grid < results.innerHTML.indexOf("guest-preview-panel"));
  assert.ok(grid < results.innerHTML.indexOf("data-confirmed-count"));
  assert.doesNotMatch(results.innerHTML, />Documents</);
  assert.doesNotMatch(results.innerHTML, />Mentions</);
  assert.match(results.innerHTML, /https:\/\/first.example/);
  assert.match(results.innerHTML, /https:\/\/second.example/);
  const copied = api.buildTextSummary({ tool: "username", query: "guest-fixture", data });
  assert.match(copied, /2 card details visible; 3 cards locked/);
  assert.doesNotMatch(copied, /Digital exposure score/);
});

test("guest sees two cards, then Instagram; extra visible cards stay locked", () => {
  const { api, results } = appRenderer();
  const data = { query: { username: "guest-fixture" }, summary: { total: 5, profiles: 5, checked: 100 },
    results: { profiles: [
      { platform: "First", url: "https://first.example/fixture", confidence: "high" },
      { platform: "Second", url: "https://second.example/fixture", confidence: "high" },
      { platform: "Third", url: "https://third.example/fixture", confidence: "high" },
      { platform: "Instagram", url: "https://www.instagram.com/guest-fixture/", confidence: "high" },
    ] }, guest_preview: { visible_cards: 4, hidden_cards: 1, requires_sign_in: true } };
  api.renderUsername(data);
  assert.equal((results.innerHTML.match(/>Open profile /g) || []).length, 3);
  assert.match(results.innerHTML, /instagram.com\/guest-fixture/);
  assert.doesNotMatch(results.innerHTML, /third.example/);
  assert.equal((results.innerHTML.match(/class="card card-locked"/g) || []).length, 2);
});

test("an undecided Instagram check is a link card that is never counted", () => {
  const { api, results } = appRenderer();
  const data = { query: { username: "aryan.walia" }, summary: { total: 1, profiles: 1, checked: 100 },
    results: { profiles: [{ platform: "Pinterest", url: "https://www.pinterest.com/aryan.walia/", confidence: "high" }] },
    guest_preview: { visible_cards: 1, hidden_cards: 0, requires_sign_in: true },
    instagram_check: { verdict: "unknown" } };
  api.renderUsername(data);
  assert.match(results.innerHTML, /class="card instagram-link-card"/);
  assert.match(results.innerHTML, /href="https:\/\/www.instagram.com\/aryan.walia\/"/);
  assert.match(results.innerHTML, /platforms.svg#instagram/);
  assert.doesNotMatch(results.innerHTML, /not confirmed/i);
  const html = results.innerHTML;
  const igCard = html.slice(html.indexOf("instagram-link-card"), html.indexOf("guest-preview-panel"));
  assert.doesNotMatch(igCard, /Account found|Possible match/);
  assert.equal(data.results.profiles.length, 1);
  assert.doesNotMatch(api.buildTextSummary({ tool: "username", query: "aryan.walia", data }), /instagram/i);
  for (const verdict of ["not_found", "found"]) {
    api.renderUsername({ ...data, instagram_check: { verdict } });
    assert.doesNotMatch(results.innerHTML, /instagram-link-card/);
  }
});

test("signed-in reports show every card and put the Instagram link card in the cards view", () => {
  const { api, results, window } = appRenderer();
  window.MyReconAccount = { enabled: true, state: () => ({ user: { uid: "fixture" }, account: {} }) };
  const profiles = ["One", "Two", "Three", "Four"].map((name) =>
    ({ platform: name, url: `https://${name.toLowerCase()}.example/fixture`, confidence: "high" }));
  api.renderUsername({ query: { username: "fixture" }, summary: { total: 4, profiles: 4, checked: 561 },
    results: { profiles }, platform_checks: [{ platform: "Instagram", verdict: "unknown" }] });
  const html = results.innerHTML;
  assert.equal((html.match(/>Open profile /g) || []).length, 5);
  assert.doesNotMatch(html, /card-locked|guest-preview-panel/);
  const pane = html.indexOf('data-view-pane="cards"');
  assert.ok(pane >= 0 && pane < html.indexOf("instagram-link-card"));
  assert.ok(html.indexOf("instagram-link-card") < html.indexOf('data-view-pane="map"'));
  assert.ok(html.indexOf('data-view-pane="map"') < html.indexOf("data-confirmed-count"));
});

test("Deep Search source links reject script URLs and escape provider content", () => {
  const context = { window: { MYRECON: {} }, URL,
    location: { href: "https://myrecon.xyz/deep-search.html" },
    document: { addEventListener() {}, querySelector() { return null; } } };
  vm.runInNewContext(script("deep-search.js").replace(/\}\)\(\);\s*$/,
    "globalThis.adapter = { link };})();"), context);
  const html = context.adapter.link("javascript:alert(1)", '<img src=x onerror="alert(2)">');
  assert.doesNotMatch(html, /(?:href|src)="javascript:/);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});

test("Instagram profileCard renders clean display_name and profile_pic_url and index.html wires defaults", () => {
  const { api } = appRenderer();
  const card = api.profileCard({
    platform: "Instagram",
    url: "https://www.instagram.com/nasa/",
    display_name: "NASA",
    profile_pic_url: "https://cdn.example.com/nasa.jpg",
    confidence: "high",
    exists: true,
  });
  assert.match(card, />NASA</);
  assert.match(card, /src="https:\/\/cdn\.example\.com\/nasa\.jpg"/);
  assert.doesNotMatch(card, /&#064;/);

  const indexHtml = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  assert.match(indexHtml, /id="linkedAccountsToggle"[^>]*checked/);
  assert.match(indexHtml, /src="\/assets\/js\/breaches-cue\.js"/);
});
