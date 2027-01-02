/* The Line: knows where you are and what the next stop is. The page is complete without this file. */
(() => {
  const art = document.querySelector('.nl');
  if (!art || !('IntersectionObserver' in window)) return;
  const $ = (s, r = art) => r.querySelector(s), all = (s, r = art) => [...r.querySelectorAll(s)];
  art.classList.add('js');
  const dock = $('.nl-dock'), here = $('.nl-here'), next = $('.nl-next'), route = $('.nl-route'), pip = $('.nl-pip'), side = $('.nl-side');
  const parts = all('.nl-part'), wide = matchMedia('(min-width:1080px)'), quiet = art.classList.contains('nl-quiet');
  const info = all('.nl-sign,[data-stop]').map(el => {
    const p = el.closest('.nl-part'), sign = !el.dataset.stop, you = p.hasAttribute('data-you');
    return { el, p, sign, id: el.dataset.to || el.id || $('h2', el).id, name: sign ? p.dataset.part : el.dataset.stop, line: p.dataset.line, n: you ? '★' : p.dataset.n, x: 'x' in el.dataset || (sign && you), left: el.dataset.left };
  });
  const links = new Map(all('.nl-list a').map(a => [a.hash.slice(1), a]));
  let at = -1, express = false, riding = false, busy = false;

  const open = v => { route.classList.toggle('open', v); here.setAttribute('aria-expanded', v); };
  const isOpen = () => here.getAttribute('aria-expanded') === 'true';
  const paint = () => {
    const s = info[Math.max(at, 0)], show = riding && !busy;
    const to = info.find((t, i) => i > at && (!express || t.x) && !(at >= 0 && t.p === s.p && t.sign));
    dock.className = `nl-dock l-${s.line}${show ? ' on' : ''}`;
    if (!show && isOpen()) open(false);
    $('i', here).textContent = s.n; $('b', here).textContent = s.name; $('small', here).textContent = `${s.left} min left`;
    $('small', next).textContent = to ? (quiet ? 'Next' : 'Next stop') : (quiet ? 'The end' : 'End of the line');
    $('b', next).textContent = to ? (!to.sign || to.n === '★' ? to.name : `Part ${to.n}: ${to.name}`) : 'Back to the map';
    next.hash = to ? to.id : 'main';
    all('.nl-list a[aria-current]').forEach(a => a.removeAttribute('aria-current'));
    const a = at >= 0 && links.get(s.id);
    if (a) {
      a.setAttribute('aria-current', 'location');
      if (wide.matches) requestAnimationFrame(() => {
        const r = a.getBoundingClientRect(), b = side.getBoundingClientRect();
        if (r.bottom > b.bottom - 50 || r.top < b.top) side.scrollTop += r.top - b.top - b.height / 2;
      });
    } else if (wide.matches) side.scrollTop = 0;
    all('.nl-list>li').forEach((li, i) => li.classList.toggle('on', i === parts.indexOf(s.p)));
    if (pip) pip.className = `nl-pip l-${s.line}`;
  };
  here.addEventListener('click', () => {
    open(!isOpen());
    const a = isOpen() && $('a[aria-current]', route);
    if (a) a.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
  route.addEventListener('click', e => { if (e.target.closest('a')) open(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) { open(false); here.focus(); } });
  const mode = x => {
    express = x; art.classList.toggle('x', x);
    all('[data-set]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.set === 'x') === x))); paint();
  };
  all('[data-set]').forEach(b => b.addEventListener('click', () => mode(b.dataset.set === 'x')));
  all('[data-mode]').forEach(a => a.addEventListener('click', () => mode(a.dataset.mode === 'x')));

  /* one thin band 45% down the screen is the reading line */
  const watch = (els, margin, fn) => { const o = new IntersectionObserver(fn, { rootMargin: margin }); els.forEach(e => o.observe(e)); };
  const index = new Map(info.map((s, i) => [s.el, i])), lead = all('.nl-intro,.nl-x'), inside = new Set(), on = new Set();
  lead.forEach(e => index.set(e, index.get($('.nl-sign', e.closest('.nl-part')))));
  const keep = (set, entries) => entries.forEach(e => set[e.isIntersecting ? 'add' : 'delete'](e.target));
  watch([...info.map(s => s.el), ...lead], '-44% 0px -55% 0px', es => { keep(inside, es); if (inside.size) { at = Math.max(...[...inside].map(e => index.get(e))); paint(); } });
  watch(all('.nl-ride,.nl-you'), '-60% 0px -30% 0px', es => { keep(on, es); riding = on.size > 0; paint(); });
  paint();

  /*YIELD*/
  yieldBar(v => { busy = v; paint(); });

  /* quick summary drawer (inline in hero or floating from sticky bar) */
  const tldr = $('#nl-tldr'), slot = $('.nl-tldr-slot'), sumBtns = all('[data-tldr]');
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
      const floating = btn.dataset.tldr === 'float';
      const alreadySame = !tldr.hidden && tldr.classList.contains('is-float') === floating;
      if (alreadySame) { closeTldr(false); return; }
      lastTrigger = btn;
      if (floating) {
        if (tldr.parentNode !== art) art.appendChild(tldr);
        tldr.classList.add('is-float');
        if (isOpen()) open(false);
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
})();
