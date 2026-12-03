/* Resolve consolidated links after every article generator, before sitemap output. */
const fs = require('node:fs');
const path = require('node:path');
const { normalizePublisherLogo } = require('./publisher-logo');
const root = path.resolve(__dirname, '..');
const redirects = JSON.parse(fs.readFileSync(path.join(root, 'content/editorial-redirects.json'), 'utf8'));
function destination(href) {
  let url;
  try { url = new URL(href, 'https://www.myrecon.xyz'); } catch { return href; }
  if (!['myrecon.xyz', 'www.myrecon.xyz'].includes(url.hostname)) return href;
  const route = redirects[url.pathname] ? url.pathname : url.pathname.replace(/\.html$/, '');
  return redirects[route] || href;
}
function writeWithRetry(file, content) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.writeFileSync(file, content);
      return;
    } catch (err) {
      if (attempt === 4) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150 * (attempt + 1));
    }
  }
}
function walk(dir) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.name.startsWith('.') || ['node_modules', 'content', 'scripts', 'tests', 'data'].includes(item.name)) continue;
    const file = path.join(dir, item.name);
    if (item.isDirectory()) walk(file);
    else if (/\.(html|txt)$/.test(item.name)) {
      const original = fs.readFileSync(file, 'utf8');
      let text = original;
      text = text.replace(/\bhref=(['"])(.*?)\1/g, (all, quote, href) => `href=${quote}${destination(href)}${quote}`);
      text = text.replace(/https:\/\/www\.myrecon\.xyz\/[^\s)<>"']+/g, destination);
      if (/<main\b[^>]*class="[^"]*seo-page/.test(text)) {
        text = text.replace('<header class="nav">', '<header class="nav editorial-nav">');
        if (!/\/assets\/(?:optimized\/)?css\/editorial(?:\.[a-f0-9]{12})?\.css/.test(text)) text = text.replace('</head>', '<link rel="stylesheet" href="/assets/css/editorial.css"></head>');
        if (!/\/assets\/(?:optimized\/)?js\/editorial-shell(?:\.[a-f0-9]{12})?\.js/.test(text)) {
          text = text.replace('</head>', '<script src="/assets/js/editorial-shell.js" defer></script></head>');
        }
      }
      if (item.name === 'is-myrecon-legit.html') {
        const main = fs.readFileSync(path.join(root, 'content/is-myrecon-legit-main.html'), 'utf8').trimEnd();
        text = text.replace(/<main\b[^>]*>[\s\S]*?<\/main>/i, main);
        text = text.replace(/<script\b[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi, '');
        const schema = {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Article',
              headline: 'Is MyRecon legit? Six checks you can review',
              url: 'https://www.myrecon.xyz/is-myrecon-legit.html',
              dateModified: '2026-11-30',
              isPartOf: { '@id': 'https://www.myrecon.xyz/#website' },
              author: { '@type': 'Person', '@id': 'https://www.myrecon.xyz/founder.html#person', name: 'Aryan Walia', url: 'https://www.myrecon.xyz/founder.html' },
              editor: { '@type': 'Person', '@id': 'https://www.myrecon.xyz/founder.html#person', name: 'Aryan Walia', url: 'https://www.myrecon.xyz/founder.html' },
              publisher: { '@type': 'Organization', '@id': 'https://www.myrecon.xyz/#organization', name: 'MyRecon', url: 'https://www.myrecon.xyz/', logo: { '@type': 'ImageObject', url: 'https://www.myrecon.xyz/assets/img/og-image-2026-12.png', width: 1200, height: 630 } },
            },
            { '@type': 'BreadcrumbList', itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'MyRecon', item: 'https://www.myrecon.xyz/' },
              { '@type': 'ListItem', position: 2, name: 'Is MyRecon legit?', item: 'https://www.myrecon.xyz/is-myrecon-legit.html' },
            ] },
          ],
        };
        text = text.replace('</head>', `<script type="application/ld+json">${JSON.stringify(schema)}</script></head>`);
      }
      const next = normalizePublisherLogo(text).replace(/[ \t]+$/gm, '');
      if (next !== original) writeWithRetry(file, next);
    }
  }
}
walk(root);
console.log(`[editorial] Resolved links for ${Object.keys(redirects).length} consolidated routes`);
