'use strict';
// The redesigned breach and case-file pages. Runs on the built site, before or after the design step:
// the step is always tried again here on the page as it was built without it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run, redraw, REDRAWN } = require('../scripts/story-design');
const rollout = require('../scripts/story-design/rollout');
const sensitive = require('../scripts/story-design/sensitive-cases');
const { appView } = require('../scripts/story-design/verify');

const root = path.resolve(__dirname, '..');
const built = (dir, slug) => path.join(root, dir, `${slug}.html`);
// The publish script tests a tree that still carries the MyRecon address; the reader checks the canonical link.
const read = file => fs.readFileSync(file, 'utf8').replace(/(rel="canonical" href=")https:\/\/[^/"]+/, '$1https://www.myosintapp.com');
const MYOSINT = process.env.SITE_VARIANT === 'myosint';
const plain = html => !REDRAWN.test(html);

test('the rollout names pages that exist', () => {
  for (const [dir, slugs] of [['breaches', rollout.breaches], ['breaches/case-files', rollout.cases]]) {
    if (slugs !== 'all') for (const slug of slugs) assert.ok(fs.existsSync(built(dir, slug)), `${dir}/${slug}`);
  }
  for (const slug of sensitive.keys()) assert.ok(fs.existsSync(built('breaches/case-files', slug)), `sensitive case file ${slug} does not exist`);
});

test('every breach and case file can take the new design without losing anything', () => {
  for (const [dir, caseFile] of [['breaches', false], ['breaches/case-files', true]]) {
    for (const file of fs.readdirSync(path.join(root, dir)).filter(name => name.endsWith('.html') && name !== 'index.html')) {
      const html = read(path.join(root, dir, file));
      if (!html.includes('class="article breach-article') || !plain(html)) continue;
      const { page, problems } = redraw(html, { slug: file.slice(0, -5), caseFile });
      assert.deepEqual(problems, [], `${dir}/${file}`);
      assert.ok(!/adsbygoogle/.test(page) || /adsbygoogle/.test(html), `${file} gained an ad`);
    }
  }
});

test('only the pages in the rollout change, and a second run changes nothing', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'story-design-'));
  try {
    const pages = ['breaches/vail', 'breaches/hathway', 'breaches/case-files/att-2024', 'breaches/case-files/equifax-2017'].map(p => `${p}.html`).filter(p => plain(read(path.join(root, p))));
    fs.mkdirSync(path.join(tmp, 'breaches/case-files'), { recursive: true });
    for (const page of pages) fs.writeFileSync(path.join(tmp, page), read(path.join(root, page)));
    const chosen = { breaches: new Set(['vail']), cases: new Set(['att-2024']) };
    run(tmp, chosen);
    const once = pages.map(page => read(path.join(tmp, page)));
    pages.forEach((page, i) => assert.equal(once[i] !== read(path.join(root, page)), /vail|att-2024/.test(page), page));
    assert.deepEqual(run(tmp, chosen).done, []);
    pages.forEach((page, i) => assert.equal(read(path.join(tmp, page)), once[i]));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('the Android app reads the whole long case file, and no labels of ours', () => {
  const file = built('breaches/case-files', 'att-2024'), html = read(file), url = 'https://www.myosintapp.com/breaches/case-files/att-2024.html';
  const view = appView(plain(html) ? redraw(html, { slug: 'att-2024', caseFile: true }).page : html, url, true);
  assert.equal(view.failed, undefined);
  assert.equal(view.chapters.length, 6);
  assert.equal(view.chapters.at(-1).title, 'Questions people ask');
  assert.ok(view.sources.length >= 19);
  const all = view.chapters.flatMap(chapter => chapter.blocks.map(block => block.text)).join('\n');
  assert.doesNotMatch(all, /Sheet \d|printed one to a line|min left|\d headings|Researched and written by/);
});

test('sensitive pages get no Pip, no email form and no invitation to check', () => {
  const file = built('breaches/case-files', 'medibank-2022'), html = read(file);
  const page = plain(html) ? redraw(html, { slug: 'medibank-2022', caseFile: true }).page : html;
  const article = page.slice(page.indexOf('<article'), page.indexOf('</article>'));
  assert.doesNotMatch(article, /class="pip\b|<form|href="#cfEmail"|<input/);
  assert.match(article, /There is no email check on this page/);
});

test('redrawn pages include the Summarize button and populated quick summary panel', () => {
  const targets = [
    ['breaches/vail.html', false, 'nl-tldr'],
    ['breaches/hathway.html', false, 'nl-tldr'],
    ['breaches/case-files/att-2024.html', true, 'tf-tldr'],
    ['breaches/case-files/equifax-2017.html', true, 'tf-tldr'],
    ['breaches/case-files/medibank-2022.html', true, 'tf-tldr'],
  ];
  for (const [rel, caseFile, id] of targets) {
    const html = read(path.join(root, rel));
    const page = plain(html) ? redraw(html, { slug: path.basename(rel, '.html'), caseFile }).page : html;
    assert.ok(page.includes(`data-tldr`) && page.includes(`id="${id}"`), `${rel} missing summarize button or panel`);
    const panel = page.slice(page.indexOf(`id="${id}"`), page.indexOf('</aside>', page.indexOf(`id="${id}"`)));
    const rows = (panel.match(/<dt>/g) || []).length;
    assert.ok(rows >= 4, `${rel} summary panel only had ${rows} rows`);
  }
});

test('the MyOSINT build has the new pages with fingerprinted files', { skip: !MYOSINT }, () => {
  for (const [dir, slugs, marker] of [['breaches', rollout.breaches, 'class="nl-hero"'], ['breaches/case-files', rollout.cases, 'class="tf-book"']]) {
    const names = slugs === 'all'
      ? fs.readdirSync(path.join(root, dir)).filter(name => name.endsWith('.html') && name !== 'index.html').map(name => name.slice(0, -5))
      : [...slugs];
    for (const slug of names) {
      const html = read(built(dir, slug));
      if (!html.includes('class="article breach-article')) continue;
      assert.ok(html.includes(marker), `${dir}/${slug} kept its old design`);
    }
  }
});
