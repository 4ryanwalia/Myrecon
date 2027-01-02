'use strict';
/* CASE FOLDER: a case file as a manila folder you go through sheet by sheet. Used for /breaches/case-files/.
 * Two shapes of page exist: the long one (.bx-tale) and the older one (short sections, and the full account in
 * a closed <details class="bx-full-story">).
 *
 * The Android app reads .bx-full-story and opens only div and section in it (see ../app-reader.js). So labels
 * made here are <span>, and everything laid between the story sheets is an <aside>, <figure> or link. */
const { all, kids, esc, text, words, count, num, detach, empty, MONTHS, dayNumber, openArticle } = require('../dom');
const { pipSvg } = require('../pip');
const { draw } = require('./art');
const { extractSummary, renderSummaryPanel } = require('../summary');

const WPM = 220;
const mins = w => Math.max(1, Math.round(w / WPM));
const MONTH = MONTHS.join('|');
const CLIP = '<svg class="tf-clip" viewBox="0 0 20 52" aria-hidden="true" focusable="false"><path d="M6 14v24a4.5 4.5 0 0 0 9 0V10a6.5 6.5 0 0 0-13 0v30"/></svg>';
const SHORT = { story: 'What', how: 'How', motive: 'Why', outcome: 'Next', prevention: 'Avoid', 'for-you': 'You' };
const FACE = { motive: 'puzzled', 'for-you': 'curious' };

/** A calendar leaf may only show a date its sheet is about: one in the heading, or one on the page's timeline. */
function leafDate(heading, body, known) {
  const find = value => {
    const re = new RegExp(`\\b(\\d{1,2}) (${MONTH})\\b(?: (\\d{4}))?|\\b(${MONTH}) (\\d{1,2})\\b(?!\\d)(?:,? (\\d{4}))?`, 'g');
    return Array.from(value.matchAll(re)).filter(m => !/(checked|read|updated|looked)( on)?\s*$/i.test(value.slice(0, m.index)))
      .map(m => ({ d: +(m[1] || m[5]), m: m[2] || m[4], y: m[3] || m[6] }));
  };
  return find(heading)[0] || find(body).find(x => known.some(k => k.d === x.d && k.m === x.m && (!x.y || k.y === x.y)));
}

