const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const cueSource = fs.readFileSync(path.join(__dirname, "../assets/js/breaches-cue.js"), "utf8");
const appSource = fs.readFileSync(path.join(__dirname, "../assets/js/app.js"), "utf8");
const emailOutcome = require("../assets/js/email-outcome.js");
const searchInputSource = fs.readFileSync(path.join(__dirname, "../assets/js/username-search-input.js"), "utf8");

function createCueEnv(options = {}) {
  const storage = new Map(Object.entries(options.initialStorage || {}));
  const elements = new Map();
  const listeners = new Map();
  let navAttrs = { href: "/breaches/" };
  const navClasses = new Set();

  const navLink = {
    dataset: {},
    getAttribute: (k) => (Object.prototype.hasOwnProperty.call(navAttrs, k) ? navAttrs[k] : null),
    setAttribute: (k, v) => { navAttrs[k] = String(v); },
    removeAttribute: (k) => { delete navAttrs[k]; },
    addEventListener: () => {},
    getBoundingClientRect: () => options.navRect || { left: 720, right: 790, top: 18, bottom: 46, width: 70, height: 28 },
    classList: {
      toggle: (cls, force) => {
        if (force === undefined) {
          if (navClasses.has(cls)) navClasses.delete(cls);
          else navClasses.add(cls);
        } else if (force) navClasses.add(cls);
        else navClasses.delete(cls);
      },
      contains: (cls) => navClasses.has(cls),
    },
  };

  function makeNode(tag, id = "") {
    const attrs = new Map();
    const clickHandlers = [];
    const node = {
      tagName: tag.toUpperCase(),
      id,
      className: "",
      dataset: {},
      style: { setProperty(k, v) { this[k] = v; } },
      children: [],
      parentElement: null,
      _innerHTML: "",
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      appendChild(child) {
        child.parentElement = node;
        if (child.id) elements.set(child.id, child);
        if (!node.children.includes(child)) node.children.push(child);
        return child;
      },
      prepend(child) {
        child.parentElement = node;
        if (child.id) elements.set(child.id, child);
        node.children.unshift(child);
      },
      remove() {
        if (node.id) elements.delete(node.id);
        if (node.parentElement) {
          node.parentElement.children = node.parentElement.children.filter((c) => c !== node);
          node.parentElement = null;
        }
      },
      getBoundingClientRect() {
        if (node.id === "breachesCuePopover") {
          return options.popoverRect || { left: 620, right: 892, top: 56, bottom: 150, width: 272, height: 94 };
        }
        return { left: 0, right: 100, top: 0, bottom: 40, width: 100, height: 40 };
      },
      set innerHTML(html) { node._innerHTML = html; },
      get innerHTML() { return node._innerHTML; },
      querySelector(sel) {
        if (sel === "[data-breaches-dismiss]") {
          return { addEventListener: (t, fn) => { if (t === "click") clickHandlers.push({ type: "dismiss", fn }); } };
        }
        if (sel === "[data-breaches-cta]") {
          return { addEventListener: (t, fn) => { if (t === "click") clickHandlers.push({ type: "cta", fn }); } };
        }
        return null;
      },
      trigger(type) {
        clickHandlers.filter((h) => h.type === type).forEach((h) => h.fn({ preventDefault() {} }));
      },
    };
    return node;
  }

  const body = makeNode("body");
  const scanProgress = makeNode("div", "scanProgress");
  const results = makeNode("div", "results");
  results.appendChild(scanProgress);
  elements.set("results", results);
  elements.set("scanProgress", scanProgress);

  const document = {
    hidden: false,
    body,
    documentElement: { clientWidth: options.viewportWidth ?? 1280 },
    createElement: (tag) => makeNode(tag),
    getElementById: (id) => elements.get(id) || null,
    querySelector: (sel) => {
      if (sel.includes("/breaches/")) return navLink;
      if (sel === "#results .loading") return scanProgress;
      return null;
    },
    querySelectorAll: () => [],
  };

  const windowObj = {
    innerWidth: options.viewportWidth ?? 1280,
    addEventListener: (name, fn) => {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    },
  };

  if (options.throwOnStorageAccess) {
    Object.defineProperty(windowObj, "localStorage", {
      get() {
        throw new Error("SecurityError: localStorage disabled");
      },
    });
  } else if (options.throwOnStorageWrite) {
    windowObj.localStorage = {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: () => { throw new Error("QuotaExceededError"); },
      removeItem: () => { throw new Error("QuotaExceededError"); },
    };
  } else {
    windowObj.localStorage = {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    };
  }

  const context = { window: windowObj, document, module: { exports: {} }, exports: {} };
  vm.runInNewContext(cueSource, context);
  return {
    cue: windowObj.MyReconBreachesCue,
    elements,
    listeners,
    navLink,
    navClasses,
  };
}

