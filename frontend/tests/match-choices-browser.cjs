const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const script = fs.readFileSync(path.join(__dirname, '../assets/js/match-choices.js'));
const html = `<html><body><main></main><script>
let user = null, listeners = [];
window.MYRECON = {};
window.MyReconAccount = { ready: Promise.resolve(), state: () => ({user}),
 authHeaders: async () => ({Authorization: user.uid}), onChange: f => listeners.push(f) };
window.switchUser = id => { user = id ? {uid:id} : null; listeners.forEach(f=>f()); };
window.draw = () => { document.querySelector('main').innerHTML =
 MyReconMatchChoices.controls('https://example.com/Alice#bio') + MyReconMatchChoices.controls('https://example.com/alice'); };
</script><script src='/choices.js'></script></body></html>`;
(async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/choices.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(script); return; }
    if (req.url !== '/') { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', 'text/html'); res.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({headless:true, ...(process.env.BROWSER_CHANNEL ? {channel:process.env.BROWSER_CHANNEL} : {})});
    const page = await browser.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const url = `http://127.0.0.1:${server.address().port}`;
    // Only the fixture document and choice UI may load. Keep this assertion
    // active through guest, signed-in, account-switch and cleanup operations.
    const unexpected = [];
    await page.route('**/*', route => {
      const req = route.request();
      if (req.method() === 'GET' && [url + '/', url + '/choices.js'].includes(req.url())) return route.continue();
      unexpected.push(req.resourceType());
      return route.abort();
    });
    const assertNoStorage = async () => {
      assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
    };
    await page.goto(url); await page.evaluate(() => draw());
    const first = page.locator('[data-match-choice]').first(), second = page.locator('[data-match-choice]').nth(1);
    // The three buttons set the hidden select; pressing the same one again clears it.
    const own = value => page.locator(`[data-own="${value}"]`).first().click();
    const cleanup = page.locator('[data-cleanup]').first();
    const status = page.locator('[data-match-status]').first();
    const annotate = () => page.evaluate(() => MyReconMatchChoices.annotate({results:[
      {url:'https://example.com/Alice', confidence:'high'},
      {url:'https://example.com/alice', ownership_choice:{choice:'mine'}}
    ]}));
    await own('not_mine');
    await page.evaluate(() => draw());
    assert.equal(await first.inputValue(), 'not_mine', 'a redraw preserves the in-memory choice');
    assert.equal(await second.inputValue(), '');
    assert.match(await status.innerText(), /this page only/);
    assert.equal(await cleanup.isVisible(), false);
    await assertNoStorage();
    // Simulate a previous version of the page. Retired guest data must be
    // removed at startup and never used to repopulate personal annotations.
    await page.evaluate(() => localStorage.setItem('myrecon.match-choices.guest.v1',
      JSON.stringify({'https://example.com/Alice': {url:'https://example.com/Alice', choice:'mine'}})));
    await page.reload(); await page.evaluate(() => draw());
    assert.equal(await first.inputValue(), '');
    await assertNoStorage();
    await own('not_mine');
    await page.evaluate(() => switchUser('one'));
    await page.waitForFunction(() => !document.querySelector('select').disabled);
    assert.equal(await first.inputValue(), '');
    await own('mine');
    assert.equal(await cleanup.isVisible(), true);
    await cleanup.selectOption('requested');
    assert.equal(await cleanup.inputValue(), 'requested');
    assert.match(await status.innerText(), /this page only/);
    await assertNoStorage();
    const report = await annotate();
    assert.equal(report.results[0].ownership_choice.choice, 'mine');
    assert.equal(report.results[0].ownership_choice.cleanup, 'requested');
    assert.equal(report.results[0].ownership_choice.basis, 'user_assertion');
    assert.equal(report.results[0].confidence, 'high');
    assert.equal(report.results[1].ownership_choice, undefined, 'ignore stale supplied choices and preserve path case');
    // An in-memory write failure must leave the prior choice and cleanup
    // intact. Fail timestamp creation in this one synchronous event only.
    await first.evaluate(select => {
      const now = Date.now;
      try {
        Date.now = () => { throw new Error('fixture clock unavailable'); };
        select.value = 'unsure';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      } finally { Date.now = now; }
    });
    assert.match(await status.innerText(), /not saved/);
    assert.equal(await first.inputValue(), 'mine');
    assert.equal(await cleanup.inputValue(), 'requested');
    await page.evaluate(() => switchUser('two'));
    await page.waitForFunction(() => !document.querySelector('select').disabled);
    assert.equal(await first.inputValue(), '');
    assert.equal((await annotate()).results[0].ownership_choice, undefined);
    await own('unsure');
    await page.evaluate(() => switchUser('one'));
    await page.waitForFunction(() => !document.querySelector('select').disabled);
    assert.equal(await first.inputValue(), '', 'returning users start without earlier choices');
    await own('mine');
    await cleanup.selectOption('requested');
    await own('unsure');
    assert.equal(await first.inputValue(), 'unsure');
    assert.equal(await cleanup.isVisible(), false);
    assert.equal((await annotate()).results[0].ownership_choice.cleanup, 'review');
    await own('unsure');
    assert.equal((await annotate()).results[0].ownership_choice, undefined);
    await own('mine');
    await page.evaluate(() => switchUser(null));
    assert.equal(await first.inputValue(), '', 'sign-out clears ownership');
    assert.equal(await cleanup.isVisible(), false);
    await assertNoStorage();
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    console.log('PASS: page-only choices, account isolation, URL identity, exports, revise/reset, rollback and no persistence requests');
  } finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
