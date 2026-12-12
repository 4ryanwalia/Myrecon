// MyOSINT outbound links study. Run with Node and @mixmark-io/domino 2.2.0.
// From the 81abee99 MyOSINT frontend build, run: node link-inventory.cjs > inventory.csv
// Only the local sitemap and built HTML are read. No external URLs are opened.
const { createDocument } = require('@mixmark-io/domino');
const fs = require('node:fs');
const path = require('node:path');

function inventory(root) {
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  const routes = [...read('sitemap.xml').matchAll(/<url>\s*<loc>([^<]+)<\/loc>/g)].map(m=>new URL(m[1]).pathname).sort();
  if (!routes.length || new Set(routes).size !== routes.length) throw new Error('Expected unique page locations');
  const totals = [0, new Set(), new Set(), new Set(), 0, new Set()];
  const counts = values => values.map(v => v instanceof Set ? v.size : v);
  const rows = routes.map(route => {
    const file = route === '/footprint' ? '/assets/footprint/index.html' : route.endsWith('/') ? route+'index.html'
      : route.endsWith('.html') ? route : route+'.html';
    const doc = createDocument(read(file));
    if (doc.querySelector('link[rel=canonical]')?.getAttribute('href') !== 'https://www.myosintapp.com'+route) throw new Error(route);
    const row = [0, new Set(), new Set(), new Set(), 0, new Set()];
    for (const a of doc.querySelectorAll('a[href]')) {
      const u = new URL(a.getAttribute('href'), 'https://www.myosintapp.com'+route);
      if (!['http:','https:'].includes(u.protocol) || /(^|\.)myosintapp\.com\.?$/.test(u.hostname)) continue;
      u.hash = '';
      for (const metrics of [totals,row]) {
        metrics[0]++;
        metrics[1].add(u.href);
        metrics[2].add(u.origin + u.pathname);
        metrics[3].add(u.hostname);
        if (a.closest('main')) {
          metrics[4]++;
          metrics[5].add(u.hostname);
        }
      }
    }
    return [route,...counts(row)];
  });
  return [
    ['page','external_anchors','urls_without_fragment','origin_and_path','hosts','main_anchors','main_hosts'],
    ...rows,['All pages',...counts(totals)],
  ];
}
if (require.main === module) console.log(inventory(process.cwd()).map(r=>r.join(',')).join('\n'));
module.exports = { inventory };