test("REGRESSION (R2): dismissed/visited cue popover stays hidden on scroll and resize while scan is active", () => {
  const env = createCueEnv({ viewportWidth: 1280 });
  env.cue.setScanning(true, { tool: "username" });
  assert.equal(env.cue.state().visible, true);
  assert.ok(env.elements.get("breachesCuePopover"), "popover initially shown on desktop");

  env.cue.dismiss();
  assert.equal(env.cue.state().suppressed, true);
  assert.equal(env.cue.state().visible, false);
  assert.equal(env.elements.get("breachesCuePopover"), undefined);

  for (const fn of env.listeners.get("scroll") || []) fn();
  for (const fn of env.listeners.get("resize") || []) fn();

  assert.equal(
    env.elements.get("breachesCuePopover"),
    undefined,
    "scroll/resize during active scan must NOT resurrect dismissed breachesCuePopover",
  );
  assert.equal(env.cue.state().visible, false);
});

test("breaches cue degrades safely when localStorage throws SecurityError or QuotaExceededError and suppresses popover on mobile", () => {
  const blocked = createCueEnv({ throwOnStorageAccess: true, viewportWidth: 375 });
  blocked.cue.setScanning(true, { tool: "email" });
  assert.ok(blocked.elements.get("breachesCueInline"), "inline cue renders on mobile");
  assert.equal(blocked.elements.get("breachesCuePopover"), undefined, "nav popover hidden on mobile <= 1000px");

  blocked.cue.dismiss();
  assert.equal(blocked.cue.state().suppressed, true);
  assert.equal(blocked.cue.state().visible, false);

  const quota = createCueEnv({ throwOnStorageWrite: true, viewportWidth: 1280 });
  quota.cue.setScanning(true, { tool: "username" });
  quota.cue.markVisited();
  assert.equal(quota.cue.state().suppressed, true);
  assert.equal(quota.cue.state().visible, false);
});

test("rapid start/cancel/restart/complete keeps nav target=_blank aligned with scanning state", () => {
  const env = createCueEnv({ viewportWidth: 1280 });
  env.cue.setScanning(true, { tool: "username" });
  assert.equal(env.navLink.getAttribute("target"), "_blank");
  env.cue.setScanning(false);
  assert.equal(env.navLink.getAttribute("target"), null);
  env.cue.setScanning(true, { tool: "email" });
  assert.equal(env.navLink.getAttribute("target"), "_blank");
  env.cue.notifyScanComplete({ tool: "email" });
  assert.equal(env.navLink.getAttribute("target"), null);
  assert.equal(env.cue.state().scanning, false);
});

