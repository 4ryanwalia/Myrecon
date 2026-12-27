/* The theme button goes light, dark, Shady, light. The page's own handler still does
   light and dark. This adds the step in between and remembers it under its own key. */
(() => {
  const lamp = document.getElementById('themeToggle'), root = document.documentElement;
  if (!lamp) return;
  const bar = document.querySelector('meta[name="theme-color"]'), plain = bar?.content;
  const shady = () => root.dataset.look === 'shady';
  const save = on => {
    try {
      if (on) { localStorage.setItem('myosint-look', 'shady'); localStorage.setItem('myrecon-theme', 'dark'); }
      else localStorage.removeItem('myosint-look');
    } catch {}
  };

  // Other scripts name the button for two themes, so its name is set after each change.
  const name = () => {
    const label = `Switch to ${shady() ? 'light' : root.dataset.theme === 'light' ? 'dark' : 'Shady'} theme`;
    lamp.setAttribute('aria-label', label);
    lamp.title = label;
    if (!bar) return;
    if (shady()) bar.content = '#050806';
    else if (bar.content === '#050806') bar.content = plain;
  };
  new MutationObserver(name).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-look'] });
  name();

  // A short word under the button says which look this is.
  const word = document.createElement('span');
  word.className = 'ms-look';
  word.setAttribute('role', 'status');
  document.body.append(word);
  let timer;
  const say = text => {
    const box = lamp.getBoundingClientRect();
    word.style.left = Math.min(box.left + box.width / 2, innerWidth - 44) + 'px';
    word.style.top = box.bottom + 6 + 'px';
    word.textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => { word.textContent = ''; }, 1600);
  };

  addEventListener('click', e => {
    if (!lamp.contains(e.target)) return;
    if (shady()) {
      delete root.dataset.look;
      save(false);
      say('Light');
    } else if (root.dataset.theme === 'light') say('Dark');
    else {
      e.stopImmediatePropagation();
      root.dataset.look = 'shady';
      save(true);
      say('Shady');
    }
  }, true);
})();
