'use strict';
/* THE LINE: a breach story as a railway line from the first event to "You".
 * The map, the signs, the times, the distances between dates and the lit windows are all worked out from
 * the page's own headings, word counts, dates and record. Nothing is written for one page.
 *
 * Inside .bx-tale the Android app reads every p, h2, h3, list, quote and timeline (see ../app-reader.js).
 * So labels made here are <span> or sit in <figure>, and blocks brought in from elsewhere on the page sit in
 * an <aside>. The credit line stays first and the sources stay last; CSS only moves the credit on screen. */
const { all, kids, esc, text, words, count, num, detach, MONTHS, dayNumber, openArticle } = require('../dom');
const { pipSvg } = require('../pip');
const { svgIcon, bag, trains } = require('./art');
const { extractSummary, renderSummaryPanel } = require('../summary');

const WPM = 220;
const H = node => (node ? node.outerHTML : '');
const mins = w => Math.max(1, Math.round(w / WPM));
const time = w => (w < 165 ? `${Math.max(10, Math.round(w / WPM * 6) * 10)} sec` : `${mins(w)} min`);
const days = n => `${num(n)} day${n === 1 ? '' : 's'}`;
const SHORT = { story: 'What happened', how: 'How', motive: 'Why', outcome: 'What happened next', prevention: 'Prevention' };
const LINE = { story: 'a', how: 'b', motive: 'c', outcome: 'd', prevention: 'e' };

/* ---------- dates at their real distance: dots sit on the page's own line, labels are evenly spaced ---------- */
function timeline(fig) {
  const lis = all(fig, '.bx-tl-list li'), dates = lis.map(li => dayNumber(text(li.querySelector('b'))));
  if (lis.length < 2 || dates.some(d => d === null) || dates.some((d, i) => i && d < dates[i - 1])) return null;
  const rows = value => value.split(' ').reduce(([n, used], w) => (used + w.length + 1 > 22 ? [n + 1, w.length] : [n, used + w.length + 1]), [1, -1])[0];
  const height = lis.map((li, i) => {
    const date = text(li.querySelector('b')), gap = i ? days(dates[i] - dates[i - 1]).length + 6 : 0;
    return 50 + rows(text(li).slice(date.length).trim()) * 23 + (date.length * 8.9 + gap * 6.9 > 208 ? 24 : 0);
  });
  const y = []; let total = 12;
  for (const h of height) { y.push(total); total += h; }
  const gaps = dates.slice(1).map((d, i) => d - dates[i]), some = gaps.filter(Boolean).sort((a, b) => a - b), median = some[(some.length - 1) >> 1] || 1;
  const broken = gaps.map(g => some.length > 1 && g > 6 * median), span = y[y.length - 1] - y[0];
  const drawn = gaps.reduce((sum, g, i) => sum + (broken[i] ? 0 : g), 0) || 1;
  const scale = (span - broken.filter(Boolean).length * 64) / drawn, at = [y[0]];
  gaps.forEach((g, i) => at.push(at[i] + (broken[i] ? 64 : g * scale)));
  const unit = [[1, 'day'], [7, 'week'], [30.44, 'month'], [365.25, 'year']].find(([d]) => d * scale >= 5) || [365.25, 'year'];
  const side = y.map((v, i) => (Math.abs(v - at[i]) < 3 ? 0 : Math.sign(v - at[i])));
  let lead = '', dots = '', ticks = '', cut = '';
  for (let i = 0; i < y.length;) {
    let j = i; while (j < y.length && side[j] === side[i]) j++;
    for (let q = i; q < j; q++) {
      const d = side[i], n = d > 0 ? j - 1 - q : q - i, x = 32 + Math.min(n, 5) * 10, c = Math.min(8, Math.abs(y[q] - at[q]) / 2), a = at[q].toFixed(1);
      lead += d ? `M0 ${a}H${x - c}L${x} ${(at[q] + d * c).toFixed(1)}V${(y[q] - d * c).toFixed(1)}L${x + c} ${y[q]}H92` : `M0 ${a}H92`;
    }
    i = j;
  }
  for (const v of at) dots += `<circle class="dot" cx="0" cy="${v.toFixed(1)}" r="7"/>`;
  gaps.forEach((g, i) => {
    if (broken[i]) { const m = (at[i] + at[i + 1]) / 2; for (const k of [3, 13]) cut += `<path class="cut" d="M-14 ${(m + k).toFixed(1)}l9-10 9 10 9-10"/>`; }
    else for (let q = unit[0]; q < g - .01; q += unit[0]) ticks += `M-9 ${(at[i] + q * scale).toFixed(1)}h18`;
  });
  const rem = v => `${+(v / 16).toFixed(3)}rem`;
  lis.forEach((li, i) => {
    li.setAttribute('style', `min-height:${rem(height[i])}`);
    if (i) li.querySelector('b').setAttribute('data-gap', gaps[i - 1] ? `${days(gaps[i - 1])} later` : 'the same day');
  });
  const rest = text(fig.querySelector('figcaption')).replace(/^Timeline in date order; the spacing is not to scale\.\s*/, '');
  return `<figure class="bx-tl nl-tl"><p class="nl-k">The dates, at their real distance</p><div class="nl-tl-in"><svg aria-hidden="true" focusable="false" viewBox="-16 0 110 ${total}" style="width:6.875rem;height:${rem(total)}"><path class="lead" d="${lead}"/><path class="tick" d="${ticks}"/>${cut}${dots}</svg>${H(fig.querySelector('.bx-tl-list'))}</div><figcaption>${ticks ? `One notch on the line is one ${unit[1]}.` : 'Stops are placed by the number of days between them.'}${cut ? ' A break in the track is a gap too long to draw.' : ''} ${esc(rest)}</figcaption></figure>`;
}

