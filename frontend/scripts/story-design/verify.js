'use strict';
/* Nothing a reader, a search engine or the Android app relies on may get lost when a page is redrawn.
 * Returns a list of problems; an empty list means the new page is safe to publish. */
const { createDocument } = require('@mixmark-io/domino');
const { parse } = require('./app-reader');

const LEAVES = 'h1,h2,h3,h4,p,li,td,th,dt,dd,summary,legend,label,figcaption,blockquote';
// Generic lines the new design replaces on purpose.
const DROPPED = [/^Behind the (?:reported breach|collected records)$/, /^Follow the (?:story|timeline)\b/, /^Timeline in date order; the spacing is not to scale\./];
const clean = value => value.replace(/\s+/g, ' ').trim();
const article = html => createDocument(html).querySelector('article.breach-article');
const list = (root, selector) => Array.from(root.querySelectorAll(selector));
const attempt = fn => { try { return fn(); } catch (error) { return { failed: error.message }; } };

function appView(html, url, caseFile) {
  return attempt(() => parse(html, url, caseFile));
}

function verify(before, after, { url, caseFile, quiet }) {
  const problems = [], old = article(before), now = article(after);
  if (!now) return ['the article is gone'];
  const outside = html => html.slice(0, html.indexOf('<article')) + html.slice(html.indexOf('</article>'));
  const strip = html => outside(html).replace(/<(?:link|script)\b[^>]*\/assets\/(?:css|js)\/story-(?:line|folder)\.[^>]*>(?:<\/script>)?\n/g, '').replace(' tf-main"', '"');
  if (strip(before) !== strip(after)) problems.push('something outside the article changed');

  const ids = new Set(list(now, '[id]').map(n => n.id));
  if (ids.size !== list(now, '[id]').length) problems.push('an id is used twice');
  for (const node of list(old, '[id]')) if (!ids.has(node.id) && !(quiet && node.closest('.bx-check'))) problems.push(`id lost: ${node.id}`);
  const hrefs = new Set(list(now, 'a[href]').map(a => a.getAttribute('href')));
  for (const a of list(old, 'a[href]')) if (!hrefs.has(a.getAttribute('href')) && !a.classList.contains('story-jump') && !(quiet && (a.closest('.bx-check') || /^#cfEmail$/.test(a.getAttribute('href'))))) problems.push(`link lost: ${a.getAttribute('href')}`);
  const everyId = new Set(list(createDocument(after), '[id]').map(n => n.id));
  for (const href of hrefs) if (href.startsWith('#') && !everyId.has(href.slice(1))) problems.push(`dead jump: ${href}`);

  const has = clean(now.textContent);
  for (const node of list(old, LEAVES)) {
    if (quiet && node.closest('form.bx-check')) continue;
    const value = clean(node.textContent);
    if (!value || has.includes(value) || DROPPED.some(re => re.test(value))) continue;
    // A container whose pieces moved apart is fine as long as each text in it is still there.
    const texts = []; (function walk(n) { for (const c of Array.from(n.childNodes)) c.nodeType === 3 ? texts.push(clean(c.data)) : c.nodeType === 1 && c.localName !== 'svg' && walk(c); })(node);
    for (const t of texts) if (t && !has.includes(t)) problems.push(`text lost: ${t.slice(0, 80)}`);
  }
  for (const img of list(old, 'img')) if (!list(now, 'img').some(n => n.getAttribute('src') === img.getAttribute('src'))) problems.push(`picture lost: ${img.getAttribute('src')}`);

  const a = appView(before, url, caseFile), b = appView(after, url, caseFile);
  if (!a.failed) { if (JSON.stringify(a) !== JSON.stringify(b)) problems.push('the Android app would show a different article'); }
  else if (b.failed && old.querySelector('.bx-tale')) problems.push(`the Android app cannot read it: ${b.failed}`);
  else if (!b.failed && !sameStory(before, b)) problems.push('the Android app would show text that is not the story');
  if (quiet && (/class="pip\b/.test(after) || now.querySelector('form.bx-check'))) problems.push('a sensitive page has Pip or an email check');
  return problems;
}

/** A long case file the app could not open before: what it now reads must be the story's own blocks, all of them, once. */
function sameStory(before, view) {
  const tale = article(before).querySelector('.bx-tale'), expected = [];
  for (const n of Array.from(tale.children)) {
    if (['H2', 'H3', 'P', 'BLOCKQUOTE'].includes(n.tagName)) expected.push(clean(n.textContent));
    else if (/^[OU]L$/.test(n.tagName)) for (const li of Array.from(n.children)) expected.push(clean(li.textContent));
    else if (n.classList.contains('bx-tl')) for (const li of list(n, '.bx-tl-list li')) expected.push(clean(li.textContent));
  }
  const credit = clean(tale.querySelector('p').textContent), story = view.chapters.filter(c => c.title !== 'Questions people ask');
  const got = story.flatMap(c => [c.title, ...c.blocks.map(b => b.kind === 'Milestone' ? b.prefix + b.text : b.text)]);
  const flat = values => values.join('').replace(/\s+/g, '');
  return flat(got) === flat(expected.filter(t => t !== credit));
}

module.exports = { verify, appView };
