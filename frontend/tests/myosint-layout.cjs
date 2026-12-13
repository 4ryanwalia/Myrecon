// Run against a disposable, fully built SITE_VARIANT=myosint tree.
// node tests/myosint-layout.cjs <built frontend> <output directory> [--baseline]
// Add --compare <baseline build> for alternating before/after timing only.
const { chromium } = require('playwright');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const candidate = path.resolve(process.argv[2]);
const compare = process.argv.includes('--compare') ? path.resolve(process.argv[process.argv.indexOf('--compare')+1]) : null;
let root = candidate;
const output = path.resolve(process.argv[3]);
const baseline = process.argv.includes('--baseline');
const widths = [320,360,375,390,414,430,768,1024,1280,1440,1920];
const routes = ['/', '/pricing','/username-checker.html','/reverse-username-lookup.html',
  '/digital-footprint-checker.html','/app.html','/blog/','/blog/username-search-benchmark-research.html',
  '/guides/username-osint-search.html'];
const mime = {html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',woff2:'font/woff2',
  svg:'image/svg+xml',jpg:'image/jpeg',png:'image/png',webp:'image/webp',json:'application/json'};
const rewrites = new Map([candidate,compare].filter(Boolean).map(dir=>
  [dir,JSON.parse(fs.readFileSync(path.join(dir,'vercel.json'))).rewrites]));
