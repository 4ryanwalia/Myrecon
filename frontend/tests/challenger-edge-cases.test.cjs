const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const emailOutcome = require("../assets/js/email-outcome.js");
const appSource = fs.readFileSync(path.join(__dirname, "../assets/js/app.js"), "utf8");

test("REGRESSION (R3): emailPlatforms handles platform_summary with coverage: null without throwing TypeError", () => {
  const result = emailOutcome.platforms({
    account_checks: { enabled: true, sources: [] },
    platform_summary: {
      status: "unavailable",
      enabled: true,
      counts: null,
      coverage: null,
      platforms: [],
    },
  });
  assert.equal(result.linked, 0);
  assert.equal(result.total, 0);
  assert.equal(result.coverage.status, "incomplete");
});

test("REGRESSION (R3): emailPlatforms retains status=found linked=true platform_summary rows even when kinds is empty", () => {
  const result = emailOutcome.platforms({
    account_checks: { enabled: true, sources: [] },
    platform_summary: {
      status: "ok",
      enabled: true,
      counts: { total_platforms: 1, linked_platforms: 1 },
      coverage: { checked: 10, attempted: 10, found: 1, catalogue: 10 },
      platforms: [
        {
          id: "spotify",
          name: "Spotify",
          domain: "spotify.com",
          url: "https://open.spotify.com/",
          linked: true,
          historical: false,
          owner_declared: false,
          kinds: [],
          status: "found",
        },
      ],
    },
  });
  assert.equal(result.linked, 1);
  assert.equal(result.platforms.length, 1);
  assert.deepEqual(result.names, ["Spotify"]);
});

test("REGRESSION (R3): renderEmail with evidence_report tolerates null entries inside platform_summary.platforms", () => {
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
    appSource.replace(/\}\)\(\);\s*$/, "globalThis.renderEmail = renderEmail;})();"),
    context,
  );

  context.renderEmail({
    query: { email: "alice@example.com" },
    summary: { breached: false, breach_status: "ok" },
    evidence_report: { counts: {}, identity: {}, profiles: [] },
    platform_summary: {
      status: "ok",
      enabled: true,
      counts: { total_platforms: 1, linked_platforms: 1 },
      coverage: { checked: 10, attempted: 10, found: 1, catalogue: 10 },
      platforms: [
        null,
        {
          id: "spotify",
          name: "Spotify",
          domain: "spotify.com",
          url: "https://open.spotify.com/",
          linked: true,
          kinds: ["registration"],
          status: "found",
        },
      ],
    },
  });
  assert.match(resultsEl.innerHTML, /Spotify/);
  assert.match(resultsEl.innerHTML, />1<\/span>\s*linked platform found/);
});
