const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createWindow } = require('@mixmark-io/domino');
const app = fs.readFileSync(path.join(__dirname, '../assets/js/app.js'), 'utf8');
const account = fs.readFileSync(path.join(__dirname, '../assets/js/account.js'), 'utf8');
function functionSource(text, start, end) { return text.slice(text.indexOf(start), text.indexOf(end, text.indexOf(start))); }
test('a terminal username response emits once, while an interrupted stream emits no conversion', async () => {
  for (const complete of [true, false]) {
    const events = [];
    const lines = complete ? [{type:'complete', data:{partial:true, guest_access:{}}}, {type:'complete',data:{partial:true,guest_access:{}}}] : [{type:'progress'}];
    const body = new ReadableStream({start(controller) { controller.enqueue(new TextEncoder().encode(lines.map(x=>JSON.stringify(x)).join('\n'))); controller.close(); }});
    const context = { window:{MyReconAnalytics:{scanComplete:(...args)=>events.push(args)}}, CFG:{apiBase:'',endpoints:{usernameStream:'/stream'}},
      fetch:async()=>({ok:true,status:200,body}), TextDecoder, setScanning(){}, updateScanUI(){}, addLiveCard(){},
      rememberGuestReport(){},renderSafely(){},renderUsername(){},toast(){},pushHistory(){},bindActions(){} };
    vm.runInNewContext(functionSource(app,'  async function consumeUsernameStream(', '  // A scan from the account')+'\nglobalThis.run = consumeUsernameStream;',context);
    if(complete) { await context.run('fixture',{deep:false,scope:'standard'}); assert.deepEqual(events,[['username','quick',true]]); }
    else { await assert.rejects(context.run('fixture',{}),/did not complete/); assert.equal(events.length,0); }
  }
});
// Run the whole account module so the tests exercise SDK readiness, the auth
// observer and redirect handoff together, without contacting Google or the API.
const mockAccount = account
  .replace('import(SDK + "firebase-app.js")', 'Promise.resolve(mockApp)')
  .replace('import(SDK + "firebase-auth.js")', 'loadAuth()');
const user = { uid: 'private-id', getIdToken: async () => 'private-token' };
const fail = code => { throw Object.assign(new Error('private@example.com'), { code }); };
async function fixture({ storage = new Map(), hash = '#free-account', restored, sdkUnavailable, noConfig, sdk = {}, stall, timers = {} } = {}) {
  const events = [], calls = [];
  const { document } = createWindow('<header><div class="nav-inner"></div></header>');
  const auth = {
    getAuth: () => ({}),
    getRedirectResult: async () => null,
    onAuthStateChanged: (_, callback) => callback(restored ? user : null),
    signInWithPopup: async () => ({ user }),
    signInWithRedirect: async () => { calls.push('redirect'); },
    getAdditionalUserInfo: () => ({ isNewUser: false }),
    GoogleAuthProvider: class { setCustomParameters() {} },
    ...sdk,
  };
  const window = {
    MYRECON_FIREBASE: noConfig ? null : { projectId: 'fixture', apiKey: 'fixture', appId: 'fixture' },
    MyReconAnalytics: {
      signUpStart: source => events.push(['start', source]),
      signUp: (isNew, source) => events.push(['success', isNew, source]),
      signInFailure: (code, source) => events.push(['failure', code, source]),
    },
    requestIdleCallback() { calls.push('idle'); },
  };
  const context = {
    window, document, location: new URL('https://fixture.test/' + hash),
    requestIdleCallback: window.requestIdleCallback, setTimeout() {}, clearTimeout() {}, ...timers,
    localStorage: { getItem: () => restored ? '1' : null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key) },
    mockApp: { initializeApp: () => ({}) },
    loadAuth: async () => { calls.push('load'); if (stall) await stall; return sdkUnavailable ? fail('blocked') : auth; },
    fetch: async url => ({ ok: url === '/api/me', json: async () => ({ account: { plan: 'free' } }) }),
  };
  vm.runInNewContext(mockAccount, context);
  document.dispatchEvent(new document.defaultView.Event('DOMContentLoaded'));
  await window.MyReconAccount.ready;
  if (!stall) await new Promise(setImmediate);
  return { api: window.MyReconAccount, calls, document, events, storage };
}

for (const isNewUser of [true, false]) {
  test(`popup is synchronous on the free-account route and confirms isNewUser=${isNewUser}`, async () => {
    let opened = false;
    const { api, calls, events } = await fixture({ sdk: {
      signInWithPopup: async () => { opened = true; return { user }; },
      getAdditionalUserInfo: () => ({ isNewUser }),
    } });
    assert.deepEqual(calls, ['load']);
    const login = api.signIn('guide');
    assert.equal(opened, true);
    await login;
    assert.equal(api.state().user.uid, user.uid);
    assert.deepEqual(events, [['start', 'guide'], ['success', isNewUser, 'guide']]);
  });
  test(`a blocked popup redirects once and preserves the source for isNewUser=${isNewUser}`, async () => {
    const first = await fixture({ sdk: { signInWithPopup: () => fail('auth/popup-blocked') } });
    await first.api.signIn('results');
    assert.deepEqual(first.calls, ['load', 'redirect']);
    assert.deepEqual(first.events, [['start', 'results']]);
    const returned = await fixture({ hash: '', storage: first.storage, sdk: {
      getRedirectResult: async () => ({ user }), getAdditionalUserInfo: () => ({ isNewUser }),
    } });
    assert.equal(first.storage.size, 0);
    assert.deepEqual(returned.events, [['success', isNewUser, 'results']]);
    const restored = await fixture({ hash: '', restored: true, storage: first.storage });
    assert.deepEqual(restored.calls, ['load']);
    assert.deepEqual(restored.events, []);
    assert.equal(restored.api.state().user.uid, user.uid);
  });
}

