const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const cueSource = fs.readFileSync(path.join(__dirname, "../assets/js/breaches-cue.js"), "utf8");
const appSource = fs.readFileSync(path.join(__dirname, "../assets/js/app.js"), "utf8");

function createCueEnv(initialStorage = {}, options = {}) {
  const storage = new Map(Object.entries(initialStorage));
  const elements = new Map();
  const listeners = new Map();
  let navAttrs = { href: "/breaches/" };
  const navClasses = new Set();
  const navListeners = [];
  const navLink = {
    dataset: {},
    getAttribute: (k) => (Object.prototype.hasOwnProperty.call(navAttrs, k) ? navAttrs[k] : null),
    setAttribute: (k, v) => { navAttrs[k] = String(v); },
    removeAttribute: (k) => { delete navAttrs[k]; },
    addEventListener: (type, fn) => { if (type === "click") navListeners.push(fn); },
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
      set innerHTML(html) {
        node._innerHTML = html;
      },
      get innerHTML() {
        return node._innerHTML;
      },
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
    querySelectorAll: (sel) => {
      if (sel === "#runBtn" && options.runBtnRect) {
        return [{ getBoundingClientRect: () => options.runBtnRect }];
      }
      if (sel === ".adsbygoogle" && options.adRect) {
        return [{ getBoundingClientRect: () => options.adRect }];
      }
      return [];
    },
  };

  const windowObj = {
    innerWidth: options.viewportWidth ?? 1280,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    addEventListener: (name, fn) => listeners.set(name, fn),
  };

  const context = { window: windowObj, document, module: { exports: {} }, exports: {} };
  vm.runInNewContext(cueSource, context);
  return {
    cue: windowObj.MyReconBreachesCue,
    storage,
    elements,
    navLink,
    navClasses,
    navListeners,
    scanProgress,
    results,
  };
}

test("breaches cue renders inline + nav pointer with directional arrow during active scan and opens in new tab", () => {
  const env = createCueEnv();
  env.cue.setScanning(true, { tool: "username" });

  assert.equal(env.cue.state().visible, true);
  assert.equal(env.cue.state().scanning, true);

  const inline = env.elements.get("breachesCueInline");
  assert.ok(inline, "inline cue rendered inside #scanProgress");
  assert.equal(inline.parentElement, env.scanProgress);
  assert.match(inline.innerHTML, /breaches-cue-arrow/);
  assert.match(inline.innerHTML, /href="\/breaches\/" target="_blank" rel="noopener noreferrer"/);
  assert.match(inline.innerHTML, /Open Breaches in new tab/);

  const popover = env.elements.get("breachesCuePopover");
  assert.ok(popover, "nav pointer popover rendered on desktop");
  assert.match(popover.innerHTML, /breaches-cue-pointer/);
  assert.match(popover.innerHTML, /target="_blank" rel="noopener noreferrer"/);

  assert.equal(env.navLink.getAttribute("target"), "_blank");
  assert.equal(env.navLink.getAttribute("rel"), "noopener noreferrer");
  assert.equal(env.navClasses.has("is-breaches-highlighted"), true);

  env.cue.notifyScanComplete({ tool: "username" });
  assert.equal(env.navLink.getAttribute("target"), null);
  assert.equal(env.cue.state().scanning, false);
  const postInline = env.elements.get("breachesCueInline");
  assert.ok(postInline);
  assert.equal(postInline.parentElement, env.results);
  assert.doesNotMatch(postInline.innerHTML, /target="_blank"/);
});

