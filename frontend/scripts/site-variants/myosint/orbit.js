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
  let timer, active, previous = new Set();

  function light(node) {
    if (active === node) return;
    if (active) {
      active.classList.remove('hit');
      active.previousElementSibling.classList.remove('hit');
    }
    active = node;
    if (!node) {
      orbit.style.removeProperty('--contact');
      return;
    }
    orbit.style.setProperty('--contact', colors[node.dataset.name] || 'var(--ms-text)');
    node.previousElementSibling.classList.add('hit');
    node.classList.add('hit');
  }

  function plan() {
    clearTimeout(timer);
    light(null);
    const paused = motion.matches || document.hidden || !visible;
    orbit.classList.toggle('paused', paused);
    if (paused) return;
    const arm = timing(sweep);
    if (arm?.progress == null) return;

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
        windows[Math.floor(center * 3)].push({
          node, start: center - arc / speed, end: Math.min(1, center + arc / speed)
        });
      }
    }

    // Three well-spaced connections per revolution. Prefer fresh platforms
    // and never queue a hidden node or two competing connector colors.
    const contacts = [];
    for (const group of windows) {
      const spaced = group.filter(item => item.start > (contacts.at(-1)?.end ?? -1) + .035);
      const fresh = spaced.filter(item => !previous.has(item.node));
      const pool = fresh.length ? fresh : spaced;
      if (pool.length) contacts.push(pool[Math.floor(Math.random() * pool.length)]);
    }
    previous = new Set(contacts.map(item => item.node));

    // Read the CSS clock at each boundary. No frame loop or accumulating
    // timeouts. Late frames skip expired contacts instead of replaying them.
    function update() {
      const now = timing(sweep);
      if (now?.progress == null || now.currentIteration !== arm.currentIteration) return light(null);
      const next = contacts.find(item => item.end > now.progress);
      if (!next) return light(null);
      const inside = now.progress >= next.start;
      light(inside ? next.node : null);
      const remaining = ((inside ? next.end : next.start) - now.progress) * now.duration;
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
