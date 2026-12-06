const fs = require('node:fs');
const path = require('node:path');
const { createDocument } = require('@mixmark-io/domino');
const TurndownService = require('turndown');
const { tables } = require('turndown-plugin-gfm');
const { fileForUrl, toUrlPath } = require('./build-sitemap');
const { publicBlogArticles } = require('./build-llms');
const { writeIfChangedSafe } = require('./safe-fs');

const SITE = 'https://www.myrecon.xyz';

function buildPublicMarkdown(root) {
  const articles = publicBlogArticles(root);
  const blog = path.join(root, 'blog');
  const expected = new Set(articles.map(article => path.basename(article.file, '.html') + '.md'));
  if (fs.existsSync(blog)) {
    // Markdown in the blog output directory is generated. Remove copies of retired articles.
    for (const entry of fs.readdirSync(blog, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.md') && !expected.has(entry.name)) fs.unlinkSync(path.join(blog, entry.name));
    }
  }
  const research = { route: '/research/', file: fileForUrl('/research/', root) };
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
  turndown.use(tables);
  for (const { route, file } of [research, ...articles]) {
    if (!file) throw new Error(`Missing Markdown source ${route}`);
    const html = fs.readFileSync(file, 'utf8');
    if (toUrlPath(file, html, root) !== route) throw new Error(`Unexpected Markdown source canonical for ${route}`);

    const canonical = new URL(route, SITE);
    const document = createDocument(html);
    const selector = route === research.route ? 'main#main' : 'main#main article.article';
    const article = document.querySelector(selector);
    const heading = article?.querySelector('h1');
    if (!heading) throw new Error(`Missing public content at ${route}`);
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
    writeIfChangedSafe(file.replace(/\.html$/, '.md'), result, 'utf8');
    if (route !== research.route) {
      const alternate = `<link rel="alternate" type="text/markdown" href="${route.replace(/\.html$/, '.md')}">`;
      const discovery = '<link rel="describedby" href="/llms.txt">';
      if (!html.includes(alternate)) writeIfChangedSafe(file, html.replace('</head>', `  ${alternate}\n  ${discovery}\n</head>`), 'utf8');
    }
  }
  console.log(`[markdown] ${articles.length} public articles and the research catalogue`);
}

module.exports = { buildPublicMarkdown };