/* ---------- the count as a pile of paper, to scale ---------- */
const LINES = 50, THICK = .0001;
function readCount(facts) {
  const fact = facts && text(facts.querySelector('dd'));
  if (!fact || /alleged|claim|initially|disputed|reported to|unverified|never|up to/i.test(fact)) return null;
  const m = /(?:about |nearly |almost )?[\d.,]*\d(?: million| billion)? (?:people|accounts|customers|users|records)/i.exec(fact);
  if (!m) return null;
  const raw = m[0].replace(/ \w+$/, ''), unit = m[0].match(/\w+$/)[0], parts = /([\d,]+(?:\.\d+)?)( million| billion)?$/i.exec(raw);
  const n = parts && parseFloat(parts[1].replace(/,/g, '')) * (/mill/i.test(parts[2]) ? 1e6 : /bill/i.test(parts[2]) ? 1e9 : 1);
  return n >= 20000 ? { n, raw, unit } : null;
}
const metres = h => (h < 1 ? `${+(h * 100).toPrecision(2)} cm` : `${h >= 100 ? Math.round(h / 10) * 10 : +h.toPrecision(2)} m`);
function pile(c) {
  const H = c.n / LINES * THICK, Q = 15, G = 172, cx = 128;
  const square = Array.from({ length: 27 }, (_, i) => [1, 2, 5][i % 3] * 10 ** (Math.floor(i / 3) - 3)).find(s => H / s <= 9);
  const px = h => h / square * Q, top = G - px(H); let pages = '', grid = '', i = 0;
  for (let y = G; y - 4.5 > top - .01; y -= 4.5, i++) pages += `M${cx - 46 + (i * 7 % 5) - 2} ${y - 4.5}h${90 + (i * 5 % 4)}v4.5h-${90 + (i * 5 % 4)}z`;
  const ref = [[.1, 'mug, 10 cm', h => `<path d="M0 0v${-h}h${h * .8}V0zM${h * .8} ${-h * .75}h${h * .25}v${h * .5}h${-h * .25}"/>`], [2, 'door, 2 m', h => `<path d="M0 0v${-h}h${h * .45}V0z"/>`], [30, 'ten floors, 30 m', h => `<path d="M0 0v${-h}h${Math.max(8, h * .4)}V0z"/>`]]
    .filter(r => px(r[0]) >= 6 && px(r[0]) < 90).sort((a, b) => Math.abs(px(a[0]) - 30) - Math.abs(px(b[0]) - 30))[0];
  const inner = pipSvg({ hands: false, face: 'curious', id: 'pile' }).replace(/^<svg[^>]*>|<\/svg>$/g, '');
  const pip = `<g transform="translate(${cx - 20} ${(top - 35.8).toFixed(1)}) scale(1.1)"><svg x="0" y="0" width="36" height="36" viewBox="0 -2 36 36" overflow="visible"><g class="pip" data-face="curious">${inner}</g></svg></g>`;
  for (let x = 10; x <= 310; x += Q) grid += `M${x} 7v165`;
  for (let y = G; y >= 7; y -= Q) grid += `M10 ${y}h300`;
  const up = Math.min(0, top - 40);
  return `<figure class="tf-graph" id="tf-count"><div><p class="tf-big">${esc(c.raw[0].toUpperCase() + c.raw.slice(1))}</p><p>${esc(c.unit)}, printed one to a line. The pile would stand about <b>${metres(H)}</b> tall.</p></div>` +
    `<svg viewBox="0 ${up.toFixed(0)} 320 ${(186 - up).toFixed(0)}" role="img" aria-label="Scale drawing of a paper pile about ${metres(H)} tall${ref ? ` beside a ${ref[1]}` : ''}"><path class="grid" d="${grid}"/><path class="pages" d="${pages}"/>${pip}` +
    (ref ? `<g class="ref" transform="translate(188 ${G})">${ref[2](px(ref[0]))}</g><text x="${Math.max(204, Math.min(232, 196 + px(ref[0])))}" y="${G - 5}">${ref[1]}</text>` : '') +
    `<path class="ground" d="M4 ${G}h312"/><path class="dim" d="M68 ${top.toFixed(1)}v${(G - top).toFixed(1)}M63 ${top.toFixed(1)}h10M63 ${G}h10"/><text x="58" y="${((G + top) / 2 + 4).toFixed(0)}" text-anchor="end">${metres(H)}</text></svg>` +
    `<figcaption>Scale: one square is ${metres(square)}. We assume ${LINES} lines on a page, one side only, and 0.1 mm a sheet. Our arithmetic, rounded.</figcaption></figure>`;
}

