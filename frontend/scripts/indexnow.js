/* IndexNow, tell the search engines the moment something publishes.
 *
 * Crawling is a queue. A new breach article normally waits days for a bot to
 * come round. IndexNow notifies participating engines of changes; it does
 * not guarantee crawling, indexing, ranking, or a completion time.
 *
 * The endpoint notifies Bing and other search engines that participate in
 * IndexNow. Bing says its search index powers services including DuckDuckGo,
 * but this is not a direct DuckDuckGo submission. Google does not participate,
 * so this complements Search Console rather than replacing it.
 *
 * Ownership is proved by hosting a file named after the key, containing the
 * key, at the site root. That is why the key is public and why it being public
 * is fine: possession of it proves nothing, serving it from the domain does.
 *
 * Only URLs that actually changed are submitted. The protocol asks for this
 * explicitly, and re-submitting an unchanged page on every run is how a domain
 * gets its submissions throttled or ignored.
 *
 *   node scripts/indexnow.js <url> [<url> ...]
 *   node scripts/indexnow.js --rendered-changes <before-frontend-dir> <after-frontend-dir>
 *
 * Run after deployment. Failure is reported to the notification workflow;
 * the production deployment and sitemap remain available independently.
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("node:child_process");
const { normalizeDiscoveryHtml } = require("./normalize-discovery-html");

const project = process.env.INDEXNOW_SITE || "myrecon";
if (!["myrecon", "myosintapp"].includes(project)) throw new Error("Unknown IndexNow project");
const HOST = project === "myosintapp" ? "www.myosintapp.com" : "www.myrecon.xyz";
const ENDPOINT = "https://api.indexnow.org/indexnow";

/** Must match the filename of the key file served from the site root. */
const KEY = "ed34c84a1c19af372b78c1a66d636aaa"; // gitleaks:allow

const KEY_FILE = path.join(__dirname, "..", `${KEY}.txt`);
const ROOT = path.resolve(__dirname, "../..");

