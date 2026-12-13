// A decorative sweep. No lookup state or user data enters this illustration.
(() => {
  'use strict';
  const orbit = document.querySelector('#fxOrbit[data-ms-sweep]');
  const sweep = orbit?.querySelector('.orbit-sweep');
  if (!sweep?.getAnimations) return;

  const colors = {
    Instagram: '#f02b79', Snapchat: '#fffc00', X: 'var(--ms-text)', TikTok: '#25f4ee',
    Facebook: '#0866ff', YouTube: '#ff0033', Reddit: '#ff4500', Discord: '#7289ff',
    Telegram: '#2aabee', Threads: 'var(--ms-text)', GitHub: 'var(--ms-text)',
    Twitch: '#a970ff', Spotify: '#1ed760', Pinterest: '#e60023', Steam: '#66c0f4',
    Medium: 'var(--ms-text)'
  };
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const rings = [...orbit.querySelectorAll('.orbit-rot')];
  const timing = el => el.getAnimations().find(a => a.animationName === 'fx-spin')?.effect.getComputedTiming();
  const turn = n => (n % 1 + 1) % 1;
  let visible = !('IntersectionObserver' in window);
  let timer, cycle, previous = new Set();
  const lit = new Map();

  function clearLights() {
    for (const node of lit.values()) {
      for (const part of [node, node.previousElementSibling]) {
        part.classList.remove('hit');
        part.style.removeProperty('--contact');
      }
    }
    lit.clear();
    orbit.style.removeProperty('--contact');
  }

  function light({node, sector}) {
    const color = colors[node.dataset.name] || 'var(--ms-text)';
    lit.set(sector, node);
    // The center follows the latest contact. Earlier spokes keep their own
    // colors as they continue rotating with the platform until the reset.
    orbit.style.setProperty('--contact', color);
    for (const part of [node, node.previousElementSibling]) {
      part.style.setProperty('--contact', color);
      part.classList.add('hit');
    }
  }

  function plan() {
    clearTimeout(timer);
    const paused = motion.matches || document.hidden || !visible;
    orbit.classList.toggle('paused', paused);
    if (paused) {
      cycle = undefined;
      return clearLights();
    }
    const arm = timing(sweep);
    if (arm?.progress == null) return clearLights();
    if (cycle !== arm.currentIteration) {
      previous = new Set(lit.values());
      clearLights();
      cycle = arm.currentIteration;
    }

    // Solve for each crossing in turns, accounting for counter-rotating
    // rings. The contact arc is the actual apparent width of the icon.
    const windows = [[], [], []];
    for (const ring of rings) {
      const diameter = ring.parentElement.offsetWidth;
      if (!diameter) continue; // the middle ring is hidden on phones
      const spin = timing(ring);
      if (spin?.progress == null) continue;
      const speed = 1 - (spin.direction === 'reverse' ? -1 : 1) * arm.duration / spin.duration;
      for (const node of ring.querySelectorAll('.node')) {
        const offset = parseFloat(node.style.getPropertyValue('--a')) / 360;
        const arc = Math.asin(Math.min(1, node.offsetWidth / diameter)) / (2 * Math.PI);
        const center = arm.progress + turn(offset + spin.progress - arm.progress) / speed;
        if (center >= 1) continue;
        const sector = Math.floor(center * 3);
        if (lit.has(sector) || node.classList.contains('hit')) continue;
        windows[sector].push({
          node, sector, start: center - arc / speed, end: Math.min(1, center + arc / speed)
        });
      }
    }

    // Leave time to see the last connection before the next revolution.
    const contacts = [];
    for (const group of windows) {
      const spaced = group.filter(item => item.start > (contacts.at(-1)?.end ?? -1) + .035);
      const early = spaced.filter(item => item.start <= .83);
      const options = early.length ? early : spaced;
      const fresh = options.filter(item => !previous.has(item.node));
      const pool = fresh.length ? fresh : options;
      if (pool.length) contacts.push(pool[Math.floor(Math.random() * pool.length)]);
    }

    // Only wake at a selected crossing. Skip contacts missed by a delayed
    // frame, and retain every illuminated platform until animationiteration.
    function update() {
      const now = timing(sweep);
      if (now?.progress == null || now.currentIteration !== cycle) return;
      while (contacts.length && contacts[0].start <= now.progress) {
        const contact = contacts.shift();
        if (contact.end > now.progress) light(contact);
      }
      if (!contacts.length) return;
      const remaining = (contacts[0].start - now.progress) * now.duration;
      timer = setTimeout(update, Math.max(16, remaining));
    }
    update();
  }

  sweep.addEventListener('animationiteration', plan);
  document.addEventListener('visibilitychange', plan);
  motion.addEventListener('change', plan);
  if ('ResizeObserver' in window) {
    const resize = new ResizeObserver(plan);
    for (const ring of rings) resize.observe(ring);
  } else window.addEventListener('resize', plan);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      plan();
    }).observe(orbit);
  } else plan();
})();
