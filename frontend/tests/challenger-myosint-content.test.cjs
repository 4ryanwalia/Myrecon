const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function listHtml(dir) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full)
    .filter((f) => f.endsWith('.html'))
    .sort()
    .map((f) => path.join(full, f));
}

function stripTagsAndCode(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|code|pre|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ');
}

test('REGRESSION (Gate 2): zero NotebookLM chat meta-offers, emoji prompts, workspace references, or citation ranges in content sources', () => {
  const contentDirs = [
    'content/blog',
    'content/breach-stories',
    'content/breaches',
    'content/case-files',
  ];
  const artifactPattern =
    /(?:would you like|if you(?:'|\u2019)(?:d like|re continuing|re building)|want me to|should i (?:draft|write|expand|add|combine|continue)|i can (?:combine|draft|expand|continue|assemble|put together)|all three parts of|in (?:this|the) notebook|loaded in (?:this|the) notebook|[\u{1F300}-\u{1FAFF}]|\[\d+(?:\s*[\u2013\u2014,-]\s*\d+)+\])/giu;

  const offenders = [];
  for (const dir of contentDirs) {
    for (const file of listHtml(dir)) {
      const rel = path.relative(ROOT, file).replace(/\\/g, '/');
      const raw = fs.readFileSync(file, 'utf8');
      const text = stripTagsAndCode(raw);
      for (const match of text.matchAll(artifactPattern)) {
        const idx = match.index;
        offenders.push(`${rel}: ${match[0]} -> ${text.slice(Math.max(0, idx - 30), idx + 80).trim()}`);
      }
    }
  }
  assert.deepEqual(offenders, [], 'Residual NotebookLM chat/citation/emoji artifacts found in content sources');
});

test('REGRESSION (Gate 2): cross-page #anchor links targeting /blog/*.html resolve to existing heading/element IDs', () => {
  const builtBlogDir = path.join(ROOT, 'blog');
  const blogIds = new Map();
  for (const file of listHtml('blog')) {
    const slug = path.basename(file);
    const html = fs.readFileSync(file, 'utf8');
    const ids = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]));
    blogIds.set(slug, ids);
  }

  const scanDirs = ['.', 'blog', 'guides', 'find', 'privacy', 'templates', 'videos', 'vs', 'research', 'breaches', 'breaches/case-files'];
  const scanFiles = scanDirs.flatMap((d) => listHtml(d));

  const broken = [];
  for (const file of scanFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const html = fs.readFileSync(file, 'utf8');
    for (const match of html.matchAll(/href=["'](?:https:\/\/www\.(?:myrecon\.xyz|myosintapp\.com))?\/blog\/([^"'#?]+)#([^"']+)["']/gi)) {
      const targetSlug = match[1];
      const fragment = match[2];
      const ids = blogIds.get(targetSlug);
      if (!ids) {
        broken.push(`${rel} -> /blog/${targetSlug}#${fragment} (target file missing)`);
      } else if (!ids.has(fragment)) {
        broken.push(`${rel} -> /blog/${targetSlug}#${fragment} (missing #id)`);
      }
    }
  }
  assert.deepEqual(broken, [], 'Broken cross-page #anchor links pointing to /blog/*.html');
});

test('REGRESSION (Gate 2): breach editorial takes and stories do not overflow 390px mobile viewports via unbreakable raw tokens', () => {
  const breachCss = fs.readFileSync(path.join(ROOT, 'assets/css/breach-story.css'), 'utf8');
  const mainCss = fs.readFileSync(path.join(ROOT, 'assets/css/styles.css'), 'utf8');
  const wrapsEditorial = /\.bx-editorial[\s\S]*?overflow-wrap:\s*anywhere/i.test(mainCss + '\n' + breachCss);
  const wrapsTaleP = /\.bx-tale\s+p[\s\S]*?overflow-wrap:\s*anywhere/i.test(breachCss) || /\.bx-tale\b[^}]*overflow-wrap:\s*anywhere/i.test(breachCss);

  const offenders = [];
  for (const dir of ['content/breaches', 'content/breach-stories']) {
    for (const file of listHtml(dir)) {
      const rel = path.relative(ROOT, file).replace(/\\/g, '/');
      const isEditorial = dir === 'content/breaches';
      if ((isEditorial && wrapsEditorial) || (!isEditorial && wrapsTaleP)) continue;
      const html = fs.readFileSync(file, 'utf8')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, ' ')
        .replace(/<[^>]+>/g, ' ');
      const longTokens = html.split(/\s+/).filter((w) => w.length > 34);
      if (longTokens.length) {
        offenders.push(`${rel}: ${longTokens.slice(0, 3).join(', ')}`);
      }
    }
  }
  assert.deepEqual(offenders, [], 'Unwrapped long tokens in breach content cause 390px mobile horizontal overflow');
});
