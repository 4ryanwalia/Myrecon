const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=process.env.SITE_ROOT||path.resolve(__dirname,'..');
const {available,localize}=require('../scripts/localize-photos');
const photos=available(path.join(root,'assets/img/photos'));
const server=http.createServer((req,res)=>{let file=path.join(root,new URL(req.url,'http://localhost').pathname);if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();res.setHeader('Content-Type',({'.html':'text/html','.css':'text/css','.js':'application/javascript','.json':'application/json','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({channel:'chrome',headless:true});const base=`http://127.0.0.1:${server.address().port}`;try{
  for(const width of [390,1440]){
    const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    // Serve the exact checked-in photo chosen by the build. No external SDKs or images.
    await page.route('**/*',route=>{
      const src=new URL(route.request().url());
      if(src.origin===base)return route.continue();
      const asset=new URL(localize(src.href,photos,base));
      if(/^\/assets\/img\/photos\/photo-[\w-]+\.jpg$/.test(asset.pathname))
        return route.fulfill({path:path.join(root,asset.pathname),contentType:'image/jpeg'});
      return route.abort();
    });
    await page.goto(base+'/');await page.locator('[data-demo-step="2"]').click();await page.locator('[data-demo-choice="mine"]').click();assert.match(await page.locator('[data-demo-feedback]').textContent(),/can confirm/);await page.locator('[data-demo-next]').click();assert.match(await page.locator('[data-demo-content]').innerText(),/next step/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.locator('#example-investigation').screenshot({path:path.join(root,`demo-${width}.png`)});
    await page.goto(base+'/breaches/');await page.locator('[name="search"]').fill('Double Counter');assert.equal(await page.locator('[data-archive-card]:visible').count(),1);await page.locator('[name="data"]').selectOption('Phone numbers');assert.equal(await page.locator('[data-archive-card]:visible').count(),0);await page.locator('[data-archive-filters] button[type="reset"]').click();await page.waitForFunction(()=>document.querySelectorAll('[data-archive-card]:not([hidden])').length>1);
    await page.locator('[name="industry"]').selectOption('Healthcare');assert(await page.locator('[data-archive-card]:visible').count()>0);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    for(const route of ['/breaches/doublecounter.html','/breaches/case-files/equifax-2017.html']){
      await page.goto(base+route);
      const timeline=page.locator('[data-story-timeline]');
      assert.equal(await timeline.count(),1);
      // Case files have expandable timeline steps. Breach reports use a
      // labelled timeline graphic and expandable exposure explanations.
      const caseFile=route.includes('/case-files/');
      if(!caseFile){
        const graphic=timeline.locator('.bx-tl svg[role="img"]');
        const list=timeline.locator('.bx-tl-list');
        assert.equal(await graphic.isVisible(),width>620);
        assert.equal(await list.isVisible(),width<=620);
        assert.match(await graphic.getAttribute('aria-label'),/Timeline:.*2026/);
        assert(await graphic.locator('.bx-tl-date').count()>=2);
        assert.deepEqual(await list.locator('li b').allTextContents(),await graphic.locator('.bx-tl-date').allTextContents());
      }
      const step=(caseFile?timeline:page.locator('.story-exposure')).locator('details').nth(1);
      assert.equal(await step.evaluate(e=>e.open),false);
      await step.locator('summary').press('Enter');
      assert(await step.evaluate(e=>e.open));
      assert(await step.locator('p').first().isVisible());
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      const photo=page.locator('.story-photo img');
      await photo.scrollIntoViewIfNeeded();
      await photo.evaluate(i=>i.decode());
      assert(await photo.evaluate(i=>i.naturalWidth>0 && i.alt.trim().length>0));
      await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(root,`story-${route.includes('equifax')?'case':'news'}-${width}.png`)});
    }
    assert.deepEqual(errors,[]);await page.close();console.log(`PASS public flows at ${width}px`);
  }
  // Test ownership transitions, persistence and snapshots without live account/network calls.
  const page=await browser.newPage();
  // Use a minimal same-origin document so scripts are installed just once.
  await page.route('**/*',route=>{
    const url=route.request().url();
    if(url===base+'/fixture')return route.fulfill({contentType:'text/html',body:'<!doctype html><main></main><section id="saved-section"></section>'});
    if([base+'/assets/js/account-cleanup.js',base+'/assets/js/scan-comparison.js'].includes(url))return route.continue();
    return route.abort();
  });
  await page.goto(base+'/fixture');
  await page.evaluate(()=>{let current='one';window.testListeners=[];window.MyReconAccount={state:()=>({user:current?{uid:current}:null}),ready:Promise.resolve(),onChange:f=>testListeners.push(f)};window.testSwitch=id=>{current=id;testListeners.forEach(f=>f());};window.testChoice='mine';window.MyReconMatchChoices={choice:()=>({choice:testChoice})};});
  await page.addScriptTag({url:base+'/assets/js/account-cleanup.js'});await page.addScriptTag({url:base+'/assets/js/scan-comparison.js'});
  await page.evaluate(()=>{document.querySelector('main').innerHTML=MyReconCleanup.controls('https://github.com/example');MyReconCleanup.paint();});await page.locator('.cleanup-actions details').first().locator('summary').click();await page.locator('[data-cleanup-task="secure"]').check();assert.match(await page.locator('.cleanup-actions output').textContent(),/1 of 3/);await page.evaluate(()=>{testSwitch('two');MyReconCleanup.paint();});assert(!(await page.locator('[data-cleanup-task="secure"]').isChecked()));await page.evaluate(()=>{testSwitch('one');MyReconCleanup.paint();});assert(await page.locator('[data-cleanup-task="secure"]').isChecked());await page.evaluate(()=>{testChoice='not_mine';MyReconCleanup.paint();});assert(await page.locator('.cleanup-actions').isHidden());
  await page.evaluate(()=>{const report=status=>({tool:'username',query:'sam',data:{query:{username:'sam',scope:'standard'},platform_checks:[{platform:'GitHub',verdict:status,reason:status}]}});MyReconSnapshots.capture(report('not_found'));MyReconSnapshots.capture(report('found'));});await page.locator('[data-snapshot-compare]').click();assert.match(await page.locator('[data-snapshot-diff]').innerText(),/Newly found/);await page.evaluate(()=>testSwitch('two'));assert(await page.locator('#scan-comparison').isHidden());await page.evaluate(()=>testSwitch('one'));assert(await page.locator('#scan-comparison').isVisible());await page.locator('[data-snapshot-clear]').click();assert(await page.locator('#scan-comparison').isHidden());console.log('PASS ownership, cleanup persistence, account separation, snapshot comparison and clearing');await page.close();
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;server.close();});