/* ---------- route map: rows of line, one colour per part, a tick per section heading ---------- */
function routeMap(parts, you, ask, quiet) {
  const need = p => Math.max(p.short.length * 7.7 + 16, 84), total = parts.reduce((sum, p) => sum + p.words, 0) || 1;
  const rows = [[]]; let used = 0;
  for (const p of parts) {
    const row = rows[rows.length - 1];
    if ((row.length && used + need(p) > 292) || row.length === 2) { rows.push([]); used = 0; }
    rows[rows.length - 1].push(p); used += Math.max(need(p), Math.min(200, p.words / total * 420));
  }
  rows.push([you]);
  let under = '', over = '', hit = '', x = 34, y = 34, dir = 1;
  rows.forEach((row, r) => {
    const last = r === rows.length - 1, room = Math.abs((dir > 0 ? 326 : 34) - x), sum = row.reduce((n, p) => n + p.words + 200, 0);
    const width = row.map(p => room * (p.words + 200) / sum);
    if (row.length === 2) { width[0] = Math.min(Math.max(width[0], need(row[0])), room - need(row[1])); width[1] = room - width[0]; }
    row.forEach((p, i) => {
      const x0 = x, y0 = y, x1 = x + dir * (last ? 150 : width[i]); let d = `M${x0} ${y0}`;
      if (i) { y += 14; d += `l${dir * 14} 14`; }
      d += `H${x1}`;
      const from = x0 + dir * (i ? 24 : 12), left = Math.min(from, x1), right = Math.max(from, x1); let ticks = '';
      p.listed.forEach((stop, j) => {
        const tx = from + (x1 - dir * 12 - from) * (j + 1) / (p.listed.length + 1);
        if (stop.express) over += `<circle class="st" cx="${tx.toFixed(1)}" cy="${y}" r="5"/>`; else ticks += `M${tx.toFixed(1)} ${y - 9}v5`;
      });
      const turn = !last && i === row.length - 1, next = turn ? y + 66 : y;
      if (turn) d += `l${dir * 14} 14V${next - 14}l${-dir * 14} 14`;
      under += `<g class="ln l-${p.line}"><path class="p" d="${d}"/><path class="tk" d="${ticks}"/></g>`;
      if (i || r) over += `<circle class="ix" cx="${x0}" cy="${y0}" r="7.5"/>`;
      if (!last) hit += `<a href="#${p.id}"><rect x="${left - 4}" y="${y - 27}" width="${right - left + 4}" height="50"/><text class="n" x="${left + 2}" y="${y - 14}">${esc(p.short)}</text><text class="m" x="${left + 2}" y="${y + 20}">${time(p.words)}</text></a>`;
      else {
        const cx = x1 + dir * 26;
        hit += `<a href="#${p.id}" aria-label="You, ${quiet ? '' : 'last stop, '}${time(p.words)}"><rect x="${Math.min(x0, cx - 26)}" y="${y - 28}" width="${Math.abs(cx - x0) + 26}" height="52"/><text class="m" x="${dir > 0 ? x0 + 14 : x1 + 6}" y="${y + 20}">${time(p.words)}${quiet ? '' : ' · last stop'}</text><circle class="you" cx="${cx}" cy="${y}" r="25"/><text class="yt" x="${cx}" y="${y + 5.5}" text-anchor="middle">You</text></a>`;
        if (ask) {
          const end = dir > 0 ? 330 : 30, tx = dir > 0 ? 200 : 18;
          under += `<path class="br" d="M${cx + dir * 26} ${y}H${end}"/>`; over += `<circle class="st" cx="${end}" cy="${y}" r="5"/>`;
          hit += `<a href="${ask.href}"><rect x="${tx - 4}" y="${y + 20}" width="140" height="44"/><text class="n u" x="${tx}" y="${y + 47}">${esc(ask.label)}</text></a>`;
        }
      }
      x = x1; y = next;
    });
    dir = -dir;
  });
  return `<svg class="nl-map" viewBox="0 0 360 ${y + (ask ? 58 : 36)}" role="group" aria-label="Route of this story">${under}<circle class="ix go" cx="34" cy="34" r="9"/>${over}${hit}</svg>`;
}

