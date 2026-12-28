/* Link directly to final public URLs without dropping tool fragments or queries. */
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://www.myrecon.xyz';
function canonicalHref(href, redirects) {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const url = new URL(href, SITE);
  const visited = new Set();
  while (redirects.has(url.pathname)) {
    if (visited.has(url.pathname)) throw new Error(`Redirect cycle: ${href}`);
    visited.add(url.pathname);
    url.pathname = redirects.get(url.pathname);
  }
  return url.pathname + url.search + url.hash;
}
function canonicalizeLinks(root = ROOT) {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json')));
  const redirects = new Map();
  for (const r of config.redirects || []) {
    if (r.source.includes(':') || r.has || r.missing) continue;
    try {
      const dest = new URL(r.destination, SITE);
      if (dest.origin === SITE) redirects.set(r.source, dest.pathname);
    } catch { /* Ignore invalid redirect targets. */ }
  }
  let count = 0;
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || ['assets', 'content', 'data', 'scripts', 'tests', 'node_modules', 'worker-console'].includes(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.name.endsWith('.html')) {
        const before = fs.readFileSync(file, 'utf8');
        const after = before
          .replace(/(<a\b[^>]*?\bhref=)(['"])([^'"]*)\2/gi, (all, prefix, quote, href) => `${prefix}${quote}${canonicalHref(href, redirects)}${quote}`)
          // Absolute self-references (JSON-LD ItemList/BreadcrumbList urls, og:url,
          // canonical) must not point at a redirect either, or Search Console
          // reports the target as "Page with redirect".
          .replace(/(["'])https:\/\/www\.myrecon\.xyz(\/[^"'\s<>]*)\1/g, (all, quote, href) => `${quote}https://www.myrecon.xyz${canonicalHref(href, redirects)}${quote}`);
        if (before !== after) {
          for (let attempt = 0; attempt < 5; attempt++) {
            try {
              fs.writeFileSync(file, after);
              break;
            } catch (err) {
              if (attempt === 4) throw err;
              Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150 * (attempt + 1));
            }
          }
          count++;
        }
      }
    }
  }
  walk(root);
  console.log(`[links] Direct canonical links on ${count} pages`);
}
if (require.main === module) canonicalizeLinks();
module.exports = { canonicalHref, canonicalizeLinks };
