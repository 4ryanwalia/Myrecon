// Spotify Audio Twin match code and caption generator.
// Spotify keeps Audio Twins anonymous ("Identifying information is not
// shared", newsroom post of 2 Dec 2026), so nothing here looks anyone up.
// Both twins type the two sets of card details (city, age, star sign); the
// pair is sorted before hashing, so each twin gets the same code from their
// own side. The code only helps if BOTH people choose to post it.
// Runs entirely in the browser: no fetch, beacon or storage call.
// FROZEN: never change the salt (audiotwin-2026-v1), normCity, the field
// order or the sort. Codes people already posted would stop matching.
(function () {
  'use strict';

  const form = document.getElementById('audio-twin-form');
  const out = document.getElementById('audio-twin-result');
  if (!form || !out) return;

  const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32

  function normCity(value) {
    return String(value || '')
      .split(',')[0]
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  }

  function cleanText(value, max) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  function personKey(city, age, sign) {
    return `${normCity(city)}|${age}|${sign}`;
  }

  async function matchCode(a, b) {
    const pair = [a, b].sort().join('#');
    const bytes = new TextEncoder().encode(`audiotwin-2026-v1#${pair}`);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    let bits = 0;
    let value = 0;
    let code = '';
    for (const byte of digest) {
      value = (value << 8) | byte;
      bits += 8;
      while (bits >= 5 && code.length < 6) {
        code += ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
      if (code.length === 6) break;
    }
    return `AT${code}`;
  }

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(attrs || {})) node.setAttribute(key, val);
    if (text != null) node.textContent = text;
    return node;
  }

  function copyButton(getText, label) {
    const btn = el('button', { type: 'button', class: 'btn btn-secondary twin-copy' }, label || 'Copy');
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(getText());
        btn.textContent = 'Copied';
      } catch (err) {
        btn.textContent = 'Select the text and copy it';
      }
      setTimeout(() => { btn.textContent = label || 'Copy'; }, 2000);
    });
    return btn;
  }

  function block(title, text) {
    const wrap = el('div', { class: 'twin-block' });
    wrap.append(el('h3', {}, title));
    const pre = el('p', { class: 'twin-text' }, text);
    wrap.append(pre, copyButton(() => text));
    return wrap;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    out.replaceChildren();
    const data = new FormData(form);
    const twin = { city: cleanText(data.get('twin_city'), 60), age: Number(data.get('twin_age')), sign: data.get('twin_sign') };
    const me = { city: cleanText(data.get('my_city'), 60), age: Number(data.get('my_age')), sign: data.get('my_sign') };
    const shared = cleanText(data.get('shared'), 80);
    const handle = cleanText(data.get('handle'), 60).replace(/^@/, '');

    const problems = [];
    for (const [who, p] of [['your twin', twin], ['you', me]]) {
      if (!normCity(p.city)) problems.push(`Add the city for ${who}.`);
      if (!Number.isInteger(p.age) || p.age < 18 || p.age > 110) problems.push(`Add an age of 18 or over for ${who}. Audio Twin is only for listeners aged 18 and over.`);
      if (!p.sign) problems.push(`Pick the star sign for ${who}.`);
    }
    if (problems.length) {
      const box = el('div', { class: 'twin-error', role: 'alert' });
      problems.forEach((msg) => box.append(el('p', {}, msg)));
      out.append(box);
      return;
    }
    if (!(window.crypto && crypto.subtle)) {
      out.append(el('p', { class: 'twin-error', role: 'alert' }, 'Your browser cannot make the code here. Open the page over https in a current browser.'));
      return;
    }

    const code = await matchCode(personKey(me.city, me.age, me.sign), personKey(twin.city, twin.age, twin.sign));
    const tag = `#${code}`;
    const pageUrl = 'myrecon.xyz/spotify-audio-twin-finder';
    const sharedLine = shared ? ` We both had ${shared} on repeat.` : '';
    const caption = `Looking for my Audio Twin from Spotify Wrapped 2026. My twin: ${twin.age}, ${twin.sign}, ${twin.city}. Me: ${me.age}, ${me.sign}, ${me.city}.${sharedLine} If your card shows me, your match code is ${tag} too. Make yours at ${pageUrl} #AudioTwin #SpotifyWrapped`;
    const shortPost = `Audio Twin search: ${twin.age} ${twin.sign} in ${twin.city}, are you out there? I'm ${me.age}, ${me.sign}, ${me.city}. ${tag} #AudioTwin`;

    const head = el('div', { class: 'twin-code' });
    head.append(el('p', { class: 'twin-code__label' }, 'Your match code'));
    head.append(el('p', { class: 'twin-code__value' }, tag));
    head.append(copyButton(() => tag, 'Copy code'));
    head.append(el('p', { class: 'twin-code__note' }, 'Your twin gets this same code only if they type the same two cities, ages and star signs. Spellings of the city can differ, which is why the caption also says the details in words.'));
    out.append(head);

    out.append(block('Caption for Instagram, TikTok or Threads', caption));
    out.append(block('Short version for X or a Reddit comment', shortPost));

    const search = el('div', { class: 'twin-block' });
    search.append(el('h3', {}, 'Check whether your twin already posted'));
    search.append(el('p', {}, 'These open each site\'s own search for your code. A result only appears if your twin chose to post it.'));
    const lower = code.toLowerCase();
    const links = [
      ['TikTok', `https://www.tiktok.com/tag/${lower}`],
      ['Instagram', `https://www.instagram.com/explore/tags/${lower}/`],
      ['X', `https://x.com/search?q=%23${code}&f=live`],
      ['Threads', `https://www.threads.net/search?q=%23${code}`],
      ['Reddit', `https://www.reddit.com/search/?q=${code}`],
    ];
    const list = el('ul', { class: 'twin-links' });
    links.forEach(([name, href]) => {
      const li = el('li');
      li.append(el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, `${name}: ${tag}`));
      list.append(li);
    });
    search.append(list);
    out.append(search);

    const check = el('div', { class: 'twin-block' });
    check.append(el('h3', {}, 'Before you post'));
    const tips = el('ul');
    [
      'Post from an account you are happy for a stranger to message. Your post shows that account to everyone, not just your twin.',
      'Use your city, never your street, school or workplace.',
      'Crop your Wrapped screenshot so it shows only the Audio Twin card.',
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
    const songBit = shared || 'the same songs';
    [
      `Spotify says we're Audio Twins. I'm guessing you also had ${songBit} on repeat at 2am?`,
      'Okay, twin: what\'s one song in your Wrapped you would never admit to in public?',
      `Hi from ${me.city}! Spotify matched us. Want to start a Blend and see how close our taste really is?`,
      'Swap: send me the song you think I haven\'t heard, and I\'ll send you mine.',
    ].forEach((line) => {
      const row = el('div', { class: 'twin-opener' });
      row.append(el('p', { class: 'twin-text' }, line), copyButton(() => line));
      ice.append(row);
    });
    out.append(ice);

    out.querySelector('.twin-code__value')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
})();