const corner = (cls, d) => `<svg class="nl-c ${cls}" viewBox="0 0 24 72" aria-hidden="true" focusable="false"><path class="t" d="${d}"/><path class="r" pathLength="1" d="${d}"/></svg>`;
const cross = (line, way) => `<div class="nl-x ${way} l-${line}" aria-hidden="true">${way === 'out' ? corner('c1', 'M0-2V12L24 36H27') + corner('c2', 'M-3 36H0L24 60V72') : corner('c1', 'M24 0V12L0 36H-3') + corner('c2', 'M27 36H24L0 60V74')}<i class="t"></i><i class="r"></i></div>`;
function train(id) {
  const pip = pipSvg({ face: 'curious', id }).replace('viewBox="0 -2 36 29.2"', 'x="6" y="8" width="32" height="27" viewBox="5.5 2.5 25 24.2"');
  return `<svg class="nl-train" viewBox="0 0 44 56" aria-hidden="true" focusable="false"><path class="tb" d="M2 15Q2 2 15 2h14q13 0 13 13v32q0 5-5 5H7q-5 0-5-5z"/><rect class="tw" x="5" y="7" width="34" height="27" rx="7"/>${pip}<path class="td" d="M4 36h36"/><circle class="th" cx="10.5" cy="44" r="3.4"/><circle class="th" cx="33.5" cy="44" r="3.4"/><path class="td" d="M17 45h10M12 54h20"/></svg>`;
}

