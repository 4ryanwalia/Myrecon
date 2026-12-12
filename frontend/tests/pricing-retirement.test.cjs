const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createDocument } = require("@mixmark-io/domino");
const root = path.resolve(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const html = read("pricing.html");

test("no public pack initiation, even via dormant scripts, checkout forms or FAQ sources", () => {
  const retired = /data-buy(?:-international|-paypal)?(?:\s|[=>\]])|buymeacoffee\.com\/[^/]+\/e\/|\/api\/billing\/(?:order|paypal\/(?:order|quotes)|buymeacoffee\/checkout)|pack-alternative|openInternational|buyInternational|international_payments|(?:one[- ]time|optional|paid) (?:extended )?(?:scan )?packs?\b|one-time purchase gives Extended|Buy Me a Coffee remains US/i;
  function* publicFiles(prefix = "") {
    for (const entry of fs.readdirSync(path.join(root, prefix), { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (["node_modules","tests","downloads","data/benchmark-evidence"].includes(name)) continue;
      if (entry.isDirectory()) yield* publicFiles(name + "/");
      else if (entry.isFile()) yield name;
    }
  }
  for (const name of publicFiles()) {
    if (!/\.(?:html|js|css|txt|xml)$/.test(name) && !/^content\/.*\.json$/.test(name)) continue;
    if (name === "terms.html" || name === "refunds.html" || name === "privacy.html") {
      assert.doesNotMatch(read(name), /buymeacoffee\.com\/|\/api\/billing\/buymeacoffee\/checkout|buy again|buying again|cost US\$3.99 one-time/i);
      continue;
    }
    assert.doesNotMatch(read(name), retired, name);
  }
});

test("all four renewal charges and visible FAQ answers match pricing metadata", () => {
  const doc = createDocument(html);
  const data = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'), s => JSON.parse(s.textContent));
  const service = data.find(s => s["@type"] === "WebPage").mainEntity;
  const faq = data.find(s => s["@type"] === "FAQPage").mainEntity;
  assert.equal(service.offers.length, 4);
  for (const [code, monthly, annual, precision] of [["USD", 3.99, 19.99, 2], ["INR", 299, 1999, 0]]) {
    const offers = service.offers.filter(o => o.priceCurrency === code);
    assert.deepEqual(offers.map(o => [Number(o.price), o.priceSpecification.billingDuration]), [[monthly, "P1M"], [annual, "P1Y"]]);
    assert.ok(doc.querySelector(".pricing-faq").textContent.includes((annual / 12).toFixed(precision) + "/month"));
    assert.ok(doc.querySelector(".pricing-faq").textContent.includes(Math.round((1 - annual / (monthly * 12)) * 100) + "%"));
  }
  const visible = Array.from(doc.querySelectorAll(".pricing-faq details"), d => [d.querySelector("summary").textContent, d.querySelector("p").textContent]);
  assert.deepEqual(faq.map(q => [q.name, q.acceptedAnswer.text]), visible);
});

test("legacy return can only check the previous owner's payment and cannot reopen the shop", async () => {
  const doc = createDocument(html);
  const code = "MR-" + "a".repeat(32);
  // Domino does not expose the browser's DOMStringMap on elements.
  doc.querySelectorAll("[data-plan-card]").forEach(el => {
    el.dataset = {planCard: el.getAttribute("data-plan-card")};
  });
  const storage = new Map([["mr_bmc_signin_intent", "{}"], ["mr_bmc_checkout", JSON.stringify({uid: "u", url: "https://retired.invalid/", activation_code: code})]]);
  const requests = [];
  const state = {user: {uid:"u"}, account: {plan:"basic", standard_scans_unlimited:true, extended_pack_scans_left:4}};
  let onState, ready;
  doc.addEventListener = (name, fn) => { if (name === "DOMContentLoaded") ready = fn; };
  const account = {enabled:true, ready:Promise.resolve(), onChange: fn => { onState = fn; }, state: () => state,
    authHeaders: async () => ({}), refreshAccount: async () => {}, avatarHtml: () => "", wireAvatar() {}, friendly: e => e.message};
  vm.runInNewContext(read("assets/js/pricing.js"), {
    document: doc, window: {MyReconAccount:account}, AbortController, setTimeout, clearTimeout,
    sessionStorage: {getItem:key=>storage.get(key) || null, setItem:(key,v)=>storage.set(key,v), removeItem:key=>storage.delete(key)},
    fetch:async (url, options) => {requests.push([url, JSON.parse(options.body)]);return {ok:true,json:async()=>({payment_status:"applied"})};}
  });
  await ready();
  await new Promise(setImmediate);
  assert.deepEqual(requests, [["/api/billing/buymeacoffee/status", {activation_code:code}]]);
  assert.equal(storage.has("mr_bmc_signin_intent"), false);
  assert.equal(JSON.parse(storage.get("mr_bmc_checkout")).url, undefined);
  assert.equal(doc.querySelector("#acctPlan").textContent, "Pro subscription");
  assert.match(doc.querySelector("#acctUsage").textContent, /4 Extended pack scans left/);
  assert.match(doc.querySelector("#paymentStatus").textContent, /Payment confirmed/);
  assert.equal(doc.querySelectorAll('a[href*="retired.invalid"]').length, 0);
  state.user = {uid: "other"};
  state.account = null;
  onState(state);
  assert.equal(doc.querySelector("#activationCode").value, "");
  assert.equal(doc.querySelector("#priorPayment").hidden, true);
  assert.equal(storage.has("mr_bmc_checkout"), false);
  assert.equal(requests.length, 1);
});
