// The link to our sister site's free website check: shown once, after a finished
// domain or DNS result, with a fixed address that never carries the lookup.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { addSisterLink } = require('../scripts/add-sister-link');
const { normalizeDiscoveryHtml } = require('../scripts/normalize-discovery-html');

const root = path.resolve(__dirname, '..');
const origin = 'https://sitecheck.test';
// A finished MyOSINT build has files the MyRecon one never does.
const myosint = fs.existsSync(path.join(root, 'assets/css/myosint-reports.css'));
const linkFor = place => `https://bugsnaps.in/free-website-security-check?utm_source=${myosint ? 'myosint' : 'myrecon'}&utm_medium=referral&utm_campaign=${place}`;
const query = { domain: 'private-lookup.example' };
const whois = { found: true, domain: query.domain, registrar: 'Example Registrar', created: '2015-03-02T00:00:00Z',
  updated: '2026-02-01T00:00:00Z', expires: '2027-03-02T00:00:00Z', dnssec: false,
  nameservers: ['ns1.private-lookup.example'], statuses: ['client transfer prohibited'] };
const records = { A: [{ value: '192.0.2.10', ttl: 300 }], NS: [{ value: 'ns1.private-lookup.example', ttl: 3600 }] };
const mail = { verdict: 'partial', issues: [], spf: { present: true, valid: true, all: '~all' }, dmarc: { present: false, checked: '_dmarc.private-lookup.example' } };
const dns = { records, summary: { total_records: 2 }, mail_security: mail };
const card = (kind, data) => ({ kind, title: kind, data });
const guest = (cards, locked) => ({ status: 'ok', query, partial: false, notices: [], cards: [...cards, ...Array(locked).fill({ locked: true })],
  guest_access: { locked: locked > 0, total_cards: cards.length + locked, visible_cards: cards.length, locked_count: locked } });

const account = signedIn => `(() => {
  const state = { user: ${signedIn ? "{ uid: 'u' }" : 'null'}, account: ${signedIn ? '{ standard_scans_left: 4 }' : 'null'} };
  window.MyReconAccount = { enabled: true, ready: Promise.resolve(), state: () => state, onChange() {}, canTryPro: () => false,
    refreshAccount: async () => {}, load: async () => {}, authHeaders: async () => ({}), signIn: async () => {},
    friendly: e => e.message, avatarHtml: () => '', wireAvatar() {} };
})();`;

let browser;
test.before(async () => { browser = await chromium.launch({ channel: 'chrome', headless: true }); });
test.after(() => browser.close());

async function open(t, address, { reply, signedIn = false, width = 1280 }) {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/')) {
      const answer = /^\/api\/(domain|dns|whois|ip)$/.test(url.pathname) ? reply : {};
      return answer ? route.fulfill({ json: answer }) : route.fulfill({ status: 503, json: { status: 'error' } });
    }
    const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.abort();
    if (/\/js\/account(?:\.[a-f0-9]+)?\.js$/.test(url.pathname)) return route.fulfill({ contentType: 'text/javascript', body: account(signedIn) });
    if (/\/js\/config(?:\.[a-f0-9]+)?\.js$/.test(url.pathname)) {
      return route.fulfill({ contentType: 'text/javascript', body: 'window.MYRECON_API_BASE=location.origin;\n' + fs.readFileSync(file, 'utf8') });
    }
    // Source pages get the footer link at build time; built pages already have it.
    if (file.endsWith('.html')) return route.fulfill({ contentType: 'text/html', body: addSisterLink(fs.readFileSync(file, 'utf8')) });
    return route.fulfill({ path: file });
  });
  await page.goto(origin + address);
  return { page, errors, note: page.locator('.site-check-note') };
}

async function lookup(page) {
  if (await page.locator('[data-lookup-form]').count()) {
    await page.locator('#domain').fill(query.domain);
    await page.locator('.lookup-submit').click();
    await page.locator('[data-lookup-status][data-state="success"], [data-lookup-status][data-state="error"]').waitFor();
  } else {
    await page.locator('#queryInput').fill(page.url().endsWith('=ip') ? '192.0.2.10' : query.domain);
    await page.locator('#runBtn').click();
    await page.locator('#results .results-bar, #results .error-box').first().waitFor();
  }
}

async function shot(page, target, name) {
  if (!process.env.SHOTS) return;
  await target.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') });
}

