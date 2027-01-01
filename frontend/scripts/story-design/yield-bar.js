  /* A cookie dialog, an app prompt or any other bar at the foot of the screen comes first: ours steps aside. */
  function yieldBar(tell) {
    let was = false, queued = false;
    const atFoot = el => {
      if (!el || el.nodeType !== 1 || el.contains(art)) return false;
      const style = getComputedStyle(el);
      if (style.position !== 'fixed' || style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return false;
      const r = el.getBoundingClientRect();
      return r.width > innerWidth * .3 && r.height > 24 && r.bottom > innerHeight - 90 && r.top < innerHeight;
    };
    const look = () => {
      queued = false;
      const now = [...document.body.children].some(el => el.tagName !== 'SCRIPT' && (atFoot(el) || [...el.children].slice(0, 8).some(atFoot)));
      if (now !== was) tell(was = now);
    };
    // Once at the next frame, and once more when a slide-in has settled.
    const soon = () => { if (!queued) { queued = true; requestAnimationFrame(look); setTimeout(look, 500); } };
    const seen = new MutationObserver(soon);
    const follow = el => { if (!/^(MAIN|HEADER|FOOTER|SCRIPT)$/.test(el.tagName)) seen.observe(el, { attributes: true, childList: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'data-anchor-status'] }); };
    new MutationObserver(changes => { changes.forEach(c => c.addedNodes.forEach(n => { if (n.nodeType === 1) follow(n); })); soon(); }).observe(document.body, { childList: true });
    [...document.body.children].forEach(follow);
    look();
  }
