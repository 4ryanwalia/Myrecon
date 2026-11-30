// Email header analyzer: parses pasted message headers in the browser.
// Nothing is sent anywhere: there is no fetch, no beacon and no storage.
// Rules follow RFC 5322 (header folding, field syntax), RFC 5321 (Received
// trace lines are prepended, so the newest hop is at the top), RFC 8601
// (Authentication-Results) and RFC 7489 (DMARC identifier alignment).
// Alignment here compares domains as written: an exact match is "strict",
// a subdomain of the From domain is "relaxed". It does not consult the Public
// Suffix List, so the page says so instead of claiming a full DMARC check.
(function (root) {
  'use strict';

  const unfold = (raw) => {
    const text = String(raw || '').replace(/\r\n?/g, '\n');
    // Headers end at the first empty line; anything after it is the body.
    const end = text.search(/\n[ \t]*\n/);
    const head = (end === -1 ? text : text.slice(0, end)).replace(/^\s*\n/, '');
    const fields = [];
    for (const line of head.split('\n')) {
      if (/^[ \t]/.test(line) && fields.length) {
        fields[fields.length - 1].value += ' ' + line.trim();
        continue;
      }
      const m = line.match(/^([!-9;-~]+)[ \t]*:[ \t]*(.*)$/);
      if (m) fields.push({ name: m[1], value: m[2].trim() });
    }
    return fields;
  };

  const lower = (s) => String(s || '').toLowerCase();
  const all = (fields, name) => fields.filter((f) => lower(f.name) === lower(name)).map((f) => f.value);
  const first = (fields, name) => all(fields, name)[0] || '';

  // Pull the address and display name out of a From/Reply-To style value.
  const parseAddress = (value) => {
    const v = String(value || '').trim();
    if (!v) return null;
    const angle = v.match(/^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>/);
    let display = '';
    let address = '';
    if (angle) {
      display = angle[1].trim().replace(/^"(.*)"$/, '$1').trim();
      address = angle[2];
    } else {
      const bare = v.match(/[^\s<>"(),;:]+@[^\s<>"(),;:]+/);
      if (!bare) return { display: v, address: '', domain: '' };
      address = bare[0];
    }
    address = address.replace(/[.>]+$/, '');
    const domain = lower(address.split('@').pop());
    return { display, address, domain };
  };

  const domainOf = (value) => {
    const a = parseAddress(value);
    return a ? a.domain : '';
  };

  // "relaxed" when one is a subdomain of the other, "strict" when equal.
  const alignment = (a, b) => {
    a = lower(a); b = lower(b);
    if (!a || !b) return 'unknown';
    if (a === b) return 'strict';
    if (a.endsWith('.' + b) || b.endsWith('.' + a)) return 'relaxed';
    return 'none';
  };

  // RFC 8601: "authserv-id; method=result prop=value; method=result ..."
  const parseAuthResults = (value) => {
    const out = [];
    const parts = String(value || '').replace(/\([^()]*\)/g, ' ').split(';');
    for (const part of parts.slice(1)) {
      const m = part.trim().match(/^([a-z0-9_.-]+)\s*=\s*([a-z]+)\b(.*)$/i);
      if (!m) continue;
      const props = {};
      for (const p of m[3].matchAll(/([a-z0-9_.-]+)\s*=\s*("[^"]*"|[^\s;]+)/gi)) {
        props[lower(p[1])] = p[2].replace(/^"|"$/g, '');
      }
      out.push({ method: lower(m[1]), result: lower(m[2]), props });
    }
    return { serv: lower(parts[0].trim().split(/\s+/)[0]), results: out };
  };

  const tagValue = (value, tag) => {
    const m = String(value || '').match(new RegExp('(?:^|;)\\s*' + tag + '\\s*=\\s*([^;]+)', 'i'));
    return m ? m[1].replace(/\s+/g, '').trim() : '';
  };

  const parseDate = (value) => {
    const v = String(value || '').replace(/\([^()]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!v) return null;
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t);
  };

  const IPV4 = /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g;
  const IPV6 = /(?:IPv6:)?((?:[0-9a-f]{0,4})(?::[0-9a-f]{0,4}){2,7})/gi;
  const validIpv6 = (ip) => {
    if (ip === '::1') return true;
    const doubles = ip.split('::').length - 1;
    if (doubles > 1) return false;
    const groups = ip.split(':');
    if (groups.some((g) => g.length > 4)) return false;
    const filled = groups.filter((g) => g !== '').length;
    return doubles === 1 ? filled >= 1 && filled <= 7 : groups.length === 8 && filled === 8;
  };

  const ipKind = (ip) => {
    if (ip.includes(':')) {
      const l = lower(ip);
      if (l === '::1') return 'loopback';
      if (/^f[cd]/.test(l)) return 'private';
      if (/^fe[89ab]/.test(l)) return 'link-local';
      if (/^2001:0?db8:/.test(l)) return 'documentation';
      return 'public';
    }
    const [a, b, c] = ip.split('.').map(Number);
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private';
    if (a === 127) return 'loopback';
    if (a === 169 && b === 254) return 'link-local';
    if (a === 100 && b >= 64 && b <= 127) return 'shared (CGNAT)';
    if ((a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) return 'documentation';
    if (a === 0 || a >= 224) return 'reserved';
    return 'public';
  };

  const findIps = (text) => {
    const seen = new Set();
    const out = [];
    for (const m of String(text || '').matchAll(IPV4)) {
      if (!seen.has(m[0])) { seen.add(m[0]); out.push(m[0]); }
    }
    for (const m of String(text || '').matchAll(IPV6)) {
      const ip = m[1];
      if (/^\d+:\d+(:\d+)?$/.test(ip)) continue; // clock times such as 10:15:32
      if (!validIpv6(ip)) continue;
      if (!seen.has(ip)) { seen.add(ip); out.push(ip); }
    }
    return out;
  };

  // One Received line: "from A (...) by B (...) with P id X; date".
  const parseReceived = (value) => {
    const v = String(value || '');
    const semi = v.lastIndexOf(';');
    const clauses = semi === -1 ? v : v.slice(0, semi);
    const date = semi === -1 ? null : parseDate(v.slice(semi + 1));
    const grab = (word) => {
      const m = clauses.match(new RegExp('(?:^|\\s)' + word + '\\s+([^\\s;()]+)', 'i'));
      return m ? m[1] : '';
    };
    const fromMatch = clauses.match(/(?:^|\s)from\s+(.*?)(?=\s+by\s|\s+with\s|\s+id\s|\s+for\s|$)/i);
    const fromPart = fromMatch ? fromMatch[1] : '';
    return {
      raw: v,
      from: grab('from'),
      fromIps: findIps(fromPart),
      by: grab('by'),
      with: grab('with'),
      date,
    };
  };

  const analyze = (raw) => {
    const fields = unfold(raw);
    if (!fields.length) return { error: 'No header fields found. Paste the full message source, starting from the first line (often Delivered-To, Return-Path or Received).' };

    const from = parseAddress(first(fields, 'From'));
    const replyTo = parseAddress(first(fields, 'Reply-To'));
    const returnPath = parseAddress(first(fields, 'Return-Path'));
    const sender = parseAddress(first(fields, 'Sender'));
    const fromDomain = from ? from.domain : '';

    const authHeaders = all(fields, 'Authentication-Results').map(parseAuthResults);
    // The top Authentication-Results header was added by the receiving
    // provider. Lower ones may come from upstream relays or the sender.
    const topAuth = authHeaders[0] || null;
    const pick = (method) => (topAuth ? topAuth.results.find((r) => r.method === method) : null);
    const spf = pick('spf');
    const dkimAll = topAuth ? topAuth.results.filter((r) => r.method === 'dkim') : [];
    const dmarc = pick('dmarc');
    const receivedSpf = first(fields, 'Received-SPF');

    const dkimSigs = all(fields, 'DKIM-Signature').map((v) => ({ d: lower(tagValue(v, 'd')), s: tagValue(v, 's') }));

    const received = all(fields, 'Received').map(parseReceived);
    // Oldest hop last in the header, so reverse for the journey.
    const hops = received.slice().reverse().map((h, i, arr) => {
      const prev = i > 0 ? arr[i - 1] : null;
      const delay = prev && prev.date && h.date ? Math.round((h.date - prev.date) / 1000) : null;
      return Object.assign({ step: i + 1, delay }, h);
    });

    const dateHeader = parseDate(first(fields, 'Date'));

    const flags = [];
    const add = (level, text) => flags.push({ level, text });

    if (!topAuth) {
      add('warn', 'There is no Authentication-Results header. Without it you cannot see whether your provider checked SPF, DKIM or DMARC. Copy the original source again from your mail provider, not a forwarded copy.');
    }
    if (dmarc) {
      if (dmarc.result === 'pass') add('ok', 'DMARC passed at your provider: the From domain was authenticated by an aligned SPF or DKIM result.');
      else if (dmarc.result === 'fail') add('bad', 'DMARC failed. The message claims to be from ' + (fromDomain || 'a domain') + ' but neither SPF nor DKIM proved it. Treat it as unverified, and do not trust links or attachments in it.');
      else add('warn', 'DMARC result is "' + dmarc.result + '". The From domain was not authenticated either way.');
    }
    if (dmarc && dmarc.result === 'fail' && ((spf && spf.result === 'pass') || dkimAll.some((d) => d.result === 'pass'))) {
      add('info', 'SPF or DKIM passed, but for a different domain than the one in From. A pass only proves who sent the message for that other domain, which is why DMARC still failed.');
    }
    if (spf && /^(fail|softfail)$/.test(spf.result)) add('bad', 'SPF ' + spf.result + ': the server that delivered the message is not on the sending domain\'s list of allowed senders.');
    if (dkimAll.length && !dkimAll.some((d) => d.result === 'pass')) add('bad', 'No DKIM signature verified. Either the message was changed in transit or the signature is not genuine.');
    if (from && replyTo && replyTo.domain && fromDomain && alignment(replyTo.domain, fromDomain) === 'none') {
      add('warn', 'Replies go to ' + replyTo.domain + ', not to the From domain ' + fromDomain + '. That is common for mailing lists and help desks, and also how reply-chain scams redirect answers.');
    }
    if (from && from.display) {
      const shown = from.display.match(/[^\s<>"]+@[^\s<>"]+/);
      if (shown && lower(shown[0]) !== lower(from.address)) {
        add('bad', 'The display name shows the address ' + shown[0] + ' but the real From address is ' + from.address + '. That is a classic spoofing trick: mail apps often show only the name.');
      }
    }
    if (from && returnPath && returnPath.domain && fromDomain && alignment(returnPath.domain, fromDomain) === 'none') {
      add('info', 'The bounce address (Return-Path) is at ' + returnPath.domain + '. SPF checks that domain, not ' + fromDomain + '. Newsletters and transactional mail services often do this.');
    }
    if (dkimSigs.length && fromDomain && !dkimSigs.some((s) => alignment(s.d, fromDomain) !== 'none')) {
      add('info', 'The message is DKIM-signed by ' + dkimSigs.map((s) => s.d).filter(Boolean).join(', ') + ', not by the From domain. A third-party signer cannot pass DMARC on its own.');
    }
    const slow = hops.filter((h) => h.delay !== null && h.delay > 600);
    if (slow.length) add('info', slow.length + (slow.length === 1 ? ' hop' : ' hops') + ' took more than 10 minutes. Long gaps usually mean queueing or greylisting, not tampering.');
    const backwards = hops.filter((h) => h.delay !== null && h.delay < -120);
    if (backwards.length) add('info', 'Some hops are timestamped earlier than the hop before them. Server clocks disagree, or lower Received lines were written by the sender and cannot be trusted.');

    return {
      fields,
      from, replyTo, returnPath, sender,
      subject: first(fields, 'Subject'),
      to: first(fields, 'To'),
      messageId: first(fields, 'Message-ID'),
      date: dateHeader,
      auth: { serv: topAuth ? topAuth.serv : '', spf, dkim: dkimAll, dmarc, receivedSpf, count: authHeaders.length },
      dkimSigs,
      alignment: {
        returnPath: returnPath ? alignment(returnPath.domain, fromDomain) : 'unknown',
        dkim: dkimSigs.map((s) => ({ d: s.d, s: s.s, align: alignment(s.d, fromDomain) })),
      },
      hops,
      flags,
    };
  };

  const api = { unfold, parseAddress, parseAuthResults, parseReceived, alignment, ipKind, findIps, analyze, domainOf };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.MyReconHeaderAnalyzer = api;

  // ---------- Page wiring ----------
  const doc = root.document;
  if (!doc) return;
  const form = doc.getElementById('header-analyzer-form');
  if (!form) return;
  const input = doc.getElementById('header-analyzer-input');
  const out = doc.getElementById('header-analyzer-result');
  const sampleBtn = doc.getElementById('header-analyzer-sample');
  const clearBtn = doc.getElementById('header-analyzer-clear');

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (d) => (d ? d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : 'not given');
  const dur = (s) => {
    if (s === null) return '';
    const neg = s < 0; s = Math.abs(s);
    const txt = s < 60 ? s + ' s' : s < 3600 ? Math.floor(s / 60) + ' min ' + (s % 60) + ' s' : Math.floor(s / 3600) + ' h ' + Math.floor((s % 3600) / 60) + ' min';
    return (neg ? '-' : '+') + txt;
  };
  const badge = (result) => {
    if (!result) return '<span class="hdr-badge hdr-none">not reported</span>';
    const cls = result === 'pass' ? 'hdr-pass' : /fail/.test(result) ? 'hdr-fail' : 'hdr-neutral';
    return '<span class="hdr-badge ' + cls + '">' + esc(result) + '</span>';
  };
  const alignText = { strict: 'aligned (exact match)', relaxed: 'aligned (subdomain)', none: 'not aligned', unknown: 'cannot tell' };

  const SAMPLE = [
    'Delivered-To: you@example.org',
    'Received: by 2002:a05:6400:1234:b0:2d1:aa11:bb22 with SMTP id x9csp123456;',
    '        Mon, 30 Nov 2026 09:14:07 -0800 (PST)',
    'Authentication-Results: mx.example.org;',
    '       dkim=pass header.i=@mailer.example.net header.s=s1 header.b=AbCdEf12;',
    '       spf=pass (example.org: domain of bounce@mailer.example.net designates 203.0.113.45 as permitted sender) smtp.mailfrom=bounce@mailer.example.net;',
    '       dmarc=fail (p=REJECT sp=REJECT dis=QUARANTINE) header.from=yourbank.example',
    'Received: from mailer.example.net (mailer.example.net. [203.0.113.45])',
    '        by mx.example.org with ESMTPS id k2si998877qkd.101.2026.11.30.09.14.06',
    '        for <you@example.org>; Mon, 30 Nov 2026 09:14:06 -0800 (PST)',
    'Received: from [192.168.1.20] (unknown [198.51.100.77])',
    '        by mailer.example.net (Postfix) with ESMTPSA id 4F2A1C0042',
    '        for <you@example.org>; Mon, 30 Nov 2026 17:13:58 +0000 (UTC)',
    'Return-Path: <bounce@mailer.example.net>',
    'DKIM-Signature: v=1; a=rsa-sha256; c=relaxed/relaxed; d=mailer.example.net; s=s1; h=from:subject:date; bh=abc=; b=AbCdEf12',
    'From: "YourBank Security" <security@yourbank.example>',
    'Reply-To: <verify-team@freemail.example>',
    'To: you@example.org',
    'Subject: Unusual sign-in detected: confirm your account',
    'Date: Mon, 30 Nov 2026 17:13:55 +0000',
    'Message-ID: <20261130171355.4F2A1C0042@mailer.example.net>',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    'This body is ignored by the analyzer.',
  ].join('\n');

  const render = (r) => {
    if (r.error) { out.innerHTML = '<p class="hdr-error">' + esc(r.error) + '</p>'; return; }
    const lvlLabel = { bad: 'Warning', warn: 'Check', info: 'Note', ok: 'Good' };
    const flags = r.flags.length
      ? '<ul class="hdr-flags">' + r.flags.map((f) => '<li class="hdr-flag hdr-' + f.level + '"><strong>' + lvlLabel[f.level] + ':</strong> ' + esc(f.text) + '</li>').join('') + '</ul>'
      : '<p>No warning signs in the authentication results. That proves who sent the message, not that the sender is honest.</p>';

    const fromLine = r.from ? (r.from.display ? esc(r.from.display) + ' &lt;' + esc(r.from.address) + '&gt;' : esc(r.from.address)) : 'not given';
    const dkimRows = r.auth.dkim.length
      ? r.auth.dkim.map((d) => '<tr><th scope="row">DKIM</th><td>' + badge(d.result) + '</td><td>' + esc(d.props['header.d'] || d.props['header.i'] || '') + '</td></tr>').join('')
      : '<tr><th scope="row">DKIM</th><td>' + badge(null) + '</td><td></td></tr>';
    const auth = '<div class="discovery-table-wrap" tabindex="0" role="region" aria-label="Authentication results"><table><caption>Authentication results from the top Authentication-Results header' + (r.auth.serv ? ' (written by ' + esc(r.auth.serv) + ')' : '') + '</caption>'
      + '<thead><tr><th scope="col">Check</th><th scope="col">Result</th><th scope="col">Domain checked</th></tr></thead><tbody>'
      + '<tr><th scope="row">SPF</th><td>' + badge(r.auth.spf && r.auth.spf.result) + '</td><td>' + esc(r.auth.spf ? (r.auth.spf.props['smtp.mailfrom'] || r.auth.spf.props['smtp.helo'] || '') : '') + '</td></tr>'
      + dkimRows
      + '<tr><th scope="row">DMARC</th><td>' + badge(r.auth.dmarc && r.auth.dmarc.result) + '</td><td>' + esc(r.auth.dmarc ? (r.auth.dmarc.props['header.from'] || '') : '') + '</td></tr>'
      + '</tbody></table></div>';

    const align = '<ul class="hdr-align">'
      + '<li>Return-Path ' + esc(r.returnPath ? r.returnPath.domain : '(none)') + ' vs From ' + esc(r.from ? r.from.domain : '(none)') + ': ' + alignText[r.alignment.returnPath] + '</li>'
      + (r.alignment.dkim.length ? r.alignment.dkim.map((d) => '<li>DKIM signer d=' + esc(d.d) + ' (selector ' + esc(d.s) + ') vs From: ' + alignText[d.align] + '</li>').join('') : '<li>No DKIM-Signature header present.</li>')
      + '</ul>';

    const hops = r.hops.length
      ? '<div class="discovery-table-wrap" tabindex="0" role="region" aria-label="Delivery path"><table><caption>Delivery path, oldest hop first. Lines below your provider\'s first hop can be forged by the sender.</caption>'
        + '<thead><tr><th scope="col">#</th><th scope="col">From</th><th scope="col">IP addresses</th><th scope="col">By</th><th scope="col">With</th><th scope="col">Time (UTC)</th><th scope="col">Delay</th></tr></thead><tbody>'
        + r.hops.map((h) => '<tr><td>' + h.step + '</td><td>' + esc(h.from || '?') + '</td><td>' + (h.fromIps.length ? h.fromIps.map((ip) => esc(ip) + ' <small>(' + esc(ipKind(ip)) + ')</small>').join('<br>') : '') + '</td><td>' + esc(h.by || '?') + '</td><td>' + esc(h.with) + '</td><td>' + esc(fmt(h.date)) + '</td><td>' + esc(dur(h.delay)) + '</td></tr>').join('')
        + '</tbody></table></div>'
      : '<p>No Received lines found, so there is no delivery path to show.</p>';

    const allRows = r.fields.map((f) => '<tr><th scope="row">' + esc(f.name) + '</th><td>' + esc(f.value) + '</td></tr>').join('');

    out.innerHTML = '<section class="hdr-report" aria-label="Header analysis">'
      + '<h3>Summary</h3>'
      + '<dl class="hdr-summary">'
      + '<dt>From</dt><dd>' + fromLine + '</dd>'
      + (r.replyTo ? '<dt>Reply-To</dt><dd>' + esc(r.replyTo.address || r.replyTo.display) + '</dd>' : '')
      + (r.returnPath ? '<dt>Return-Path</dt><dd>' + esc(r.returnPath.address) + '</dd>' : '')
      + '<dt>Subject</dt><dd>' + esc(r.subject || 'not given') + '</dd>'
      + '<dt>Date header</dt><dd>' + esc(fmt(r.date)) + '</dd>'
      + '<dt>Message-ID</dt><dd>' + esc(r.messageId || 'not given') + '</dd>'
      + '<dt>Hops</dt><dd>' + r.hops.length + '</dd>'
      + '</dl>'
      + '<h3>What stands out</h3>' + flags
      + '<h3>SPF, DKIM and DMARC</h3>' + auth
      + '<h3>Domain alignment</h3>' + align
      + '<h3>Delivery path</h3>' + hops
      + '<details class="hdr-all"><summary>All ' + r.fields.length + ' header fields</summary><div class="discovery-table-wrap" tabindex="0" role="region" aria-label="All header fields"><table><tbody>' + allRows + '</tbody></table></div></details>'
      + '</section>';
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    render(analyze(input.value));
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  if (sampleBtn) sampleBtn.addEventListener('click', () => { input.value = SAMPLE; render(analyze(SAMPLE)); });
  if (clearBtn) clearBtn.addEventListener('click', () => { input.value = ''; out.innerHTML = ''; input.focus(); });
})(typeof window !== 'undefined' ? window : globalThis);
