/* MyOSINT delight layer: small characters and objects that answer the visitor.
 *
 * Decoration only. Every control keeps its own label, state and handler, each
 * part checks that its element exists, and nothing here delays a result.
 * With reduced motion the poses still change, only the movement is dropped.
 */
(() => {
  'use strict';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const byId = id => document.getElementById(id);
  const make = (tag, className, html = '') => {
    const node = document.createElement(tag);
    node.className = className;
    node.innerHTML = html;
    return node;
  };
  const play = (node, frames, options) => calm.matches || !node ? null : node.animate(frames, options);
  const buzz = pattern => { if (!calm.matches && navigator.vibrate) navigator.vibrate(pattern); };
  const SPRING = 'cubic-bezier(.34,1.45,.5,1)';

  /* Marks that come and go live in one layer above the page, never inside a
     control. The site's own code watches the tool tabs for new nodes, and some
     styles count children, so an extra node there would change how they work. */
  let air;
  const float = (className, box, html) => {
    if (!air) {
      air = make('div', 'ms-air');
      air.setAttribute('aria-hidden', 'true');
      document.body.append(air);
    }
    const mark = make('i', className, html), origin = air.getBoundingClientRect();
    mark.style.cssText = `left:${box.left - origin.left}px;top:${box.top - origin.top}px;width:${box.width}px;height:${box.height}px`;
    air.append(mark);
    return mark;
  };

  /* ---------------------------------------------------------------- monkeys
     One drawing, posed by data-pose (paws) and data-face (eyes and mouth). */
  const paw = side => `<g class="mk-paw mk-${side}"><g${side === 'r' ? ' transform="scale(-1 1)"' : ''}><path class="mk-fur" d="M-5.2 6H5.2v48H-5.2z"/><path class="mk-f mk-f1" d="M-8.6 1.5v-9.2a2.3 2.3 0 0 1 4.6 0v9.2z"/><path class="mk-f mk-f1" d="M-4.3 1.5v-12a2.3 2.3 0 0 1 4.6 0v12z"/><path class="mk-f mk-f2" d="M0 1.5v-11.6a2.3 2.3 0 0 1 4.6 0v11.6z"/><path class="mk-f mk-f2" d="M4.3 1.5v-8.4a2.2 2.2 0 0 1 4.4 0v8.4z"/><path class="mk-palm" d="M-8.6 0H8.7v4.6a8.65 8.65 0 0 1-17.3 0z"/></g></g>`;
  const eye = x => `<g class="mk-eye"><ellipse class="mk-white" cx="${x}" cy="29.5" rx="5.2" ry="5.8"/><g class="mk-pupil"><circle class="mk-ink" cx="${x}" cy="29.9" r="3"/><circle class="mk-white" cx="${x - 1}" cy="28.7" r="1"/></g></g>`;
  const MONKEY = '<g class="mk-body">'
    + [7.6, 56.4].map(x => `<circle class="mk-fur" cx="${x}" cy="32" r="7.6"/><circle class="mk-skin" cx="${x}" cy="32" r="4.2"/>`).join('')
    + '<path class="mk-fur" d="M27.6 8.2c.3-2.7 2.2-4.6 4.6-5.4-.5 1.6-.2 2.6.6 3.4 1-1.2 2.6-1.8 4.6-1.5-1.3.9-1.7 2-1.5 3.3C47.6 9.5 55 18.6 55 30.7 55 45 45.4 54 32 54S9 45 9 30.7C9 18.3 16.5 9.4 27.6 8.2Z"/>'
    + '<path class="mk-face" d="M32 21.5c-2.6-4-6.4-5.7-10-5.7-6.6 0-10.6 5-10.6 11.3 0 4.5 2 7.6 4.3 9.7-1 2-1.5 3.9-1.5 5.7 0 6.3 8 10 17.8 10s17.8-3.7 17.8-10c0-1.8-.5-3.7-1.5-5.7 2.3-2.1 4.3-5.2 4.3-9.7 0-6.3-4-11.3-10.6-11.3-3.6 0-7.4 1.7-10 5.7Z"/>'
    + `<g class="mk-eyes">${eye(23)}${eye(41)}</g>`
    + '<path class="mk-line mk-glad" d="M18.2 31.2c1.5-3.6 8.1-3.6 9.6 0M36.2 31.2c1.5-3.6 8.1-3.6 9.6 0"/>'
    + '<path class="mk-line mk-nose" d="M30 37.6h.01M34 37.6h.01"/>'
    + '<path class="mk-line mk-smile" d="M24.8 43c2 2.8 4.5 4.1 7.2 4.1s5.2-1.3 7.2-4.1"/>'
    + '<ellipse class="mk-ink mk-gasp" cx="32" cy="45" rx="3.3" ry="4"/>'
    + '<g class="mk-cap"><path class="mk-cap-a" d="M15.5 16.2C16.5 7.6 23 2.8 32 2.8s15.5 4.8 16.5 13.4z"/><rect class="mk-cap-b" x="13.5" y="14.7" width="47" height="6" rx="3"/><path class="mk-cap-c" d="m27.8 13.3 4-9 4 9m-6.9-2.9h5.8"/></g>'
    + `${paw('l')}${paw('r')}</g>`;
  const monkey = (pose, className = '') => {
    const node = make('span', `mk-perch ${className}`.trim(), `<svg class="mk" viewBox="0 0 64 64" focusable="false" data-pose="${pose}">${MONKEY}</svg>`);
    node.setAttribute('aria-hidden', 'true');
    return node;
  };
  const strike = (perch, pose, face = '') => {
    const { dataset } = perch.firstElementChild;
    if (dataset.pose !== pose) dataset.pose = pose;
    if ((dataset.face || '') !== face) dataset.face = face;
  };
  const look = (perch, x, y) => {
    perch.firstElementChild.style.setProperty('--gx', `${x}px`);
    perch.firstElementChild.style.setProperty('--gy', `${y}px`);
  };
  const body = perch => perch.querySelector('.mk-body');
  const squash = perch => play(body(perch), [
    { transform: 'none' }, { transform: 'scale(1.08,.9)', offset: .3 }, { transform: 'scale(.97,1.05)', offset: .62 }, { transform: 'none' },
  ], { duration: 380, easing: 'ease-out' });
  const hop = perch => play(body(perch), [
    { transform: 'none' }, { transform: 'scale(1.07,.9)', offset: .18 }, { transform: 'translateY(-9px) scale(.96,1.06)', offset: .48 }, { transform: 'scale(1.05,.94)', offset: .8 }, { transform: 'none' },
  ], { duration: 520, easing: 'ease-out' });

  /* Eyes blink now and then and follow the pointer. One timer and one listener
     serve every monkey, and only while one is on screen. */
  let alive = false;
  const onScreen = () => [...document.querySelectorAll('.mk-perch')].filter(perch => {
    const box = perch.getBoundingClientRect();
    return box.width && box.bottom > 0 && box.top < innerHeight;
  });
  function wake() {
    if (alive || calm.matches) return;
    alive = true;
    (function blink() {
      setTimeout(() => {
        if (!document.hidden) for (const perch of onScreen()) {
          if (Math.random() < .55) perch.querySelectorAll('.mk-eye').forEach(eye => play(eye, [
            { transform: 'none' }, { transform: 'scaleY(.08)' }, { transform: 'none' }], { duration: 170 }));
        }
        blink();
      }, 2200 + Math.random() * 2600);
    })();
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let frame = 0, x = 0, y = 0;
    addEventListener('pointermove', e => {
      x = e.clientX; y = e.clientY;
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        for (const perch of onScreen()) {
          if (perch.dataset.busy) continue;
          const box = perch.getBoundingClientRect();
          const dx = x - box.left - box.width / 2, dy = y - box.top - box.height * .46;
          const far = Math.hypot(dx, dy) || 1, reach = Math.min(1, far / 90);
          look(perch, (dx / far * 2.1 * reach).toFixed(2), (dy / far * 2.4 * reach).toFixed(2));
        }
      });
    }, { passive: true });
  }

  /* Three wise monkeys on the password check. This part never reads what is
     typed: it sees the show/hide state, that a key or paste happened, and the
     Caps Lock light. */
  const tool = byId('tool'), field = byId('queryInput'), reveal = byId('revealBtn'), results = byId('results');
  if (tool && field && reveal && results) {
    const VOWS = [
      ['see', 'nope', 'look', 'The password never leaves this browser.'],
      ['hear', 'la la la', 'listen', 'Only 5 characters of its hash are sent.'],
      ['speak', 'mmf!', 'tell', 'Never saved, not even in your history.'],
    ];
    const wrap = reveal.closest('.input-wrap');
    const active = () => tool.dataset.mode === 'password';
    const shown = () => reveal.getAttribute('aria-pressed') === 'true';
    let guard, note, oath, near = false, resting = 0, lifting = 0, lastMode = '';

    const settle = () => strike(guard, shown() ? (near ? 'half' : 'open') : (near ? 'peek' : 'see'));
    const setCaps = on => {
      if (wrap.classList.contains('mk-caps') === on) return;
      wrap.classList.toggle('mk-caps', on);
      note.textContent = on ? 'Caps Lock is on' : '';
    };
    const checkCaps = e => {
      if (!active() || !e.getModifierState) return;
      clearTimeout(lifting);
      setCaps(e.getModifierState('CapsLock'));
    };

    function build() {
      guard = monkey('open', 'mk-guard');
      note = make('span', 'mk-note');
      note.setAttribute('role', 'status');
      reveal.after(guard, note);
      oath = make('ul', 'mk-oath', VOWS.map(([, , verb, fact]) =>
        `<li><div><b><span>Won't ${verb}</span><span>Didn't ${verb}</span></b><p>${fact}</p></div></li>`).join(''));
      oath.setAttribute('aria-label', 'How your password is handled');
      [...oath.children].forEach((item, i) => {
        const perch = monkey('open');
        perch.dataset.say = VOWS[i][1];
        item.prepend(perch);
      });
      byId('toolPanel').append(oath);

      reveal.addEventListener('pointerenter', e => { near = e.pointerType === 'mouse'; settle(); });
      reveal.addEventListener('pointerleave', () => { near = false; settle(); });
      reveal.addEventListener('focus', () => { near = reveal.matches(':focus-visible'); settle(); });
      reveal.addEventListener('blur', () => { near = false; settle(); });
      reveal.addEventListener('click', e => { near = false; squash(guard); buzz(8); checkCaps(e); });
      new MutationObserver(settle).observe(reveal, { attributes: true, attributeFilter: ['aria-pressed'] });

      for (const type of ['keydown', 'keyup', 'pointerdown']) field.addEventListener(type, checkCaps);
      field.addEventListener('blur', () => { lifting = setTimeout(setCaps, 300, false); });
      field.addEventListener('focus', () => clearTimeout(lifting));
      field.addEventListener('input', e => {
        if (!active()) return;
        delete oath.dataset.kept;
        play(body(guard), [{ transform: 'none' }, { transform: 'translateY(1.5px) scale(1.02,.97)' }, { transform: 'none' }], { duration: 150 });
        if (!shown()) return;
        // Eyes open: glance at the field, wider for a paste.
        guard.dataset.busy = '1';
        look(guard, -2.3, .4);
        strike(guard, 'open', /paste|drop/i.test(e.inputType || '') ? 'wide' : '');
        clearTimeout(resting);
        resting = setTimeout(() => { delete guard.dataset.busy; look(guard, 0, 0); settle(); }, 900);
      });
      wake();
    }

    /* They pop up with open eyes, then cover eyes, ears and mouth in turn. */
    function takePlaces() {
      if (!guard) build();
      delete oath.dataset.kept;
      strike(guard, 'open');
      const perches = [...oath.querySelectorAll('.mk-perch')];
      perches.forEach((perch, i) => {
        strike(perch, 'open');
        setTimeout(() => strike(perch, VOWS[i][0]), calm.matches ? 0 : 560 + i * 170);
      });
      setTimeout(settle, calm.matches ? 0 : 480);
    }
    const readMode = () => {
      const mode = tool.dataset.mode || '';
      if (mode === lastMode) return;
      lastMode = mode;
      if (mode === 'password') takePlaces();
      else if (guard) setCaps(false);
    };
    new MutationObserver(readMode).observe(tool, { attributes: true, attributeFilter: ['data-mode'] });
    readMode();

    /* Hear no evil while it checks, speak no evil at the verdict. The answer is
       already on the page; only the monkey takes a moment to react. */
    new MutationObserver(() => {
      if (!active()) return;
      const waiting = results.querySelector('.loading:not(.mk-wait)');
      if (waiting) {
        const singer = monkey('hear', 'mk-singer');
        singer.insertAdjacentHTML('beforeend', '<i>la</i><i>la</i><i>la</i>');
        waiting.classList.add('mk-wait');
        waiting.prepend(singer);
      }
      const bar = results.querySelector('.results-bar:not(.mk-told)'), card = results.querySelector('.breach');
      if (!bar || !card) return;
      const safe = card.classList.contains('clean'), witness = monkey('hear', 'mk-witness');
      bar.classList.add('mk-told');
      witness.insertAdjacentHTML('beforeend', '<em>This stays between us.</em>');
      bar.append(witness);
      oath.dataset.kept = '1';
      setTimeout(() => { strike(witness, 'speak', safe ? 'glad' : 'wide'); if (!safe) hop(witness); }, calm.matches ? 0 : 140);
    }).observe(results, { childList: true });
  }

  /* ----------------------------------------------------------- search field */
  if (tool && field) {
    const row = field.closest('.field-row');
    let lean;
    // The magnifier leans in as you type.
    field.addEventListener('input', () => {
      lean?.cancel();
      lean = play(tool.querySelector('.in-ico svg'), [
        { transform: 'none' }, { transform: 'translate(2px,1px) rotate(-15deg) scale(1.12)' }, { transform: 'none' }], { duration: 240, easing: 'ease-out' });
    });
    // Nothing to search for: the field shakes its head.
    const refuse = () => play(row, [0, -7, 6, -4, 2, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 380, easing: 'ease-out' });
    const empty = () => tool.dataset.mode === 'username' && field.matches(':placeholder-shown');
    byId('runBtn')?.addEventListener('click', () => { if (empty()) refuse(); });
    field.addEventListener('beforeinput', e => { if (e.inputType === 'insertLineBreak' && empty()) refuse(); });
    new MutationObserver(() => { if (field.getAttribute('aria-invalid') === 'true') refuse(); })
      .observe(field, { attributes: true, attributeFilter: ['aria-invalid'] });
  }

  /* The chosen scan size: its dot jumps from the old option to the new one. */
  const picker = document.querySelector('.scope-picker');
  if (picker) {
    let from = null;
    const remember = () => { from = picker.querySelector('input:checked'); };
    for (const type of ['pointerdown', 'keydown']) picker.addEventListener(type, remember, true);
    picker.addEventListener('change', e => {
      const to = e.target, start = from;
      if (calm.matches || !start || start === to || getComputedStyle(to).opacity === '0') return;
      const a = start.getBoundingClientRect(), b = to.getBoundingClientRect();
      const dot = float('ms-hop', a), time = { duration: 400 };
      to.classList.add('ms-wait');
      dot.animate({ translate: ['0 0', `${b.left - a.left}px ${b.top - a.top}px`] }, time);
      dot.animate([
        { transform: 'none', easing: 'cubic-bezier(.2,.7,.5,1)' }, { transform: 'translateY(-30px)', offset: .5, easing: 'cubic-bezier(.5,0,.8,.3)' }, { transform: 'none' }], time)
        .finished.catch(() => {}).then(() => {
          dot.remove();
          to.classList.remove('ms-wait');
          if (to.checked) play(to, { scale: ['1.4 .62', '.88 1.14', '1 1'] }, { duration: 260, easing: 'ease-out' });
        });
    });
  }

  /* ---------------------------------------------------------- breach pages */
  const stamp = text => {
    const mark = make('span', 'ms-stamp');
    mark.textContent = text;
    mark.setAttribute('aria-hidden', 'true');
    return mark;
  };

  for (const list of document.querySelectorAll('.story-checklist')) {
    // An inline wrapper lets the pen stroke follow the words line by line.
    list.querySelectorAll('label > span').forEach(text => {
      const line = make('span', 'ms-strike');
      line.append(...text.childNodes);
      text.append(line);
    });
    const boxes = [...list.querySelectorAll('input[type=checkbox]')];
    if (boxes.length) list.append(stamp('Case closed'));
    list.addEventListener('change', () => {
      const closed = boxes.every(box => box.checked);
      if (closed && !list.classList.contains('ms-closed')) buzz([12, 40, 24]);
      list.classList.toggle('ms-closed', closed);
    });
  }

  if (!calm.matches && 'IntersectionObserver' in window) {
    // The first report says where the line is. Only one still below the fold is
    // cleared to be drawn, so nothing already on screen ever disappears.
    const seen = new IntersectionObserver(entries => entries.forEach(({ target, isIntersecting, intersectionRatio, boundingClientRect }) => {
      const waiting = target.classList.contains('ms-draw');
      if (!waiting && !intersectionRatio && boundingClientRect.top > 0) {
        target.querySelectorAll('g').forEach((step, i) => step.style.setProperty('--ms-step', i));
        target.classList.add('ms-draw');
      } else if (!waiting || (isIntersecting && intersectionRatio >= .35)) {
        if (waiting) target.classList.add('ms-drawn');
        seen.unobserve(target);
      }
    }), { threshold: [0, .35] });
    document.querySelectorAll('.bx-tl').forEach(line => seen.observe(line));
  }

  /* ---------------------------------------------------------------- buttons */
  const WHORL = `<svg viewBox="0 0 48 60" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" focusable="false">${
    [[3.5, 6, ''], [8, 12, '30 4 20 3'], [12.5, 17.5, '46 4 26 5'], [17, 23.2, '22 4 70 4 14 5'], [21.5, 28.8, '64 6 30 4 40 6']]
      .map(([rx, ry, gaps], i) => `<ellipse cx="24" cy="30" rx="${rx}" ry="${ry}" stroke-dasharray="${gaps}" transform="rotate(${i * 9 - 14} 24 30)"/>`).join('')}</svg>`;
  addEventListener('pointerdown', e => {
    if (calm.matches || e.button) return;
    const target = e.target.closest?.('.btn,.ms-pro,.ms-sign-in,.tab,.ms-more,.scope-opt,.card-open,[data-own],[data-billing]');
    if (!target || target.disabled || target.getAttribute('aria-disabled') === 'true') return;
    const box = target.getBoundingClientRect(), print = float('ms-print', box, WHORL);
    const { color, borderRadius } = getComputedStyle(target);
    Object.assign(print.style, { color, borderRadius });
    print.style.setProperty('--ms-x', `${e.clientX - box.left}px`);
    print.style.setProperty('--ms-y', `${e.clientY - box.top}px`);
    print.style.setProperty('--ms-w', e.pointerType === 'mouse' ? '34px' : '46px');
    print.style.setProperty('--ms-tilt', `${Math.random() * 44 - 22}deg`);
    setTimeout(() => print.remove(), 1500);
  }, { passive: true });
  addEventListener('click', e => { if (e.target.closest?.('[data-own]:not([aria-disabled=true])')) buzz(18); });

  /* One line slides between the tool names instead of blinking on and off. */
  const tabs = byId('toolTabs'), rail = tabs?.closest('.ms-modes');
  if (rail) {
    const line = make('i', 'ms-glide');
    line.setAttribute('aria-hidden', 'true');
    let queued = 0;
    const slide = () => {
      queued = 0;
      const tab = tabs.querySelector('[aria-selected=true]');
      if (!tab || !tab.offsetWidth) return;
      if (!line.isConnected) rail.append(line);
      const at = tab.getBoundingClientRect(), from = rail.getBoundingClientRect();
      line.style.transform = `translate(${at.left - from.left - rail.clientLeft + 8}px,${at.bottom - from.top - rail.clientTop - 1}px) scaleX(${(at.width - 16) / 100})`;
      requestAnimationFrame(() => { line.dataset.ready = '1'; });
    };
    // A new row of tools changes the height, so the resize covers opening the menu.
    new MutationObserver(() => { queued ||= requestAnimationFrame(slide); })
      .observe(tabs, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
    new ResizeObserver(() => { delete line.dataset.ready; slide(); }).observe(tabs);
  }

  /* The light switch. The real click handler still does the work: this holds the
     click, lets it through once inside a view transition, and shapes the reveal. */
  const lamp = byId('themeToggle'), root = document.documentElement;
  if (lamp && document.startViewTransition) {
    let passing = false, latest;
    addEventListener('click', e => {
      if (passing || calm.matches || !lamp.contains(e.target)) return;
      e.stopImmediatePropagation();
      const box = lamp.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
      const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      const shape = [`circle(0px at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`];
      let dimming = false;
      root.classList.add('ms-lamp');
      const change = latest = document.startViewTransition(() => {
        dimming = root.dataset.theme === 'light';
        root.classList.toggle('ms-dim', dimming);
        passing = true;
        try { lamp.click(); } finally { passing = false; }
      });
      change.ready.then(() => root.animate({ clipPath: dimming ? shape.reverse() : shape }, {
        duration: 480, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'both', pseudoElement: `::view-transition-${dimming ? 'old' : 'new'}(root)`,
      })).catch(() => {});
      change.finished.finally(() => { if (change === latest) root.classList.remove('ms-lamp', 'ms-dim'); });
    }, true);
  }

  /* The opened folder's name travels to the top of its article. */
  addEventListener('click', e => {
    const card = e.target.closest?.('.bx-card');
    if (!card || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    document.querySelectorAll('.bx-card b[style]').forEach(name => name.style.removeProperty('view-transition-name'));
    card.querySelector('b')?.style.setProperty('view-transition-name', 'ms-title');
  });

  /* The price rolls up or down when the billing period changes it. */
  const price = byId('proPrice');
  if (price) {
    let before = price.textContent;
    new MutationObserver(() => {
      const now = price.textContent;
      if (now === before) return;
      const amount = text => parseFloat(text.replace(/[^\d.]/g, '')) || 0;
      const up = amount(now) > amount(before);
      before = now;
      // Cut where its own line ends, so it never passes over the text below or above.
      play(price, [{ transform: `translateY(${up ? 70 : -70}%)`, clipPath: up ? 'inset(-20% 0 70%)' : 'inset(70% 0 -20%)', opacity: 0 },
        { transform: 'none', clipPath: 'inset(-20% 0)', opacity: 1 }], { duration: 320, easing: SPRING });
    }).observe(price, { childList: true, characterData: true, subtree: true });
  }

  /* Someone keeps watch over the end of every page. A press gets the proverb. */
  const footer = document.querySelector('.site-footer__panel');
  if (footer && 'IntersectionObserver' in window) {
    const lookout = monkey('open', 'mk-lookout'), saying = make('em', '');
    const LINES = [['see', 'See no evil'], ['hear', 'Hear no evil'], ['speak', 'Speak no evil']];
    let turn = 0, resting = 0;
    lookout.append(saying);
    footer.append(lookout);
    lookout.addEventListener('click', () => {
      const [pose, line] = LINES[turn++ % 3];
      saying.textContent = line;
      lookout.dataset.up = '1';
      strike(lookout, pose);
      squash(lookout);
      buzz(8);
      clearTimeout(resting);
      resting = setTimeout(() => { delete lookout.dataset.up; strike(lookout, 'open'); }, 1700);
    });
    new IntersectionObserver((entries, watch) => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      watch.disconnect();
      lookout.dataset.here = '1';
      wake();
    }, { rootMargin: '0px 0px -60px' }).observe(footer);
  }

  /* 404: nothing to see here. */
  const lost = document.querySelector('.e404-num');
  if (lost && lost.textContent.trim() === '404') {
    const witness = monkey('see');
    lost.innerHTML = '4<span class="mk-zero">0</span>4';
    lost.querySelector('.mk-zero').append(witness);
    const peek = on => strike(witness, on ? 'peek' : 'see');
    lost.addEventListener('pointerenter', () => peek(true));
    lost.addEventListener('pointerleave', () => peek(false));
    lost.addEventListener('click', () => squash(witness));
    if (!calm.matches) setTimeout(() => { peek(true); setTimeout(peek, 1100, false); }, 1500);
    wake();
  }
})();
