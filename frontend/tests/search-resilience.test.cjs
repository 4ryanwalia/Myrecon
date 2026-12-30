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
  vm.createContext(context);
  vm.runInContext(script("platform-brand.js"), context);
  vm.runInContext(script("app.js").replace(/\}\)\(\);\s*$/,
    "globalThis.adapter = { renderUsername, renderSafely, buildTextSummary, profileCard };})();"), context);
  return { results, api: context.adapter, window: context.window };
}

// Only profile links count as findings. The Standard offer has its own button.
const fullCards = (html) => (html.match(/<a class="card-open[^"]*" href="https?:/g) || []).length;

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

test("guest report keeps visible card details, locked placeholders and an honest copied preview", () => {
  const { api, results } = appRenderer();
  const data = { query: { username: "guest-fixture", scope: "standard", deep: true },
    summary: { total: 5, profiles: 5, checked: 100 },
    results: { profiles: [
      { platform: "First", url: "https://first.example/fixture", confidence: "high" },
      { platform: "Second", url: "https://second.example/fixture", confidence: "high" },
    ] }, guest_preview: { visible_cards: 2, hidden_cards: 3, requires_sign_in: true } };
  api.renderUsername(data);
  assert.equal(fullCards(results.innerHTML), 2);
  assert.equal((results.innerHTML.match(/class="card card-locked"/g) || []).length, 3);
  assert.match(results.innerHTML, /Guest preview:<\/strong> you can see up to 5 result cards. 3 more results are locked./);
  // Without sign-in only Deep Search is offered, described as a preview.
  assert.match(results.innerHTML, /data-gate="deepsearch"/);
  assert.match(results.innerHTML, /Free preview, full report with Pro/);
  assert.doesNotMatch(results.innerHTML, /data-gate="signin-full">Sign in and scan/);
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

test("the guest grid ends with one Standard offer, leaving Deep Search and Extended below", () => {
  const { api, results, window } = appRenderer();
  window.MyReconAccount = { enabled: true, state: () => ({ user: null }) };
  api.renderUsername({ query: { username: "guest-fixture" }, summary: { total: 1, profiles: 1, checked: 100 },
    results: { profiles: [{ platform: "First", url: "https://first.example/fixture", confidence: "high" }] },
    guest_preview: { visible_cards: 1, hidden_cards: 0, requires_sign_in: true } });
  const html = results.innerHTML;
  const offer = html.indexOf("guest-standard-card");
  assert.ok(html.indexOf("first.example") < offer && offer < html.indexOf("guest-preview-panel"));
  assert.equal((html.match(/data-gate="signin-full"/g) || []).length, 1);
  assert.match(html, /Find more accounts\?/);
  assert.match(html, /3 free Standard scans a day/);
  assert.match(html, /data-gate="signin-full">Sign in &amp; scan 500\+ platforms/);
  assert.doesNotMatch(html, /560\+|more Quick results are locked|card-locked/);
  assert.match(html, /data-gate="deepsearch">Try Deep Search/);
  assert.match(html, /3,000\+ platforms.*Included with Pro/);
  assert.match(html, /href="\/pricing#plans" data-trial-offer="guest_results"/);
});

test("the Standard offer follows Instagram, stays out of reports and never implies extra findings", () => {
  const { api, results, window } = appRenderer();
  window.MyReconAccount = { enabled: true, state: () => ({ user: null }) };
  const data = { query: { username: "fixture", scope: "standard" }, summary: { total: 2, profiles: 2 },
    results: { profiles: [{ platform: "First", url: "https://first.example/fixture" }] },
    guest_preview: { visible_cards: 1, hidden_cards: 1, requires_sign_in: true }, instagram_check: { verdict: "unknown" } };
  api.renderUsername(data);
  const html = results.innerHTML;
  assert.ok(html.indexOf("instagram-link-card") > 0 && html.indexOf("instagram-link-card") < html.indexOf("guest-standard-card"));
  assert.match(html, /1 more Quick result is locked/);
  assert.equal(fullCards(html), 2);
  assert.doesNotMatch(api.buildTextSummary({ tool: "username", query: "fixture", data }), /500\+|Find more accounts/);
  assert.equal(data.results.profiles.length, 1);
  api.renderUsername({ query: data.query, summary: {}, results: { profiles: [] } });
  assert.match(results.innerHTML, /No public profiles were found/);
  assert.match(results.innerHTML, /Try a wider search/);
  assert.doesNotMatch(results.innerHTML, /more Quick results|Account found|Find more accounts/);
  api.renderUsername({ ...data, preview: { checked: 561, visible: 100, hidden: 461, requires_sign_in: true } });
  assert.doesNotMatch(results.innerHTML, /guest-standard-card/);
});

test("the static MyOSINT note promises the number of guest cards the page shows", () => {
  const shown = script("app.js").match(/const GUEST_FULL_CARDS = (\d+);/)[1];
  const variant = fs.readFileSync(path.join(__dirname, "../scripts/site-variant.js"), "utf8");
  assert.ok(variant.includes(`with up to ${shown} full result cards each.`));
});

test("after a signed-in Quick scan each deeper scan matches the plan; a Standard report keeps its own note", () => {
  const quick = { query: { username: "fixture" }, summary: { total: 1, profiles: 1, checked: 100 },
    results: { profiles: [{ platform: "First", url: "https://first.example/fixture", confidence: "high" }] } };
  const render = (account, data = quick) => {
    const { api, results, window } = appRenderer();
    window.MyReconAccount = { enabled: true, state: () => ({ user: { uid: "u" }, account }) };
    api.renderUsername(data);
    return results.innerHTML;
  };
  const free = render({ standard_scans_left: 2, trial_eligible: true });
  assert.match(free, /560\+ platforms\. Uses one of your 3 free scans a day/);
  assert.match(free, /data-gate="full">Run Standard scan/);
  assert.equal((free.match(/data-trial-offer="quick_results">See Pro and free trial/g) || []).length, 2);
  assert.doesNotMatch(free, /data-gate="(deepsearch|extended)"|Guest preview|guest-standard-card/);
  const pro = render({ standard_scans_unlimited: true, extended_scans_unlimited: true, trial_eligible: false });
  assert.match(pro, /data-gate="full".*data-gate="deepsearch">Run Deep Search.*data-gate="extended">Run Extended scan/);
  assert.equal((pro.match(/Unlimited with your plan/g) || []).length, 3);
  assert.doesNotMatch(pro, /data-trial-offer/);
  const pack = render({ standard_scans_unlimited: true, extended_scans_left: 1, trial_eligible: false });
  assert.match(pack, /Uses 1 of your 1 Extended scan\./);
  assert.doesNotMatch(render(null), /Want to find more/);
  assert.doesNotMatch(render({ standard_scans_left: 4 }, { ...quick, coverage: { total: 561, found: 1, not_found: 500 } }), /Want to find more/);
});

test("Standard ends with one Pro card reflecting coverage and actual eligibility", () => {
  const { api, results, window } = appRenderer();
  const report = { query: { username: "fixture", scope: "full" }, summary: { total: 1, profiles: 1 },
    coverage: { total: 356, found: 1 }, instagram_check: { verdict: "unknown" },
    results: { profiles: [{ platform: "First", url: "https://first.example/fixture" }] } };
  const render = (account, changes = {}) => {
    window.MyReconAccount = { enabled: true, state: () => ({ user: { uid: "u" }, account }) };
    api.renderUsername({ ...report, ...changes });
    return results.innerHTML;
  };
  const free = render({ trial_eligible: true });
  assert.equal((free.match(/extended-offer-card/g) || []).length, 1);
  assert.ok(free.indexOf("instagram-link-card") < free.indexOf("extended-offer-card"));
  assert.ok(free.indexOf("extended-offer-card") < free.indexOf('data-view-pane="map"'));
  assert.match(free, /356 sites not enough\?/);
  assert.match(free, /3,000\+ platforms/);
  assert.match(free, /href="\/pricing#plans" data-trial-offer="extended_nudge">Unlock 3,175 sites \+ Deep Search free for 3 days/);
  assert.match(free, /Payment authorization required. Renews automatically until cancelled/);
  assert.doesNotMatch(free, /extended-nudge|guest-standard-card|verified identities/i);
  assert.doesNotMatch(api.buildTextSummary({ tool: "username", query: "fixture", data: report }), /Unlock 3,175|3,000\+/);
  const empty = render({ trial_eligible: false }, { results: {}, instagram_check: null, summary: { total: 0 } });
  assert.match(empty, /No public profiles were found/);
  assert.match(empty, /See Pro plans/);
  assert.doesNotMatch(empty, /free for 3 days|data-gate="extended"/);
  assert.match(render({}, { partial: true }), /Still looking\?/);
  assert.doesNotMatch(render(null), /extended-offer-card/);
  assert.doesNotMatch(render({}, { query: { username: "fixture", scope: "extended" } }), /extended-offer-card/);
  assert.doesNotMatch(render({}, { query: { username: "fixture" }, coverage: { total: 3100 } }), /extended-offer-card/);
  const pro = render({ extended_scans_unlimited: true });
  assert.match(pro, /data-gate="extended">Run Extended scan/);
  assert.match(pro, /Unlimited with your plan/);
  const pack = render({ extended_scans_left: 2 });
  assert.match(pack, /Uses 1 of your 2 Extended scans/);
  assert.doesNotMatch(pro + pack, /data-trial-offer|See Pro plans/);
});

test("guest sees five cards, then Instagram; extra visible cards stay locked", () => {
  const { api, results } = appRenderer();
  const data = { query: { username: "guest-fixture" }, summary: { total: 5, profiles: 5, checked: 100 },
    results: { profiles: [
      { platform: "First", url: "https://first.example/fixture", confidence: "high" },
      { platform: "Second", url: "https://second.example/fixture", confidence: "high" },
      { platform: "Third", url: "https://third.example/fixture", confidence: "high" },
      { platform: "Fourth", url: "https://fourth.example/fixture", confidence: "high" },
      { platform: "Fifth", url: "https://fifth.example/fixture", confidence: "high" },
      { platform: "Sixth", url: "https://sixth.example/fixture", confidence: "high" },
      { platform: "Instagram", url: "https://www.instagram.com/guest-fixture/", confidence: "high" },
    ] }, guest_preview: { visible_cards: 7, hidden_cards: 1, requires_sign_in: true } };
  api.renderUsername(data);
  assert.equal(fullCards(results.innerHTML), 6);
  assert.match(results.innerHTML, /instagram.com\/guest-fixture/);
  assert.doesNotMatch(results.innerHTML, /sixth.example/);
  assert.equal((results.innerHTML.match(/class="card card-locked"/g) || []).length, 2);
});

test("an undecided Instagram check is a link card that is never counted", () => {
  const { api, results } = appRenderer();
  const data = { query: { username: "aryan.walia" }, summary: { total: 1, profiles: 1, checked: 100 },
    results: { profiles: [{ platform: "Pinterest", url: "https://www.pinterest.com/aryan.walia/", confidence: "high" }] },
    guest_preview: { visible_cards: 1, hidden_cards: 0, requires_sign_in: true },
    instagram_check: { verdict: "unknown" } };
  api.renderUsername(data);
  assert.match(results.innerHTML, /class="card profile-card instagram-link-card"/);
  assert.match(results.innerHTML, /href="https:\/\/www.instagram.com\/aryan.walia\/"/);
  assert.match(results.innerHTML, /platforms.svg#instagram/);
  assert.doesNotMatch(results.innerHTML, /not confirmed/i);
  const html = results.innerHTML;
  const igCard = html.slice(html.indexOf("instagram-link-card"), html.indexOf("guest-preview-panel"));
  assert.doesNotMatch(igCard, /Account found|Possible match/);
  assert.match(igCard, /class="card-open is-quiet"[^>]*>Open on Instagram/);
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
  assert.equal(fullCards(html), 5);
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

test("locked teasers promise only what was not checked, and only to a free account", () => {
  const report = (extra = {}) => ({ query: { username: "fixture", scope: "full" }, summary: { total: 1, profiles: 1 },
    results: { profiles: [{ platform: "First", url: "https://first.example/fixture", confidence: "high" }] }, ...extra });
  const render = (account, data = report(), user = { uid: "u" }) => {
    const { api, results, window } = appRenderer();
    window.MyReconAccount = { enabled: true, state: () => ({ user, account }), canTryPro: () => account?.trial_eligible === true };
    api.renderUsername(data);
    return results.innerHTML;
  };
  const free = render({ standard_scans_left: 2, trial_eligible: true, extended_preview_available: true });
  const teaser = free.slice(free.indexOf('class="pro-teasers"'), free.indexOf("</section>", free.indexOf('class="pro-teasers"')));
  for (const title of ["Extended scan", "Email links", "Deep Search"]) assert.match(teaser, new RegExp(`<strong>${title}</strong>`));
  assert.equal((teaser.match(/Not checked yet/g) || []).length, 3);
  assert.match(teaser, /Payment authorization required\. Auto-renews until cancelled/);
  assert.doesNotMatch(teaser, /found|match|locked result|fixture/i);
  assert.ok(free.indexOf("first.example") < free.indexOf("pro-teasers"), "real results come first");
  // With the Extended card already in the grid, Extended is not offered a second time.
  const beside = render({ standard_scans_left: 2, trial_eligible: true });
  assert.match(beside, /extended-offer-card/);
  assert.doesNotMatch(beside, /<strong>Extended scan<\/strong>/);
  assert.equal((beside.match(/Not checked yet/g) || []).length, 2);
  assert.doesNotMatch(render({ standard_scans_left: 2, trial_eligible: false }), /Free for 3 days/);
  assert.doesNotMatch(render({ standard_scans_unlimited: true, extended_scans_unlimited: true }), /pro-teasers/);
  assert.doesNotMatch(render({ payment_overdue: true, trial_eligible: false }), /pro-teasers/);
  assert.doesNotMatch(render(null, report(), null), /pro-teasers/);
  assert.doesNotMatch(render({ trial_eligible: true }, report({ extended_preview: { shown: 1, hidden: 2, unconfirmed: 0 } })), /pro-teasers/);
});
