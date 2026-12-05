/* Keep visible navigation consistent with existing structured breadcrumbs. */
const fs = require('node:fs');
const path = require('node:path');
const { isNoindex } = require('./build-sitemap');
let writeIfChangedSafe;
try { ({ writeIfChangedSafe } = require('./safe-fs')); } catch {
  writeIfChangedSafe = (filePath, content, encoding = 'utf8') => {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        if (fs.existsSync(filePath) && fs.readFileSync(filePath, encoding) === content) return false;
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, content, encoding);
        return true;
      } catch (err) {
        if ((!['UNKNOWN', 'EBUSY', 'EPERM', 'EACCES'].includes(err.code) && err.errno !== -4094) || attempt === 5) throw err;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 75 * (attempt + 1));
      }
    }
    return false;
  };
}
const root = path.resolve(__dirname, '..');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
function find(value) {
  if (!value || typeof value !== 'object') return null;
  if (value['@type'] === 'BreadcrumbList') return value;
  for (const child of Object.values(value)) { const match = find(child); if (match) return match; }
  return null;
}
function walk(dir) { return fs.readdirSync(dir, {withFileTypes:true}).flatMap(e => e.name.startsWith('.') || ['node_modules','content','scripts','tests','data','worker-console'].includes(e.name) ? [] : e.isDirectory() ? walk(path.join(dir,e.name)) : e.name.endsWith('.html') ? [path.join(dir,e.name)] : []); }
let count = 0;
for (const file of walk(root)) {
  let html = fs.readFileSync(file, 'utf8');
  // Video watch pages are noindex since 24 Nov 2026 but still visited from
  // their articles, so they keep a visible trail.
  const watchPage = file.includes(path.sep + 'videos' + path.sep);
  if ((isNoindex(html) && !watchPage) || !/<main\b/.test(html) || /aria-label=["']breadcrumbs?["']/i.test(html)) continue;
  let crumbs;
  for (const [, raw] of html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) { crumbs = find(JSON.parse(raw)); if (crumbs) break; }
  if (!crumbs || crumbs.itemListElement.length < 2) continue;
  const items = crumbs.itemListElement;
  const nav = `<nav class="search-breadcrumbs" aria-label="Breadcrumb"><ol>${items.map((item, i) => `<li>${i === items.length - 1 ? `<span aria-current="page">${esc(item.name)}</span>` : `<a href="${esc(item.item)}">${esc(item.name)}</a>`}</li>`).join('')}</ol></nav>`;
  html = html.replace(/(<main\b[^>]*>)/, '$1' + nav);
  if (!/\/assets\/(?:optimized\/)?css\/search-discovery(?:\.[a-f0-9]{12})?\.css/.test(html)) html = html.replace('</head>', '<link rel="stylesheet" href="/assets/css/search-discovery.css"></head>');
  writeIfChangedSafe(file, html); count++;
}
console.log(`[breadcrumbs] Added visible trails to ${count} pages`);
