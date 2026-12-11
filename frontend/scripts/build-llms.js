/* Keep the optional llms.txt navigation aligned with published canonical pages.
 * This convention is not a search ranking or AI recommendation requirement.
 * Run after generating the blog and public Markdown downloads.
 */
const fs = require('node:fs');
const path = require('node:path');
const { toUrlPath, fileForUrl, htmlRewrites, validDate, attribute, collectEntries, decodeHtml } = require('./build-sitemap.js');
let writeIfChangedSafe;
try { ({ writeIfChangedSafe } = require('./safe-fs.js')); } catch {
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

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://www.myrecon.xyz';
const SITE_VARIANT = (process.env.SITE_VARIANT || '').trim().toLowerCase();
const START = '<!-- BEGIN GENERATED BLOG LINKS -->';
const END = '<!-- END GENERATED BLOG LINKS -->';
const DIRECTORY = '<!-- GENERATED PAGE DIRECTORY -->';
const markdownLabel = value => String(value).replace(/[\r\n]+/g, ' ').replace(/([\\\[\]])/g, '\\$1');

function normalizeInternalLinks(markdown, root = ROOT) {
  const configPath = path.join(root, 'vercel.json');
  const config = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {};
  const rewrites = htmlRewrites(config, root);
  const redirects = new Map();
  for (const rule of config.redirects || []) {
    if (rule.source.includes(':') || rule.has || rule.missing) continue;
    try {
      const dest = new URL(rule.destination, SITE);
      if (dest.origin === SITE) redirects.set(rule.source, dest.pathname);
    } catch { /* Ignore invalid redirect targets. */ }
  }
  return markdown.replace(/\]\((https:\/\/(?:www\.)?myrecon\.xyz[^)\s]*)\)/g, (match, href) => {
    const url = new URL(href);
    const visited = new Set();
    while (redirects.has(url.pathname)) {
      if (visited.has(url.pathname)) throw new Error(`llms.txt redirect loop: ${href}`);
      visited.add(url.pathname);
      url.pathname = redirects.get(url.pathname);
    }
    const file = fileForUrl(url.pathname, root) || rewrites.get(url.pathname);
    if (file) {
      const canonical = toUrlPath(file, fs.readFileSync(file, 'utf8'), root);
      if (!canonical) throw new Error(`llms.txt invalid canonical: ${href}`);
      url.pathname = canonical;
    } else if (!fs.existsSync(path.resolve(root, `.${url.pathname}`))) {
      throw new Error(`llms.txt missing linked resource: ${href}`);
    }
    return `](${SITE}${url.pathname}${url.search}${url.hash})`;
  });
}

function publicBlogArticles(root = ROOT) {
  const source = path.join(root, 'content', 'blog');
  if (!fs.existsSync(source)) return [];
  const records = [];
  for (const filename of fs.readdirSync(source).filter(name => name.endsWith('.html')).sort()) {
    const raw = fs.readFileSync(path.join(source, filename), 'utf8');
    const match = raw.match(/^\s*<!--\s*(\{[\s\S]*?\})\s*-->/);
    if (!match) throw new Error(`${filename}: missing article metadata for llms.txt`);
    const meta = JSON.parse(match[1]);
    if (meta.siteVariant && meta.siteVariant !== SITE_VARIANT) continue;
    const file = path.join(root, 'blog', filename);
    if (!fs.existsSync(file)) throw new Error(`${filename}: build the blog before llms.txt`);
    const html = fs.readFileSync(file, 'utf8');
    const excluded = [...html.matchAll(/<meta\b[^>]*>/gi)].some(([tag]) =>
      /^(?:robots|googlebot|bingbot|applebot)$/i.test(attribute(tag, 'name') || '') && /\b(?:noindex|none)\b/i.test(attribute(tag, 'content') || ''));
    if (excluded) continue;
    const route = toUrlPath(file, html, root);
    if (!route || fileForUrl(route, root) !== file) throw new Error(`${filename}: article must have its own local canonical`);
    if (!meta.headline || !meta.description) throw new Error(`${filename}: article headline and description are required`);
    records.push({ file, route, title: meta.headline, description: String(meta.description).replace(/\s+/g, ' ').trim(), date: validDate(meta.dateModified) });
  }
  return records.sort((a, b) => b.date.localeCompare(a.date) || a.route.localeCompare(b.route));
}

function buildLlms(root = ROOT) {
  const target = path.join(root, 'llms.txt');
  const aliasTarget = path.join(root, 'llm.txt');
  const original = fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n').split(DIRECTORY)[0].trimEnd() + '\n';
  const begin = original.indexOf(START);
  const finish = original.indexOf(END);
  if (begin < 0 || finish < begin || original.indexOf(START, begin + START.length) >= 0 || original.indexOf(END, finish + END.length) >= 0) {
    throw new Error('llms.txt needs exactly one ordered generated blog-links block');
  }
  const links = publicBlogArticles(root).map(article => {
    const markdownRoute = article.route.replace(/\.html$/, '.md');
    const alternate = fs.existsSync(article.file.replace(/\.html$/, '.md')) ? ` [Markdown](${SITE}${markdownRoute})` : '';
    return `- [${markdownLabel(article.title)}](${SITE}${article.route}): ${article.description}${alternate}`;
  });
  const curated = normalizeInternalLinks(original.slice(0, begin + START.length) + '\n' + links.join('\n') + '\n' + original.slice(finish), root);
  const linked = new Set([...curated.matchAll(/\]\((https:\/\/www\.myrecon\.xyz[^)\s]*)\)/g)].map(match => match[1]));
  const configPath = path.join(root, 'vercel.json');
  const rewrites = htmlRewrites(fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {}, root);
  const { entries } = collectEntries({ root, gitDateFor: () => '' });
  const remaining = entries.filter(({ url }) => !linked.has(SITE + url)).map(({ url }) => {
    const file = fileForUrl(url, root) || rewrites.get(url);
    const title = fs.readFileSync(file, 'utf8').match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)[1];
    return `- [${markdownLabel(decodeHtml(title.trim()))}](${SITE}${url})`;
  });
  const next = remaining.length ? `${curated.trimEnd()}\n\n${DIRECTORY}\n## More public pages\n\n${remaining.join('\n')}\n` : curated;
  writeIfChangedSafe(target, next, 'utf8');
  writeIfChangedSafe(aliasTarget, next, 'utf8');
  console.log(`[llms] ${links.length} article links; llms.txt and llm.txt navigation refreshed`);
  return next;
}

if (require.main === module) buildLlms();
module.exports = { normalizeInternalLinks, publicBlogArticles, buildLlms };
