/* Photo Search, on its own page and as a tab on the home page. Shrinks one photo in the browser, sends it to our API and lists the
 * public pages that show a copy. Nothing is written to browser storage. */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const form = byId('pcForm');
  if (!form) return;

  const URL_PATH = (window.MYRECON?.apiBase || '') + '/api/photo-check';
  const MAX_FILE = 40 * 1024 * 1024;
  const MAX_SENT = 480 * 1000;      // the API refuses anything over 500 KB
  const FIRST_SHOWN = 12;
  const LENS = 'https://images.google.com/';
  const PITCH = 'See where your photo appears online';
  const account = window.MyReconAccount;

  let photo = null;                 // a canvas holding the chosen photo
  let part = null;                  // the square being searched, in canvas pixels; null means all of it
  const searched = new Set();       // parts of this photo already searched, so none is paid for twice
  let previewUrl = null;
  let running = false;
  let choice = 0;                   // the newest file choice wins
  let access = null;
  let heard = 0;                    // when `access` arrived, to count its wait down
  let owner;                        // whose results are on screen

  // ---- small helpers ----------------------------------------------------
  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child != null));
    return node;
  }
  function safeUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
    } catch { return null; }
  }
  const outside = (href, text, label) => {
    const link = el('a', { href, target: '_blank', rel: 'noopener noreferrer nofollow' }, text);
    if (label) link.setAttribute('aria-label', label);
    return link;
  };
  function showError(message, withLens) {
    const box = byId('pcError');
    box.replaceChildren(message || '');
    if (message && withLens) box.append(' ', outside(LENS, 'Open Google Images'), ' and press the camera icon.');
    box.hidden = !message;
  }
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  function clearResults() {
    byId('pcResults').hidden = true;
    byId('pcResults').replaceChildren();
  }

  // ---- access -----------------------------------------------------------
  function setAccess(data) {
    access = data;
    heard = Date.now();
  }
  const waitLeft = () => access?.allowed && access.wait_seconds > 0
    ? Math.max(0, access.wait_seconds - Math.floor((Date.now() - heard) / 1000)) : 0;
  // Rounded up, like the server, so nobody comes back too early.
  function waitText(seconds) {
    const [size, name] = seconds > 86400 ? [86400, 'day'] : [3600, 'hour'];
    const count = Math.max(1, Math.ceil(seconds / size));
    return `${count} ${name}${count === 1 ? '' : 's'} left until your next photo search`;
  }
  function panel(title, note, { signIn = false, plans = false, retry = false } = {}) {
    byId('pcAccessTitle').textContent = title;
    byId('pcAccessNote').textContent = note;
    byId('pcSignIn').hidden = !signIn;
    byId('pcPlans').hidden = !plans;
    byId('pcRetry').hidden = !retry;
    byId('pcAccess').hidden = false;
    form.hidden = true;
  }

  function showAccess() {
    if (!access) return;
    if (access.reason === 'sign_in_required') {
      return panel(PITCH, 'Photo Search comes with Pro. Sign in with the Google account you use for Pro, or see the plans.', { signIn: true, plans: true });
    }
    if (!access.allowed) {
      return panel(PITCH, 'Photo Search comes with Pro. This account is on the free plan.', { plans: true });
    }
    const wait = waitLeft();
    if (wait && !photo) {           // with a photo still open, its results stay on screen
      const opens = new Date(Date.now() + wait * 1000).toLocaleString('en', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
      return panel(waitText(wait), `It opens on ${opens}.`);
    }
    byId('pcAccess').hidden = true;
    form.hidden = false;
    byId('pcLeft').textContent = access.unlimited
      ? `Test account, no monthly limit.${Number.isInteger(access.site_searches_left) ? ` ${access.site_searches_left} searches left for the whole site this month.` : ''}`
      : wait ? `${waitText(wait)}.` : '1 photo search ready';
    updateButton();
  }

  let asking = 0;
  async function loadAccess() {
    const turn = ++asking;
    try {
      await account?.ready;
      const headers = account ? await account.authHeaders() : {};
      const user = account?.state().user || null;
      if (turn !== asking) return;
      // Results belong to the account that ran the search.
      if (owner !== undefined && owner !== (user?.uid || null)) { clearResults(); showError(''); }
      owner = user?.uid || null;
      if (account?.enabled && !user) {
        setAccess({ allowed: false, reason: 'sign_in_required' });
        return showAccess();
      }
      const res = await fetch(URL_PATH, { headers });
      const data = await res.json().catch(() => ({}));
      if (turn !== asking) return;
      if (res.status === 404 || res.status === 503) {
        return panel('Photo Search is not available right now', 'Please come back later. Your other tools still work.');
      }
      if (!res.ok) throw new Error();
      setAccess(data);
      showAccess();
    } catch {
      if (turn === asking) panel('We could not check your account', 'Check your connection and try again.', { retry: true });
    }
  }

  // ---- the photo --------------------------------------------------------
  function updateButton() {
    const again = searched.has(partKey());
    byId('pcRun').disabled = running || !photo || again || waitLeft() > 0;
    byId('pcRun').textContent = running ? 'Searching' : again ? 'Already searched' : 'Search photo';
  }

  const toJpeg = (canvas, quality) => new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));

  // Redrawing the picture also drops its location, camera and other hidden details.
  function redraw(from, box, side) {
    const scale = Math.min(1, side / Math.max(box.w, box.h));
    const canvas = el('canvas', { width: Math.max(1, Math.round(box.w * scale)), height: Math.max(1, Math.round(box.h * scale)) });
    const paint = canvas.getContext('2d');
    paint.fillStyle = '#fff';       // a transparent logo would turn black in a JPEG
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.drawImage(from, box.x, box.y, box.w, box.h, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  async function open(file) {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    try { return redraw(bitmap, { x: 0, y: 0, w: bitmap.width, h: bitmap.height }, 2400); } finally { bitmap.close(); }
  }
  async function toSend() {
    const box = part ? { x: part.x, y: part.y, w: part.size, h: part.size } : { x: 0, y: 0, w: photo.width, h: photo.height };
    for (const [side, quality] of [[1600, .9], [1600, .8], [1280, .8], [1024, .75], [800, .7], [640, .6]]) {
      const blob = await toJpeg(redraw(photo, box, side), quality);
      if (blob && blob.size <= MAX_SENT) return blob;
    }
    throw new Error('too large');
  }

  // ---- the square part ---------------------------------------------------
  const partKey = () => photo ? (part ? [part.x, part.y, part.size].join() : 'whole') : '';
  function movePart(x, y, size) {
    size = Math.round(Math.min(size, photo.width, photo.height));
    const keep = (value, room) => Math.round(Math.max(0, Math.min(value, room)));
    part = { x: keep(x, photo.width - size), y: keep(y, photo.height - size), size };
    Object.assign(byId('pcFrame').style, {
      left: `${part.x / photo.width * 100}%`, top: `${part.y / photo.height * 100}%`,
      width: `${size / photo.width * 100}%`, height: `${size / photo.height * 100}%`,
    });
    updateButton();
  }
  const wantedSize = () => Math.min(photo.width, photo.height) * byId('pcSize').value / 100;
  function choosePart(crop) {
    form.querySelector(`[name=pcPart][value=${crop ? 'crop' : 'whole'}]`).checked = true;
    byId('pcFrame').hidden = byId('pcSizeRow').hidden = !crop;
    part = null;
    if (crop && photo) {
      const size = wantedSize();    // faces usually sit in the middle, a little above centre
      movePart((photo.width - size) / 2, (photo.height - size) / 3, size);
    } else updateButton();
  }

  function forgetPhoto() {
    photo = null;
    searched.clear();
    byId('pcSize').value = 65;
    choosePart(false);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    byId('pcPreview').removeAttribute('src');
    byId('pcChosen').hidden = true;
    byId('pcPick').hidden = false;
  }

  async function choose(file) {
    if (!file || running) return;
    const turn = ++choice;
    showError('');
    clearResults();
    forgetPhoto();
    updateButton();
    if (file.size > MAX_FILE) return showError('This photo is over 40 MB. Choose a smaller one.');
    let opened, shown;
    try {
      opened = await open(file);
      shown = await toJpeg(opened, .85);
      if (!shown) throw new Error();
    } catch {
      if (turn !== choice) return;
      return showError(/hei[cf]/i.test(file.type + file.name)
        ? 'This is an iPhone HEIC photo, which browsers cannot open. Save it as a JPEG first.'
        : 'This file could not be opened as a photo. Use a JPEG, PNG or WebP.');
    }
    if (turn !== choice) return;
    photo = opened;
    previewUrl = URL.createObjectURL(shown);
    byId('pcPreview').src = previewUrl;
    byId('pcName').textContent = file.name || 'Pasted photo';
    byId('pcPick').hidden = true;
    byId('pcChosen').hidden = false;
    updateButton();
  }

  // ---- results ----------------------------------------------------------
  function item(row) {
    const href = safeUrl(row.url);
    if (!href) return null;
    const letter = (row.site || '?').charAt(0).toUpperCase();
    const thumb = el('span', { className: 'pc-thumb' });
    thumb.setAttribute('aria-hidden', 'true');
    const src = safeUrl(row.thumbnail);
    if (src) {
      const img = el('img', { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
      img.addEventListener('error', () => thumb.replaceChildren(letter), { once: true });
      img.src = src;
      thumb.append(img);
    } else thumb.append(letter);
    const links = el('div', { className: 'pc-links' }, outside(href, 'Open page', `Open page: ${row.title}`));
    if (row.handle) {
      links.append(el('a', {
        href: `/#tool=username&q=${encodeURIComponent(row.handle)}`, target: '_blank', rel: 'noopener',
      }, `Search username ${row.handle}`));
    }
    return el('li', { className: 'pc-item' }, thumb, el('div', {},
      el('p', { className: 'pc-site' }, row.date ? `${row.site} · ${row.date}` : row.site),
      el('p', { className: 'pc-title' }, row.title), links));
  }

  function group(name, rows, count) {
    if (!rows.length) return null;
    const list = el('ul', { className: 'pc-list' }, ...rows.slice(0, FIRST_SHOWN).map(item));
    const box = el('div', { className: 'pc-group' }, el('h3', {}, `${name} `, el('span', {}, String(count))), list);
    const rest = rows.slice(FIRST_SHOWN);
    const capped = count > rows.length
      ? el('p', { className: 'pc-small pc-more' }, `Showing the first ${rows.length} of ${count}.`) : null;
    if (rest.length) {
      if (capped) capped.hidden = true;
      const more = el('button', { type: 'button', className: 'btn btn-ghost pc-more' }, `Show ${rest.length} more`);
      more.addEventListener('click', () => {
        const added = rest.map(item).filter(Boolean);
        list.append(...added);
        more.remove();
        if (capped) capped.hidden = false;
        added[0]?.querySelector('a')?.focus();
      });
      box.append(more);
    }
    if (capped) box.append(capped);
    return box;
  }

  function showResults(data) {
    const box = byId('pcResults');
    const of = kind => data.matches.filter(row => row.kind === kind);
    if (!data.total) {
      // Offered only to an account that could use it now.
      const again = photo && access.unlimited
        ? el('button', { type: 'button', className: 'btn' }, part ? 'Change the square and try again' : 'Search a square part of it') : null;
      again?.addEventListener('click', () => {
        if (!part) choosePart(true);
        form.scrollIntoView({ block: 'center', behavior: calm() });
        byId('pcFrame').focus({ preventScroll: true });
      });
      box.replaceChildren(...[
        el('h2', {}, 'No public copies found'),
        el('p', {}, !again
          ? 'First check that the page shows this photo when you are signed out, for example in a private window. If it does, the site may show a square cut from your photo, and a wider photo can miss that copy. Next time, pick the square part and match it to how the photo looks there.'
          : part ? 'Google Lens did not return a page that shows this part of the photo. If it is a profile photo, try matching the square more closely to how it looks there.'
          : 'First check that the page shows this photo when you are signed out, for example in a private window. If it does, the site may show a square cut from your photo, and a wider photo can miss that copy. You can search just the square part.'),
        again,
        el('p', {}, 'New and private pages can be missed, and so can profile photos shown only to signed-in members. This does not prove the photo is not online. You can also try ',
          outside(LENS, 'Google Images'), ', which shows similar pictures too.')].filter(Boolean));
    } else {
      box.replaceChildren(
        el('h2', {}, data.total === 1 ? '1 page shows this photo' : `${data.total} pages show this photo`),
        el('p', {}, 'A matching photo does not prove who runs an account. Photos get copied, so open each page and check.'),
        ...[group('Social profiles', of('profile'), data.counts.profile),
          group('Social media posts and pages', of('social'), data.counts.social),
          group('Web pages', of('web'), data.counts.web)].filter(Boolean));
    }
    box.hidden = false;
    box.focus({ preventScroll: true });
    box.scrollIntoView({ block: 'start', behavior: calm() });
  }

  async function run() {
    if (running || byId('pcRun').disabled) return;
    running = true;
    const asked = partKey();
    const asker = owner;
    showError('');
    clearResults();
    updateButton();
    byId('pcFile').disabled = byId('pcParts').disabled = true;
    byId('pcStatus').textContent = 'Looking for copies of this photo. This usually takes 10 to 30 seconds.';
    byId('pcStatus').hidden = false;
    try {
      const headers = { 'Content-Type': 'image/jpeg', ...(account ? await account.authHeaders() : {}) };
      const res = await fetch(URL_PATH, { method: 'POST', headers, body: await toSend(), signal: AbortSignal.timeout(110000) });
      const data = await res.json().catch(() => ({}));
      if (asker !== owner) return;
      if (res.ok && Array.isArray(data.matches)) {
        // One press, one search. Checking again needs another photo or another part.
        searched.add(asked);
        if (data.allowance) setAccess(data.allowance);
        settle();                   // before scrolling, or the page moves under it
        showResults(data);
      } else if (data.code === 'sign_in_required' || data.code === 'auth_invalid' || data.code === 'upgrade_required') {
        void loadAccess();
      } else {
        if (data.code === 'photo_wait') void loadAccess();
        showError(res.status === 429 && data.code === 'rate_limited' ? 'Too many requests. Wait a minute and try again.'
          : data.error || 'The photo search could not be completed. Please try again shortly.',
        data.code === 'photo_searches_used_up');
      }
    } catch (error) {
      if (asker === owner) {
        showError(error?.name === 'TimeoutError' ? 'The search took too long. Please try again.'
          : 'Photo Search could not be reached. Check your connection and try again.');
      }
    } finally { if (running) settle(); }
  }

  function settle() {
    running = false;
    updateButton();
    byId('pcFile').disabled = byId('pcParts').disabled = false;
    byId('pcStatus').hidden = true;
    if (access?.allowed && !form.hidden) showAccess();
  }

  // ---- wiring -----------------------------------------------------------
  byId('pcFile').addEventListener('change', event => {
    const file = event.target.files[0];
    event.target.value = '';        // choosing the same file again still counts as a choice
    void choose(file);
  });
  form.addEventListener('change', event => { if (event.target.name === 'pcPart') choosePart(event.target.value === 'crop'); });
  byId('pcSize').addEventListener('input', () => {
    if (!part) return;
    const size = wantedSize();      // grow and shrink around the middle of the square
    movePart(part.x + (part.size - size) / 2, part.y + (part.size - size) / 2, size);
  });
  const frame = byId('pcFrame');
  let grab = null;
  frame.addEventListener('pointerdown', event => {
    if (running) return;
    grab = { x: event.clientX, y: event.clientY, part, scale: photo.width / byId('pcStage').clientWidth };
    frame.setPointerCapture(event.pointerId);
  });
  frame.addEventListener('pointermove', event => {
    if (grab) movePart(grab.part.x + (event.clientX - grab.x) * grab.scale, grab.part.y + (event.clientY - grab.y) * grab.scale, grab.part.size);
  });
  for (const type of ['pointerup', 'pointercancel']) frame.addEventListener(type, () => { grab = null; });
  frame.addEventListener('keydown', event => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step || !part || running) return;
    event.preventDefault();
    const by = photo.width * .02;
    movePart(part.x + step[0] * by, part.y + step[1] * by, part.size);
  });
  const drop = byId('pcDrop');
  for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, event => { event.preventDefault(); drop.classList.add('is-over'); });
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, event => { event.preventDefault(); drop.classList.remove('is-over'); });
  drop.addEventListener('drop', event => void choose(event.dataTransfer?.files[0]));
  document.addEventListener('paste', event => {
    const file = [...(event.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
    // Not while another tab of the home page is open.
    if (file && form.offsetParent) { event.preventDefault(); void choose(file); }
  });
  form.addEventListener('submit', event => { event.preventDefault(); void run(); });
  byId('pcRetry').addEventListener('click', () => { panel('Checking your account', 'This takes a moment.'); void loadAccess(); });
  // Called straight from the click, so the browser allows the Google window.
  byId('pcSignIn').addEventListener('click', () => {
    account?.signIn('other').catch(error => {
      const message = account.friendly(error);
      if (message) byId('pcAccessNote').textContent = message;
    });
  });

  // Its own page starts at once. On the home page nothing is asked until the tab is opened.
  let started = false;
  function start() {
    if (started) return;
    started = true;
    account?.onChange(() => void loadAccess());
    void loadAccess();
    setInterval(() => {
      if (running || !(access?.wait_seconds > 0)) return;
      if (waitLeft()) showAccess(); else void loadAccess();
    }, 60000);
  }
  if (byId('toolPhoto')) window.MyOsintPhoto = Object.freeze({ select: on => { if (on) start(); } });
  else start();
})();
