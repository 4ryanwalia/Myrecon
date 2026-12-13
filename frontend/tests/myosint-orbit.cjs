// node tests/myosint-orbit.cjs <compiled MyOSINT frontend> [screenshots directory]
// All requests are intercepted. Measure real CSS animation time and hero layout.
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
  assert.equal(await page.locator('#fxOrbit .orbit-ring:visible').count(), width === mobile ? 2 : 3);
  assert.equal(await page.locator('#fxOrbit .node:visible').count(), width === mobile ? 10 : 16);
  if (width === desktop) {
    const layout = await page.evaluate(async () => {
      await document.fonts.ready;
      const grid = document.querySelector('.hero-grid');
      const box = grid.getBoundingClientRect(), style = getComputedStyle(grid);
      const rect = selector => grid.querySelector(selector).getBoundingClientRect().toJSON();
      return {
        left:box.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth),
        right:box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth),
        title:rect('h1'), orbit:rect('#fxOrbit'), tool:rect('.hero-tool')
      };
    });
    const {left,right,title,orbit,tool} = layout;
    assert(orbit.width > 0 && orbit.width < (right - left) / 3, 'Desktop orbit should be compact');
    assert(orbit.left >= title.right && orbit.top < title.bottom && orbit.bottom > title.top,
      'Desktop orbit should sit beside the heading');
    assert(tool.top >= Math.max(title.bottom,orbit.bottom), 'Tool should be below the header row');
    assert(Math.abs(tool.left - left) <= 1 && Math.abs(tool.right - right) <= 1,
      'Tool should span the content width of the hero grid');
  }
  const report = await page.evaluate(async () => {
    const root = document.querySelector('#fxOrbit');
    const arm = root.querySelector('.orbit-sweep');
    const clock = arm.getAnimations().find(a=>a.animationName === 'fx-spin');
    if (!clock) throw Error('Sweep did not start');
    await clock.ready;
    const timing = () => clock.effect.getComputedTiming();
    const initial = timing(), deadline = performance.now() + initial.duration * 5;
    const cycles = [];
    const active = new Map();
    let cycle = initial.currentIteration, lastProgress = 0;
    // Ignore the partial turn while the page is loading. Follow two full turns
    // and sample the first frame of the third to verify the reset.
    while (cycles.length < 3) {
      await new Promise(requestAnimationFrame);
      if (performance.now() > deadline) throw Error('Orbit stopped advancing');
      const now = timing();
      if (now.currentIteration !== cycle) {
        cycle = now.currentIteration;
        cycles.push([]);
        active.clear();
        lastProgress = 0;
      }
      if (!cycles.length) continue;
      const nodes = new Set(root.querySelectorAll('.node.hit'));
      if (nodes.size !== root.querySelectorAll('.spoke.hit').length) throw Error('Unpaired connectors');
      for (const node of active.keys()) {
        if (!nodes.has(node)) throw Error(node.dataset.name + ' cleared before the turn ended');
      }
      for (const node of nodes) {
        const name = node.dataset.name, line = node.previousElementSibling;
        if (!line.matches('.spoke.hit')) throw Error('Wrong connector for ' + name);
        const stroke = getComputedStyle(line);
        const color = stroke.backgroundColor;
        const contact = getComputedStyle(node).getPropertyValue('--contact').trim();
        if (!contact || contact !== stroke.getPropertyValue('--contact').trim() ||
            color === 'rgba(0, 0, 0, 0)' || Number(stroke.opacity) === 0) {
          throw Error('Missing or mismatched connector color for ' + name);
        }
        if (active.has(node)) {
          if (active.get(node) !== color) throw Error('Connector recolored during turn for ' + name);
          continue;
        }
        const box = node.getBoundingClientRect(), pos = root.getBoundingClientRect();
        if (!box.width) throw Error('Hidden platform selected: ' + name);
        const dx = box.x + box.width / 2 - pos.x - pos.width / 2;
        const dy = box.y + box.height / 2 - pos.y - pos.height / 2;
        const angle = now.progress * 2 * Math.PI;
        const miss = Math.abs(dx * Math.sin(angle) - dy * Math.cos(angle));
        // Only the initial contact must intersect the moving arm. Allow for
        // the distance travelled since the previous frame, including ring spin.
        const travel = Math.hypot(dx,dy) * 2 * Math.PI * (now.progress - lastProgress) * 1.2;
        if (dx * Math.cos(angle) + dy * Math.sin(angle) <= 0 || miss > box.width / 2 + 1 + travel) {
          throw Error('New or stale hit away from sweep: ' + name);
        }
        active.set(node,color);
        cycles.at(-1).push({name,color});
      }
      lastProgress = now.progress;
    }
    return cycles.slice(0,2);
  });
  console.log(width, JSON.stringify(report));
  for (const cycle of report) assert(cycle.length >= 2, 'Multiple contacts should persist together');
  assert(report.some(cycle=>new Set(cycle.map(hit=>hit.color)).size > 1), 'Expected independent connector colors');
  assert(new Set(report.flat().map(hit=>hit.name)).size >= 4, 'Expected a fresh platform selection');
  if (output) {
    await page.waitForFunction(()=>document.querySelectorAll('#fxOrbit .node.hit').length >= 2);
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
    console.log('PASS full-width desktop tool, mobile rings, synchronized persistent contacts, cycle reset, reduced motion and offscreen suspension');
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1});
