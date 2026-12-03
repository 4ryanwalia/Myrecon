// Spotify Audio Twin finder: screenshot reader, match codes and captions.
// Spotify keeps Audio Twins anonymous ("Identifying information is not
// shared", newsroom post of 2 Dec 2026), so nothing here looks anyone up.
//
// Two codes, both made from details that BOTH twins can see:
// - Artist code (v2): the two artists on the "How you're connected" card,
//   normalised and sorted, so From/To order does not matter.
// - Details code (v1): both people's city, age and star sign, sorted.
// The codes only help if BOTH people choose to post them.
//
// Screenshots are read on the device with a self-hosted Tesseract.js
// (assets/vendor/tesseract), loaded only when a file is picked. Images and
// typed details never leave the browser: no upload, beacon or storage call.
//
// FROZEN: never change the salts (audiotwin-2026-v1, audiotwin-2026-v2),
// normCity, normArtist, the field order or the sort. Codes people already
// posted would stop matching. Add a v3 instead.
(function (root) {
  'use strict';

  const SIGNS = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32

  function fold(value) {
    return String(value || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  function normCity(value) {
    return fold(String(value || '').split(',')[0]).replace(/[^a-z0-9]/g, '');
  }

  function normArtist(value) {
    return fold(value).replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');
  }

  function cleanText(value, max) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  // ---- Screenshot text parser (pure; tested in Node) ----------------------
  function parseCardText(raw) {
    const text = String(raw || '').replace(/\r/g, '').replace(/[‘’‛`]/g, "'").replace(/[“”]/g, '"');
    const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const flat = lines.join(' ');
    const out = {};

    // "Your audio twin is close to" / "Barcelona, Spain"
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/close to\s*(.*)$/i);
      if (m) {
        const city = cleanText(m[1] || lines[i + 1] || '', 60).replace(/[^\p{L}\p{N}\s,.'-]/gu, '').trim();
        if (city) out.city = city;
        break;
      }
    }

    // "Age: Star sign:" then "33 Virgo" (two columns read left to right)
    const ageAt = lines.findIndex((l) => /\bage\b/i.test(l));
    if (ageAt >= 0) {
      const scope = lines.slice(ageAt, ageAt + 3).join(' ');
      const age = scope.match(/\b(1[89]|[2-9]\d)\b/);
      if (age) out.age = Number(age[1]);
    }
    const signAt = lines.findIndex((l) => /star\s*sign/i.test(l));
    const signScope = signAt >= 0 ? lines.slice(signAt, signAt + 3).join(' ') : flat;
    const sign = SIGNS.find((s) => new RegExp(`\\b${s}\\b`, 'i').test(signScope));
    if (sign) out.sign = sign;

    // "Usually listens: Joined Spotify:" then "Late night June 2020"
    const joined = flat.match(new RegExp(`\\b(${MONTHS.join('|')})\\s+((?:19|20)\\d{2})\\b`, 'i'));
    if (joined) out.joined = `${joined[1][0].toUpperCase()}${joined[1].slice(1).toLowerCase()} ${joined[2]}`;
    const listenAt = lines.findIndex((l) => /usually\s*listens/i.test(l));
    if (listenAt >= 0) {
      const tidy = (s) => {
        let v = String(s || '').replace(/joined\s*spotify:?.*$/i, '');
        if (joined) v = v.replace(new RegExp(`\\b${joined[1]}\\s+${joined[2]}\\b`, 'i'), '');
        return cleanText(v.replace(/usually\s*listens:?/i, '').replace(/[^\p{L}\s-]/gu, ''), 30);
      };
      const when = tidy(lines[listenAt].split(/usually\s*listens:?/i)[1]) || tidy(lines[listenAt + 1]);
      if (when) out.listens = when;
    }

    // "You two hop from Trueno to Kacey Musgraves without missing a beat."
    const hop = flat.match(/\bfrom\s+(.+?)\s+to\s+(.+?)(?=\s+without\b|\s+and\s+back\b|[.!,]|\s+\d+\s+of\s+your\b|$)/i);
    if (hop) {
      const a = cleanText(hop[1], 60);
      const b = cleanText(hop[2], 60);
      if (a && b && a.split(' ').length <= 6 && b.split(' ').length <= 6) {
        out.artistFrom = a;
        out.artistTo = b;
      }
    }
    const genre = flat.match(/\bshare\s+(.+?)\s+as\s+a\s+top\s+genre/i);
    if (genre) out.genre = cleanText(genre[1], 40);
    return out;
  }

  async function sha256Code(prefix, salt, parts) {
    const bytes = new TextEncoder().encode(`${salt}#${parts.slice().sort().join('#')}`);
    const digest = new Uint8Array(await root.crypto.subtle.digest('SHA-256', bytes));
    let bits = 0;
    let value = 0;
    let code = '';
    for (const byte of digest) {
      value = ((value << 8) | byte) & 0xffff;
      bits += 8;
      while (bits >= 5 && code.length < 6) {
        code += ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
      if (code.length === 6) break;
    }
    return `${prefix}${code}`;
  }

  const detailsCode = (me, twin) => sha256Code('AT', 'audiotwin-2026-v1', [
    `${normCity(me.city)}|${me.age}|${me.sign}`,
    `${normCity(twin.city)}|${twin.age}|${twin.sign}`,
  ]);
  const artistCode = (a, b) => sha256Code('TW', 'audiotwin-2026-v2', [normArtist(a), normArtist(b)]);

  const api = { parseCardText, normCity, normArtist, detailsCode, artistCode };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;
  root.AudioTwin = api;

  // ---- Option 1: a username the twin shared --------------------------------
  // Only ever a handle the visitor typed. It goes to the existing username
  // sweep; the direct links are opened by the visitor's own browser.
  const handleForm = document.getElementById('twin-handle-form');
  const handleDirect = document.getElementById('twin-handle-direct');
  function handleFrom(value) {
    let v = String(value || '').trim();
    const url = v.match(/^(?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}\/(?:@)?([^/?#\s]+)/i);
    if (url) v = url[1];
    return v.replace(/^@+/, '').slice(0, 60);
  }
  if (handleForm) {
    const input = handleForm.elements.q;
    const renderDirect = () => {
      if (!handleDirect) return;
      const h = handleFrom(input.value);
      handleDirect.replaceChildren();
      if (!/^[A-Za-z0-9._-]{2,30}$/.test(h)) { handleDirect.hidden = true; return; }
      const enc = encodeURIComponent(h);
      handleDirect.append(document.createTextNode('Or open it yourself: '));
      [
        ['Instagram', `https://www.instagram.com/${enc}/`],
        ['TikTok', `https://www.tiktok.com/@${enc}`],
        ['X', `https://x.com/${enc}`],
        ['Threads', `https://www.threads.net/@${enc}`],
        ['Reddit', `https://www.reddit.com/user/${enc}/`],
      ].forEach(([name, href], i) => {
        if (i) handleDirect.append(document.createTextNode(' · '));
        const a = document.createElement('a');
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = name;
        handleDirect.append(a);
      });
      handleDirect.hidden = false;
    };
    input.addEventListener('input', renderDirect);
    handleForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const raw = String(input.value || '').trim();
      const q = /^https?:\/\//i.test(raw) ? raw : raw.replace(/^@+/, '');
      if (!q) return;
      root.MyReconAnalytics?.toolCtaSubmit?.('username', 'audio_twin');
      root.location.assign(`/#${new URLSearchParams({ tool: 'username', q }).toString()}`);
    });
  }

  // ---- Page wiring ----------------------------------------------------------
  const form = document.getElementById('audio-twin-form');
  const out = document.getElementById('audio-twin-result');
  if (!form || !out) return;

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(attrs || {})) node.setAttribute(key, val);
    if (text != null) node.textContent = text;
    return node;
  }

  function copyButton(getText, label) {
    const name = label || 'Copy';
    const btn = el('button', { type: 'button', class: 'twin-copy' }, name);
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(getText());
        btn.textContent = 'Copied';
      } catch (err) {
        btn.textContent = 'Select the text and copy it';
      }
      setTimeout(() => { btn.textContent = name; }, 2000);
    });
    return btn;
  }

  // scrollIntoView would also scroll the clipped stage; move the window only.
  function scrollToEl(node) {
    if (!node) return;
    const reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.scrollTo({ top: node.getBoundingClientRect().top + root.scrollY - 80, behavior: reduce ? 'auto' : 'smooth' });
  }

  function block(title, text) {
    const wrap = el('div', { class: 'twin-block' });
    wrap.append(el('h3', {}, title), el('p', { class: 'twin-text' }, text), copyButton(() => text));
    return wrap;
  }

  // ---- Screenshot reading -------------------------------------------------
  const fileInput = document.getElementById('twin-shots');
  const status = document.getElementById('twin-read-status');
  const VENDOR = '/assets/vendor/tesseract';
  let workerPromise = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error(`Could not load ${src}`));
      document.head.append(s);
    });
  }

  function getWorker(onProgress) {
    if (!workerPromise) {
      workerPromise = (async () => {
        if (!root.Tesseract) await loadScript(`${VENDOR}/tesseract.min.js`);
        // Same SIMD probe tesseract.js uses. The separate .js + .wasm core is
        // used because the .wasm.js build fetches a data: URL that CSP blocks.
        const simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
        return root.Tesseract.createWorker('eng', 1, {
          workerPath: `${VENDOR}/worker.min.js`,
          workerBlobURL: false,
          corePath: `${VENDOR}/tesseract-core-${simd ? 'simd-' : ''}lstm.js`,
          langPath: `${VENDOR}/lang`,
          cacheMethod: 'none',
          logger: (m) => onProgress && onProgress(m),
        });
      })();
      workerPromise.catch(() => { workerPromise = null; });
    }
    return workerPromise;
  }

  // Wrapped cards are light text on dark art: grey, invert, stretch contrast.
  async function prepare(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(2, Math.max(1, 1080 / bitmap.width));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close && bitmap.close();
    const img = ctx.getImageData(0, 0, w, h);
    const px = img.data;
    const hist = new Uint32Array(256);
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) {
      const y = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
      px[i] = y;
      hist[y]++;
      sum += y;
    }
    const n = px.length / 4;
    const invert = sum / n < 128;
    let lo = 0;
    let hi = 255;
    for (let acc = 0; lo < 255 && (acc += hist[lo]) < n * 0.01; lo++);
    for (let acc = 0; hi > 0 && (acc += hist[hi]) < n * 0.01; hi--);
    const span = Math.max(1, hi - lo);
    for (let i = 0; i < px.length; i += 4) {
      let y = Math.min(255, Math.max(0, ((px[i] - lo) * 255) / span));
      if (invert) y = 255 - y;
      px[i] = px[i + 1] = px[i + 2] = y;
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  function setField(name, value) {
    const field = form.elements[name];
    if (!field || value == null || value === '') return false;
    field.value = value;
    field.closest('.twin-field')?.classList.add('is-read');
    return true;
  }

  if (fileInput && status) {
    fileInput.addEventListener('change', async () => {
      const files = [...fileInput.files].slice(0, 4);
      if (!files.length) return;
      form.querySelectorAll('.is-read').forEach((n) => n.classList.remove('is-read'));
      status.hidden = false;
      status.className = 'twin-read-status';
      status.textContent = 'Getting the reader ready on your device (about 5 MB, first time only)...';
      try {
        const worker = await getWorker((m) => {
          if (m.status === 'recognizing text') status.textContent = `Reading your screenshots... ${Math.round(m.progress * 100)}%`;
        });
        const found = {};
        for (const file of files) {
          const canvas = await prepare(file);
          const { data } = await worker.recognize(canvas);
          for (const [k, v] of Object.entries(parseCardText(data.text))) if (found[k] == null) found[k] = v;
        }
        let count = 0;
        count += setField('twin_city', found.city);
        count += setField('twin_age', found.age);
        count += setField('twin_sign', found.sign);
        count += setField('twin_listens', found.listens);
        count += setField('twin_joined', found.joined);
        count += setField('artist_from', found.artistFrom);
        count += setField('artist_to', found.artistTo);
        count += setField('shared', found.genre);
        fileInput.value = '';
        const confirm = document.getElementById('twin-confirm');
        if (count) {
          status.classList.add('is-ok');
          status.textContent = `Is this your twin? We read ${count} detail${count === 1 ? '' : 's'} from your screenshot${files.length === 1 ? '' : 's'}. Check the highlighted boxes and fix anything we misread, then add your own details.`;
          if (!found.artistFrom) status.textContent += ' Add the "How you\'re connected" screenshot too, for the stronger artist code.';
        } else {
          status.classList.add('is-warn');
          status.textContent = 'We could not read an Audio Twin card in that image. Try a full, uncropped screenshot of the card, or type the details in below.';
        }
        scrollToEl(confirm || form);
      } catch (err) {
        status.classList.add('is-warn');
        status.textContent = 'The reader could not start in this browser. Type the details in below instead.';
      }
    });
  }

  // ---- Codes and captions -------------------------------------------------
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    out.replaceChildren();
    const data = new FormData(form);
    const twin = { city: cleanText(data.get('twin_city'), 60), age: Number(data.get('twin_age')), sign: data.get('twin_sign') };
    const me = { city: cleanText(data.get('my_city'), 60), age: Number(data.get('my_age')), sign: data.get('my_sign') };
    const artistA = cleanText(data.get('artist_from'), 60);
    const artistB = cleanText(data.get('artist_to'), 60);
    const listens = cleanText(data.get('twin_listens'), 30);
    const joined = cleanText(data.get('twin_joined'), 30);
    const shared = cleanText(data.get('shared'), 80);
    const handle = cleanText(data.get('handle'), 60).replace(/^@/, '');

    const problems = [];
    for (const [who, p] of [['your twin', twin], ['you', me]]) {
      if (!normCity(p.city)) problems.push(`Add the city for ${who}.`);
      if (!Number.isInteger(p.age) || p.age < 18 || p.age > 110) problems.push(`Add an age of 18 or over for ${who}. Audio Twin is only for listeners aged 18 and over.`);
      if (!p.sign) problems.push(`Pick the star sign for ${who}.`);
    }
    if ((artistA && !artistB) || (!artistA && artistB)) problems.push('Add both connecting artists, or leave both empty.');
    if (problems.length) {
      const box = el('div', { class: 'twin-error', role: 'alert' });
      problems.forEach((msg) => box.append(el('p', {}, msg)));
      out.append(box);
      return;
    }
    if (!(root.crypto && root.crypto.subtle)) {
      out.append(el('p', { class: 'twin-error', role: 'alert' }, 'Your browser cannot make the code here. Open the page over https in a current browser.'));
      return;
    }

    const dCode = await detailsCode(me, twin);
    const aCode = artistA && normArtist(artistA) && normArtist(artistB) ? await artistCode(artistA, artistB) : null;
    const tags = aCode ? `#${aCode} #${dCode}` : `#${dCode}`;
    const pageUrl = 'myrecon.xyz/spotify-audio-twin-finder';
    const hopLine = aCode ? ` We hop from ${artistA} to ${artistB}.` : '';
    const sharedLine = shared ? ` We share ${shared}.` : '';
    const extra = [listens && `listens ${listens.toLowerCase()}`, joined && `joined ${joined}`].filter(Boolean).join(', ');
    const twinLine = `${twin.age}, ${twin.sign}, close to ${twin.city}${extra ? `, ${extra}` : ''}`;
    const caption = `Looking for my Audio Twin from Spotify Wrapped 2026. My twin: ${twinLine}. Me: ${me.age}, ${me.sign}, ${me.city}.${hopLine}${sharedLine} If this is you, your codes are ${tags} too. Make yours at ${pageUrl} #AudioTwin #SpotifyWrapped`;
    const shortPost = `Audio Twin search: ${twin.age} ${twin.sign} near ${twin.city}, are you out there? I'm ${me.age}, ${me.sign}, ${me.city}. ${tags} #AudioTwin`;

    const head = el('div', { class: 'twin-code' });
    head.append(el('p', { class: 'twin-code__label' }, 'Your match codes'));
    const codes = el('div', { class: 'twin-code__row' });
    if (aCode) {
      const c = el('div', { class: 'twin-code__item' });
      c.append(el('p', { class: 'twin-code__value' }, `#${aCode}`), el('p', { class: 'twin-code__kind' }, 'Artist code'), copyButton(() => `#${aCode}`, 'Copy'));
      codes.append(c);
    }
    const d = el('div', { class: 'twin-code__item' });
    d.append(el('p', { class: 'twin-code__value' }, `#${dCode}`), el('p', { class: 'twin-code__kind' }, 'Details code'), copyButton(() => `#${dCode}`, 'Copy'));
    codes.append(d);
    head.append(codes);
    head.append(el('p', { class: 'twin-code__note' }, aCode
      ? 'The artist code comes from the two artists on your "How you\'re connected" card, which your twin sees too, so it is the one most likely to match. The details code is a backup built from both cities, ages and star signs.'
      : 'Your twin gets this code only if they type the same two cities, ages and star signs. Add the two connecting artists for a stronger code.'));
    out.append(head);

    out.append(block('Caption for Instagram, TikTok or Threads', caption));
    out.append(block('Short version for X or a Reddit comment', shortPost));

    const search = el('div', { class: 'twin-block' });
    search.append(el('h3', {}, 'Check whether your twin already posted'));
    search.append(el('p', {}, 'These open each site\'s own search for your code. A result only appears if your twin chose to post it.'));
    const list = el('ul', { class: 'twin-links' });
    for (const code of [aCode, dCode].filter(Boolean)) {
      const lower = code.toLowerCase();
      [
        ['TikTok', `https://www.tiktok.com/tag/${lower}`],
        ['Instagram', `https://www.instagram.com/explore/tags/${lower}/`],
        ['X', `https://x.com/search?q=%23${code}&f=live`],
        ['Threads', `https://www.threads.net/search?q=%23${code}`],
        ['Reddit', `https://www.reddit.com/search/?q=${code}`],
      ].forEach(([name, href]) => {
        const li = el('li');
        li.append(el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, `${name}: #${code}`));
        list.append(li);
      });
    }
    search.append(list);
    out.append(search);

    const check = el('div', { class: 'twin-block' });
    check.append(el('h3', {}, 'Before you post'));
    const tips = el('ul');
    [
      'Post from an account you are happy for a stranger to message. Your post shows that account to everyone, not just your twin.',
      'Use your city, never your street, school or workplace.',
      'Crop your Wrapped screenshot so it shows only the Audio Twin cards.',
    ].forEach((t) => tips.append(el('li', {}, t)));
    check.append(tips);
    if (handle) {
      const p = el('p');
      p.append('See what ');
      p.append(el('strong', {}, `@${handle}`));
      p.append(' already shows on other sites before you post it: ');
      const params = new URLSearchParams({ tool: 'username', q: handle });
      p.append(el('a', { href: `/#${params.toString()}` }, 'run a free username check on your own handle'));
      p.append('.');
      check.append(p);
    }
    out.append(check);

    const ice = el('div', { class: 'twin-block' });
    ice.append(el('h3', {}, 'If you find each other: openers to copy'));
    const songBit = aCode ? `${artistA} into ${artistB}` : (shared || 'the same songs');
    [
      `Spotify says we're Audio Twins. Be honest: how many times did you go from ${songBit} this year?`,
      'Okay, twin: what\'s one song in your Wrapped you would never admit to in public?',
      `Hi from ${me.city}! Spotify matched us. Want to start a Blend and see how close our taste really is?`,
      'Swap: send me the song you think I haven\'t heard, and I\'ll send you mine.',
    ].forEach((line) => {
      const row = el('div', { class: 'twin-opener' });
      row.append(el('p', { class: 'twin-text' }, line), copyButton(() => line));
      ice.append(row);
    });
    out.append(ice);

    scrollToEl(head);
  });
})(typeof window !== 'undefined' ? window : globalThis);
