// Discord ID lookup: decodes snowflake IDs in the browser. Nothing is sent to
// MyRecon or to Discord. Formulas are from Discord's developer reference
// ("Snowflakes", "Message Formatting", "Image Formatting"), read 28 Nov 2026:
//   timestamp ms = (id >> 22) + 1420070400000
//   default avatar index (new usernames) = (id >> 22) % 6
(() => {
  'use strict';
  if (typeof BigInt !== 'function') return;
  const EPOCH = 1420070400000n;
  const form = document.getElementById('discord-lookup-form');
  if (!form) return;
  const input = document.getElementById('discord-lookup-input');
  const compare = document.getElementById('discord-lookup-compare');
  const out = document.getElementById('discord-lookup-result');

  const STYLES = [
    ['t', 'Short time'], ['T', 'Medium time'], ['d', 'Short date'], ['D', 'Long date'],
    ['f', 'Long date, short time (default)'], ['F', 'Full date, short time'],
    ['s', 'Short date, short time'], ['S', 'Short date, medium time'], ['R', 'Relative time'],
  ];

  // Pull every ID out of what was pasted, with a label for what it most
  // likely is. A bare number could be a user, server, channel or message.
  const parse = (raw) => {
    const text = String(raw || '').trim();
    if (!text) return [];
    const link = text.match(/discord(?:app)?\.com\/channels\/(\d{15,20}|@me)\/(\d{15,20})(?:\/(\d{15,20}))?/i);
    if (link) {
      const found = [];
      if (link[1] !== '@me') found.push({ id: link[1], kind: 'Server' });
      found.push({ id: link[2], kind: link[1] === '@me' ? 'Direct message channel' : 'Channel' });
      if (link[3]) found.push({ id: link[3], kind: 'Message' });
      return found;
    }
    const patterns = [
      [/discord(?:app)?\.com\/users\/(\d{15,20})/i, 'User'],
      [/<@!?(\d{15,20})>/, 'User'],
      [/<@&(\d{15,20})>/, 'Role'],
      [/<#(\d{15,20})>/, 'Channel'],
      [/<a?:\w+:(\d{15,20})>/, 'Custom emoji'],
    ];
    for (const [re, kind] of patterns) {
      const m = text.match(re);
      if (m) return [{ id: m[1], kind }];
    }
    const digits = text.replace(/[\s,]/g, '');
    if (/^\d+$/.test(digits)) return [{ id: digits, kind: 'User, server, channel or message' }];
    return [{ error: 'Paste a Discord ID (digits only), a mention such as <@123...>, or a discord.com link.' }];
  };

  const decode = (id) => {
    if (!/^\d{15,20}$/.test(id)) return { error: `${id} is not a Discord ID: they are 15 to 20 digits long.` };
    const value = BigInt(id);
    if (value >= (1n << 64n)) return { error: 'That number is larger than 64 bits, so it is not a Discord ID.' };
    const ms = (value >> 22n) + EPOCH;
    if (ms > BigInt(Date.now()) + 86400000n) return { error: 'That number decodes to a date in the future, so it is not a valid Discord ID.' };
    const date = new Date(Number(ms));
    return {
      id,
      date,
      ms: Number(ms),
      unix: Number(ms / 1000n),
      avatarIndex: Number((value >> 22n) % 6n),
      worker: Number((value & 0x3E0000n) >> 17n),
      process: Number((value & 0x1F000n) >> 12n),
      increment: Number(value & 0xFFFn),
    };
  };

  const age = (fromMs, toMs = Date.now()) => {
    let days = Math.floor(Math.abs(toMs - fromMs) / 86400000);
    if (days < 1) {
      const hours = Math.floor(Math.abs(toMs - fromMs) / 3600000);
      return hours < 1 ? 'less than an hour' : `${hours} hour${hours === 1 ? '' : 's'}`;
    }
    const years = Math.floor(days / 365.2425);
    days -= Math.round(years * 365.2425);
    const months = Math.floor(days / 30.436875);
    days -= Math.round(months * 30.436875);
    const parts = [];
    if (years) parts.push(`${years} year${years === 1 ? '' : 's'}`);
    if (months) parts.push(`${months} month${months === 1 ? '' : 's'}`);
    if (days > 0 || !parts.length) parts.push(`${days} day${days === 1 ? '' : 's'}`);
    return parts.join(', ');
  };

  const el = (tag, attrs = {}, text) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const copyButton = (value) => {
    const btn = el('button', { type: 'button', class: 'discord-copy' }, 'Copy');
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(value);
        btn.textContent = 'Copied';
      } catch {
        btn.textContent = 'Select and copy';
      }
      setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
    });
    return btn;
  };

  const card = (item) => {
    const r = decode(item.id);
    const box = el('section', { class: 'discord-card' });
    if (r.error) {
      box.append(el('p', { class: 'discord-error' }, r.error));
      return { box, r };
    }
    box.append(el('h3', {}, `${item.kind}: ${r.id}`));
    const dl = el('dl');
    const rows = [
      ['Created (UTC)', r.date.toISOString().replace('T', ' ').replace('Z', ' UTC')],
      ['Created (your time zone)', r.date.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'medium' })],
      ['Age', `${age(r.ms)} old`],
      ['Unix timestamp (seconds)', String(r.unix)],
      ['Worker / process / increment', `${r.worker} / ${r.process} / ${r.increment}`],
    ];
    for (const [k, v] of rows) dl.append(el('dt', {}, k), el('dd', {}, v));
    box.append(dl);

    if (/User/.test(item.kind)) {
      const fig = el('figure', { class: 'discord-avatar' });
      const img = el('img', {
        src: `https://cdn.discordapp.com/embed/avatars/${r.avatarIndex}.png`,
        alt: `Discord default avatar ${r.avatarIndex}`, width: '64', height: '64', loading: 'lazy',
      });
      const prefix = item.kind === 'User' ? '' : 'If this is a user ID: ';
      fig.append(img, el('figcaption', {}, `${prefix}default avatar ${r.avatarIndex}, what Discord shows if the user (on the new username system) has not set a picture.`));
      box.append(fig);
    }

    const table = el('table', { class: 'discord-stamps' });
    const head = el('tr');
    head.append(el('th', {}, 'Paste in Discord'), el('th', {}, 'Shows'), el('th', {}, ''));
    table.append(head);
    for (const [style, label] of STYLES) {
      const code = `<t:${r.unix}:${style}>`;
      const tr = el('tr');
      const td = el('td');
      td.append(el('code', {}, code));
      tr.append(td, el('td', {}, label), el('td', {}));
      tr.lastChild.append(copyButton(code));
      table.append(tr);
    }
    const details = el('details');
    details.append(el('summary', {}, 'Discord timestamp codes for this date'), table);
    box.append(details);
    return { box, r };
  };

  // Public profile (name, avatar, banner colour, badges) comes from MyRecon's
  // API, which asks Discord's GET /users/{id} with a bot token. Only the ID is
  // sent. If the API has no token yet it answers "not_configured" and the
  // decoder above is all the page shows.
  const host = location.hostname;
  const apiBase = typeof window.MYRECON_API_BASE === 'string' ? window.MYRECON_API_BASE
    : (/^(localhost|127\.0\.0\.1)$/.test(host) ? 'http://localhost:5000' : 'https://myrecon.onrender.com');

  const loadProfile = async (box, item, r) => {
    const slot = el('div', { class: 'discord-profile', 'aria-live': 'polite' }, 'Looking up the public profile...');
    box.querySelector('h3').after(slot);
    const ambiguous = item.kind !== 'User';
    let data;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(`${apiBase}/api/discord/user/${r.id}`, { credentials: 'omit', cache: 'no-store', signal: controller.signal });
      clearTimeout(timer);
      data = await res.json();
    } catch {
      data = { state: 'unavailable' };
    }
    slot.textContent = '';
    if (data.state === 'found') {
      if (data.accent_color) slot.style.borderColor = data.accent_color;
      const row = el('div', { class: 'discord-profile-row' });
      if (data.avatar_url) {
        row.append(el('img', { src: data.avatar_url, alt: `Avatar of ${data.username || 'this user'}`, width: '72', height: '72', loading: 'lazy' }));
      }
      const names = el('div');
      names.append(el('strong', {}, data.global_name || data.username || 'Unnamed user'));
      names.append(el('span', { class: 'discord-handle' }, `@${data.username || ''}${data.bot ? '  (bot)' : ''}`));
      if (data.badges && data.badges.length) names.append(el('span', { class: 'discord-badges' }, data.badges.join(' · ')));
      row.append(names);
      slot.append(row);
      if (data.banner_url) slot.append(el('img', { class: 'discord-banner', src: data.banner_url, alt: 'Profile banner', loading: 'lazy' }));
      slot.append(el('p', { class: 'discovery-note' }, 'Public profile as Discord returns it right now. Names and pictures can change; the ID and creation date cannot.'));
      const fallback = box.querySelector('.discord-avatar');
      if (fallback && data.avatar_url) fallback.remove();
      const title = box.querySelector('h3');
      if (ambiguous) title.textContent = `User: ${r.id}`;
      return;
    }
    if (data.state === 'not_found') {
      slot.textContent = ambiguous
        ? 'Discord has no user with this ID. It is probably a server, channel or message ID, or a deleted account.'
        : 'Discord has no user with this ID. The account may have been deleted.';
      const fallback = box.querySelector('.discord-avatar');
      if (fallback && ambiguous) fallback.remove();
      return;
    }
    if (data.state === 'rate_limited') {
      slot.textContent = `Profile lookups are busy. Try again in ${data.retry_after || 5} seconds; the date above is unaffected.`;
      return;
    }
    slot.remove();
  };

  function runLookup() {
    out.textContent = '';
    const first = parse(input.value);
    const second = compare && compare.value.trim() ? parse(compare.value) : [];
    if (!first.length) {
      out.append(el('p', { class: 'discord-error' }, 'Paste a Discord ID, mention or link first.'));
      return false;
    }
    const decoded = [];
    for (const item of [...first, ...second]) {
      if (item.error) {
        out.append(el('p', { class: 'discord-error' }, item.error));
        continue;
      }
      const { box, r } = card(item);
      out.append(box);
      if (!r.error) {
        decoded.push({ item, r });
        if (/User/.test(item.kind)) loadProfile(box, item, r);
      }
    }
    if (first.length === 1 && second.length === 1 && decoded.length === 2) {
      const [a, b] = decoded;
      if (a.r.ms === b.r.ms) {
        out.prepend(el('p', { class: 'discord-verdict' }, 'Both IDs were created in the same millisecond.'));
      } else {
        const older = a.r.ms < b.r.ms ? a : b;
        const newer = older === a ? b : a;
        out.prepend(el('p', { class: 'discord-verdict' },
          `${older.r.id} is older. It was created ${age(older.r.ms, newer.r.ms)} before ${newer.r.id}.`));
      }
    }
    return decoded.length > 0;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (runLookup() && event.isTrusted) {
      window.MyReconAnalytics?.toolCtaSubmit?.('discord_id', 'landing_form');
    }
  });

  // Prefill from a shared link such as /discord-id-lookup.html#175928847299117063.
  const hash = decodeURIComponent(location.hash.slice(1));
  if (/^\d{15,20}$/.test(hash)) {
    input.value = hash;
    runLookup();
  }
})();