test('a stalled SDK releases guests and a timed-out attempt never redirects on late resolution', async () => {
  let finish, expire;
  const stall = new Promise(resolve => { finish = resolve; });
  const { api, calls, events, storage } = await fixture({ stall, timers: {
    setTimeout(fn, ms) { assert.equal(ms, 10000); expire = fn; },
  } });
  const first = api.signIn('guide');
  expire();
  await assert.rejects(first, /taking too long/);
  finish();
  await api.load();
  assert.deepEqual(calls, ['load']);
  assert.equal(storage.size, 0);
  assert.deepEqual(events, [['start', 'guide'], ['failure', 'timeout', 'guide']]);
  await api.signIn('guide');
  assert.deepEqual(events.at(-1), ['success', false, 'guide']);
});

test('an early click loads the SDK before redirect and stores only bounded, short-lived state', async () => {
  const first = await fixture({ hash: '' });
  assert.deepEqual(first.calls, ['idle']);
  await first.api.signIn('private@example.com');
  assert.deepEqual(first.calls, ['idle', 'load', 'redirect']);
  assert.deepEqual(first.events, [['start', 'other']]);
  const [[key, value]] = first.storage;
  const pending = JSON.parse(value);
  assert.deepEqual(Object.keys(pending).sort(), ['expires', 'source']);
  assert.equal(pending.source, 'other');
  assert.ok(pending.expires > Date.now() && pending.expires <= Date.now() + 600000);
  first.storage.set(key, JSON.stringify({ source: 'nav', expires: Date.now() - 1000 }));
  const stale = await fixture({ storage: first.storage });
  assert.deepEqual(stale.events, []);
  assert.equal(stale.storage.size, 0);
});

test('redirect failures are visible once, without provider details or a false login', async () => {
  for (const [sdk, reason] of [
    [{}, 'redirect_incomplete'],
    [{ getRedirectResult: () => fail('auth/network-request-failed') }, 'auth/network-request-failed'],
  ]) {
    const { api, storage, events } = await fixture();
    await api.signInRedirect('pricing');
    assert.deepEqual(events, [['start', 'pricing']]);
    const returned = await fixture({ storage, hash: '', sdk });
    assert.deepEqual(returned.events, [['failure', reason, 'pricing']]);
    const alert = returned.document.querySelector('[role="alert"]');
    assert.match(alert.textContent, /try again/i);
    assert.doesNotMatch(alert.textContent, /private|auth\//);
    const next = await fixture({ storage });
    assert.deepEqual(next.events, []);
    assert.equal(next.document.querySelectorAll('[role="alert"]').length, 0);
  }
});

test('SDK and popup errors produce a single terminal event and a safe message', async () => {
  for (const [options, reason] of [
    [{ noConfig: true }, 'sdk_unavailable'],
    [{ sdkUnavailable: true }, 'sdk_unavailable'],
    [{ sdk: { signInWithPopup: async () => null } }, 'unknown'],
    [{ sdk: { signInWithPopup: () => fail('auth/unauthorized-domain') } }, 'auth/unauthorized-domain'],
    [{ sdk: { signInWithPopup: () => fail('auth/popup-blocked'),
      signInWithRedirect: () => fail('auth/web-storage-unsupported') } }, 'auth/web-storage-unsupported'],
  ]) {
    const { api, events, storage } = await fixture(options);
    assert.deepEqual(events, []);
    await assert.rejects(api.signIn('deepsearch'), error => {
      assert.ok(api.friendly(error));
      assert.doesNotMatch(error.message + api.friendly(error), /auth\/|private/);
      return true;
    });
    assert.equal(storage.size, 0);
    assert.deepEqual(events, [['start', 'deepsearch'], ['failure', reason, 'deepsearch']]);
  }
});

test('closing Google from navigation does not redirect, show an error or count a login', async () => {
  const { document, calls, events } = await fixture({ sdk: {
    signInWithPopup: async () => fail('auth/popup-closed-by-user'),
  } });
  document.querySelector('#navAccount').click();
  await new Promise(setImmediate);
  assert.deepEqual(calls, ['load']);
  assert.deepEqual(events, [['start', 'nav'], ['failure', 'auth/popup-closed-by-user', 'nav']]);
  assert.equal(document.querySelectorAll('[role="alert"]').length, 0);
});