function transform(page, { sensitive = false }) {
  const { doc, article: art, close } = openArticle(page);
  const $ = selector => art.querySelector(selector), take = selector => detach($(selector));
  const add = (parent, ...nodes) => { for (const n of nodes) if (n) parent.appendChild(n); return parent; };
  const el = (tag, cls, html) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (html) n.innerHTML = html; return n; };
  const deco = (tag, cls, html) => { const n = el(tag, cls, html); n.setAttribute('aria-hidden', 'true'); return n; };
  const after = (ref, node) => ref.parentNode.insertBefore(node, ref.nextSibling);
  const quiet = sensitive || !!$('#bxSensitive');
  const pip = (place, face) => (quiet ? null : deco('div', `tf-pip ${place}`, pipSvg({ face, id: `pip-${place}` })));
  const tale = $('.bx-tale');
  const summaryItems = extractSummary(art, { caseFile: true });
  const summaryPanel = renderSummaryPanel(summaryItems, { prefix: 'tf', id: 'tf-tldr' });

  /* pick the pieces up */
  const crumb = take('nav.bx-crumb'), head = take('.bx-head'), feature = take('.story-feature'), lead = take('p.lead'), nav = take('.bx-story-nav');
  const facts = take('.cf-facts'), exposed = take('.cf-exposed'), steps = take('.story-timeline'), method = take('.bx-method'), follow = take('[data-breach-follow]');
  let check = take('.bx-check');
  if (quiet && check && check.tagName === 'FORM') check = noCheck(check);
  const photo = feature && feature.querySelector('figure');
  art.classList.add('tf'); if (quiet) art.classList.add('tf-quiet');
  for (const node of Array.from(art.childNodes)) if (node.nodeType === 8) detach(node);

  /** A lookup on a sensitive case would tell anyone who types an address something private about its owner. */
  function noCheck(form) {
    const field = form.querySelector('input').id, section = el('section', 'bx-check');
    section.id = field; section.setAttribute('tabindex', '-1');
    return add(section, form.querySelector('h2'), el('p', '', 'There is no email check on this page. Being in this breach can reveal something private, so the answer should only go to the person it is about.'));
  }

  /* the cover */
  const inner = head.querySelector('div'), h1 = inner.querySelector('h1'), long = text(h1).length > 19, tab = el('div', 'tf-tab');
  inner.insertBefore(tab, inner.firstChild); add(tab, inner.querySelector('.kicker'));
  if (long) head.classList.add('tf-long'); else add(tab, h1);
  const face = el('div', 'tf-face'), cover = add(el('div', 'tf-cover'), head, face);
  add(face, pip('cover', 'curious'), long && h1, ...all(inner, '.meta'));
  if (feature) {
    const heading = feature.querySelector('h2'), stamp = feature.querySelector('.story-eyebrow'), opening = feature.querySelector('.story-opening p');
    if (stamp) { stamp.className = 'tf-stamp'; add(face, stamp); }
    if (heading) { heading.classList.add('tf-sub'); add(face, heading); }
    if (!lead && opening) { opening.className = 'lead'; add(face, opening); }
  }
  add(face, lead);
  if (summaryPanel) add(face, el('div', 'tf-sum-wrap', `<div class="tf-sum-bar"><button type="button" class="tf-sum-btn" data-tldr aria-expanded="false" aria-controls="tf-tldr">Summarize this case</button></div><div class="tf-tldr-slot">${summaryPanel}</div>`));

  const known = all(art, '.bx-tl-list b').map(text).filter(d => dayNumber(d) !== null).map(d => { const [day, m, y] = d.split(' '); return { d: +day, m, y }; });

  /* sheets */
  let sheetNo = 0, lastLeaf = ''; const toc = [];
  const sheet = (cls = '', tag = 'div') => { const s = el(tag, `tf-s ${cls}`.trim()); s.id = `tf-${++sheetNo}`; return s; };
  function dressList(list) {
    const items = kids(list), strong = items.map(li => { const f = kids(li)[0]; return f && f.tagName === 'STRONG' && text(li).startsWith(text(f)) ? text(f) : ''; });
    if (list.tagName === 'UL' && strong.filter(s => /^(who|what|when|where|why|how):?$/i.test(s)).length >= 4) { list.classList.add('tf-card'); return 'card'; }
    const values = strong.map(s => { const m = /^(?:about |almost |nearly )?([\d,]+(?:\.\d+)?)( million| billion)?$/i.exec(s); return m ? parseFloat(m[1].replace(/,/g, '')) * (/mill/i.test(m[2]) ? 1e6 : /bill/i.test(m[2]) ? 1e9 : 1) : 0; });
    if (values.length > 1 && values.every(v => v > 999)) {
      const most = Math.max(...values); list.classList.add('tf-nums');
      items.forEach((li, i) => li.setAttribute('style', `--w:${(values[i] / most).toFixed(4)}`)); return 'nums';
    }
    const kind = list.tagName === 'OL' ? 'steps' : strong.every(Boolean) ? 'leads' : 'list';
    list.classList.add(`tf-${kind}`); return kind;
  }
  function calendar(fig) {
    const items = all(fig, '.bx-tl-list li'); let before = null;
    for (const li of items) {
      const b = li.querySelector('b'); if (!b) continue;
      const date = text(b), day = dayNumber(date);
      if (day !== null) {
        const [d, m, y] = date.split(' '); b.setAttribute('data-d', d); b.setAttribute('data-m', m.slice(0, 3)); b.setAttribute('data-y', y);
        if (before !== null && day >= before) li.setAttribute('data-gap', day === before ? 'the same day' : `${num(day - before)} ${day - before === 1 ? 'day' : 'days'} later`);
      }
      before = day;
    }
    fig.classList.add('tf-cal'); fig.setAttribute('data-c', items.length); return fig;
  }
  /** Lay the blocks between two h2s out as sheets, notes and prints, in the same order. */
  function lay(nodes, out, { first = null, leaves = false } = {}) {
    let current = first, filled = 0; add(out, current);
    const open = cls => { current = sheet(cls); add(out, current); filled = 0; return current; };
    const list = nodes.filter(n => n.nodeType === 1);
    const textAhead = i => { let w = 0; for (; i < list.length && /^(P|UL|OL)$/.test(list[i].tagName); i++) w += words(list[i]); return w; };
    list.forEach((n, i) => {
      const tag = n.tagName;
      if (/^H[23]$/.test(tag)) {
        const joins = current && current === first && !filled && !i, title = text(n);
        if (!joins) open(/\?$/.test(title) ? 'tf-q' : '');
        add(current, n);
        if (/unknown|not known|do(es)? not know|still open|unanswered/i.test(title)) current.classList.add('tf-gone');
        toc.push([n.id || current.id, title, tag]);
        let body = ''; for (let k = i + 1; k < list.length && !/^H[23]$/.test(list[k].tagName); k++) if (list[k].tagName === 'P') body += ` ${text(list[k])}`;
        const date = leaves && leafDate(title, body, known), key = date && date.d + date.m;
        if (date && !joins && key !== lastLeaf && !current.classList.contains('tf-gone')) {
          lastLeaf = key; current.classList.add('tf-dated');
          current.insertBefore(deco('span', 'tf-leaf', `<i>${date.m.slice(0, 3)}</i><b>${date.d}</b>`), n);
        }
      } else if (tag === 'BLOCKQUOTE') { add(out, add(el('div', 'tf-note'), n)); current = null; }
      else if (tag === 'FIGURE' && n.classList.contains('bx-tl')) { add(out, calendar(n)); current = null; }
      else if (tag === 'FIGURE') { const print = el('div', 'tf-print', CLIP); print.insertBefore(n, print.firstChild); add(out, print); current = null; }
      else {
        const w = words(n);
        if (!current) open('tf-more');
        else if (filled > 120 && filled + w > 190 && textAhead(i) > 45 && !current.classList.contains('tf-gone')) { current.classList.add('tf-has2'); open('tf-more tf-p2'); }
        if (tag === 'UL' || tag === 'OL') { const kind = dressList(n); current.classList.add(`tf-with-${kind}`); if (kind === 'card') current.classList.add('tf-index-card'); }
        else if (tag === 'P') {
          const f = kids(n)[0], lead = f && text(f);
          if (f && f.tagName === 'EM' && lead === text(n)) n.classList.add('tf-msg');
          else if (f && f.tagName === 'STRONG' && /[.:]$/.test(lead) && text(n).startsWith(lead)) n.classList.add('tf-point');
        }
        add(current, n); filled += w;
      }
    });
  }

  /* a part = a divider with an index tab, and its sheets */
  const pileBox = el('div', 'tf-pile'), parts = [];
  function part(section, h2, nodes) {
    const id = h2.id, first = !parts.length, n = nodes.filter(x => x.nodeType === 1), w = count(n), heads = n.filter(x => x.tagName === 'H3').length;
    section.classList.add('tf-part'); section.setAttribute('data-part', id);
    let opening = null;
    if (first) opening = add(sheet('tf-first'), h2);
    else {
      const ear = deco('span', 'tf-ear', `<span>${SHORT[id] || 'More'}</span>`); ear.setAttribute('style', `--i:${parts.length % 6}`);
      add(section, add(el('div', 'tf-div'), ear, h2, FACE[id] && pip(id === 'motive' ? 'motive' : 'you', FACE[id]),
        w > 110 && el('span', 'tf-in', `${mins(w)} min${heads > 1 ? ` · ${heads} headings` : ''}`)));
    }
    toc.push([id || opening.id, text(h2), 'H2']);
    lay(n, section, { first: opening, leaves: id !== 'for-you' });
    parts.push({ id, section });
    return section;
  }
  let storyWords = 0;
  if (tale) {
    const groups = [], credit = [];
    for (const n of kids(tale)) { if (n.tagName === 'H2') groups.push({ h: n, n: [] }); else (groups.length ? groups[groups.length - 1].n : credit).push(n); }
    storyWords = words(tale); empty(tale); detach(tale); add(pileBox, tale);
    // The released app looks for this class. Without it a long case file falls back to the archive copy.
    tale.classList.add('bx-full-story');
    for (const g of groups) add(tale, part(el('section'), g.h, g.n));
    add(pileBox.querySelector('.tf-first'), add(el('footer', 'tf-sign'), ...credit));
  } else {
    for (const n of kids(art)) {
      if (n.classList.contains('bx-story-section')) {
        const inside = kids(n), h2 = inside.find(x => x.tagName === 'H2'); storyWords += words(n); empty(n); detach(n);
        add(pileBox, part(n, h2, inside.filter(x => x !== h2)));
      } else if (n.classList.contains('bx-full-story')) {
        const [summary, ...inside] = kids(n); storyWords += words(n); empty(n); detach(n);
        const box = el('div', 'tf-inner'); lay(inside, box, { leaves: true }); add(pileBox, add(n, summary, box));
      }
    }
  }

  /* laid into the story: the count, the facts, what was in it, the older page's steps */
  const firstPart = parts[0].section, firstSheets = kids(firstPart).filter(n => n.classList.contains('tf-s'));
  let anchor = firstPart.querySelector('.tf-index-card') || firstSheets[0];
  while (anchor.nextElementSibling && anchor.nextElementSibling.classList.contains('tf-p2')) anchor = anchor.nextElementSibling;
  if (facts) { const s = add(sheet('tf-facts', 'aside'), facts); after(anchor, s); anchor = s; }
  const size = quiet ? null : readCount(facts);
  if (size) { const g = el('div', '', pile(size)).firstChild; after(anchor, g); anchor = g; }
  const kinds = exposed ? text(exposed).replace(/^What was exposed:/, '').split(' · ').map(s => s.trim()).filter(Boolean) : [];
  if (exposed) {
    exposed.id = 'tf-leaked';
    const box = el('aside', 'tf-string', `<span class="tf-row" aria-hidden="true">${kinds.slice(0, 8).map(k => `<span>${draw(k)}</span>`).join('')}</span>`);
    const sheets = kids(firstPart).filter(n => n.tagName === 'DIV' && n.classList.contains('tf-s') && !n.classList.contains('tf-p2'));
    let at = sheets[Math.min(sheets.length - 1, 2)]; if (sheets.length < 2) at = anchor;
    while (at.nextElementSibling && at.nextElementSibling.classList.contains('tf-p2')) at = at.nextElementSibling;
    after(at, add(box, exposed));
  }
  if (kinds.length > 2) add(face, deco('div', 'tf-inv', Array.from(new Set(kinds.map(draw))).join('')));
  if (steps) {
    add(firstPart, add(sheet('tf-unfold', 'aside'), steps));
    const next = toc.findIndex((t, i) => i && t[2] === 'H2'); toc.splice(next < 0 ? toc.length : next, 0, ['timelineHeading', text(steps.querySelector('h2')), 'H3']);
  }
  const you = parts.find(p => p.id === 'for-you');
  if (check) { // the email slip goes where the worried reader lands
    const slip = add(el('aside', 'tf-slip'), check, follow);
    if (!you) add(pileBox, slip);
    else {
      const divider = you.section.querySelector('.tf-div'), s = divider.nextElementSibling;
      after(s && s.classList.contains('tf-s') && !s.querySelector('h3') ? s : divider, slip);
    }
  }

  /* the back of the folder */
  const end = el('div', 'tf-end'), groups = [], loose = []; add(pileBox, end); let open = null, offer = null, pages = null;
  for (const n of kids(art)) {
    detach(n);
    if (n.tagName === 'H2') groups.push(open = { h: n, n: [] });
    else if (/bx-offer/.test(n.className)) { offer = n; open = null; }
    else if (/related-pages/.test(n.className)) { pages = n; open = null; }
    else if (open && !n.querySelector('a.btn')) open.n.push(n);
    else { loose.push(n); open = null; }
  }
  const grab = test => { const i = groups.findIndex(test); return i < 0 ? null : groups.splice(i, 1)[0]; };
  const faq = grab(g => g.n.some(n => n.classList.contains('bx-faq'))), sources = grab(g => g.h.id === 'story-sources');
  const closing = (cls, label, h, body) => { const s = el('section', 'tf-part'); s.setAttribute('data-part', cls);
    const ear = deco('span', 'tf-ear', `<span>${label}</span>`); ear.setAttribute('style', `--i:${cls === 'faq' ? 1 : 3}`);
    return add(s, add(el('div', 'tf-div tf-small'), ear, h), body); };
  if (faq) { toc.push([faq.h.id, text(faq.h), 'H2']); add(end, closing('faq', 'Q and A', faq.h, add(sheet('tf-faq'), ...faq.n))); }
  if (sources) {
    const n = all(sources.n[0], 'li').length, d = el('details', '', `<summary>${n} sources, each with what it supports</summary>`);
    if (n < 7) d.setAttribute('open', '');
    toc.push([sources.h.id, text(sources.h), 'H2']); add(end, closing('sources', 'Proof', sources.h, add(sheet('tf-src'), add(d, ...sources.n))));
  }
  if (offer) add(end, add(el('div', 'tf-offer'), offer));
  const stamp = /(last checked|updated) (?:<time[^>]*>)?(\d{1,2} \w+ \d{4})/i.exec(page), name = text(h1).split(/,? \d{4}:|:/)[0];
  const back = add(el('div', 'tf-shut-face'), el('p', 'tf-endline', 'That is the whole file.'), stamp && deco('span', 'tf-stamp tf-when', `<b>${/up/i.test(stamp[1]) ? 'Updated' : 'Last checked'}</b><span>${stamp[2]}</span>`), method);
  if (photo) { const print = el('div', 'tf-print tf-tiny', CLIP); print.insertBefore(photo, print.firstChild); add(back, print); }
  const isDoor = n => n.classList.contains('bx-crumb') || n.querySelector('a.btn');
  add(back, ...loose.filter(n => !isDoor(n)));
  add(end, add(el('div', 'tf-shut'), deco('div', 'tf-shut-tab', `<span>${esc(name)}</span>`), back, pip('end', 'happy')));
  const drawer = add(el('div', 'tf-drawer'), deco('p', 'tf-pull', 'Pull another file'));
  for (const g of groups) add(drawer, g.h, ...g.n);
  add(end, add(drawer, pages, ...loose.filter(isDoor)));

  /* index tabs: the page's own menu, with the missing parts added */
  const links = all(nav, 'a'), mail = links.find(a => /Email$/.test(a.getAttribute('href')));
  empty(nav); nav.classList.add('tf-tabs');
  const tabFor = (a, short, key) => { a.setAttribute('data-s', short); a.setAttribute('data-k', key); add(nav, a); };
  const go = (href, label) => { const a = el('a', '', esc(label)); a.setAttribute('href', href); return a; };
  for (const a of links) if (a !== mail) { const id = a.getAttribute('href').slice(1); tabFor(a, SHORT[id] || 'More', id); }
  if (you) tabFor(go('#for-you', 'For you'), 'You', 'for-you');
  // Nobody should be asked whether they were in a sensitive breach.
  if (mail && !quiet) { const href = mail.getAttribute('href'); add(face, add(el('p', 'tf-ask'), mail)); if (!you) tabFor(go(href, 'Were you in it?'), 'You', 'check'); }
  if (sources) tabFor(go('#story-sources', 'The proof'), 'Proof', 'sources');
  const sheets = all(pileBox, '.tf-s').filter(s => !s.classList.contains('tf-faq') && !s.classList.contains('tf-src')); let left = 0;
  for (let i = sheets.length - 1; i >= 0; i--) { left += words(sheets[i]); sheets[i].setAttribute('data-l', mins(left)); }
  if (summaryPanel) add(nav, el('button', 'tf-sum-mini', 'Summary'));
  const miniBtn = nav.querySelector('.tf-sum-mini');
  if (miniBtn) { miniBtn.setAttribute('type', 'button'); miniBtn.setAttribute('data-tldr', 'float'); miniBtn.setAttribute('aria-expanded', 'false'); miniBtn.setAttribute('aria-controls', 'tf-tldr'); }
  add(nav, el('details', 'tf-idx', `<summary><span class="tf-sr">All sheets</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h9"/></svg></summary><div class="tf-panel"><p>Everything in this file</p><ol>${toc.map(([id, title, tag]) => `<li${tag === 'H2' ? ' class="p"' : ''}><a href="#${id}">${esc(title)}</a></li>`).join('')}</ol></div>`));
  nav.insertBefore(el('p', 'tf-at', `<span class="tf-stack l"><i></i></span><span class="tf-now">${sheets.length} sheets · about ${mins(storyWords)} min</span><span class="tf-stack r"><i></i></span>`), nav.firstChild);

  const flap = add(el('div', 'tf-flap'), cover, deco('div', 'tf-piles', `<div class="tf-pl"><i></i>${quiet ? '' : pipSvg({ hands: false, id: 'rise' })}<span>read</span></div><div class="tf-pr"><i></i><span>to go</span></div>`));
  empty(art);
  add(art, crumb, add(el('div', 'tf-book'), flap, nav, pileBox));
  return close(art.outerHTML).replace('<main id="main" class="container">', '<main id="main" class="container tf-main">');
}

module.exports = transform;