test("dismissal persists to localStorage myrecon-breaches-cue-seen with TTL cadence", () => {
  const env = createCueEnv();
  env.cue.setScanning(true, { tool: "email" });
  assert.equal(env.cue.state().visible, true);

  env.elements.get("breachesCueInline").trigger("dismiss");
  assert.equal(env.cue.state().visible, false);
  assert.equal(env.cue.state().suppressed, true);
  assert.equal(env.navClasses.has("is-breaches-highlighted"), false);

  const saved = JSON.parse(env.storage.get("myrecon-breaches-cue-seen"));
  assert.equal(saved.status, "dismissed");
  assert.ok(saved.until > Date.now() + 6 * 24 * 60 * 60 * 1000);

  // New session with active snooze remains suppressed
  const second = createCueEnv({ "myrecon-breaches-cue-seen": env.storage.get("myrecon-breaches-cue-seen") });
  second.cue.setScanning(true, { tool: "username" });
  assert.equal(second.cue.state().visible, false);

  // Expired snooze shows cue again
  const expired = createCueEnv({
    "myrecon-breaches-cue-seen": JSON.stringify({ status: "dismissed", at: 1, until: Date.now() - 1000 }),
  });
  expired.cue.setScanning(true, { tool: "username" });
  assert.equal(expired.cue.state().visible, true);
});

test("clicking cue CTA marks visited in localStorage without interrupting active scan state", () => {
  const env = createCueEnv();
  env.cue.setScanning(true, { tool: "username" });
  env.elements.get("breachesCueInline").trigger("cta");

  const saved = JSON.parse(env.storage.get("myrecon-breaches-cue-seen"));
  assert.equal(saved.status, "visited");
  assert.ok(saved.until > Date.now() + 25 * 24 * 60 * 60 * 1000);
  assert.equal(env.cue.state().visible, false);
  assert.equal(env.cue.state().scanning, true);
});

test("floating nav popover suppresses itself if it would overlap buttons or ads while inline cue stays visible", () => {
  const env = createCueEnv({}, {
    popoverRect: { left: 600, right: 872, top: 56, bottom: 150, width: 272, height: 94 },
    adRect: { left: 610, right: 860, top: 90, bottom: 180, width: 250, height: 90 },
  });
  env.cue.setScanning(true, { tool: "username" });
  assert.ok(env.elements.get("breachesCueInline"), "inline cue stays visible");
  assert.equal(env.elements.get("breachesCuePopover"), undefined, "popover backs off from ad rect");

  const btnOverlap = createCueEnv({}, {
    popoverRect: { left: 600, right: 872, top: 56, bottom: 150, width: 272, height: 94 },
    runBtnRect: { left: 650, right: 770, top: 120, bottom: 164, width: 120, height: 44 },
  });
  btnOverlap.cue.setScanning(true, { tool: "username" });
  assert.ok(btnOverlap.elements.get("breachesCueInline"));
  assert.equal(btnOverlap.elements.get("breachesCuePopover"), undefined, "popover backs off from #runBtn");
});

test("app.js integrates setScanning, setLoading and notifyScanComplete with MyReconBreachesCue", () => {
  const events = [];
  const results = { innerHTML: "", querySelectorAll: () => [] };
  const context = {
    URL, AbortController, setTimeout, clearTimeout,
    location: { href: "https://myrecon.xyz/" },
    window: {
      MYRECON: { endpoints: { email: "/api/email", username: "/api/username" } },
      MyReconBreachesCue: {
        setScanning: (on, opts) => events.push(["setScanning", on, opts?.tool]),
        notifyScanComplete: (opts) => events.push(["notifyScanComplete", opts?.tool]),
      },
      matchMedia: () => ({ matches: true }),
    },
    document: {
      addEventListener() {},
      querySelector: (sel) => ({ "#results": results, "#linkedAccountsToggle": { checked: true } })[sel] || null,
      querySelectorAll: () => [],
    },
  };
  vm.runInNewContext(
    appSource.replace(/\}\)\(\);\s*$/, "globalThis.adapter = { setScanning, setLoading, setError };})();"),
    context,
  );
  context.adapter.setScanning("nasa", { scope: "standard" });
  assert.match(results.innerHTML, /id="scanProgress"/);
  context.adapter.setLoading("email");
  assert.match(results.innerHTML, /60\+ tested services for linked accounts/);
  context.adapter.setError("Network error");
  assert.deepEqual(events, [
    ["setScanning", true, "username"],
    ["setScanning", true, "email"],
    ["setScanning", false, undefined],
  ]);
});
