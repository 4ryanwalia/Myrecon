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
// typed card details never leave the browser: no upload, beacon or storage
// call. The one exception is Option 1: a username the visitor TYPES is sent
// to MyRecon's username sweep. It is never derived from card details.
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
  // sweep, run on this page; the direct links are opened by the visitor.
  const handleForm = document.getElementById('twin-handle-form');
  const handleDirect = document.getElementById('twin-handle-direct');
  function handleFrom(value) {
    let v = String(value || '').trim();
    const url = v.match(/^(?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}\/(?:@)?([^/?#\s]+)/i);
    if (url) v = url[1];
    return v.replace(/^@+/, '').slice(0, 60);
  }
  // A Spotify profile link (Share, Copy link to profile) or URI. Most Spotify
  // usernames are system-made IDs, so the link is the reliable way in. Its
  // path starts with /user/, which handleFrom would wrongly read as "user".
  const SPOTIFY_LINK = /^(?:(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?user\/|spotify:user:)([^/?#:\s]+)/i;
  function parseInput(value) {
    const raw = String(value || '').trim();
    const sp = raw.match(SPOTIFY_LINK);
    if (sp) {
      let id = sp[1];
      try { id = decodeURIComponent(id); } catch {}
      return { kind: 'spotify', handle: id.slice(0, 60) };
    }
    return { kind: 'handle', handle: handleFrom(raw), query: /^https?:\/\//i.test(raw) ? raw : raw.replace(/^@+/, '') };
  }
  const spotifyId = (h) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,38}$/.test(h);
  const spotifyUrl = (h) => `https://open.spotify.com/user/${encodeURIComponent(h)}`;
  if (handleForm) {
    const input = handleForm.elements.q;
    const renderDirect = () => {
      if (!handleDirect) return;
      const parsed = parseInput(input.value);
      const h = parsed.handle;
      handleDirect.replaceChildren();
      if (parsed.kind === 'spotify' ? !spotifyId(h) : !/^[A-Za-z0-9._-]{2,30}$/.test(h)) { handleDirect.hidden = true; return; }
      const enc = encodeURIComponent(h);
      handleDirect.append(document.createTextNode('Or open it yourself: '));
      (parsed.kind === 'spotify' ? [['Spotify', spotifyUrl(h)]] : [
        ['Instagram', `https://www.instagram.com/${enc}/`],
        ['Spotify', spotifyUrl(h)],
        ['TikTok', `https://www.tiktok.com/@${enc}`],
        ['X', `https://x.com/${enc}`],
        ['Threads', `https://www.threads.net/@${enc}`],
        ['Reddit', `https://www.reddit.com/user/${enc}/`],
      ]).forEach(([name, href], i) => {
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
      const parsed = parseInput(input.value);
      if (!parsed.handle) return;
      renderDirect();
      root.MyReconAnalytics?.audioTwinAction?.('handle_submit');
      // A Spotify link only needs the Spotify check: no 100-platform sweep,
      // so it never spends one of the visitor's daily guest searches.
      if (parsed.kind === 'spotify') runSpotifyOnly(parsed.handle);
      else runScan(parsed.query, parsed.handle || parsed.query);
    });
  }

  // The scan runs on this page, through the same guest Quick sweep the
  // homepage uses (POST /api/username/stream, NDJSON). The server decides
  // what a guest may see: up to 5 cards plus a found Instagram, the rest only
  // counted. Nothing from the response is written as HTML.
  const scanBox = document.getElementById('twin-scan');
  // env.js (loaded before this file) sets the API base: Render in production.
  // Vercel does not proxy /api, so a same-origin fallback would 404.
  const API_BASE = root.MYRECON_API_BASE
    || (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://localhost:5000' : 'https://myrecon.onrender.com');
  let scanCtl = null;

  function mk(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function webUrl(u) {
    try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; }
  }
  // Same caveat as the homepage cards: a matching handle is not a person.
  const CONFIDENCE = { high: 'Account found · not proof it is them', medium: 'Possible match · identity unverified', low: 'Unconfirmed' };
  // Some platforms' meta text arrives entity-encoded ("world&#x27;s"). Parsed
  // in an inert document and read back as text, so it is never markup here.
  function plain(value) {
    const text = String(value || '').trim();
    if (!/&(?:#\d+|#x[\da-f]+|[a-z]+);/i.test(text)) return text;
    return (new DOMParser().parseFromString(text, 'text/html').documentElement.textContent || '').trim();
  }

  function hitCard(r) {
    const href = webUrl(r.url);
    const card = mk(href ? 'a' : 'div', 'twin-hit');
    if (href) Object.assign(card, { href, target: '_blank', rel: 'noopener nofollow noreferrer' });
    const platform = r.platform || r.source || (href ? new URL(href).hostname : 'Profile');
    const avatar = mk('span', 'twin-hit__avatar', platform.charAt(0).toUpperCase());
    avatar.setAttribute('aria-hidden', 'true');
    const pic = webUrl(r.profile_pic_url || r.avatar_url);
    if (pic) {
      const img = Object.assign(document.createElement('img'), { src: pic, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
      img.addEventListener('error', () => img.remove());
      avatar.append(img);
    }
    const body = mk('span', 'twin-hit__body');
    body.append(mk('span', 'twin-hit__platform', platform));
    const name = plain(r.display_name);
    if (name && name !== platform) body.append(mk('span', 'twin-hit__name', name.slice(0, 80)));
    const bio = plain(r.bio);
    if (bio) body.append(mk('span', 'twin-hit__bio', bio.length > 120 ? `${bio.slice(0, 117)}...` : bio));
    const conf = CONFIDENCE[r.confidence] ? r.confidence : 'medium';
    const foot = mk('span', 'twin-hit__foot');
    foot.append(mk('span', `twin-hit__tag twin-hit__tag--${conf}`, CONFIDENCE[conf]));
    if (href) foot.append(mk('span', 'twin-hit__open', 'Open ↗'));
    body.append(foot);
    card.append(avatar, body);
    return card;
  }

  const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.Myrecon.osint&referrer='
    + encodeURIComponent('utm_source=myrecon.xyz&utm_medium=website&utm_campaign=audio_twin_instagram');
  const PINNED = new Set(['Instagram', 'Spotify']);

  function link(text, href, cls) {
    const a = mk('a', cls || '', text);
    Object.assign(a, { href, target: '_blank', rel: 'noopener noreferrer' });
    return a;
  }

  // Instagram always gets a row of its own above the cards; Spotify gets one
  // only when a profile is confirmed (or when a Spotify link was pasted).
  function pinRow(slot, platform, state, text, actions) {
    const row = mk('div', `twin-pin twin-pin--${state}`);
    const icon = mk('span', 'twin-hit__avatar', platform.charAt(0));
    icon.setAttribute('aria-hidden', 'true');
    const body = mk('div', 'twin-pin__body');
    body.append(mk('span', 'twin-hit__platform', platform), mk('span', 'twin-pin__text', text));
    if (actions && actions.length) {
      const bar = mk('span', 'twin-pin__actions');
      actions.forEach((a) => bar.append(a));
      body.append(bar);
    }
    row.append(icon, body);
    slot.replaceChildren(row);
  }

  function scanView(handle, spotifyOnly) {
    scanBox.replaceChildren();
    scanBox.classList.remove('is-error');
    const head = mk('div', 'twin-scan__head');
    const title = mk('h3', 'twin-scan__title', spotifyOnly ? 'Checking the Spotify profile' : `Checking @${handle}`);
    const stop = mk('button', 'twin-scan__stop', 'Stop');
    stop.type = 'button';
    stop.addEventListener('click', () => scanCtl?.abort('stopped'));
    head.append(title, stop);
    const bar = mk('div', 'twin-scan__bar');
    const fill = mk('i');
    bar.append(fill);
    bar.hidden = spotifyOnly;
    const status = mk('p', 'twin-scan__status', spotifyOnly ? 'Asking Spotify…' : 'Starting the search…');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const pinned = mk('div', 'twin-scan__pinned');
    const spSlot = mk('div', 'twin-pin-slot');
    // In handle mode the Spotify row appears only when a profile is confirmed:
    // most Spotify usernames are random IDs, so "no Spotify user has this
    // username" would read as "your twin is not on Spotify", which is wrong.
    spSlot.hidden = !spotifyOnly;
    const igSlot = mk('div', 'twin-pin-slot');
    pinned.append(spSlot);
    if (!spotifyOnly) pinned.prepend(igSlot);
    const grid = mk('div', 'twin-scan__grid');
    const more = mk('p', 'twin-scan__more');
    more.hidden = true;
    const after = mk('div', 'twin-scan__after');
    scanBox.append(head, bar, status, pinned, grid, more, after);
    scanBox.hidden = false;

    const seen = new Set();
    let igCard = null;
    let spCard = null;
    let spDone = false;
    const spLink = () => link('Open on Spotify ↗', spotifyUrl(handle), 'twin-pin__btn');
    if (spotifyOnly) pinRow(spSlot, 'Spotify', 'checking', 'Checking Spotify…');
    else pinRow(igSlot, 'Instagram', 'checking', 'Checking Instagram…');
    // Spotify can show several cards: the handle itself as a username, plus
    // accounts whose display name matches (found through web search).
    const spUrls = new Set();
    const showSpotify = (r) => {
      const key = (webUrl(r.url) || '').replace(/\/intl-[a-z-]+\//i, '/').replace(/\/$/, '').toLowerCase();
      if (!key || spUrls.has(key)) return;
      if (!spUrls.size) spSlot.replaceChildren();
      spUrls.add(key);
      spCard = spCard || r;
      spDone = true;
      spSlot.hidden = false;
      spSlot.append(hitCard(r));
    };

    const add = (r) => {
      if (!r) return;
      if (r.platform === 'Instagram') { igCard = r; igSlot.replaceChildren(hitCard(r)); return; }
      if (r.platform === 'Spotify') { showSpotify(r); return; }
      const key = `${r.platform}|${r.url}`;
      if (seen.has(key)) return;
      seen.add(key);
      grid.append(hitCard(r));
    };
    const instagramFallback = (verdict) => {
      if (igCard || spotifyOnly) return;
      if (!/^[A-Za-z0-9._]{1,30}$/.test(handle)) {
        pinRow(igSlot, 'Instagram', 'none', 'Not checked: Instagram usernames only use letters, numbers, dots and underscores.');
        return;
      }
      const note = mk('span', 'twin-pin__note', 'The MyRecon Android app checks Instagram from your own phone. ');
      note.append(link('Get the app', PLAY_URL));
      pinRow(igSlot, 'Instagram', 'manual',
        'Not confirmed from here. One tap checks it yourself:',
        [link(`Open @${handle} on Instagram ↗`, `https://www.instagram.com/${encodeURIComponent(handle)}/`, 'twin-pin__btn'), note]);
    };
    const total = () => seen.size + (igCard ? 1 : 0) + spUrls.size;

    return {
      progress(ev) {
        const pct = Math.max(0, Math.min(100, Math.round(Number(ev.percent) || 0)));
        fill.style.width = `${pct}%`;
        status.textContent = `${pct}% · ${total() ? `${total()} found so far` : 'checking public profile pages'}`;
      },
      found: add,
      // Accounts whose Spotify display name matches the handle, from a
      // "site:open.spotify.com <handle>" web search checked against Spotify's
      // own profile page. Shown only when found; silent otherwise.
      spotifyNamed(result) {
        // Search engines sometimes refuse our server. Then the visitor can run
        // the same search in one tap; this is not a claim either way.
        if ((!result || result.status === 'unavailable') && !spUrls.size) {
          spSlot.hidden = false;
          const q = new URLSearchParams({ q: `site:open.spotify.com ${handle}` }).toString();
          pinRow(spSlot, 'Spotify', 'manual', 'Spotify accounts are found by display name. Our search was busy, so run it yourself:',
            [link(`Search Spotify for ${handle} ↗`, `https://www.google.com/search?${q}`, 'twin-pin__btn')]);
          return;
        }
        (result && Array.isArray(result.profiles) ? result.profiles : []).forEach((p) => showSpotify({
          platform: 'Spotify', url: p.url, display_name: p.display_name, profile_pic_url: p.image,
          confidence: String(p.display_name || '').toLowerCase() === handle.toLowerCase() ? 'high' : 'medium',
        }));
      },
      locked(count) {
        more.hidden = !(count > 0);
        more.textContent = `+${count} more found so far.`;
      },
      // The Spotify check runs beside the sweep; a visible Spotify card from
      // the sweep wins, since it can carry a name and photo.
      spotify(result) {
        if (spCard && !spotifyOnly) {
          if (result && result.verdict === 'found') showSpotify({ platform: 'Spotify', url: webUrl(result.url) || spotifyUrl(handle), confidence: 'high' });
          return;
        }
        spDone = true;
        const verdict = result && result.verdict;
        if (verdict === 'found') {
          showSpotify({ platform: 'Spotify', url: webUrl(result.url) || spotifyUrl(handle), confidence: 'high' });
        } else if (!spotifyOnly) {
          // Handle mode: only a confirmed profile is shown, nothing otherwise.
        } else if (verdict === 'not_found') {
          pinRow(spSlot, 'Spotify', 'none', 'Spotify has no profile at that link. Check the link was copied in full.');
        } else if (verdict === 'invalid') {
          pinRow(spSlot, 'Spotify', 'none', 'Not checked: that cannot be a Spotify username. Paste their Spotify profile link instead.');
        } else {
          pinRow(spSlot, 'Spotify', 'manual', 'Spotify could not be checked right now.', [spLink()]);
        }
        if (spotifyOnly) {
          stop.remove();
          title.textContent = spCard ? 'Spotify profile found' : 'Spotify profile not confirmed';
          status.textContent = spCard
            ? 'Open it and see whether the music matches your card before you message.'
            : 'Nothing was confirmed from that link.';
          after.replaceChildren(mk('p', '', 'A Spotify profile shows public playlists and followers, never who someone is. Chat on the app your twin chose.'), deeperCta());
        }
      },
      complete(data) {
        const res = data.results || {};
        const cards = ['profiles', 'documents', 'mentions'].flatMap((k) => (Array.isArray(res[k]) ? res[k] : []));
        if (cards.length) { grid.replaceChildren(); seen.clear(); cards.forEach(add); }
        instagramFallback(data.instagram_check && data.instagram_check.verdict);
        fill.style.width = '100%';
        stop.remove();
        const n = Math.max(Number(data.summary && data.summary.total) || 0, total());
        title.textContent = n ? `@${handle}: ${n} public ${n === 1 ? 'profile' : 'profiles'}` : `@${handle}: nothing confirmed`;
        status.textContent = n
          ? 'Same handle on each of these. Open them and look for something that matches your card before you message.'
          : 'No public profile with this exact handle on the platforms checked. Your twin may use a different handle on each app, so ask them.';
        const hidden = Number(data.guest_preview && data.guest_preview.hidden_cards) || 0;
        more.replaceChildren();
        more.hidden = !hidden;
        if (hidden) {
          more.append(`+${hidden} more ${hidden === 1 ? 'profile' : 'profiles'} with this handle. `);
          const a = mk('a', '', 'See all with a free MyRecon account');
          a.href = `/#${new URLSearchParams({ tool: 'username', q: handle }).toString()}`;
          more.append(a);
        }
        after.replaceChildren();
        if (data.partial) after.append(mk('p', '', 'Some platforms did not answer, so this list may be incomplete.'));
        after.append(mk('p', '', 'The same handle can belong to different people. A real twin will usually mention Spotify, share music, or match the city on your card.'), deeperCta());
      },
      fail(message) {
        stop.remove();
        instagramFallback(null);
        if (!spDone && spotifyOnly) pinRow(spSlot, 'Spotify', 'manual', 'Spotify was not checked.', [spLink()]);
        title.textContent = spotifyOnly ? 'Spotify check stopped' : `@${handle}: search stopped`;
        status.textContent = message;
        scanBox.classList.add('is-error');
      },
    };
  }

  // Shown under every finished search: the next step for someone who wants more
  // than the free Quick search this page runs.
  function deeperCta() {
    const box = mk('div', 'twin-scan__cta');
    box.append(mk('p', 'twin-scan__cta-title', 'Want to dig deeper?'),
      mk('p', '', 'Log in to MyRecon for an Extended search across 3,000+ sites, or try Deep Search for public mentions of the handle around the web. Both come with a MyRecon plan; guests can preview Deep Search.'));
    const actions = mk('div', 'twin-scan__cta-actions');
    actions.append(link('Log in for Extended search', '/#tool=username', 'twin-pin__btn'),
      link('Try Deep Search', '/deep-search.html', 'twin-pin__btn'));
    box.append(actions);
    return box;
  }

  function scanError(status, data) {
    if (data.code === 'scan_in_progress') return 'Searches from your connection are still running. Wait a moment, then try again.';
    // Twin-page searches are free and unlimited, so a daily-limit answer can
    // only come from a stale deploy; it is never shown as a limit here.
    if (data.code === 'guest_limit') return 'MyRecon is busy right now. Try again in a minute.';
    if (/^scan_(queue_full|connections_full|busy)$/.test(data.code || '')) return 'MyRecon is busy right now. Try again in a minute.';
    if (status === 400 && data.error) return data.error;
    return data.error || `The search could not start (${status}). Try again.`;
  }

  // Spotify through the public handle checker (/api/handle-tryout/check), the
  // same probe the full sweep uses: Spotify serves a real page with the
  // profile name to plain clients and a 404 for a missing user. Measured from
  // Render on 3 Dec 2026: found for spotify and nasa, not_found for a made-up
  // handle. It has two shared slots, so a busy answer is retried once.
  async function checkSpotify(id, signal) {
    if (!spotifyId(id)) return { verdict: 'invalid' };
    for (let attempt = 0; attempt < 2; attempt++) {
      let res;
      try {
        res = await fetch(`${API_BASE}/api/handle-tryout/check`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ handle: id, platforms: ['Spotify'] }),
          signal,
        });
      } catch (error) {
        if (signal.aborted) throw error;
        return { verdict: 'error' };
      }
      if (res.status === 503 && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 5000));
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        continue;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { verdict: 'error' };
      return (data.results || []).find((r) => r.platform === 'Spotify') || { verdict: 'unknown' };
    }
    return { verdict: 'busy' };
  }

  // Most Spotify usernames are random IDs, so the account is found by display
  // name instead (backend /api/spotify-lookup). Any failure is silent.
  async function findSpotifyByName(name, signal) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`${API_BASE}/api/spotify-lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: name }),
        signal,
      });
      if (res.status === 503 && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 4000));
        continue;
      }
      return res.ok ? res.json() : null;
    }
    return null;
  }

  async function readScan(v, body, jobId, signal, onJob) {
    let res;
    try {
      res = await fetch(API_BASE + (jobId ? `/api/username/jobs/${jobId}/stream` : '/api/username/stream'), {
        method: jobId ? 'GET' : 'POST',
        headers: jobId ? {} : { 'Content-Type': 'application/json' },
        body: jobId ? undefined : JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw Object.assign(new Error('Could not reach MyRecon. Check your connection, or use the direct links above.'), { final: !jobId });
    }
    if (!res.ok || !res.body) {
      let data = {};
      try { data = await res.json(); } catch {}
      throw Object.assign(new Error(scanError(res.status, data)), { final: true });
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result = null;
    const line = (text) => {
      text = text.trim();
      if (!text) return;
      let ev;
      try { ev = JSON.parse(text); } catch { return; }
      if (ev.type === 'job' && /^[a-f0-9]{32}$/.test(ev.job_id || '')) onJob(ev.job_id);
      else if (ev.type === 'progress') v.progress(ev);
      else if (ev.type === 'found' && ev.result) v.found(ev.result);
      else if (ev.type === 'found_locked') v.locked(Number(ev.count) || 0);
      else if (ev.type === 'complete') result = ev.data || {};
      else if (ev.type === 'error') throw Object.assign(new Error(ev.error || 'The search could not complete. Try again.'), { final: true });
    };
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf('\n')) >= 0) { line(buffer.slice(0, nl)); buffer = buffer.slice(nl + 1); }
      }
      if (buffer) line(buffer);
    } finally { reader.cancel().catch(() => {}); }
    return result;
  }

  function startRun() {
    scanCtl?.abort('replaced');
    const ctl = new AbortController();
    scanCtl = ctl;
    root.scrollTo({ top: scanBox.getBoundingClientRect().top + root.scrollY - 90, behavior: 'smooth' });
    const submit = handleForm?.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    const done = () => { if (scanCtl === ctl) { scanCtl = null; if (submit) submit.disabled = false; } };
    const why = (error) => (ctl.signal.reason === 'stopped' ? 'You stopped the search. Anything found so far is still shown.'
      : ctl.signal.reason === 'timeout' ? 'The search took too long. Try again in a minute.'
        : (error && error.message) || 'The search could not complete. Try again.');
    return { ctl, done, why };
  }

  async function runSpotifyOnly(id) {
    if (!scanBox) return;
    const v = scanView(id, true);
    const { ctl, done, why } = startRun();
    const timer = setTimeout(() => ctl.abort('timeout'), 60000);
    try {
      v.spotify(await checkSpotify(id, ctl.signal));
    } catch (error) {
      if (ctl.signal.reason !== 'replaced') v.fail(why(error));
    } finally { clearTimeout(timer); done(); }
  }

  async function runScan(query, handle) {
    if (!scanBox) return;
    const v = scanView(handle, false);
    const { ctl, done, why } = startRun();
    const timer = setTimeout(() => ctl.abort('timeout'), 240000);
    checkSpotify(handle, ctl.signal).then((r) => v.spotify(r), () => {});
    findSpotifyByName(handle, ctl.signal).then((r) => v.spotifyNamed(r), () => { if (!ctl.signal.aborted) v.spotifyNamed(null); });
    // source: this page's scans are free, unlimited, show every card and run
    // first on the dedicated Audio Twin worker (backend scan lane "twin").
    const body = { username: query, deep: false, scope: 'standard', source: 'audio_twin',
      request_id: root.crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`.padEnd(16, '0') };
    let jobId = null;
    // Stop, a new search or the timeout ends only this tab's stream; cancel the
    // server job too so it stops using a worker and the visitor's scan slots.
    ctl.signal.addEventListener('abort', () => {
      if (jobId) fetch(`${API_BASE}/api/username/jobs/${jobId}`, { method: 'DELETE', keepalive: true }).catch(() => {});
    });
    try {
      let data;
      try {
        data = await readScan(v, body, null, ctl.signal, (id) => { jobId = id; });
      } catch (error) {
        // Only a durable job can be resumed; the GET never starts or charges a new scan.
        if (!jobId || ctl.signal.aborted || error.final) throw error;
        data = await readScan(v, body, jobId, ctl.signal, () => {});
      }
      if (!data) throw new Error('The search did not finish. Try again.');
      if (scanCtl === ctl) v.complete(data);
    } catch (error) {
      if (ctl.signal.reason !== 'replaced') v.fail(why(error));
    } finally { clearTimeout(timer); done(); }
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

  function copyButton(getText, label, onCopy) {
    const name = label || 'Copy';
    const btn = el('button', { type: 'button', class: 'twin-copy' }, name);
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(getText());
        btn.textContent = 'Copied';
        if (onCopy) onCopy();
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

  function block(title, text, note, onCopy) {
    const wrap = el('div', { class: 'twin-block' });
    wrap.append(el('h3', {}, title), el('p', { class: 'twin-text' }, text));
    const bar = el('div', { class: 'twin-copy-row' });
    bar.append(copyButton(() => text, 'Copy', onCopy));
    if (note) bar.append(el('p', { class: 'twin-copy-note' }, note));
    wrap.append(bar);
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
    root.MyReconAnalytics?.audioTwinAction?.('code_generate_own');
    renderCodeResult({ me, twin, artistA, artistB, listens, joined, shared, handle, dCode, aCode, isExample: false });
  });

  // ---- Worked example (never overwrites user-typed form fields) -----------
  const EXAMPLE_PAIR = Object.freeze({
    me: Object.freeze({ city: 'Pune', age: 27, sign: 'Aries' }),
    twin: Object.freeze({ city: 'Munich', age: 33, sign: 'Virgo' }),
    artistA: 'Trueno',
    artistB: 'Kacey Musgraves',
    listens: 'Late night',
    joined: 'June 2020',
    shared: '',
    handle: '',
  });

  async function runExample() {
    out.replaceChildren();
    if (!(root.crypto && root.crypto.subtle)) {
      out.append(el('p', { class: 'twin-error', role: 'alert' }, 'Your browser cannot run the live generator here. For this fictional pair (Pune 27 Aries + Munich 33 Virgo, Trueno & Kacey Musgraves), the codes are #TW35T3Q0 and #AT7DVK7Z.'));
      return;
    }
    const dCode = await detailsCode(EXAMPLE_PAIR.me, EXAMPLE_PAIR.twin);
    const aCode = await artistCode(EXAMPLE_PAIR.artistA, EXAMPLE_PAIR.artistB);
    root.MyReconAnalytics?.audioTwinAction?.('example_try');
    renderCodeResult({ ...EXAMPLE_PAIR, dCode, aCode, isExample: true });
  }

  document.querySelectorAll('#twin-try-example, [data-try-example]').forEach((btn) => {
    btn.addEventListener('click', runExample);
  });

  function renderCodeResult({ me, twin, artistA, artistB, listens, joined, shared, handle, dCode, aCode, isExample }) {
    out.replaceChildren();
    const tags = aCode ? `#${aCode} #${dCode}` : `#${dCode}`;
    const pageUrl = 'www.myrecon.xyz/spotify-audio-twin-finder.html';
    const hopLine = aCode ? ` We hop from ${artistA} to ${artistB}.` : '';
    const sharedLine = shared ? ` We share ${shared}.` : '';
    const extra = [listens && `listens ${listens.toLowerCase()}`, joined && `joined ${joined}`].filter(Boolean).join(', ');
    const twinLine = `${twin.age}, ${twin.sign}, close to ${twin.city}${extra ? `, ${extra}` : ''}`;
    const caption = `Looking for my Audio Twin from Spotify Wrapped 2026. My twin: ${twinLine}. Me: ${me.age}, ${me.sign}, ${me.city}.${hopLine}${sharedLine} If this is you, your codes are ${tags} too. Make yours at ${pageUrl} #AudioTwin #SpotifyWrapped`;
    const shortPost = `Audio Twin search: ${twin.age} ${twin.sign} near ${twin.city}, are you out there? I'm ${me.age}, ${me.sign}, ${me.city}. ${tags} #AudioTwin`;

    const head = el('div', { class: isExample ? 'twin-code twin-code--example' : 'twin-code' });
    if (isExample) {
      head.append(el('p', { class: 'twin-code__badge' }, 'Worked example · fictional pair'));
      head.append(el('p', { class: 'twin-code__explain' }, 'This example shows how two listeners entering the same cards from opposite sides (Pune, 27, Aries + Munich, 33, Virgo; Trueno & Kacey Musgraves) generate the exact same codes locally without uploading anything.'));
    } else {
      head.append(el('p', { class: 'twin-code__label' }, 'Your match codes'));
    }
    const codes = el('div', { class: 'twin-code__row' });
    const onCodeCopy = isExample ? null : () => root.MyReconAnalytics?.audioTwinAction?.('code_copy');
    const onCaptionCopy = isExample ? null : () => root.MyReconAnalytics?.audioTwinAction?.('caption_copy');
    if (aCode) {
      const c = el('div', { class: 'twin-code__item' });
      c.append(el('p', { class: 'twin-code__value' }, `#${aCode}`), el('p', { class: 'twin-code__kind' }, 'TW Artist code'), copyButton(() => `#${aCode}`, 'Copy', onCodeCopy));
      codes.append(c);
    }
    const d = el('div', { class: 'twin-code__item' });
    d.append(el('p', { class: 'twin-code__value' }, `#${dCode}`), el('p', { class: 'twin-code__kind' }, 'AT Details code'), copyButton(() => `#${dCode}`, 'Copy', onCodeCopy));
    codes.append(d);
    head.append(codes);
    head.append(el('p', { class: 'twin-code__note' }, aCode
      ? 'TW uses the two connecting artists (most likely to match); AT uses both cities, ages and star signs. Anyone who enters the same details gets the same code, so treat a matching post as an invitation to compare cards, not proof of identity.'
      : 'AT uses both cities, ages and star signs. Add the two connecting artists for the stronger TW artist code. Anyone who enters the same details gets the same code.'));
    if (isExample) {
      const switchBtn = el('button', { type: 'button', class: 'twin-go twin-switch-own' }, 'Use my own cards');
      switchBtn.addEventListener('click', () => {
        out.replaceChildren();
        const target = document.getElementById('twin-step-1') || form;
        scrollToEl(target);
        const firstInput = form.querySelector('input[name="artist_from"], input[name="twin_city"]');
        if (firstInput) firstInput.focus({ preventScroll: true });
      });
      head.append(switchBtn);
    }
    out.append(head);

    const captionNote = 'Public if posted: includes both cities, ages, star signs, connecting artists, and match codes. Copy just a code above if you prefer to share less.';
    out.append(block('Caption for Instagram, TikTok or Threads', caption, captionNote, onCaptionCopy));
    out.append(block('Short version for X or a Reddit comment', shortPost, 'Public if posted: includes both cities, ages, star signs, and match codes.', onCaptionCopy));

    const search = el('div', { class: 'twin-block' });
    search.append(el('h3', {}, 'Check whether your twin already posted'));
    search.append(el('p', {}, 'These open each site\'s own search for your code. Anyone who entered the same inputs can use the code. A matching post is an invitation to compare cards.'));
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
  }
})(typeof window !== 'undefined' ? window : globalThis);