test("REGRESSION (R2/R3): switching tabs while an email scan is in flight must not render email data through renderUsername", async () => {
  let resolveFetch;
  function makeEl(id, extra = {}) {
    return {
      id, value: "", innerHTML: "", textContent: "", hidden: false, disabled: false,
      checked: true, style: {}, dataset: {},
      classList: { contains: () => false, add: () => {}, remove: () => {}, toggle: () => {} },
      setAttribute() {}, toggleAttribute(a, f) { this[a] = f; },
      closest: () => null, parentElement: { after: () => {} },
      addEventListener() {},
      querySelectorAll: () => [],
      ...extra,
    };
  }
  const resultsEl = makeEl("results");
  const queryInput = makeEl("queryInput");
  const runBtn = makeEl("runBtn");
  const emailOptions = makeEl("emailOptions");
  const deepWrap = makeEl("deepWrap");
  const revealBtn = makeEl("revealBtn");
  const panelSub = makeEl("panelSub");
  const linkedToggle = makeEl("linkedAccountsToggle", { checked: true });

  const context = {
    URL, AbortController, setTimeout, clearTimeout, TextDecoder,
    crypto: { randomUUID: () => "uuid" },
    location: { href: "https://myrecon.xyz/", origin: "https://myrecon.xyz", pathname: "/", search: "", hash: "" },
    history: { state: null, replaceState() {} },
    fetch: () => new Promise((res) => { resolveFetch = res; }),
    document: {
      documentElement: { setAttribute() {}, getAttribute: () => "dark" },
      body: { classList: { contains: () => false, add: () => {} } },
      addEventListener() {},
      querySelector: (sel) => ({
        "#results": resultsEl,
        "#queryInput": queryInput,
        "#runBtn": runBtn,
        "#emailOptions": emailOptions,
        "#deepWrap": deepWrap,
        "#revealBtn": revealBtn,
        "#panelSub": panelSub,
        "#linkedAccountsToggle": linkedToggle,
      })[sel] || null,
      querySelectorAll: () => [],
    },
    window: {
      MYRECON: { apiBase: "https://api.test", endpoints: { email: "/api/email", username: "/api/username", usernameStream: "/api/username/stream", ip: "/api/ip", domain: "/api/domain", dns: "/api/dns" } },
      MyReconEmailOutcome: emailOutcome,
      matchMedia: () => ({ matches: true }),
      MyReconAccount: { ready: Promise.resolve(), state: () => ({ user: null }), onChange() {} },
    },
  };
  context.window.window = context.window;
  vm.runInNewContext(
    appSource.replace(/\}\)\(\);\s*$/, "globalThis.adapter = { switchTool, run, getLastResult: () => lastResult };})();"),
    context,
  );

  context.adapter.switchTool("email");
  queryInput.value = "alice@example.com";
  const pendingRun = context.adapter.run(true);
  await new Promise((r) => setTimeout(r, 10));

  // User switches to Username tab while /api/email is still in flight
  context.adapter.switchTool("username");

  resolveFetch({
    ok: true,
    status: 200,
    json: async () => ({
      query: { email: "alice@example.com" },
      summary: { breached: false, breach_status: "ok" },
      breaches: { checked: true, status: "ok" },
      darkweb: { breached: false, breaches: [] },
      account_checks: { enabled: true, sources: [] },
      registration_checks: { status: "ok", checked: 10, attempted: 10, services: [] },
    }),
  });
  await pendingRun;

  assert.notEqual(
    context.adapter.getLastResult()?.tool,
    "username",
    "in-flight email response must never be mislabeled as a username result",
  );
  assert.doesNotMatch(
    resultsEl.innerHTML,
    /Results for “undefined”/,
    "in-flight email response must not render through renderUsername() with undefined handle",
  );
});

