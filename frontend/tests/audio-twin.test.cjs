'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const audioTwin = require('../assets/js/audio-twin.js');

test('Audio Twin code generator regression: Pune/Munich + Trueno/Kacey Musgraves', async () => {
  const me = { city: 'Pune', age: 27, sign: 'Aries' };
  const twin = { city: 'Munich', age: 33, sign: 'Virgo' };

  const a1 = await audioTwin.artistCode('Trueno', 'Kacey Musgraves');
  const d1 = await audioTwin.detailsCode(me, twin);
  assert.equal(a1, 'TW35T3Q0');
  assert.equal(d1, 'AT7DVK7Z');

  // Swapping both complete listener entries and reversing artists preserves both codes
  const a2 = await audioTwin.artistCode('Kacey Musgraves', 'Trueno');
  const d2 = await audioTwin.detailsCode(twin, me);
  assert.equal(a2, 'TW35T3Q0');
  assert.equal(d2, 'AT7DVK7Z');

  // Changing Munich to München preserves artist code and changes details code to ATCSJGN1
  const d3 = await audioTwin.detailsCode(me, { city: 'München', age: 33, sign: 'Virgo' });
  assert.equal(a1, 'TW35T3Q0');
  assert.equal(d3, 'ATCSJGN1');
});

test('Analytics audioTwinAction distinguishes example_try from code_generate_own and drops private inputs', () => {
  const src = fs.readFileSync(path.join(__dirname, '../assets/js/recommendation-analytics.js'), 'utf8');
  const events = [];
  const storage = new Map();
  const sandbox = {
    window: {},
    location: { href: 'https://www.myrecon.xyz/spotify-audio-twin-finder.html', origin: 'https://www.myrecon.xyz', pathname: '/spotify-audio-twin-finder.html', hostname: 'www.myrecon.xyz' },
    document: { referrer: 'https://chatgpt.com/', readyState: 'complete', addEventListener() {} },
    sessionStorage: { getItem: (k) => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) },
    performance: { getEntriesByType: () => [{ type: 'navigate' }] },
    URL,
    Date,
    Map,
    Set,
    Object,
    Number,
    String,
    JSON,
  };
  sandbox.window = sandbox;
  sandbox.gtag = (type, name, params) => events.push({ type, name, params });

  vm.runInNewContext(src, sandbox);

  assert.equal(sandbox.MyReconAnalytics.audioTwinAction('example_try'), true);
  assert.equal(sandbox.MyReconAnalytics.audioTwinAction('code_generate_own'), true);
  assert.equal(sandbox.MyReconAnalytics.audioTwinAction('TW35T3Q0'), false);
  assert.equal(sandbox.MyReconAnalytics.audioTwinAction('Pune'), false);

  const twinEvents = events.filter((e) => e.name === 'audio_twin_action');
  assert.equal(twinEvents.length, 2);
  assert.equal(twinEvents[0].params.twin_action, 'example_try');
  assert.equal(twinEvents[0].params.ai_source, 'chatgpt');
  assert.equal(twinEvents[1].params.twin_action, 'code_generate_own');
  assert.equal(twinEvents[1].params.ai_source, 'chatgpt');
});