const finished = [
  ['guest-domain', '/#tool=domain', { reply: guest([card('whois', whois), card('mail_security', mail)], 2) }],
  ['signed-in-domain', '/#tool=domain', { signedIn: true, reply: { status: 'ok', query, whois, dns, resolved_ips: ['192.0.2.10'] } }],
  ['signed-in-dns', '/#tool=dns', { signedIn: true, reply: { status: 'ok', query, ...dns } }],
  ['whois-page', '/whois-lookup.html', { reply: guest([card('whois', whois)], 0) }],
  ['dns-page', '/dns-lookup.html', { reply: guest([card('mail_security', mail), card('dns', { records })], 0) }],
];
for (const [name, address, options] of finished) {
  test(`${name}: one link, last in the finished result, readable at every width`, async t => {
    const { page, errors, note } = await open(t, address, options);
    assert.equal(await note.count(), 0, 'nothing before a lookup');
    await lookup(page);
    assert.equal(await note.count(), 1);
    assert.match(await note.innerText(), /^Own a website\? Check its security free with BugSnaps, a tool from the maker of My(?:Recon|OSINT)\. No account needed\.$/);
    assert.equal(await note.evaluate(el => el === el.parentElement.lastElementChild), true, 'nothing of ours sits below or under it');
    const link = note.locator('a');
    assert.equal(await link.getAttribute('href'), linkFor('domain_lookup_result'));
    assert.equal(await link.getAttribute('rel'), 'noopener');
    assert.equal(await link.getAttribute('target'), '_blank');
    for (const width of [320, 375, 390, 430, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const box = await link.boundingBox();
      const line = await note.boundingBox();
      assert.ok(box.height >= 44, `${width}px: link is ${box.height}px tall`);
      assert.ok(line.x >= 0 && line.x + line.width <= width, `${width}px: note fits`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px: no sideways scroll`);
      const offer = page.locator('.guest-results-overlay');
      if (await offer.count()) {
        const above = await offer.boundingBox();
        assert.ok(box.y >= above.y + above.height, `${width}px: the link stays clear of the sign-in offer`);
      }
      await shot(page, note, `${name}-${width}`);
    }
    await page.emulateMedia({ media: 'print' });
    assert.equal(await note.isVisible(), false, 'left out of printed reports');
    assert.deepEqual(errors, []);
  });
}

const silent = [
  ['a domain with no records', '/#tool=domain', { reply: guest([], 0) }],
  ['a signed-in lookup with no records', '/#tool=domain', { signedIn: true, reply: { status: 'ok', query, whois: { found: false }, dns: { records: {} } } }],
  ['a failed lookup', '/#tool=domain', { reply: null }],
  ['an IP lookup', '/#tool=ip', { signedIn: true, reply: { status: 'ok', query: { ip: '192.0.2.10' }, found: true } }],
  ['an unregistered name', '/whois-lookup.html', { reply: guest([card('whois', { found: false })], 0) }],
  ['a hostname with no DNS records', '/dns-lookup.html', { reply: guest([card('dns', { records: {} })], 0) }],
  ['a failed DNS lookup', '/dns-lookup.html', { reply: null }],
];
for (const [name, address, options] of silent) {
  test(`no link after ${name}`, async t => {
    const { page, note } = await open(t, address, options);
    await lookup(page);
    assert.equal(await note.count(), 0);
  });
}

test('the deploy build adds one footer link and the daily content build never does', async t => {
  const html = addSisterLink(fs.readFileSync(path.join(root, 'index.html'), 'utf8'));
  const links = html.match(/<footer\b[\s\S]*?<\/footer>/)[0].match(/<a href="https:\/\/bugsnaps\.in\/[^>]*>[^<]*<\/a>/g);
  assert.deepEqual(links, [`<a href="${linkFor('footer').replaceAll('&', '&amp;')}" target="_blank" rel="noopener nofollow">Website security check (BugSnaps)</a>`]);
  assert.equal(addSisterLink(html), html, 'running twice adds nothing');
  assert.equal(addSisterLink('<footer class="other"></footer>'), '<footer class="other"></footer>');
  // MyOSINT's IndexNow step compares finished builds: the link is not a page change.
  const bare = html.replace(/<li><a href="https:\/\/bugsnaps\.in\/[^>]*>[^<]*<\/a><\/li>/, '');
  assert.notEqual(bare, html);
  assert.equal(normalizeDiscoveryHtml(html), normalizeDiscoveryHtml(bare));
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  assert.match(JSON.parse(read('package.json')).scripts.build, /build-site\.js && node scripts\/add-sister-link\.js && node scripts\/site-variant\.js/);
  // The daily job commits what these two render, so the link would be copied into every tracked page.
  for (const file of ['scripts/build-site.js', 'scripts/enhance-site-footer.js']) assert.doesNotMatch(read(file), /sister-link|free-website-security-check/);

  const { page } = await open(t, '/', { reply: {} });
  const link = page.locator('footer a[href^="https://bugsnaps.in/"]');
  assert.equal(await link.count(), 1);
  for (const width of [320, 375, 390, 430, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const box = await link.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width, `${width}px: footer link fits`);
    if (width <= 430) assert.ok(box.height >= 44, `${width}px: footer link is ${box.height}px tall`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px: no sideways scroll`);
    await shot(page, link, `footer-${width}`);
  }
});
