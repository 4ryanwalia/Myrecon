/* Case Folder: where am I, how much is left, and a few manners. The page is complete without this file. */
(() => {
  const art = document.querySelector('.tf');
  if (!art || !('IntersectionObserver' in window)) return;
  const $ = (s, r = art) => r.querySelector(s), all = (s, r = art) => [...r.querySelectorAll(s)];
  const nav = $('.tf-tabs'), book = $('.tf-book'), now = $('.tf-now', nav), panel = $('.tf-idx', nav);
  const sheets = all('.tf-pile .tf-s[data-l]'), tabs = all('a[data-k]', nav), links = all('.tf-panel a'), total = sheets.length;
  const wide = matchMedia('(min-width:1100px)');

  /* one thin line across the middle of the screen: whatever touches it is being read */
  let seen = -1;
  const read = i => {
    if (i === seen || i < 0) return; seen = i;
    const s = sheets[i], title = $('h2[id],h3[id]', s), part = s.closest('.tf-part');
    book.style.setProperty('--p', (i / Math.max(1, total - 1)).toFixed(3));
    now.textContent = `Sheet ${i + 1} of ${total}${wide.matches ? '. About ' : ' · '}${s.dataset.l} min left`;
    const here = [title && title.id, s.id, part && part.dataset.part].find(id => links.some(a => a.hash === `#${id}`));
    links.forEach(a => a.hash === `#${here}` ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  };
  const mark = key => tabs.forEach(t => t.dataset.k === key ? t.setAttribute('aria-current', 'location') : t.removeAttribute('aria-current'));
  const line = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    const part = e.target.closest('.tf-part'), key = e.target.classList.contains('tf-offer') ? 'sources' : part && part.dataset.part;
    read(e.target._i);
    if (e.target.classList.contains('tf-slip')) mark(tabs.some(t => t.dataset.k === 'for-you') ? 'for-you' : 'check');
    else if (key) mark(key);
  }), { rootMargin: '-45% 0px -54% 0px' });
  let at = 0;
  all('.tf-pile :is(.tf-s,.tf-div,.tf-cal,.tf-note,.tf-print,.tf-graph,.tf-string,.tf-slip,.tf-offer)').forEach(n => {
    if (sheets.includes(n)) at = sheets.indexOf(n);
    n._i = at; line.observe(n);
  });
  const shut = $('.tf-shut');
  new IntersectionObserver(es => {
    if (!es[0].isIntersecting && es[0].boundingClientRect.top > 0) return;
    seen = -1; book.style.setProperty('--p', 1); now.textContent = 'You have read the whole file';
  }, { rootMargin: '0px 0px -45% 0px' }).observe(shut);

  /* the contents list closes itself */
  panel.addEventListener('click', e => { if (e.target.closest('a')) panel.open = false; });
  document.addEventListener('click', e => { if (panel.open && !panel.contains(e.target)) panel.open = false; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && panel.open) { panel.open = false; $('summary', panel).focus(); } });

  /* a highlighter pen over the first big figure in each paragraph, without touching the text */
  if (window.Highlight && CSS.highlights) {
    const pen = new Highlight(), big = /(?:\$\s?)?\d{1,3}(?:,\d{3})+|(?:\$\s?)?\d+(?:\.\d+)? (?:million|billion|percent)/;
    all('.tf-s:not(.tf-src,.tf-facts) > p').forEach(p => {
      const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      for (let t, m; (t = walk.nextNode());) if ((m = big.exec(t.data))) {
        const r = new Range(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length); pen.add(r); break;
      }
    });
    CSS.highlights.set('tf-pen', pen);
  }

  /*YIELD*/
  yieldBar(v => { nav.classList.toggle('tf-aside', v); if (v) panel.open = false; });

  /* quick summary drawer (inline in mobile cover, floating from sticky tabs or desktop cover) */
  const tldr = $('#tf-tldr'), slot = $('.tf-tldr-slot'), sumBtns = all('[data-tldr]');
  if (tldr && sumBtns.length) {
    let lastTrigger = null;
    const sync = expanded => sumBtns.forEach(b => b.setAttribute('aria-expanded', String(expanded)));
    const closeTldr = restoreFocus => {
      if (tldr.hidden) return;
      tldr.hidden = true;
      tldr.classList.remove('is-float');
      if (slot && tldr.parentNode !== slot) slot.appendChild(tldr);
      sync(false);
      if (restoreFocus && lastTrigger) lastTrigger.focus();
    };
    sumBtns.forEach(btn => btn.addEventListener('click', () => {
      const floating = btn.dataset.tldr === 'float' || wide.matches;
      const alreadySame = !tldr.hidden && tldr.classList.contains('is-float') === floating;
      if (alreadySame) { closeTldr(false); return; }
      lastTrigger = btn;
      if (floating) {
        if (tldr.parentNode !== art) art.appendChild(tldr);
        tldr.classList.add('is-float');
        if (panel.open) panel.open = false;
      } else {
        if (slot && tldr.parentNode !== slot) slot.appendChild(tldr);
        tldr.classList.remove('is-float');
      }
      tldr.hidden = false;
      sync(true);
      tldr.focus({ preventScroll: !floating });
    }));
    const xBtn = $('[data-tldr-close]', tldr);
    if (xBtn) xBtn.addEventListener('click', () => closeTldr(true));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !tldr.hidden) closeTldr(true); });
    document.addEventListener('click', e => {
      if (!tldr.hidden && tldr.classList.contains('is-float') && !tldr.contains(e.target) && !e.target.closest('[data-tldr]')) closeTldr(false);
    });
  }

  /* Pip looks at the line you are reading, and ducks when poked */
  if (art.classList.contains('tf-quiet')) return;
  const eyes = new IntersectionObserver(es => es.forEach(e => {
    const pupils = e.isIntersecting && $('.pip-pupils', e.target); if (!pupils) return;
    const d = (innerHeight / 2 - e.boundingClientRect.top) / innerHeight;
    pupils.style.transform = `translate(${Math.abs(d) > .3 ? '-.35px' : '-.8px'},${Math.max(-1, Math.min(1, d * 2.4)).toFixed(2)}px)`;
  }), { threshold: [0, .5, 1] });
  all('.tf-pip,.tf-graph,.tf-pl').forEach(p => eyes.observe(p));
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches) all('.tf-pip').forEach(p => {
    p.style.pointerEvents = 'auto';
    p.addEventListener('pointerdown', () => { p.classList.add('duck'); setTimeout(() => p.classList.remove('duck'), 900); });
  });
})();