const server = http.createServer((req,res)=>{
  const url = new URL(req.url, 'http://localhost').pathname;
  if (url.startsWith('/api/')) {
    res.setHeader('Content-Type','application/json');
    return res.end('{}');
  }
  const name = rewrites.get(root).find(r=>r.source===url)?.destination || url;
  const file = path.resolve(root,'.'+name+(name.endsWith('/')?'index.html':''));
  if (!file.startsWith(root+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){
    res.writeHead(404);return res.end();
  }
  res.setHeader('Content-Type',mime[path.extname(file).slice(1)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
const run = async () => {
  fs.mkdirSync(output,{recursive:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base = 'http://127.0.0.1:'+server.address().port;
  const browser = await chromium.launch(process.env.CHROME_PATH ?
    {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  const rows=[],errors=new Set();
  try {
    for (const route of routes) {
      const context = await browser.newContext({ viewport:{width:390,height:844}, reducedMotion:'reduce',
        timezoneId:'America/New_York', locale:'en-US', serviceWorkers:'block' });
      await context.route('**/*', request=>{
        const url = new URL(request.request().url());
        // config.js uses a different port for the API on localhost. Return
        // real offer shapes and a signed-out auth fixture without any purchase.
        if(url.pathname==='/api/plans')return request.fulfill({json:{
          subscriptions:['monthly','yearly','inr_monthly','inr_yearly'].map(id=>({id,enabled:true})),
          international_payments:{enabled:baseline || root===compare}
        }});
        if(url.pathname==='/api/geo')return request.fulfill({json:{country:'US'}});
        if(url.pathname.startsWith('/api/'))return request.fulfill({json:{}});
        if(url.origin===base)return request.continue();
        const script = body=>request.fulfill({contentType:'text/javascript',body});
        if(url.pathname.endsWith('/firebase-app.js'))return script('export const initializeApp=()=>({})');
        if(url.pathname.endsWith('/firebase-auth.js'))return script(
          'export const getAuth=()=>({}), getRedirectResult=async()=>null, onAuthStateChanged=(_,cb)=>cb(null)');
        return request.request().resourceType()==='script' ? script('/* external fixture */') : request.fulfill({status:204});
      });
      await context.addInitScript(()=>{
        window.vitals={lcp:0,cls:0};
        new PerformanceObserver(list=>{ for(const item of list.getEntries()) window.vitals.lcp=Math.round(item.startTime); })
          .observe({type:'largest-contentful-paint',buffered:true});
        new PerformanceObserver(list=>{ for(const item of list.getEntries()) if(!item.hadRecentInput) window.vitals.cls+=item.value; })
          .observe({type:'layout-shift',buffered:true});
      });
      // Only one page is open. Alternate the starting version on each pair
      // to balance cold browser and host load across both versions.
      for(let i=0;i<(compare?12:3);i++) {
        root = compare && (i%4===0 || i%4===3) ? compare : candidate;
        const page = await context.newPage();
        page.on('pageerror',err=>errors.add(route+' '+err.message));
        page.on('console', msg=>{
          if(msg.type()==='error' && !msg.text().includes('Failed to load resource'))errors.add(route+' '+msg.text().slice(0,150));
        });
        page.on('response',r=>{if(r.status()>=400)errors.add(route+' '+r.status()+' '+r.url().slice(base.length));});
        const response=await page.goto(base+route,{waitUntil:'load'});
        assert.equal(response.status(),200,route);
        await page.evaluate(()=>document.fonts.ready);
        // Wait for the observer to deliver its last pre-interaction paint.
        await page.waitForTimeout(700);
        await page.waitForFunction(()=>window.vitals.lcp > 0,null,{timeout:2500}).catch(()=>{});
        const stats=await page.evaluate(()=>({
          ...window.vitals, title:document.title,dom:document.querySelectorAll('*').length,
          bytes:[...performance.getEntriesByType('resource'),...performance.getEntriesByType('navigation')]
            .filter(r=>r.name.startsWith(location.origin+'/')).reduce((n,r)=>n+r.decodedBodySize,0),
          firstPaint:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
          requests:performance.getEntriesByType('resource').filter(r=>r.name.startsWith(location.origin+'/')).length
        }));
        const row={route,edition:baseline || root===compare?'before':'after',...stats};
        if(!stats.lcp)errors.add(route+' missing paint observation');
        rows.push(row);
        if(!i && !compare){
          row.layout=[];
          for(const width of [390,...widths.filter(w=>w!==390)]) {
            await page.setViewportSize({width,height:width===320?640:width>=1024?900:844});
            const dims=await page.evaluate(async()=>{
              await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
              const dims = selector=>{const el=document.querySelector(selector);if(!el)return;
                const {x,y,width,height}=el.getBoundingClientRect();
                return [x,y,width,height].map(Math.round);};
              return {width:innerWidth, overflow:document.documentElement.scrollWidth-innerWidth,
                field:dims('#queryInput'),run:dims('#runBtn'),h1:dims('h1')};
            });
            row.layout.push(dims);
            if (!baseline && route==='/' && (dims.run[1]+dims.run[3] > (width===320?640:844))) {
              errors.add('CTA below initial viewport at '+width);
            }
            if(dims.overflow>1)errors.add(route+' '+width+' overflow '+dims.overflow);
            if([390,1440].includes(width)&&['/','/pricing','/blog/username-search-benchmark-research.html'].includes(route)){
              const fileName=route==='/'?'home':route==='/pricing'?'pricing':'research';
              await page.screenshot({path:path.join(output,fileName+'-'+width+'.png'),animations:'disabled'});
            }
          }
          if(route==='/pricing' && !baseline){
            const cta = page.locator('[data-subscribe="paypal"]');
            assert.equal(await cta.isEnabled(),true);
            await page.locator('[data-billing="yearly"]').click();
            assert.match(await page.locator('#proPrice').innerText(),/19\.99/);
            await cta.click();
            const dialog = page.locator('#subscriptionDialog');
            assert.ok(await dialog.isVisible());
            assert.match(await page.locator('#basicTerms').innerText(),/19\.99/);
            assert.ok(await page.locator('#startBasic').isDisabled());
            await page.keyboard.press('Escape');
            assert.ok(!await dialog.isVisible());
          }
          if(route==='/'){
            await page.setViewportSize({width:375,height:812});
            const input=page.locator('#queryInput');
            if(!baseline){
              const nav=page.locator('#navToggle');
              await nav.click();
              assert.equal(await nav.getAttribute('aria-expanded'),'true');
              await page.keyboard.press('Escape');
              assert.equal(await nav.getAttribute('aria-expanded'),'false');
              assert.ok(await page.locator('#navToggle:focus').count());
              assert.equal(await page.locator('h1').innerText().then(s=>s.replace(/\s+/g,' ')), 'Discover your digital footprint.');
              assert.equal(await page.locator('#runBtn').textContent(),'Search free');
              await page.locator('input[value="extended"]').check({force:true});
              assert.equal(await page.locator('#runBtn').textContent(),'Search');
              await page.locator('input[value="standard"]').check({force:true});
              assert.equal(await page.locator('#runBtn').textContent(),'Search free');
            }
            await input.focus();
            await page.keyboard.press('Tab');
            if(!await page.locator('#runBtn:focus-visible').count())errors.add('Keyboard route from input to CTA');
            const tabs=page.locator('#tool [role=tab]');
            assert.ok(await tabs.count()>=6);
            await tabs.first().focus();
            await page.keyboard.press('ArrowRight');
            if(!await tabs.nth(1).evaluate(t=>t.getAttribute('aria-selected')==='true'))errors.add('ArrowRight tab');
            await tabs.first().click();
            await page.locator('#runBtn').click();
            await page.locator('.toast.err').first().waitFor({timeout:5000});
            row.empty=await page.evaluate(()=>({focus:document.activeElement.id,
              alert:document.querySelector('.toast.err').textContent.trim().slice(0,90)}));
            if(!baseline){
              assert.equal(row.empty.focus,'queryInput');
              assert.match(row.empty.alert,/username or profile link/i);
              for(const tab of await tabs.all()){
                if (!await tab.isVisible()) await page.locator('.ms-more').click();
                await tab.click();
                assert.equal(await tab.getAttribute('aria-selected'),'true');
                assert.ok(await input.getAttribute('aria-label'));
                if(await tab.getAttribute('data-tool')!=='username')assert.equal(await page.locator('#runBtn').textContent(),'Search');
              }
              // A tool link from a guide starts a new document, not a hashchange on home.
              await page.goto('about:blank');
              await page.goto(base+'/#tool=email&linked=0');
              await page.locator('#tab-email[aria-selected=true]').waitFor({timeout:5000});
              assert.equal(await page.locator('#linkedAccountsToggle').isChecked(),false);
            }
          }
        }
        await page.close();
      }
      await context.close();
      console.log(route,rows.at(-1).bytes);
    }
  } finally {
    fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({browser:browser.version(),rows,errors:[...errors]},null,2));
    await browser.close();
    console.log([...errors]);
    if(errors.size)process.exitCode=1;
  }
};
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
