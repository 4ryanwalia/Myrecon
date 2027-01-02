'use strict';
/* Quick-summary extractor for the unobtrusive "Summarize" button on breach and case-file pages.
 * Runs BEFORE transform.js detaches DOM nodes. Output is mounted outside .bx-tale and .bx-full-story
 * so the Android app parser (app-reader.js) and verify.js stay untouched. */
const { all, kids, esc, text } = require('./dom');

const DASH = /[\u2013\u2014]/g;
const MAX_ITEMS = 8;
const MAX_LEN = 240;

const LABEL_MAP = new Map([
  ['who', 'Who'],
  ['what', 'What'],
  ['affected', 'Affected'],
  ['how many', 'Affected'],
  ['scale', 'Affected'],
  ['people', 'Affected'],
  ['records', 'Affected'],
  ['when', 'When'],
  ['where', 'Where'],
  ['why', 'Why'],
  ['motive', 'Why'],
  ['how', 'How'],
  ['cause', 'How'],
  ['causes', 'How'],
  ['outcome', 'Outcome'],
  ['result', 'Outcome'],
  ['cost', 'Outcome'],
  ['what happened next', 'Outcome'],
]);

const cleanText = raw => String(raw || '').replace(DASH, ', ').replace(/\s+/g, ' ').trim();

function clip(raw, max = MAX_LEN) {
  const s = cleanText(raw);
  if (s.length <= max) return s;
  const parts = s.split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/).filter(Boolean);
  let out = '';
  for (const part of parts) {
    const next = out ? `${out} ${part}` : part;
    if (next.length > max) break;
    out = next;
  }
  if (out.length >= 40) return out;
  const cut = s.slice(0, max - 3);
  const space = cut.lastIndexOf(' ');
  return `${(space > 80 ? cut.slice(0, space) : cut).replace(/[,;:.\s]+$/, '')}...`;
}

