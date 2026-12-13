// Run against the compiled variant with no API calls. Only the orbit is measured.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(process.argv[2]);
const base = 'https://orbit.test';
const output = process.argv[3];
const mobile = 390, desktop = 1440;

async function watch(page, width) {
  await page.setViewportSize({width,height:width === mobile ? 844 : 900});
  await page.goto(base + '/');
  await page.locator('#fxOrbit[data-ms-sweep]').waitFor();
  assert.equal(await page.locator('#orbitPause,.orbit-control').count(), 0);
  assert.equal(await page.locator('#fxOrbit .node').count(), 16);
  const report = await page.evaluate(async () => {
    const root = document.querySelector('#fxOrbit');
    const arm = root.querySelector('.orbit-sweep');
    const clock = arm.getAnimations()[0];
    const seen = [], errors = [];
    let start = null;
    const sample = () => {
      if (!clock) throw Error('Sweep did not start');
      const now = clock.effect.getComputedTiming();
      if (start === null) start = now.currentIteration;
      const nodes = root.querySelectorAll('.node.hit');
      const lines = root.querySelectorAll('.spoke.hit');
      if (nodes.length !== lines.length || nodes.length > 1) errors.push('Overlapping connections');
      if (nodes.length) {
        const node = nodes[0], line = lines[0], box = node.getBoundingClientRect();
        if (!box.width || node.previousElementSibling !== line) errors.push('Wrong connector');
        const pos = root.getBoundingClientRect();
        const dx = box.x + box.width / 2 - pos.x - pos.width / 2;
        const dy = box.y + box.height / 2 - pos.y - pos.height / 2;
        const angle = now.progress * 2 * Math.PI;
        const miss = Math.abs(dx * Math.sin(angle) - dy * Math.cos(angle));
        const name = node.dataset.name;
        if (dx * Math.cos(angle) + dy * Math.sin(angle) <= 0) errors.push('Opposite side');
        let hit = seen.at(-1);
        if (hit?.name !== name || hit.cycle !== now.currentIteration) {
          hit = {name, cycle:now.currentIteration, nearest:Infinity, radius:box.width / 2,
            color:getComputedStyle(line).backgroundColor};
          seen.push(hit);
        }
        hit.nearest = Math.min(hit.nearest, miss);
      }
      return now.currentIteration >= start + 3;
    };
    await new Promise(resolve => {
      const tick = () => sample() ? resolve() : requestAnimationFrame(tick);
      tick();
    });
    return {seen,errors};
  });
  console.log(width, JSON.stringify(report));
  assert.deepEqual(report.errors, []);
  assert(report.seen.length >= 6);
  assert(new Set(report.seen.map(e=>e.name)).size >= 4);
  for (const hit of report.seen) {
    assert(hit.nearest <= hit.radius + 1, 'Arm missed ' + hit.name);
    assert.notEqual(hit.color, 'rgba(0, 0, 0, 0)');
    if (width === mobile) assert(!['Facebook','YouTube','Reddit','Discord','Telegram','Threads'].includes(hit.name));
  }
  if (output) {
    await page.locator('#fxOrbit .node.hit').first().waitFor({timeout:9500});
    await page.locator('#fxOrbit').screenshot({path:path.join(output,'contact-'+width+'.png')});
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>!document.querySelector('#fxOrbit .hit') &&
    !document.querySelector('.orbit-sweep').getAnimations().length);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('.node.hit').first().waitFor({timeout:8500});
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
  await page.waitForFunction(()=>document.querySelector('#fxOrbit.paused') &&
    !document.querySelector('#fxOrbit .hit'));
}

(async () => {
  if (output) fs.mkdirSync(output,{recursive:true});
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({reducedMotion:'no-preference',serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') errors.push('Unexpected request');
      if (url.origin !== base || url.pathname.startsWith('/api/')) return route.fulfill({json:{}});
      const file = path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
      if (!file.startsWith(root+path.sep) || !fs.statSync(file,{throwIfNoEntry:false})?.isFile()) return route.fulfill({status:404});
      return route.fulfill({path:file});
    });
    for (const width of [desktop,mobile]) await watch(page,width);
    assert.deepEqual(errors,[]);
    console.log('PASS synchronized continuous motion, mobile rings, connector colors, reduced motion and offscreen suspension');
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1});
