const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function renderer() {
  const context = { window: { MYRECON: { endpoints: {} }, matchMedia: () => ({ matches: true }) },
    URL, location: { href: 'https://myrecon.xyz/' },
    document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] } };
  const script = (file) => fs.readFileSync(path.join(__dirname, '../assets/js', file), 'utf8');
  vm.createContext(context);
  vm.runInContext(script('platform-brand.js'), context);
  vm.runInContext(script('app.js')
    .replace(/\}\)\(\);\s*$/, 'globalThis.adapter = { profileCard, buildTextSummary };})();'), context);
  return context.adapter;
}

const profile = { platform: 'Inkitt', category: 'profile', url: 'https://www.inkitt.com/alice',
  confidence: 'high', display_name: 'Alice <script>', bio: 'Writer', profile_pic_url: 'https://cdn.example/a.png',
  followers: 0, statistics: { followers: 0, stories: 3 }, public_links: ['https://example.com', 'javascript:alert(1)'],
  metadata_source: { platform: 'Inkitt', url: 'https://www.inkitt.com/alice', basis: 'public account object' } };

test('live and final cards preserve zero statistics, source and safe public links without nested anchors', () => {
  for (const live of [true, false]) {
    const html = renderer().profileCard(profile, live);
    assert.match(html, /0 followers/);
    assert.match(html, /3 stories/);
    assert.match(html, /Source:/);
    assert.match(html, /href="https:\/\/example.com\//);
    assert.match(html, /Alice &lt;script&gt;/);
    assert.doesNotMatch(html, /javascript:|<script>/);
    assert.match(html, /^<div class="card profile-card" style="--brand-grad:/);
    assert.equal((html.match(/class="card-open"/g) || []).length, 1);
    assert.match(html, /<a class="card-open" href="https:\/\/www\.inkitt\.com\/alice"[^>]*>Open on Inkitt /);
  }
});

test('unconfirmed source links explain what to check in both live and final results', () => {
  const result = { platform: 'Fixture', url: 'https://example.com/fixture', confidence: 'low',
    evidence: 'Fixture evidence' };
  const { profileCard } = renderer();
  for (const live of [true, false]) {
    const html = profileCard(result, live);
    assert.match(html, /href="https:\/\/example\.com\/fixture"/);
    assert.match(html, /Fixture evidence/);
    assert.match(html, /missing-page message leaves the account unconfirmed/);
    if (live) assert.match(html, /Open Fixture source page in a new tab/);
    assert.match(html, /class="card-open is-quiet"[^>]*>Check source page /);
    assert.doesNotMatch(html, /Open on |Account found/);
  }
});

test('text reports retain account metadata, supported stats and attribution', () => {
  const r = { ...profile, public_links: ['https://example.com'] };
  const text = renderer().buildTextSummary({ tool: 'username', query: 'alice',
    data: { partial: true, results: { profiles: [r], documents: [], mentions: [] } } });
  for (const item of ['Name: Alice', 'Bio: Writer', 'Avatar: https://cdn.example/a.png',
    'Public links: https://example.com', 'followers: 0', 'stories: 3', 'Source: Inkitt;', 'public account object']) {
    assert.ok(text.includes(item), item);
  }
});