function firstSentence(raw, max = MAX_LEN) {
  const s = cleanText(raw);
  if (!s) return '';
  const match = s.match(/^(.+?[.!?])(?:\s+[A-Z0-9"']|$)/);
  return clip(match ? match[1] : s, max);
}

function normLabel(raw) {
  const key = cleanText(raw).toLowerCase().replace(/[:.]+$/, '').trim();
  return LABEL_MAP.get(key) || '';
}

/** Find the first factual paragraph immediately under an h2#id before the next h2. */
function sectionFirstParagraph(article, id) {
  const h2 = article.querySelector(`h2#${id}`);
  if (!h2) return '';
  for (let n = h2.nextElementSibling; n && n.tagName !== 'H2'; n = n.nextElementSibling) {
    if (n.tagName === 'P' && !n.classList.contains('bx-check-note')) {
      const value = text(n);
      if (value) return firstSentence(value);
    }
  }
  return '';
}

/** Extract from an explicit <h3>The short answers</h3> followed by a <ul>. */
function fromShortAnswers(article) {
  const heading = all(article, 'h3').find(h => /short answers/i.test(text(h)));
  if (!heading) return [];
  const ul = heading.nextElementSibling;
  if (!ul || ul.tagName !== 'UL') return [];
  const items = [];
  for (const li of kids(ul)) {
    if (li.tagName !== 'LI') continue;
    const strong = kids(li)[0];
    if (!strong || strong.tagName !== 'STRONG') continue;
    const label = normLabel(text(strong));
    if (!label) continue;
    const whole = text(li);
    const prefix = text(strong);
    const body = whole.startsWith(prefix) ? whole.slice(prefix.length) : whole;
    const cleaned = clip(body.replace(/^[:\s-]+/, ''));
    if (cleaned) items.push({ label, text: cleaned });
  }
  return items;
}

function fromCaseFile(article) {
  const facts = new Map();
  for (const row of all(article, '.cf-facts .cf-fact')) {
    const dt = row.querySelector('dt');
    const dd = row.querySelector('dd');
    if (dt && dd) facts.set(cleanText(text(dt)).toLowerCase(), cleanText(text(dd)));
  }
  const get = (...keys) => keys.map(k => facts.get(k)).find(Boolean) || '';
  const kicker = text(article.querySelector('.kicker'));
  const kickerParts = kicker.split(/\s*[·|]\s*/).filter(Boolean);
  const h1 = cleanText(text(article.querySelector('h1')));
  const exposedEl = article.querySelector('.cf-exposed');
  const exposedText = exposedEl ? cleanText(text(exposedEl).replace(/^What was exposed:\s*/i, '')) : '';

  const occurred = get('occurred', 'incident', 'date');
  const disclosed = get('disclosed', 'reported', 'public');
  let when = '';
  if (occurred && disclosed) when = `Occurred: ${occurred}. Disclosed: ${disclosed}.`;
  else when = occurred || disclosed;

  const actor = get('who', 'actor', 'attributed to', 'attacker');
  const who = actor
    ? clip(`${h1.split(':')[0]}. Attributed to: ${actor}.`)
    : clip(h1.split(':')[0]);

  const rows = [
    ['Who', who],
    ['What', clip(exposedText)],
    ['Affected', clip(get('records', 'affected', 'people affected', 'scale', 'size'))],
    ['When', clip(when)],
    ['Where', kickerParts.length > 1 ? clip(kickerParts.slice(1).join(', ')) : sectionFirstParagraph(article, 'story')],
    ['Why', sectionFirstParagraph(article, 'motive')],
    ['How', clip(get('entry point', 'vector', 'how it happened', 'cause') || sectionFirstParagraph(article, 'how'))],
    ['Outcome', clip(get('cost', 'fine', 'penalty', 'outcome') || sectionFirstParagraph(article, 'outcome'))],
  ];
  return rows.filter(([, value]) => value).map(([label, value]) => ({ label, text: value }));
}

function fromBreach(article) {
  const h1 = cleanText(text(article.querySelector('h1')));
  const lead = text(article.querySelector('p.lead'));
  const firstStory = sectionFirstParagraph(article, 'story');
  const who = lead ? clip(firstSentence(lead)) : (h1 ? clip(`${h1}. ${firstStory}`) : firstStory);

  const exposureLabels = all(article, '.story-exposure details summary')
    .map(s => cleanText(text(s.firstChild)))
    .filter(Boolean);
  let recordExposed = '';
  let domain = '';
  for (const row of all(article, '.bx-record tbody tr')) {
    const th = cleanText(text(row.querySelector('th, td:first-child'))).toLowerCase();
    const td = cleanText(text(row.querySelector('td:last-child')));
    if (!recordExposed && /exposed|data class/i.test(th)) recordExposed = td;
    if (!domain && /domain|website|service/i.test(th)) domain = td;
  }
  const what = exposureLabels.length ? clip(exposureLabels.join(', ')) : clip(recordExposed);

  const stat = article.querySelector('.bx-stats .bx-stat');
  const affected = stat
    ? clip(`${cleanText(text(stat.querySelector('b')))} ${cleanText(text(stat.querySelector('span')))}`)
    : '';

  const tlDates = all(article, '.bx-tl-list b').map(b => cleanText(text(b))).filter(Boolean);
  let when = '';
  if (tlDates.length >= 2) when = `First dated event: ${tlDates[0]}. Latest listed: ${tlDates[tlDates.length - 1]}.`;
  else if (tlDates.length === 1) when = tlDates[0];
  else {
    const meta = cleanText(text(article.querySelector('.bx-head .meta')));
    if (meta) when = clip(meta, 180);
  }

  const where = domain ? clip(domain) : firstStory;
  const why = sectionFirstParagraph(article, 'motive');
  const how = sectionFirstParagraph(article, 'how');
  const outcome = sectionFirstParagraph(article, 'outcome');

  const rows = [
    ['Who', who],
    ['What', what],
    ['Affected', affected],
    ['When', clip(when)],
    ['Where', clip(where)],
    ['Why', why],
    ['How', how],
    ['Outcome', outcome],
  ];
  return rows.filter(([, value]) => value).map(([label, value]) => ({ label, text: value }));
}

function extractSummary(article, { caseFile = false } = {}) {
  const direct = fromShortAnswers(article);
  const picked = direct.length >= 4 ? direct : (caseFile ? fromCaseFile(article) : fromBreach(article));
  const seen = new Set();
  const out = [];
  for (const item of picked) {
    const key = item.label.toLowerCase();
    if (!item.text || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

function renderSummaryPanel(items, { prefix, id }) {
  if (!items || !items.length) return '';
  const rows = items
    .map(item => `<div><dt>${esc(item.label)}</dt><dd>${esc(item.text)}</dd></div>`)
    .join('');
  return `<aside class="${prefix}-tldr" id="${id}" hidden aria-label="Quick summary" tabindex="-1"><div class="${prefix}-tldr-head"><p class="${prefix}-tldr-h">Quick summary</p><button type="button" class="${prefix}-tldr-x" data-tldr-close aria-label="Close summary">Close</button></div><dl class="${prefix}-tldr-list">${rows}</dl></aside>`;
}

module.exports = { extractSummary, renderSummaryPanel };
