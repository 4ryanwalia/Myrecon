'use strict';
const { createDocument } = require('@mixmark-io/domino');

/* Entities and raw ampersands in the built page are parked on private characters while the article is
 * rearranged, so every word leaves exactly as it came in (the daily job searches the page for sentences). */
const AMP = '\uE000', NBSP = '\uE001';
const scratch = createDocument('<div></div>').querySelector('div');

const all = (root, selector) => Array.from(root.querySelectorAll(selector));
const kids = node => Array.from(node.childNodes).filter(child => child.nodeType === 1);
const esc = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function decode(value) {
  if (!value.includes(AMP) && !value.includes(NBSP)) return value;
  scratch.innerHTML = value.replace(/</g, '&lt;').replaceAll(AMP, '&').replaceAll(NBSP, '\u00a0');
  return scratch.textContent;
}
/** Visible text of a node, one space between words. */
const text = node => (node ? decode(node.textContent).replace(/\s+/g, ' ').trim() : '');
const words = value => (typeof value === 'string' ? value : text(value)).split(' ').filter(Boolean).length;
const count = nodes => nodes.reduce((sum, node) => sum + words(node), 0);
const num = value => value.toLocaleString('en-US');
const detach = node => { if (node && node.parentNode) node.parentNode.removeChild(node); return node; };
/** Take the children out one by one: domino leaves loose sibling links behind when a node is emptied in one go. */
const empty = node => { while (node.firstChild) node.removeChild(node.firstChild); return node; };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "1 December 2026" as a day number, or null. */
function dayNumber(value) {
  const m = /^(\d{1,2}) ([A-Z][a-z]+) (\d{4})$/.exec(value);
  return m && MONTHS.includes(m[2]) ? Date.UTC(+m[3], MONTHS.indexOf(m[2]), +m[1]) / 864e5 : null;
}

/** Cut the article out of a page. `html()` puts an article back in its place. */
function openArticle(page) {
  const from = page.indexOf('<article'), to = page.indexOf('</article>') + '</article>'.length;
  if (from < 0 || to < from) throw new Error('no article on the page');
  const source = page.slice(from, to).replaceAll('&', AMP).replaceAll('\u00a0', NBSP);
  const doc = createDocument(`<!doctype html><body>${source}</body>`);
  const close = html => page.slice(0, from) + html
    // The parser keeps <noscript> as plain text and would escape its tags.
    .replace(/<noscript>([\s\S]*?)<\/noscript>/g, (_, inner) => `<noscript>${inner.replaceAll('&lt;', '<').replaceAll('&gt;', '>')}</noscript>`)
    .replaceAll(AMP, '&').replaceAll(NBSP, '\u00a0') + page.slice(to);
  return { doc, article: doc.querySelector('article'), close };
}

module.exports = { all, kids, esc, text, words, count, num, detach, empty, MONTHS, dayNumber, openArticle };