/* ---------- a plate beside a long plain stretch: one figure, copied from the paragraph it stands next to ---------- */
const FIGURE = /(?:^|[\s(])((\$\d[\d,]*(?:\.\d+)?)(?: (million|billion))?|(\d[\d,]*(?:\.\d+)?) (percent|million|billion|GB|TB|days|hours|minutes|months|years))\b/;
// A figure somebody only claimed must not be blown up into a sign.
const UNSURE = /claim|alleg|reported|said to|suppos|disput|unverif|unconfirm|unproven|not (?:true|confirmed|known)|nobody|rumou?r|estimate|suspect/i;
function plate(value) {
  const m = UNSURE.test(value) ? null : FIGURE.exec(value);
  if (!m) return '';
  const figure = m[2] || m[4], unit = m[3] || m[5] || '', share = unit === 'percent' && parseFloat(figure);
  if (figure.length > 9 || (!unit && figure.length < 4)) return '';
  const lit = share > 0 && share <= 100 ? Math.round(share / 10) : null;
  const windows = lit === null ? '' : `<svg viewBox="0 0 100 12" focusable="false"><path class="lit" d="${Array.from({ length: lit }, (_, i) => `M${i * 10} 0h8v12h-8z`).join('')}"/><path class="off" d="${Array.from({ length: 10 - lit }, (_, i) => `M${(i + lit) * 10} 0h8v12h-8z`).join('')}"/></svg>`;
  return `<span class="nl-plate" aria-hidden="true"><b>${esc(figure)}</b>${unit ? `<i>${unit}</i>` : ''}${windows}</span>`;
}

function transform(page, { slug, sensitive = false }) {
  const { article: art, close } = openArticle(page);
  const $ = selector => art.querySelector(selector), take = selector => detach($(selector));
  const quiet = sensitive || !!$('#bxSensitive'), tale = $('.bx-tale');
  const summaryItems = extractSummary(art, { caseFile: false });
  const summaryPanel = renderSummaryPanel(summaryItems, { prefix: 'nl', id: 'nl-tldr' });

  /* pull the loose pieces */
  const nav = take('.bx-story-nav'), label = Object.fromEntries((nav ? all(nav, 'a') : []).map(a => [a.getAttribute('href').slice(1), text(a)]));
  const crumb = take('.bx-crumb'), head = take('.bx-head'), feature = take('.story-feature'), stats = take('.bx-stats'), lead = take('p.lead');
  const steps = take('.story-timeline');
  const check = $('.bx-check'), beside = check && check.nextElementSibling;
  const follow = beside && beside.matches('p.bx-check-note') ? detach(beside) : null; detach(check);
  const photo = feature && feature.querySelector('.story-photo'), opening = feature && feature.querySelector('.story-opening');
  const withHead = selector => {
    const e = $(selector); if (!e) return null;
    const h = e.previousElementSibling; detach(e);
    return { h: h && h.tagName === 'H2' ? detach(h) : null, e };
  };
  const exposure = withHead('.story-exposure'), todo = withHead('.story-checklist'), record = withHead('.bx-record-wrap'), faq = withHead('.bx-faq');
  const editorial = take('section.bx-editorial');
  const lateMeta = detach(all(head, '.meta')[1]);

  /* the parts */
  const parts = [], credit = []; let src = null, you = null;
  const part = (h2, blocks = [], wrap = false) => ({ id: h2.id || `part-${parts.length + 1}`, h2, blocks, wrap });
  if (tale) {
    let current = null;
    for (const block of kids(tale)) {
      if (block.tagName !== 'H2') { (current ? current.blocks : credit).push(block); continue; }
      current = part(block);
      if (current.id === 'story-sources') src = current; else if (current.id === 'for-you') you = current; else parts.push(current);
    }
  } else { // the page a new breach gets before its story is written
    const h = $('h2#story');
    if (h && h.parentNode === art) {
      const blocks = [];
      for (let n = h.nextElementSibling; n && !/^(H2|SECTION|DETAILS)$/.test(n.tagName); n = h.nextElementSibling) blocks.push(detach(n));
      parts.push(part(detach(h), blocks));
    }
    for (const section of all(art, '.bx-story-section')) {
      const inner = kids(detach(section)), h2 = inner.find(n => n.tagName === 'H2');
      parts.push(part(h2, inner.filter(n => n !== h2), true));
    }
  }
  if (!you) { // no "for you" chapter: the heading of the check, or of the to-do list, opens the last stop
    const h = (check && check.querySelector('h2')) || (todo && todo.h) || (exposure && exposure.h);
    if (todo && h === todo.h) todo.h = null;
    if (exposure && h === exposure.h) exposure.h = null;
    you = { id: (h && h.id) || 'you', h2: detach(h), blocks: [] };
  }

  /* stops: one per h3 */
  let stopNo = 0;
  for (const p of [...parts, you]) {
    p.intro = []; p.stops = [];
    for (const block of p.blocks) {
      if (block.tagName === 'H3') p.stops.push({ id: `stop-${++stopNo}`, h: block, label: text(block), blocks: [] });
      else (p.stops.length ? p.stops[p.stops.length - 1].blocks : p.intro).push(block);
    }
  }
  parts.forEach((p, i) => { p.line = LINE[p.id] || 'abcde'[i % 5]; p.short = label[p.id] || SHORT[p.id] || text(p.h2); });
  you.line = 'y'; you.short = 'You';
  const first = parts[0], lastPart = parts[parts.length - 1];

  /* blocks: nothing is ever added inside a paragraph or a list item */
  let since = 0, toGo = 0;
  function bars(list) {
    const items = kids(list), values = items.map(li => {
      const strong = li.firstChild && li.firstChild.nodeType === 1 && li.firstChild.tagName === 'STRONG' ? text(li.firstChild) : '';
      return /^[\d,]+$/.test(strong) ? +strong.replace(/,/g, '') : 0;
    });
    if (items.length < 2 || !values.every(v => v > 999)) return;
    const most = Math.max(...values);
    items.forEach((li, i) => { li.setAttribute('class', 'nl-len'); li.setAttribute('style', `--r:${(values[i] / most).toFixed(4)}`); });
  }
  function block(b) {
    const w = words(b), tag = b.tagName; let before = ''; toGo -= w;
    if (tag === 'P') {
      const value = text(b), inner = kids(b), strong = inner[0];
      if (inner.length === 1 && strong.tagName === 'EM' && value === text(strong) && w > 8) { b.setAttribute('class', 'nl-msg'); since = 0; return H(b); }
      if (strong && strong.tagName === 'STRONG' && strong === b.firstChild && /[.:]$/.test(text(strong))) { b.setAttribute('class', 'nl-point'); since = w; return H(b); }
      const sign = !quiet && since + w > 95 && since > 40 && w > 34 ? plate(value) : '';
      if (sign) { before = sign; since = 0; } else if (since + w > 165 && since > 70 && toGo > 300 && !/:$/.test(value)) {
        before = `<span class="nl-mile" aria-hidden="true">${mins(toGo + w)} min to ${quiet ? 'go' : 'You'}</span>`; since = 0;
      }
      since += w;
      return before + H(b);
    }
    since = 0;
    if (tag === 'BLOCKQUOTE') return `<div class="nl-loop"><svg aria-hidden="true" focusable="false"><rect class="t" pathLength="1"/><rect class="r" pathLength="1"/></svg>${H(b)}</div>`;
    if (tag === 'FIGURE' && b.classList.contains('bx-tl')) {
      const drawn = timeline(b); if (drawn) return drawn;
      all(b, 'svg').forEach(detach);
    }
    if (tag === 'UL') bars(b);
    return H(b);
  }
  const DATE = `(?:(\\d{1,2}) (${MONTHS.join('|')})\\b|(${MONTHS.join('|')}) (\\d{1,2})\\b(?!\\d))`;
  const leaf = stop => {
    if (/cite/i.test(stop.label)) return '';
    const m = new RegExp(`\\b${DATE}`).exec(stop.label) || stop.blocks.slice(0, 2).filter(b => b.tagName === 'P').map(b => new RegExp(`^(?:On |By )?${DATE}`).exec(text(b))).find(Boolean);
    return m ? `<span class="nl-leaf" aria-hidden="true"><i>${(m[2] || m[3]).slice(0, 3)}</i>${m[1] || m[4]}</span>` : '';
  };
  const stopHtml = stop => {
    since = 0;
    const open = `class="nl-stop${stop.cls ? ` ${stop.cls}` : ''}" id="${stop.id}" data-stop="${esc(stop.label)}"${stop.href ? ` data-to="${stop.href}"` : ''} data-left="${mins(Math.max(1, toGo))}"${stop.express ? ' data-x' : ''}`;
    if (stop.html) return `<aside ${open}>${stop.html}</aside>`; // brought in from elsewhere on the page
    const mark = leaf(stop); if (mark) since = -40;
    return `<div ${open}>${mark}${H(stop.h)}${stop.blocks.map(block).join('\n')}</div>`;
  };

  /* the count, as trains */
  let board = null;
  if (stats) {
    const box = stats.querySelector('.bx-stat'), m = /^(?:About |Over |More than )?([\d,]+)$/.exec(text(box.querySelector('b')));
    const unit = text(box.querySelector('span')).replace(/ in HIBP$/, '').toLowerCase(), field = m && trains(+m[1].replace(/,/g, ''));
    const drawing = !field ? '' : quiet
      ? `<svg class="nl-dots" viewBox="0 0 320 ${Math.ceil(field.n / 30) * 10.5 + 2}" aria-hidden="true" focusable="false"><path d="${Array.from({ length: field.n }, (_, i) => `M${3 + (i % 30) * 10.5} ${3 + (i / 30 | 0) * 10.5}h7v7h-7z`).join('')}"/></svg>` : field.svg;
    const scale = !field ? '' : `<p class="nl-scale">${quiet ? 'One square' : 'One lit window'} = ${num(field.unit)} ${esc(field.unit === 1 ? unit.replace('addresses', 'address') : unit)}. About ${num(field.n)} ${quiet ? 'squares' : 'are lit'}.</p>`;
    board = { id: 'numbers', label: 'The numbers', cls: 'nl-count', html: H(stats) + drawing + scale };
  }

  /* what leaked */
  let luggage = null;
  if (exposure) {
    const items = all(exposure.e, 'details');
    items.forEach((details, i) => {
      const summary = details.querySelector('summary'), kind = text(summary.firstChild), holder = art.ownerDocument.createElement('div');
      holder.innerHTML = quiet ? svgIcon(kind) : bag(kind, i); summary.insertBefore(holder.firstChild, summary.firstChild);
    });
    luggage = { id: 'what-leaked', label: 'What leaked', cls: 'nl-lug', express: true, words: words(exposure.e),
      html: `${H(exposure.h)}<p class="nl-sub">${items.length} type${items.length === 1 ? '' : 's'} of data. ${quiet ? 'Open one to read why it matters.' : 'Open a bag to see what a stranger can do with it.'}</p>${H(exposure.e)}` };
  }
  const ticket = todo && { id: 'to-do', label: quiet ? 'Your next steps' : 'Your to-do ticket', express: true, cls: 'nl-todo', words: words(todo.e),
    html: `${H(todo.h)}<div class="nl-hand">${quiet ? '' : `<div class="nl-off" aria-hidden="true">${pipSvg({ face: 'happy', id: `off-${slug}` })}</div>`}${H(todo.e)}</div>` };

  /* express stops, and the words behind every time on the page */
  const short = first && first.stops.find(s => /short answers/i.test(s.label));
  if (short) { short.express = true; short.cls = 'nl-who'; }
  you.stops.filter(s => s.blocks.some(b => b.tagName === 'OL')).slice(0, 3).forEach(s => { s.express = true; });
  const expressWords = [short, ...you.stops.filter(s => s.express)].reduce((sum, s) => sum + (s ? count(s.blocks) : 0), 0) + (luggage ? luggage.words : 0) + (ticket ? ticket.words : 0) + count(you.intro);
  for (const p of [...parts, you]) p.words = words(p.h2) + count(p.blocks);
  you.words += (ticket ? ticket.words : 0) + (faq ? words(faq.e) : 0);
  const total = [...parts, you].reduce((sum, p) => sum + p.words, 0), long = total / WPM >= 6 && expressWords < total / 2;

  /* the ride */
  toGo = total;
  const n = parts.length + 1;
  const sign = (p, i) => `<div class="nl-sign l-${p.line}"${p.h2 && p.h2.id ? '' : ` id="${p.id}"`} data-left="${mins(p === you ? you.words : toGo)}"><span class="nl-bul" aria-hidden="true">${p === you ? '<svg viewBox="0 0 24 24"><path d="M4 11.5 12 5l8 6.5V20h-5.5v-5h-5v5H4z"/></svg>' : i + 1}</span><div><span class="nl-sk">${p === you ? (quiet ? `Part ${n} of ${n}` : 'Last stop: You') : `Part ${i + 1} of ${n}`} · ${time(p.words)}</span>${H(p.h2) || '<span class="nl-h2" role="heading" aria-level="2">What this means for you</span>'}</div><span class="nl-cap" aria-hidden="true"></span></div>`;
  const run = (p, extra = '') => `<div class="nl-run${extra}">${[p.intro.length ? `<div class="nl-intro">${p.intro.map(block).join('\n')}</div>` : '', ...p.listed.map(stopHtml)].join('\n')}</div>`;
  const out = parts.map((p, i) => {
    p.listed = [...p.stops];
    if (!i && board) p.listed.unshift(board);
    if (!i && steps) { const h = steps.querySelector('h2'); p.listed.push({ id: 'dates', href: h && h.id, label: text(h) || 'The dates', cls: 'nl-steps', html: H(steps) }); }
    if (p === lastPart && luggage) p.listed.push(luggage);
    const top = (i ? cross(parts[i - 1].line, 'out') : '') + sign(p, i) + (i ? cross(p.line, 'in') : '');
    toGo -= words(p.h2); since = 0;
    return `<section class="nl-part${p.wrap ? ' bx-story-section' : ''} l-${p.line}" data-part="${esc(p.short)}" data-line="${p.line}" data-n="${i + 1}">${top}${run(p)}</section>`;
  }).join('');
  toGo = you.words; since = 0;
  you.listed = [...you.stops];
  if (ticket) { const after = you.listed.reduce((at, s, i) => (s.express ? i : at), -1); you.listed.splice(after < 0 ? you.listed.length : after + 1, 0, ticket); }
  if (check) you.listed.unshift({ id: 'check', label: check.querySelector('form,input') || check.matches('form') ? 'Email check' : 'About the email check', cls: 'nl-gate', html: H(check) + H(follow) });
  if (faq) you.listed.push({ id: 'questions', label: text(faq.h), cls: 'nl-faq', html: H(faq.h) + H(faq.e) });
  const last = `<section class="nl-part nl-you l-y" data-part="You" data-line="y" data-n="${n}" data-you>${parts.length ? cross(lastPart.line, 'out') : ''}${sign(you, n - 1)}${cross('y', 'in')}${run(you, ' nl-end')}</section>`;
  const pipway = quiet ? '' : `<div class="nl-pipway" aria-hidden="true"><div class="nl-pip">${train(`train-${slug}`)}</div></div>`;

  /* ways out. The sources close the story itself, so the app finds them; the rest follows after it. */
  const fold = list => { const size = all(list, 'li').length; return size > 8 ? `<details class="nl-more"><summary>Open all ${size} sources</summary>${H(list)}</details>` : H(list); };
  const related = [], loose = [], exits = [], rest = kids(art).filter(node => node !== tale); let sources = '';
  for (let i = 0; i < rest.length; i++) {
    if (rest[i].tagName !== 'H2' || !rest[i + 1]) { loose.push(rest[i]); continue; }
    const group = [rest[i], rest[++i]];
    while (rest[i + 1] && rest[i + 1].matches('p.bx-crumb')) group.push(rest[++i]);
    if (group[0].id === 'story-sources' || text(group[0]) === 'Sources') exits.push([H(group[0]), group.slice(1).map(fold).join(''), 'nl-src', 'Sources']);
    else related.push(`<div class="nl-change">${group.map(H).join('')}</div>`);
  }
  if (src) { src.h2.setAttribute('class', 'nl-way nl-way-a'); sources = H(src.h2) + src.blocks.map(fold).join(''); }
  if (editorial) exits.push([`<p>${quiet ? 'Our view' : 'Way out'}</p>`, H(editorial), '', 'Our take']);
  if (record) {
    const open = all(record.e, 'tbody tr').filter(row => /^Disputed or unproven/i.test(text(row.querySelector('td'))));
    open.forEach(row => row.setAttribute('class', 'nl-dis'));
    const note = open.length ? `<p class="nl-sub">${open.length === 1 ? 'One point is' : `${open.length} points are`} disputed or unproven. ${quiet ? 'They have a dashed border.' : 'The dashed track is the part nobody has settled.'}</p>` : '';
    exits.push([H(record.h), note + H(record.e), 'nl-board', 'The record']);
  }
  if (related.length) exits.push([`<p>${quiet ? 'More to read' : 'Change here'}</p>`, related.join(''), 'nl-changes', 'More to read']);
  const exitHtml = exits.map(([heading, body, cls, name], i) => `<section class="nl-exit" aria-label="${name}"><div class="nl-way"><b aria-hidden="true">${'ABCDE'[i + (src ? 1 : 0)]}</b>${heading}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 19 5M8 5h11v11"/></svg></div><div class="nl-room ${cls}">${body}</div></section>`).join('');

  /* hero, side map, strip */
  const stopLink = s => `<li><a href="#${s.href || s.id}"${s.express ? ' data-x' : ''}>${esc(s.label)}</a></li>`;
  const route = `<ol class="nl-list">${[...parts, you].map((p, i) => `<li class="l-${p.line}" data-line="${p.line}"><a class="p" href="#${p.id}"><b aria-hidden="true">${p === you ? '★' : i + 1}</b><span>${esc(p.short)}</span><small>${time(p.words)}</small></a>${p.listed.length ? `<ol>${p.listed.map(stopLink).join('')}</ol>` : ''}</li>`).join('')}</ol>`;
  const askId = Object.keys(label).find(id => /email|sensitive/i.test(id)), ask = askId && { href: `#${askId}`, label: label[askId] };
  const begin = short || luggage || you, stopsInExpress = [...parts, you].flatMap(p => p.listed).filter(s => s.express).length + 1;
  const peek = quiet ? '' : `<i class="nl-peek" aria-hidden="true">${pipSvg({ face: 'curious', id: `peek-${slug}` })}</i>`;
  const tickets = `<div class="nl-tickets"><a class="nl-tk a" href="#${(first || you).id}" data-mode="all"><b>Full story</b><span>${time(total)}, every stop</span></a>${long
    ? `<a class="nl-tk b" href="#${begin.id}" data-mode="x">${peek}<b>${quiet ? 'Short version' : 'Express'}</b><span>${time(expressWords)}, ${stopsInExpress} stops</span></a>`
    : `<a class="nl-tk b" href="#${you.id}">${peek}<b>${quiet ? 'Just my part' : 'Straight to You'}</b><span>${time(you.words)}</span></a>`}</div>`;
  const openingP = opening && opening.querySelector('p'), openingH = opening && opening.querySelector('h2');
  // The old opening repeats the first sentence of the story. It stays only where it adds something.
  const repeated = openingP && parts.some(p => p.blocks.some(b => text(b).includes(text(openingP).replace(/[.…]+$/, '').slice(0, 90))));
  const special = openingH && !/^Behind the/.test(text(openingH));
  const leadHtml = H(lead) + (special ? H(openingH) : '') + (openingP && (!repeated || !lead) ? `<p class="lead">${openingP.innerHTML}</p>` : '');
  const keepId = openingH && openingH.id && !special ? ` id="${openingH.id}"` : '';
  const sumBar = summaryPanel ? `<div class="nl-sum-bar"><button type="button" class="nl-sum-btn" data-tldr aria-expanded="false" aria-controls="nl-tldr">Summarize this breach</button></div><div class="nl-tldr-slot">${summaryPanel}</div>` : '';
  const sumMini = summaryPanel ? `<button type="button" class="nl-sum-mini" data-tldr="float" aria-expanded="false" aria-controls="nl-tldr">Summary</button>` : '';
  const hero = `<div class="nl-hero"><div class="nl-id"${keepId}>${H(crumb)}${H(head)}${leadHtml}</div><nav class="bx-story-nav nl-nav" aria-label="In this story">${routeMap(parts, you, ask, quiet)}</nav>${tickets}${sumBar}</div>`;
  const at = first || you;
  const side = `<aside class="nl-side" aria-label="Your place in this story"><div class="nl-dock"><button type="button" class="nl-here" aria-expanded="false" aria-controls="nl-route"><i aria-hidden="true">1</i><span><b>${esc(at.short)}</b><small>${time(total)} left</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg></button><a class="nl-next" href="#${at.id}"><small>Next stop</small><b>${esc(at.short)}</b></a>${sumMini}</div><nav class="nl-route" id="nl-route" aria-label="All stops">${long ? `<div class="nl-mode" role="group" aria-label="Stops"><button type="button" data-set="all" aria-pressed="true">Every stop</button><button type="button" data-set="x" aria-pressed="false">${quiet ? 'Short version' : 'Express'}</button></div>` : ''}${route}</nav></aside>`;

  const ride = `<div class="nl-ride">${out}${pipway}</div>${last}`;
  const shell = tale ? tale.cloneNode(false).outerHTML.replace(/<\/section>$/, '') : '<div class="nl-old">';
  const body = `${shell}${credit.map(H).join('')}${ride}${sources}</${tale ? 'section' : 'div'}>`;
  const cls = [art.getAttribute('class'), 'nl', quiet && 'nl-quiet', !long && 'nl-short', total < 700 && 'nl-tiny', text(head.querySelector('h1')).length > 28 && 'nl-longname'].filter(Boolean).join(' ');
  return close(`<article class="${cls}">${hero}<div class="nl-body">${side}<div class="nl-track">${body}<div class="nl-exits">${exitHtml}</div><div class="nl-tail">${H(photo)}${H(lateMeta)}${loose.map(H).join('')}</div></div></div></article>`);
}

module.exports = transform;
