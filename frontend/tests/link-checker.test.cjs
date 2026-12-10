const test = require('node:test');
const assert = require('node:assert/strict');
const lc = require('../assets/js/link-checker.js');
const levels = (u) => lc.analyze(u).flags.map(f => f.level);
test('official and plain links raise no strong signs', () => {
  for (const u of ['https://www.paypal.com/signin', 'https://accounts.google.com/', 'https://www.bbc.co.uk/news', 'example.com']) {
    assert.ok(!levels(u).includes('bad'), u);
  }
  assert.equal(lc.registrable('www.bbc.co.uk'), 'bbc.co.uk');
  assert.equal(lc.registrable('a.b.example.com'), 'example.com');
});
test('classic phishing patterns are flagged', () => {
  assert.ok(levels('https://paypal.com.secure-login.xyz/verify').includes('bad'));
  assert.ok(levels('https://paypal-account-update.com/').includes('bad'));
  assert.ok(levels('https://paypa1.com/login').includes('bad'));
  assert.ok(levels('https://www.google.com@evil.example/').includes('bad'));
  assert.ok(levels('http://192.168.10.5/login').includes('warn'));
  assert.ok(levels('https://xn--pypal-4ve.com/').includes('bad'));
  assert.ok(levels('https://example.com/invoice.exe').includes('bad'));
  assert.ok(levels('https://bit.ly/3abc').includes('warn'));
  assert.ok(levels('https://example.com/r?url=https://evil.example/').includes('warn'));
  assert.equal(lc.analyze('javascript:alert(1)').verdict.level, 'bad');
});
test('country sites and common words are not called fakes', () => {
  assert.ok(!levels('https://www.google.de/').includes('bad'));
  assert.ok(!levels('https://purchase-orders.com/').includes('bad'));
});
test('domain age bands', () => {
  const now = new Date('2026-12-10T00:00:00Z');
  assert.equal(lc.ageFlag('2026-12-05', now).level, 'bad');
  assert.equal(lc.ageFlag('2026-09-01', now).level, 'warn');
  assert.equal(lc.ageFlag('2010-01-01', now).level, 'ok');
  assert.equal(lc.ageFlag('', now), null);
});
test('brand-owned CDN domains are not called fakes', () => {
  for (const u of ['https://s3.amazonaws.com/x', 'https://lh3.googleusercontent.com/x', 'https://dl.dropboxusercontent.com/x', 'https://www.paypalobjects.com/x', 'https://media.discordapp.net/x', 'https://cdn.akamai.steamstatic.com/x']) {
    assert.ok(!levels(u).includes('bad'), u);
  }
});
test('free hosting is a warning, and brand lures on it are flagged', () => {
  const g = lc.analyze('https://google.github.io/styleguide/');
  assert.equal(g.domain, 'google.github.io');
  assert.equal(g.shared, 'github.io');
  assert.equal(g.verdict.level, 'warn');
  assert.equal(lc.analyze('https://evil.pages.dev/').verdict.level, 'warn');
  assert.equal(lc.analyze('https://paypal-login.netlify.app/').verdict.level, 'bad');
  assert.equal(lc.analyze('https://paypa1.web.app/').verdict.level, 'bad');
});