function publicUrl(file, html) {
  if (!file.startsWith("frontend/") || !file.endsWith(".html") ||
      /\/(?:content|scripts|data|tests)\//.test(file) || file === "frontend/404.html") return null;
  if (!/<title\b/i.test(html)) return null;
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  if (tags.some(tag => /\bname\s*=\s*["'](?:robots|googlebot|bingbot)["']/i.test(tag) &&
    /\bcontent\s*=\s*["'][^"']*\b(?:noindex|none)\b/i.test(tag))) return null;
  const canonical = (html.match(/<link\b[^>]*>/gi) || [])
    .find(tag => /\brel\s*=\s*["']canonical["']/i.test(tag));
  const href = canonical?.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
  const fallback = file.slice("frontend/".length).replace(/index\.html$/, "");
  try {
    const url = new URL(href || `/${fallback}`, `https://${HOST}`);
    if (url.protocol !== "https:" || url.host !== HOST || url.username || url.password ||
        /^\/(?:api|content)\//.test(url.pathname)) return null;
    url.search = "";
    url.hash = "";
    return url.href;
  } catch { return null; }
}

function changedUrls(before, after) {
  const git = args => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
  const files = git(["diff", "--name-only", "--no-renames", before, after, "--", "frontend"])
    .trim().split(/\r?\n/);
  const urls = new Set();
  for (const file of files.filter(file => file.endsWith(".html"))) {
    // Include the old canonical too when a page is deleted or its URL moves.
    for (const ref of [before, after]) {
      let html;
      try { html = git(["show", `${ref}:${file}`]); } catch { continue; }
      const url = publicUrl(file, html);
      if (url) urls.add(url);
    }
  }
  if (files.includes("frontend/vercel.json")) {
    const configs = [before, after].map(ref => {
      let json;
      try { json = git(["show", `${ref}:frontend/vercel.json`]); } catch { return {}; }
      return JSON.parse(json);
    });
    for (const url of changedRedirectUrls(...configs)) urls.add(url);
  }
  return [...urls];
}

function literalRedirects(config) {
  const routes = new Map();
  for (const { source, destination, statusCode, permanent, has, missing } of config.redirects || []) {
    // A conditional or patterned route doesn't identify a concrete public URL.
    if (has || missing || typeof source !== "string" || !/^\/[a-z0-9._~/-]*$/i.test(source) ||
        source.startsWith("//") || /^\/(?:api|content|worker-console|scripts|tests|node_modules)(?:\/|$)/.test(source)) continue;
    const url = new URL(`https://${HOST}${source}`);
    if (url.pathname !== source || routes.has(url.href)) continue;
    routes.set(url.href, JSON.stringify([statusCode ?? (permanent === false ? 307 : 308), destination]));
  }
  return routes;
}

function changedRedirectUrls(beforeConfig, afterConfig) {
  const before = literalRedirects(beforeConfig);
  const after = literalRedirects(afterConfig);
  return [...new Set([...before.keys(), ...after.keys()])].filter(url => before.get(url) !== after.get(url));
}

function renderedHtml(root) {
  const files = new Map();
  const excluded = new Set([".git", ".vercel", "content", "data", "node_modules", "scripts"]);
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || excluded.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.html')) {
        const relative = path.relative(root, full).split(path.sep).join('/');
        files.set(relative, fs.readFileSync(full, 'utf8'));
      }
    }
  }
  walk(root);
  return files;
}

/** Find public URLs whose rendered HTML or redirect changed between two builds. */
function renderedChangedUrls(beforeRoot, afterRoot) {
  // Avoid cross-site submissions if CI accidentally builds the default site
  // for a MyOSINT job. Also exclude HTML outside its public sitemaps.
  const published = new Set();
  if (project === "myosintapp") {
    for (const dir of [beforeRoot, afterRoot]) {
      const xml = fs.readFileSync(path.join(dir, "sitemap.xml"), "utf8");
      const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
      if (!urls.length || !urls.every(url => url.startsWith(`https://${HOST}/`))) {
        throw new Error(`Expected a ${HOST} sitemap in ${dir}`);
      }
      urls.forEach(url => published.add(url));
    }
  }
  const before = renderedHtml(path.resolve(beforeRoot));
  const after = renderedHtml(path.resolve(afterRoot));
  const configs = [beforeRoot, afterRoot].map(root => {
    const file = path.join(root, "vercel.json");
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  });
  const urls = new Set(changedRedirectUrls(...configs));
  for (const file of new Set([...before.keys(), ...after.keys()])) {
    if (normalizeDiscoveryHtml(before.get(file)) === normalizeDiscoveryHtml(after.get(file))) continue;
    for (const html of [before.get(file), after.get(file)]) {
      if (!html) continue;
      const url = publicUrl(`frontend/${file}`, html);
      if (url && (!published.size || published.has(url))) urls.add(url);
    }
  }
  return [...urls].sort();
}

async function main() {
  const args = process.argv.slice(2);
  const candidates = args[0] === "--changed" ? changedUrls(args[1], args[2])
    : args[0] === "--rendered-changes" ? renderedChangedUrls(args[1], args[2])
      : args;
  const urls = [...new Set(candidates)].filter(value => {
    try { const u = new URL(value); return u.protocol === "https:" && u.host === HOST &&
      !u.username && !u.password && !/^\/(?:api|content)\//.test(u.pathname); }
    catch { return false; }
  });

  if (!fs.existsSync(KEY_FILE)) {
    console.error(`[indexnow] key file missing: ${KEY_FILE}`);
    process.exitCode = 1;
    return;
  }
  if (!urls.length) {
    console.log("[indexnow] nothing changed, nothing to submit");
    return;
  }

  // The protocol caps a batch at 10,000. Nowhere near it, but a run that
  // somehow tried to submit everything should be capped rather than rejected.
  if (urls.length > 10000) throw new Error("Split submissions into batches of at most 10,000 URLs");
  const batch = urls;

  const body = {
    host: HOST,
    key: KEY,
    keyLocation: `https://${HOST}/${KEY}.txt`,
    urlList: batch,
  };

  try {
    if (project === "myosintapp") {
      const proof = await fetch(body.keyLocation, { redirect: "error", signal: AbortSignal.timeout(15000) });
      if (!proof.ok || (await proof.text()).trim() !== KEY) throw new Error("Live IndexNow key mismatch");
    }
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });

    // 200 accepted, 202 accepted but key still being validated. Both fine.
    if (res.status === 200 || res.status === 202) {
      console.log(`[indexnow] ${HOST} submitted ${batch.length} URL(s), HTTP ${res.status}`);
    } else {
      // 403 means the key file did not verify, 422 means a URL did not belong
      // to the host. Both are worth seeing in the log rather than swallowing.
      console.warn(`[indexnow] HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      process.exitCode = 1;
    }
  } catch (err) {
    console.warn(`[indexnow] submission failed: ${err.message}`);
    process.exitCode = 1;
  }
}

module.exports = { publicUrl, changedUrls, renderedChangedUrls };
if (require.main === module) main().catch(err => {
  console.error(`[indexnow] ${err.message}`);
  process.exitCode = 1;
});
