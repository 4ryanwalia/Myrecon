const fs = require('node:fs');
const path = require('node:path');
const { createDocument } = require('@mixmark-io/domino');
const TurndownService = require('turndown');
const { tables } = require('turndown-plugin-gfm');
const { fileForUrl, toUrlPath } = require('./build-sitemap');

const SITE = 'https://www.myrecon.xyz';
const pages = {
  '/research/': 'main#main',
  '/blog/username-search-benchmark-research.html': 'main#main article.article',
  '/blog/username-search-controlled-study-2026.html': 'main#main article.article',
};

function buildResearchMarkdown(root) {
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
  turndown.use(tables);
  for (const [route, selector] of Object.entries(pages)) {
    const file = fileForUrl(route, root);
    if (!file) throw new Error(`Missing research page ${route}`);
    const html = fs.readFileSync(file, 'utf8');
    if (toUrlPath(file, html, root) !== route) throw new Error(`Unexpected research canonical for ${route}`);

    const canonical = new URL(route, SITE);
    const document = createDocument(html);
    const article = document.querySelector(selector);
    const heading = article?.querySelector('h1');
    if (!heading) throw new Error(`Missing research content at ${route}`);
    for (const node of article.querySelectorAll('nav, .kicker, script, style, template, form, [hidden], [aria-hidden="true"]')) {
      node.parentNode.removeChild(node);
    }
    const source = document.createElement('p');
    const link = document.createElement('a');
    link.setAttribute('href', canonical.href);
    link.textContent = 'Original page';
    source.appendChild(link);
    heading.parentNode.insertBefore(source, heading.nextSibling);

    // Pipe tables have no caption syntax. Keep the denominator and scope beside each table.
    for (const caption of article.querySelectorAll('table > caption')) {
      const table = caption.parentNode;
      const paragraph = document.createElement('p');
      while (caption.firstChild) paragraph.appendChild(caption.firstChild);
      table.parentNode.insertBefore(paragraph, table);
      table.removeChild(caption);
    }
    for (const node of article.querySelectorAll('a[href], img[src]')) {
      const attr = node.nodeName === 'A' ? 'href' : 'src';
      node.setAttribute(attr, new URL(node.getAttribute(attr), canonical).href);
    }

    const result = turndown.turndown(article) + '\n';
    fs.writeFileSync(file.replace(/\.html$/, '.md'), result, 'utf8');
  }
}

module.exports = { buildResearchMarkdown };