test("email XSS payloads and javascript: URLs in linked_services and platform_summary are neutralized, and 0 linked platforms with breaches renders cleanly", () => {
  const resultsEl = { innerHTML: "", querySelectorAll: () => [] };
  const context = {
    URL,
    location: { href: "https://myrecon.xyz/" },
    window: {
      MYRECON: { endpoints: {} },
      MyReconEmailOutcome: emailOutcome,
      matchMedia: () => ({ matches: true }),
    },
    document: {
      addEventListener() {},
      querySelector: (s) => (s === "#results" ? resultsEl : null),
      querySelectorAll: () => [],
    },
  };
  context.window.window = context.window;
  vm.runInNewContext(
    appSource.replace(/\}\)\(\);\s*$/, "globalThis.adapter = { renderEmail, emailLinkedSummaryCard, linkedServices };})();"),
    context,
  );

  const xssHtml = context.adapter.emailLinkedSummaryCard({
    account_checks: { enabled: true, sources: [] },
    platform_summary: {
      status: "ok",
      enabled: true,
      counts: { total_platforms: 1, linked_platforms: 1 },
      coverage: { checked: 10, attempted: 10, catalogue: 10 },
      platforms: [{
        id: "evil",
        name: '<img src=x onerror="alert(1)">',
        domain: "evil.example",
        url: "javascript:alert(2)",
        linked: true,
        kinds: ["registration"],
        status: "found",
      }],
    },
  });
  assert.doesNotMatch(xssHtml, /<img\s+src=x/i);
  assert.doesNotMatch(xssHtml, /href="javascript:/i);
  assert.match(xssHtml, /&lt;img/);

  const zeroLinkedWithBreachAndServices = {
    query: { email: "bob@example.com" },
    summary: { breached: true, breach_count: 2, breach_status: "ok" },
    breaches: { checked: true, status: "ok", breached: true, sources: [{ name: "Canva", date: "2019-05" }] },
    darkweb: { breached: true, count: 2, breaches: [{ name: "Canva", date: "2019-05" }, { name: "Adobe", date: "2013-10" }] },
    linked_services: {
      services: [
        { service: "Canva", kind: "breach", evidence: "Historical breach" },
        { service: "Adobe", kind: "breach", evidence: "Historical breach" },
      ],
    },
    account_checks: { enabled: true, sources: [] },
    registration_checks: { status: "ok", checked: 100, attempted: 100, catalogue_count: 150, services: [] },
  };
  context.adapter.renderEmail(zeroLinkedWithBreachAndServices);
  assert.match(resultsEl.innerHTML, />0<\/span>\s*linked platforms found/);
  assert.match(resultsEl.innerHTML, /2 historical breach-only associations are kept separate/);
  assert.match(resultsEl.innerHTML, /2 breaches/);

  const zeroLinkedMinimal = {
    query: { email: "bob@example.com" },
    summary: { breached: true, breach_count: 2, breach_status: "ok" },
    breaches: { checked: true, status: "ok", breached: true, sources: [{ name: "Canva", date: "2019-05" }] },
    darkweb: { breached: true, count: 2, breaches: [{ name: "Canva", date: "2019-05" }, { name: "Adobe", date: "2013-10" }] },
    account_checks: { enabled: true, sources: [] },
    registration_checks: { status: "ok", checked: 100, attempted: 100, catalogue_count: 150, services: [] },
  };
  context.adapter.renderEmail(zeroLinkedMinimal);
  assert.match(resultsEl.innerHTML, />0<\/span>\s*linked platforms found/);
  assert.match(resultsEl.innerHTML, /2 breaches/);
});

test("username-search-input.js tool=email defaults linked checked and respects unchecking to linked=0", () => {
  let assignedUrl = "";
  const formState = { email: "alice@example.com", linkedChecked: true };
  class FakeHTMLElement {
    constructor() { this.attrs = { tool: "email" }; this.shadowRoot = null; }
    getAttribute(k) { return this.attrs[k] ?? null; }
    hasAttribute(k) { return Object.hasOwn(this.attrs, k); }
    attachShadow() {
      const submitHandlers = [];
      const linkedCheckbox = { get checked() { return formState.linkedChecked; } };
      const emailInput = { get value() { return formState.email; } };
      const form = {
        querySelector: (sel) => (sel.includes("linked") ? linkedCheckbox : sel.includes("email") ? emailInput : null),
        addEventListener: (t, fn) => { if (t === "submit") submitHandlers.push(fn); },
        submit: () => submitHandlers.forEach((fn) => fn({ preventDefault() {} })),
      };
      this.shadowRoot = {
        innerHTML: "",
        querySelector: (sel) => (sel === "form" ? form : null),
      };
      return this.shadowRoot;
    }
  }
  let DefinedClass = null;
  const context = {
    HTMLElement: FakeHTMLElement,
    URLSearchParams,
    customElements: {
      get: () => null,
      define: (_name, cls) => { DefinedClass = cls; },
    },
    window: {
      location: { assign: (u) => { assignedUrl = u; } },
    },
    document: {
      readyState: "loading",
      addEventListener() {},
      documentElement: { setAttribute() {}, getAttribute: () => "dark" },
      querySelector: () => null,
      getElementById: () => null,
    },
  };
  vm.runInNewContext(searchInputSource, context);
  const el = new DefinedClass();
  el.connectedCallback();
  assert.match(el.shadowRoot.innerHTML, /<input type="checkbox" name="linked" checked>/);

  el.shadowRoot.querySelector("form").submit();
  assert.equal(assignedUrl, "/#tool=email&q=alice%40example.com&linked=1");

  formState.linkedChecked = false;
  el.shadowRoot.querySelector("form").submit();
  assert.equal(assignedUrl, "/#tool=email&q=alice%40example.com&linked=0");
});
