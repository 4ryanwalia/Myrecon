// Suspicious link checker: reads a pasted link in the browser and lists the
// warning signs it can see in the address itself (hidden destinations,
// lookalike brand names, shorteners, raw IP hosts, risky downloads, redirect
// parameters). The full link never leaves the page. Only the domain name is
// sent to the site's WHOIS endpoint to read the registration date. On
// data-local-first pages, this happens only on explicit request.
// Reputation lookups (VirusTotal, Google Safe Browsing, URLhaus) are links the
// visitor chooses to open; nothing is sent to them automatically.
// The registrable domain is approximated (last two labels, or three under a
// short list of country second-level zones). It is not the full Public Suffix
// List, and the page says so.
(function (root) {
  'use strict';

  const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at', 'rb.gy', 'tiny.cc', 'lnkd.in', 's.id', 't.ly', 'v.gd', 'bl.ink', 'short.io', 'tr.ee', 'qrco.de']);
  const SECOND_LEVEL = new Set(['co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.in', 'net.in', 'org.in', 'gov.in', 'com.br', 'co.jp', 'co.nz', 'co.za', 'com.mx', 'com.tr', 'com.sg', 'com.my', 'co.id', 'com.ph', 'com.pk', 'com.ng', 'co.kr', 'com.cn', 'com.hk', 'com.tw', 'com.ar', 'com.co', 'com.vn', 'com.eg', 'com.sa']);
  // Brand label -> registrable domains the brand really uses.
  const BRANDS = {
    paypal: ['paypal.com', 'paypal.me'], apple: ['apple.com', 'icloud.com'], icloud: ['icloud.com', 'apple.com'],
    google: ['google.com', 'google.co.in', 'google.co.uk', 'goo.gl', 'youtube.com'], gmail: ['google.com', 'gmail.com'],
    microsoft: ['microsoft.com', 'live.com', 'office.com', 'microsoftonline.com'], outlook: ['outlook.com', 'live.com', 'office.com'],
    office365: ['office.com', 'microsoft.com'], amazon: ['amazon.com', 'amazon.in', 'amazon.co.uk', 'amazon.de', 'amazon.co.jp'],
    netflix: ['netflix.com'], facebook: ['facebook.com', 'fb.com', 'fb.me'], instagram: ['instagram.com'], whatsapp: ['whatsapp.com', 'wa.me'],
    linkedin: ['linkedin.com', 'lnkd.in'], dropbox: ['dropbox.com'], docusign: ['docusign.com', 'docusign.net'], coinbase: ['coinbase.com'],
    binance: ['binance.com'], metamask: ['metamask.io'], steam: ['steampowered.com', 'steamcommunity.com'], discord: ['discord.com', 'discord.gg', 'discordapp.com'],
    telegram: ['telegram.org', 't.me'], dhl: ['dhl.com', 'dhl.de'], fedex: ['fedex.com'], usps: ['usps.com'], ups: ['ups.com'],
    chase: ['chase.com'], wellsfargo: ['wellsfargo.com'], bankofamerica: ['bankofamerica.com'], hsbc: ['hsbc.com', 'hsbc.co.uk', 'hsbc.co.in'],
    sbi: ['onlinesbi.sbi', 'sbi.co.in'], hdfc: ['hdfcbank.com'], icici: ['icicibank.com'], paytm: ['paytm.com'], spotify: ['spotify.com'],
    roblox: ['roblox.com'], epicgames: ['epicgames.com'], adobe: ['adobe.com'], yahoo: ['yahoo.com'], tiktok: ['tiktok.com'], x: [],
  };
  // Brands' own file, CDN and API domains, which never match the brand label exactly.
  const OFFICIAL = new Set(['amazonaws.com', 'amazon-adsystem.com', 'googleusercontent.com', 'googleapis.com', 'googlevideo.com', 'googletagmanager.com', 'googlesyndication.com', 'googleadservices.com', 'googlemail.com', 'dropboxusercontent.com', 'dropboxstatic.com', 'paypalobjects.com', 'discordapp.net', 'steamstatic.com', 'steamusercontent.com', 'microsoftonline.com', 'microsoftstore.com', 'facebookmail.com', 'icloud-content.com', 'appleid.apple.com', 'netflixdnstest1.com', 'spotifycdn.com', 'tiktokcdn.com', 'yahoodns.net', 'adobelogin.com', 'adobestock.com', 'coinbase-api.com']);
  // Free hosting where anyone can publish a site under the platform's domain.
  // The site is the label just before the suffix, and WHOIS describes the
  // platform, not the site, so the age check is skipped for these.
  const SHARED_HOSTS = ['github.io', 'pages.dev', 'workers.dev', 'netlify.app', 'vercel.app', 'web.app', 'firebaseapp.com', 'herokuapp.com', 'onrender.com', 'glitch.me', 'repl.co', 'azurewebsites.net', 'blogspot.com', 'wixsite.com', 'weebly.com', 'square.site', 'godaddysites.com', 'surge.sh', 'ngrok.io', 'ngrok-free.app', 'fly.dev', 'webflow.io', 'framer.website', 'carrd.co', 'gitbook.io', 'notion.site'];
  const LOOKALIKE = [['0', 'o'], ['1', 'l'], ['3', 'e'], ['5', 's'], ['rn', 'm'], ['vv', 'w']];
  const RISKY_FILES = /\.(exe|scr|msi|bat|cmd|com|pif|vbs|js|jse|wsf|hta|ps1|jar|apk|dmg|pkg|iso|img|zip|rar|7z)$/i;
  const REDIRECT_KEYS = /^(url|u|redirect|redirect_uri|redirect_url|return|returnurl|return_to|next|goto|target|dest|destination|continue|out|link|r)$/i;
  const LURE_WORDS = /(login|log-in|signin|sign-in|verify|verification|account|update|secure|security|wallet|unlock|suspended|confirm|billing|payment|support)/i;

  function sharedHost(host) {
    return SHARED_HOSTS.find((suffix) => host.endsWith('.' + suffix)) || '';
  }

  function registrable(host) {
    const shared = sharedHost(host);
    if (shared) return host.slice(0, -(shared.length + 1)).split('.').pop() + '.' + shared;
    const labels = host.split('.');
    if (labels.length <= 2) return host;
    const lastTwo = labels.slice(-2).join('.');
    return SECOND_LEVEL.has(lastTwo) ? labels.slice(-3).join('.') : lastTwo;
  }

  function isIp(host) {
    return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.startsWith('[');
  }

  function brandIn(text) {
    const plain = text.toLowerCase();
    const variants = new Set([plain]);
    for (const [from, to] of LOOKALIKE) variants.add(plain.split(from).join(to));
    for (const v of variants) {
      for (const brand of Object.keys(BRANDS)) {
        if (brand.length < 4) continue;
        const parts = v.split(/[^a-z0-9]+/);
        const exact = parts.includes(brand);
        const hit = exact || parts.some((part) => part.startsWith(brand) && part.length - brand.length <= 12);
        if (hit) return { brand, exact: exact && plain === brand, disguised: v !== plain && !plain.includes(brand) };
      }
    }
    return null;
  }

  function parse(raw) {
    const text = String(raw || '').trim();
    if (!text) return { error: 'Paste a link to check.' };
    if (/^(javascript|data|vbscript|file):/i.test(text)) {
      return { error: null, scheme: text.split(':')[0].toLowerCase(), dangerousScheme: true, input: text };
    }
    let url;
    try { url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : 'https://' + text); } catch { return { error: 'That does not look like a web address. Paste the full link, for example https://example.com/page.' }; }
    if (!['http:', 'https:'].includes(url.protocol)) return { error: 'Only http and https links can be checked here.' };
    const typedHost = (text.replace(/^[a-z][a-z\d+.-]*:\/\//i, '').split(/[/?#]/)[0].split('@').pop() || '').replace(/:\d+$/, '');
    return { error: null, url, input: text, typedHost };
  }

  function analyze(raw) {
    const p = parse(raw);
    if (p.error) return { error: p.error, flags: [] };
    const flags = [];
    const add = (level, title, detail) => flags.push({ level, title, detail });
    if (p.dangerousScheme) {
      add('bad', 'This is not a web page link', 'Links that start with ' + p.scheme + ': can run code or open content directly in your browser. Do not open it.');
      return { error: null, flags, verdict: verdict(flags), host: '', domain: '' };
    }
    const url = p.url;
    const host = url.hostname.replace(/\.$/, '').toLowerCase();
    const domain = isIp(host) ? host : registrable(host);
    const sub = host === domain ? '' : host.slice(0, -(domain.length + 1));
    const shared = isIp(host) ? '' : sharedHost(host);
    const official = OFFICIAL.has(domain);

    if (url.username || url.password || /@/.test(p.input.replace(/^[a-z][a-z\d+.-]*:\/\//i, '').split(/[/?#]/)[0])) {
      add('bad', 'Text before an @ hides the real site', 'Browsers ignore everything before the @ in the address. This link really opens ' + host + '.');
    }
    if (isIp(host)) add('warn', 'The link points to a raw IP address', 'Real companies almost always use a domain name. An address made only of numbers hides who runs the site.');
    if (/(^|\.)xn--/.test(host) || /[^\x00-\x7f]/.test(p.typedHost)) {
      add('bad', 'The domain uses non-Latin or special characters', 'Letters from other alphabets can look identical to Latin ones, so a fake domain can read like a real one. Browsers show it as ' + host + '.');
    }
    if (SHORTENERS.has(host)) {
      add('warn', 'A link shortener hides the destination', host + ' forwards to another address you cannot see yet. Many shorteners offer a preview page; for bit.ly links, add a + to the end of the link.');
    }
    if (url.protocol === 'http:') add('warn', 'The connection is not encrypted', 'The link uses http, not https, so anything you type on the page could be read on the way.');
    if (url.port && !['80', '443'].includes(url.port)) add('warn', 'The link uses an unusual port (' + url.port + ')', 'Normal websites do not need a port number in the address.');

    if (shared) {
      add('warn', 'The site is on a free hosting service', domain + ' is hosted on ' + shared + ', where anyone can publish a page in minutes. Companies do use these services, so check that their own website links to this address.');
    }
    if (!isIp(host) && !official) {
      const domainLabel = domain.split('.')[0];
      const inDomain = brandIn(domainLabel);
      if (inDomain && shared) {
        if (inDomain.disguised || LURE_WORDS.test(domainLabel)) add('bad', 'A free-hosting site imitates ' + inDomain.brand, domain + ' uses the name ' + inDomain.brand + ' with a login or security word or swapped characters. Official sign-in pages do not live on free hosting.');
        else add('warn', 'A free-hosting site uses the name ' + inDomain.brand, 'Some companies publish documentation on ' + shared + ', but so does anyone else. Only trust it if ' + inDomain.brand + '\'s own website links here.');
      } else if (inDomain && !(BRANDS[inDomain.brand] || []).includes(domain) && inDomain.exact) {
        add('warn', 'Check that ' + domain + ' is ' + inDomain.brand + '\'s own country site', 'Big companies run sites under many country endings, but criminals also register the same name under other endings. Compare it with the address on the company\'s main site.');
      } else if (inDomain && !(BRANDS[inDomain.brand] || []).includes(domain)) {
        add('bad', inDomain.disguised ? 'The domain imitates ' + inDomain.brand + ' with swapped characters' : 'The domain uses the name ' + inDomain.brand + ' but is not its official site',
          'The site that opens is ' + domain + '. Type the company\'s address yourself instead of following this link.');
      }
      const inSub = sub && !shared && brandIn(sub);
      if (inSub && !(BRANDS[inSub.brand] || []).includes(domain)) {
        add('bad', 'A brand name sits in front of a different domain', 'The address starts with "' + sub + '", but the site that opens is ' + domain + '. Only the part just before the ending decides who runs the site.');
      }
      if (host.split('.').length > 4) add('warn', 'The address has many subdomains', 'Long chains of subdomains are a common way to push the real domain, ' + domain + ', out of view on a phone screen.');
      if ((domainLabel.match(/-/g) || []).length >= 2) add('warn', 'The domain has several hyphens', 'Names like secure-login-account are cheap to register and common in phishing.');
      if (LURE_WORDS.test(domainLabel)) add('warn', 'The domain name itself contains a login or security word', 'Words such as login, verify or secure in the domain name are a common phishing pattern.');
    }

    const file = url.pathname.split('/').pop();
    if (RISKY_FILES.test(file)) add('bad', 'The link downloads a file that can run or hide programs', file + ' is a file type that can install software or contain one. Only open it if you expected it from someone you trust.');

    for (const [key, value] of url.searchParams) {
      if (REDIRECT_KEYS.test(key) && /^(https?:)?\/\//i.test(value)) {
        let target = value;
        try { target = new URL(value, url).hostname; } catch { /* keep raw */ }
        add('warn', 'The link may forward you somewhere else', 'The "' + key + '" part of the address points to ' + target + '. Trusted sites can be used to bounce visitors to a fake page.');
        break;
      }
    }
    if (url.href.length > 200) add('info', 'The link is unusually long', 'Long links are often tracking links, but they can also hide the important part. Check the domain: ' + domain + '.');

    return { error: null, flags, verdict: verdict(flags), host, domain, url: url.href, shared };
  }

  function verdict(flags) {
    const bad = flags.filter((f) => f.level === 'bad').length;
    const warn = flags.filter((f) => f.level === 'warn').length;
    if (bad) return { level: 'bad', text: 'Do not open this link. It shows ' + bad + ' strong ' + (bad === 1 ? 'sign' : 'signs') + ' of phishing or a disguised destination.' };
    if (warn) return { level: 'warn', text: 'Be careful. The address shows ' + warn + ' warning ' + (warn === 1 ? 'sign' : 'signs') + '. Check where it really goes before you sign in or pay.' };
    return { level: 'ok', text: 'No warning signs in the address itself. That is not a guarantee the site is safe, so check its reputation below.' };
  }

  function ageFlag(created, now = new Date()) {
    const date = new Date(created || NaN);
    if (!Number.isFinite(date.getTime())) return null;
    const days = Math.floor((now - date) / 86400000);
    if (days < 0) return null;
    if (days < 30) return { level: 'bad', title: 'The domain was registered ' + days + (days === 1 ? ' day' : ' days') + ' ago', detail: 'Most phishing domains are used within days of being registered. A brand-new domain asking you to sign in or pay is a strong warning sign.' };
    if (days < 180) return { level: 'warn', title: 'The domain is only ' + Math.max(1, Math.round(days / 30)) + ' months old', detail: 'Young domains are not always bad, but an established company usually has an older address.' };
    return { level: 'ok', title: 'The domain was registered ' + (days >= 730 ? Math.floor(days / 365) + ' years' : Math.round(days / 30) + ' months') + ' ago', detail: 'An older registration lowers the risk, but old domains can still be hacked or resold.' };
  }

  const api = { analyze, registrable, brandIn, ageFlag, verdict };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  const doc = root.document;
  const form = doc && doc.getElementById('link-form');
  if (!form) return;
  const input = doc.getElementById('link-input');
  const out = doc.getElementById('link-result');
  const sample = doc.getElementById('link-sample');
  const localFirst = form.hasAttribute('data-local-first');
  const host = root.location.hostname;
  const configured = typeof root.MYRECON_API_BASE === 'string' ? root.MYRECON_API_BASE : '';
  const apiBase = configured || (/^(localhost|127\.0\.0\.1)$/.test(host) ? 'http://localhost:5000' : 'https://myrecon.onrender.com');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const item = (f) => '<li class="hdr-flag hdr-' + (f.level === 'info' ? 'warn' : f.level) + '"><strong>' + esc(f.title) + '</strong><br>' + esc(f.detail) + '</li>';
  let seq = 0;

  function render(r, ageItem, ageNote, offerLookup = false) {
    if (r.error) { out.innerHTML = '<p class="hdr-flag hdr-warn" role="alert">' + esc(r.error) + '</p>'; return; }
    const all = ageItem ? r.flags.concat(ageItem) : r.flags;
    const v = verdict(all);
    const enc = encodeURIComponent(r.url || '');
    const rep = r.url ? '<h3>Check its reputation</h3><p>These open in a new tab and send the link to that service.</p><ul>'
      + '<li><a href="https://www.virustotal.com/gui/search/' + encodeURIComponent(enc) + '" target="_blank" rel="noopener noreferrer">Scan it on VirusTotal</a> (results from about 70 security vendors)</li>'
      + '<li><a href="https://transparencyreport.google.com/safe-browsing/search?url=' + enc + '" target="_blank" rel="noopener noreferrer">Google Safe Browsing site status</a></li>'
      + '<li><a href="https://urlhaus.abuse.ch/browse.php?search=' + encodeURIComponent(r.host) + '" target="_blank" rel="noopener noreferrer">Search URLhaus for known malware links</a></li>'
      + '<li><a href="/whois-lookup.html">Full WHOIS record</a> and <a href="/dns-lookup.html">DNS records</a> for ' + esc(r.domain) + '</li></ul>' : '';
    out.innerHTML = '<section class="hdr-report" aria-label="Link check result">'
      + '<p class="hdr-flag hdr-' + v.level + '"><strong>' + esc(v.text) + '</strong></p>'
      + (r.host ? '<dl class="hdr-summary"><dt>' + (localFirst ? 'Starting host' : 'Opens') + '</dt><dd>' + esc(r.host) + '</dd><dt>' + (localFirst ? 'Estimated domain' : 'Registered domain') + '</dt><dd>' + esc(r.domain) + '</dd></dl>' : '')
      + '<h3>What we found</h3>'
      + (all.length ? '<ul class="hdr-flags">' + all.map(item).join('') + '</ul>' : '<p>No warning signs in the address.</p>')
      + (ageNote ? '<p class="discovery-note">' + esc(ageNote) + '</p>' : '')
      + (offerLookup ? '<button type="button" class="btn btn-ghost" data-age>Check domain age for ' + esc(r.domain) + '</button>' : '')
      + (localFirst && rep ? '<details><summary>External checks for public links</summary><p>VirusTotal and Google receive the address you entered. URLhaus receives the host. Keep reset links, invitations and account details private.</p>' + rep + '</details>' : rep)
      + '</section>';
    if (offerLookup) out.querySelector('[data-age]').addEventListener('click', () => check(input.value, r.domain));
  }

  async function check(value, requestedDomain) {
    const mine = ++seq;
    const r = analyze(value);
    if (localFirst && (r.error || !r.domain || isIp(r.host) || r.shared || /(^|\.)(example|localhost|invalid|test)$/.test(r.host))) {
      render(r, null, r.host ? 'No domain lookup was sent. A registration date would not establish the age of this page.' : '');
      return;
    }
    if (localFirst && requestedDomain !== r.domain) {
      render(r, null, 'The address check ran in this tab. The optional age check sends only ' + r.domain + ' to our registration service.', true);
      return;
    }
    const skipLookup = r.error || !r.domain || (localFirst ? isIp(r.host) : /^\d|^\[/.test(r.domain));
    render(r, null, skipLookup ? '' : 'Checking when ' + r.domain + ' was registered...');
    if (skipLookup) return;
    if (r.shared) { render(r, null, 'The registration date was not checked: ' + r.shared + ' belongs to the hosting service, so its age says nothing about this site.'); return; }
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 20000) : null;
    try {
      const res = await fetch(apiBase + '/api/whois', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ domain: r.domain }), credentials: 'omit', signal: controller ? controller.signal : undefined });
      if (timer) clearTimeout(timer);
      if (mine !== seq) return;
      if (res.status === 429) { render(r, null, 'Too many lookups right now, so the registration date was skipped. Try again in a minute.'); return; }
      const data = res.ok ? await res.json() : null;
      if (mine !== seq) return;
      const rec = data && data.cards && (data.cards.find((c) => c && c.kind === 'whois') || {}).data;
      if (rec && rec.found === false) { render(r, { level: 'bad', title: r.domain + ' is not registered', detail: 'A link to a domain that does not exist cannot be a real company page. It may be a typo or a trap that is not live yet.' }, ''); return; }
      const age = rec && ageFlag(rec.created);
      render(r, age, age ? '' : 'The registry did not return a registration date for ' + r.domain + '.');
    } catch {
      if (timer) clearTimeout(timer);
      if (mine === seq) render(r, null, 'The registration date could not be checked right now. The address checks above still apply.');
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); check(input.value); });
  if (localFirst) input.addEventListener('input', () => { ++seq; out.textContent = ''; });
  if (sample) sample.addEventListener('click', () => { input.value = sample.dataset.sample; check(input.value); });
})(typeof window !== 'undefined' ? window : globalThis);
