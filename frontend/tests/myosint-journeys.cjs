// node tests/myosint-journeys.cjs <fully built MyOSINT frontend> [screenshots directory]
// Do not use production services. Every request is intercepted, including the identity SDK.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(process.argv[2]);
const screenshots = process.argv[3];
const base = 'https://myosint.test';
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert.match(html, /data-ms-site/);
assert.match(html, /myosint-workspace/);
assert.doesNotMatch(fs.readFileSync(path.join(root, 'reverse-email-lookup.html'), 'utf8'),
  /on by default|uncheck|opt-out available/i);
const SDK = `
  export const getAuth=()=>({}), getRedirectResult=async()=>null;
  const user={uid:localStorage.getItem("fixture_uid")||"test", displayName:"Fictional User", email:"sam@example.org", getIdToken:async()=>"fixture"};
  let notify;
  export const onAuthStateChanged=(_,cb)=>{notify=cb;cb(localStorage.getItem("mr_signed_in")==="1"?user:null)};
  export class GoogleAuthProvider {setCustomParameters(){}}
  export const getAdditionalUserInfo=()=>({isNewUser:false});
  export async function signInWithPopup(){
    window.authAttempts = (window.authAttempts || 0) + 1;
    if(window.authError) throw {code:window.authError, message:"private SDK detail"};
    await notify(user);return {user}
  }
  export const signInWithRedirect=signInWithPopup;
  export async function signOut(){await notify(null)}
`;
const result = { status:'ok', query:{username:'sam_lens'}, summary:{checked:4,total:1,profiles:1,documents:0,mentions:0},
  results:{profiles:[{platform:'Photo journal', url:'https://photo.example/sam_lens', confidence:'high',category:'Photos'}],
    mentions:[],documents:[]}, platform_checks:[{ platform:'Photo journal',verdict:'found' },{platform:'Music board',verdict:'unknown',unreachable:true},
    {platform:'Camera club', verdict:'possible'},{platform:'Fictional studio', verdict:'not_found'}] };
const stream = data => ({contentType:'application/x-ndjson',body:JSON.stringify({type:'complete',data})+'\n'});
const widths=[320,360,390,430,768,1024,1280,1440,1920];
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  const errors=[],calls=[];
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
    p.setDefaultTimeout(6000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|net::ERR_FAILED/.test(m.text())) errors.push(m.text().slice(0,160))});
    let plan='free', outcome='success', release, slowGoogle;
    let eligible=false, previewUsed=false, country='US', subscription=null;
    let analyticsRequests=0;
    const q=s=>p.locator(s);
    const enter=async text=>{await q('#queryInput').fill(text);await q('#queryInput').press('Enter')};
    const tab=async mode=>{
      const target=q('#tab-'+mode);
      if(!await target.isVisible())await q('.ms-more').click();
      await target.click();
      assert.equal(await target.getAttribute('aria-selected'),'true');
    };
    const shot=async name=>{
      if(!screenshots)return;
      fs.mkdirSync(screenshots,{recursive:true});
      await p.screenshot({path:path.join(screenshots,name+'.png'),animations:'disabled'});
    };
    await p.route('**/*',async route=>{
      const req=route.request(), url=new URL(req.url()), loc=url.pathname;
      if (url.hostname === 'www.googletagmanager.com') analyticsRequests++;
      const script=body=>route.fulfill({contentType:'text/javascript',body});
      const json=data=>route.fulfill({json:data});
      if(loc.endsWith('/firebase-app.js'))return script('export const initializeApp=()=>({})');
      if(loc.endsWith('/firebase-auth.js')){
        if(slowGoogle)await slowGoogle;
        return script(SDK);
      }
      if(url.origin==='https://provider.test')return route.fulfill({contentType:'text/html',body:'<title>Mock payment</title>'});
      if(url.origin!==base)return route.fulfill({status:204});
      if(loc==='/api/me')return json({account:{plan:plan==='free'?'free':'basic',standard_scans_unlimited:plan!=='free',
        standard_scans_left:4,standard_resets_at:Date.now()+3600000,extended_scans_left:plan==='trial'?3:plan==='paid'?10:0,trial_eligible:eligible,
        extended_preview_available:eligible&&!previewUsed,pass_until:plan==='upgraded'?Date.now()+6048e5:0,extended_scans_unlimited:plan==='upgraded',deep_search_enabled:plan!=='free'}});
      if(loc==='/api/geo')return json({country});
      if(loc==='/api/plans')return json({subscriptions:['monthly','yearly','inr_monthly','inr_yearly'].map(id=>({id,enabled:true})),
        passes:['paypal','razorpay'].map(provider=>({id:'pass_week',provider,enabled:true})),
        firebase:{projectId:'fixture',apiKey:'fixture',appId:'fixture'}});
      if(loc==='/api/billing/subscriptions') {
        assert.equal(req.method(),'GET');
        return json({subscription});
      }
      if(loc.startsWith('/api/')&&req.method()==='POST'){
        const body=req.postDataJSON();
        if(loc==='/api/billing/paypal/capture')return json({applied:true});
        calls.push({loc,body});
        if(outcome==='hold')await new Promise(res=>{release=res});
        if(outcome==='offline')return route.abort('failed');
        if(outcome==='limit')return route.fulfill({status:429,json:{code:'guest_limit',error:'Daily limit reached'}});
        if(loc==='/api/username/stream')return route.fulfill(stream(outcome==='empty'
          ? {...result,summary:{total:0,profiles:0,checked:4},results:{profiles:[],mentions:[],documents:[]},platform_checks:[]}
          : {...result,query:body,partial:outcome==='partial',
             ...(body.scope==='extended' && eligible && plan==='free' ? {extended_preview:{shown:3,hidden:outcome==='locked'?5:0}} : {}),
             ...(body.scope==='standard'?{}:{coverage:{total:body.scope==='extended'?3100:561,found:1}})}));
        if(loc==='/api/investigate/stream')return route.fulfill(stream({mode:'handle',subject:'sam_lens',status:'ok',
          ...(outcome==='deep-preview'?{guest_access:{locked:true,sections:[{label:'Mentions',count:2}],preview:{section:'Mentions',data:{title:'Public example'}}}}:{}),
          source_checks:[],accounts:[],notes:[],partial:true}));
        if(loc==='/api/email')return json({query:{email:'sam@example.org'},breaches:{status:'ok',breached:false},
          summary:{breached:false,breach_count:0},partial:outcome==='partial'});
        if(['/api/domain','/api/ip','/api/dns'].includes(loc))return json({query:body,found:false,records:{}});
        errors.push('Unexpected POST '+loc);
        return route.abort();
      }
      if(loc.startsWith('/api/'))return json({});
      const file=path.resolve(root,'.'+(loc==='/'?'/index.html':loc==='/pricing'?'/pricing.html':loc));
      if(!file.startsWith(root+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile())return route.fulfill({status:404});
      return route.fulfill({path:file});
    });
    await p.goto(base+'/');
    assert.equal(await q('#fxOrbit .node').count(),16);
    assert.equal(await q('#fxOrbit .tag,.ms-sky').count(),0);
    assert.equal(await q('#orbitPause,.orbit-control').count(),0);
    assert.equal(await q('#fxOrbit[data-ms-sweep] .hit').count(),0);
    assert(await q('#fxOrbit').isVisible());
    assert.equal(await q('#fxOrbit .orbit-rot').first().evaluate(el=>getComputedStyle(el).animationName),'none');
    assert(await q('.ms-header .ms-pro').isVisible());
    assert.equal(await q('.ms-header .ms-pro').getAttribute('href'),'/pricing#plans');
    assert.equal(calls.length,0);
    console.log('PASS platform orbit with reduced motion, no simulated results, mobile Try Pro');
    for (const path of ['/field/check-website-for-spam-links.html', '/field/score-ai-answer-citation-coverage.html']) {
      await p.goto(base+path);
      await q('footer .ms-measure summary').click();
      assert.equal(await q('#ms-measure-choice').isChecked(),false);
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.equal(analyticsRequests,0);
    }
    for (const width of [360,768,1440]) {
      await p.setViewportSize({width,height:844});
      await p.goto(base+'/features.html');
      if(width<=800) await q('#navToggle').click();
      await q('.editorial-nav.ms-header summary').last().click();
      await q('.ms-menu[open] a[href="/privacy/"]').waitFor();
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await p.keyboard.press('Escape');
      assert.equal(await q('.ms-menu[open]').count(),0);
    }
    console.log('PASS both interactive worksheets default to analytics off and editorial menus work across breakpoints');
    await p.setViewportSize({width:390,height:844});
    await p.goto(base+'/breaches/case-files/facebook-scrape-2021.html');
    assert.equal(await q('[data-breach-check]').count(),0);
    await q('[data-breach-follow] a[href="/breaches/feed.xml"]').waitFor();
    await q('header a[href="/#free-account"]').click();
    await q('#ms-free-signin:enabled').waitFor();
    assert.equal(await p.evaluate(()=>window.authAttempts || 0),0);
    assert.equal(analyticsRequests,0);
    assert.match(await q('#free-account').innerText(),/3 free Standard scans a day/);
    await shot('free-account-entry');
    await q('#ms-free-signin').click();
    await q('#ms-account-link').waitFor();
    await q('input[value=full]:checked').waitFor({state:'attached'});
    assert.match(await q('#scopeNote').innerText(), /Standard unlocked.*560\+/);
    assert.equal(await q('#runBtn').innerText(),'Run Standard scan');
    assert.equal(await p.evaluate(()=>window.authAttempts),1);
    assert.equal(calls.length,0);
    await p.reload();
    await q('#ms-account-link').waitFor();
    assert(await q('input[value=standard]').isChecked());
    assert.equal(await p.evaluate(()=>window.authAttempts || 0),0);
    assert(!await q('#ms-free-signin').isVisible());
    await p.evaluate(()=>window.MyReconAccount.signOut());
    await q('#ms-free-signin').waitFor();
    console.log('PASS incident to free account, no automatic sign-in or search, session restoration and sign-out');
    await p.goto(base+'/#tab-password');
    await q('#tab-password[aria-selected=true]').waitFor();
    assert.equal(await q('#queryInput').getAttribute('type'),'password');
    assert.equal(await q('#queryInput').inputValue(),'');
    await q('#queryInput').fill('masked-test-fixture');
    await tab('email');
    assert.equal(await q('#queryInput').inputValue(),'');
    assert.equal(new URL(p.url()).hash,'');
    await enter('invalid');
    await q('#ms-error').waitFor();
    assert.equal(await q('#queryInput').getAttribute('aria-invalid'),'true');
    assert.equal(await q('#linkedAccountsToggle').isChecked(),false);
    await q('.ex-chip').first().click();
    assert.equal(calls.length,0);
    await p.goto('about:blank');
    await p.goto(base+'/#tool=email&linked=1&q=sam%40example.org');
    await q('#tab-email[aria-selected=true]').waitFor();
    assert(!p.url().includes('example'));
    assert.equal(await q('#linkedAccountsToggle').isChecked(),false);
    assert.equal(calls.length,0);
    await enter('sam@example.org');
    await q('#results .ms-report-note').waitFor();
    assert.equal(calls.at(-1).body.check_linked_accounts,false);
    await q('#linkedAccountsToggle').check();outcome='partial';
    await enter('sam@example.org');
    await p.waitForFunction(()=>document.querySelector('#results .ms-insight')?.innerText.includes('incomplete'));
    assert.equal(calls.at(-1).body.check_linked_accounts,true);
    console.log('PASS private field routing, no URL pre-authorization, email validation, opt-in and partial results');
    await p.goto(base+'/pricing');
    await p.goto(base+'/');
    await p.evaluate(()=>window.MyReconAccount.load());
    for(const w of widths){
      await p.setViewportSize({width:w,height:w>=1024?900:844});
      for(const zoom of [1,1.5]){
        const issues=await p.evaluate(z=>{
          document.documentElement.style.fontSize=z*100+'%';
          const items=[...document.querySelectorAll('#toolTabs .tab,.ms-more,.scope-opt,.ms-header .brand,#runBtn,#queryInput,.hero-copy h1,#ms-free-signin,#ms-free-benefit')];
          return items.filter(el=>el.offsetWidth&&(el.getBoundingClientRect().right>innerWidth+1||el.getBoundingClientRect().left< -1||
            (el.tagName!=='INPUT'&&el.scrollWidth>el.clientWidth+2))).map(el=>el.id||el.className);
        },zoom);
        assert.deepEqual(issues,[],w+'px at '+zoom+'x '+issues);
      }
      await p.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
    }
    await p.setViewportSize({width:390,height:844});
    await q('#navToggle').click();
    await q('.ms-menu summary').first().press('Enter');
    await p.keyboard.press('Escape');
    assert.equal(await q('#navToggle').getAttribute('aria-expanded'),'true');
    await p.keyboard.press('Escape');
    assert(await q('#navToggle:focus').count());
    await p.keyboard.press('/');
    assert(await q('#queryInput:focus').count());
    await q('#tab-username').focus();
    await p.keyboard.press('End');
    assert(await q('#tab-password:focus').count());
    await p.keyboard.press('Home');
    assert(await q('#tab-username:focus').count());
    console.log('PASS 9 widths, 150% font zoom, keyboard menus, tool switching, shortcut');
    await q('input[value=full]').check();const count=calls.length;
    assert.equal(await q('#runBtn').innerText(),'Sign in & search');
    await p.evaluate(()=>{window.authError='auth/network-request-failed'});
    await enter('sam_lens');
    await p.waitForFunction(()=>document.querySelector('#ms-signin-status').textContent.includes('Network error'));
    assert.equal(await q('#queryInput').inputValue(),'sam_lens');
    assert.doesNotMatch(await q('#ms-signin-status').innerText(),/private SDK detail/);
    await p.evaluate(()=>{window.authError='auth/popup-closed-by-user'});
    await q('#runBtn').click();
    await p.waitForFunction(()=>window.authAttempts===2 && !document.querySelector('#runBtn').disabled);
    assert.equal(await q('#ms-signin-status').innerText(),'');
    assert.equal(calls.length,count);
    await p.evaluate(()=>{window.authError=null});
    await q('#runBtn').click();
    await q('#results .ms-report-note').waitFor();
    assert.equal(calls.length,count+1);
    assert.equal(calls.at(-1).body.scope,'full');
    const offer=q('.card-grid > .extended-offer-card:last-child');
    await offer.waitFor();
    assert.equal(await offer.locator('a').getAttribute('href'),'/pricing#plans');
    assert.equal(await offer.locator('.avatar svg').evaluate(svg=>getComputedStyle(svg).fill), 'none');
    // The account map is a desktop-only view.
    await p.setViewportSize({width:1280,height:900});
    await q('[data-view=map]').click();
    assert.equal(await offer.isVisible(),false);
    await q('[data-view=cards]').click();
    assert.equal(await offer.isVisible(),true);
    await p.setViewportSize({width:390,height:844});
    await p.evaluate(()=>window.MyReconAccount.signOut());
    await q('#ms-free-signin').waitFor();
    await q('input[value=extended]').check();
    await enter('sam_lens');await q('[data-gate=signin]').first().waitFor();
    assert.equal(calls.length,count+1);
    await p.evaluate(()=>{window.authError='auth/network-request-failed'});
    await q('[data-gate=signin]').first().click();
    await q('.toast.err').filter({hasText:'Network error'}).waitFor();
    await p.evaluate(()=>{window.authError=null});
    console.log('PASS Standard sign-in cancellation, retry, single submission and visible access errors');
    await q('input[value=standard]').check();
    outcome='limit';await enter('sam_lens');await p.waitForFunction(()=>document.querySelector('#results')?.textContent.includes("today's free"));
    outcome='offline';await enter('sam_lens');await q('#results .error-box').waitFor();
    assert.equal(calls.length,count+3,'no automatic retry');
    outcome='hold';await enter('sam_lens');await q('#scanProgress').waitFor();
    assert(await q('#runBtn').isDisabled());
    await p.waitForRequest(r=>r.url().endsWith('/api/username/stream'),{timeout:300}).catch(()=>{});
    release();await q('#results .ms-insight').waitFor();
    await q('.card-grid > .guest-standard-card:last-child [data-gate=signin-full]').waitFor();
    assert.equal(await q('.guest-standard-card .avatar svg').evaluate(svg=>getComputedStyle(svg).fill), 'none');
    outcome='empty';await enter('sam_lens');
    await q('.guest-standard-card:only-child').waitFor();
    assert.equal(await q('#results .card-grid .ms-profile').count(), 0);
    assert(!await q('.error-box').count());
    console.log('PASS guest, gated coverage, 429, transport failure, loading, completion, empty report');
    await q('#navAccount').click();await q('.nav-tier').waitFor();
    assert.equal(await q('.guest-standard-card').isVisible(), false);
    assert.equal(await q('.nav-tier').innerText(),'Free');
    await p.reload();await q('.nav-tier').waitFor();
    assert.equal(await q('.nav-tier').innerText(),'Free');
    await tab('deepsearch');assert(await q('#runBtn').isDisabled());
    assert.doesNotMatch(await q('#dsAccess').innerText(),/₹|Try Pro free/);
    for(const tier of ['trial','paid']){
      plan=tier;
      await p.reload();await q('.nav-tier.pro').waitFor();
      assert.equal(await q('.nav-tier.pro').innerText(),'Pro');
      assert(!await q('.ms-pro').isVisible());
      await q('input[value=extended]').check();
      await p.waitForFunction(n=>document.querySelector('#scopeNote').innerText.includes(n+' Extended scans left'),plan==='trial'?3:10);
    }
    for(const width of [390,1440]){
      await p.setViewportSize({width,height:width===390?844:900});
      await q('input[value=full]').check();
      outcome='partial';await enter('sam_lens');
      await q('#results .ms-report-note').waitFor();
      assert.equal(calls.at(-1).body.scope,'full');
      assert.equal(await offer.locator('[data-gate=extended]').count(),1);
      assert.equal(await offer.locator('a').count(),0);
      assert.match(await q('#results .ms-insight').innerText(),/2 of 4 logged checks remain uncertain/);
      assert.equal(await q('#results .summary-grid .stat .lbl').first().textContent(), 'Profile finding');
      assert(!await q('.error-box').count());
      await q('#results').evaluate(el=>el.scrollIntoView({block:'start'}));
      await p.evaluate(()=>scrollBy(0,-90));
      await shot('report-'+width);
      assert(await q('#results .ms-action-jump').count());
      await q('#results .ms-action-jump').click();
      assert(await q('.ms-action-group button:focus').count());
      await q('#queryInput').fill('later_edit');
      await offer.locator('[data-gate=extended]').click();
      await q('#results .ms-report-note').waitFor();
      assert.equal(calls.at(-1).body.scope,'extended');
      assert.equal(calls.at(-1).body.username,'sam_lens');
      assert.equal(await offer.count(),0);
      await tab('username');
    }
    console.log('PASS mocked SDK sign-in, session restoration, free and Pro access, trial/paid allowances, report actions');
    await tab('deepsearch');outcome='hold';release=null;await enter('sam_lens');
    await q('#dsStop').waitFor();
    await p.waitForTimeout(100);await q('#dsStop').click();await q('#dsOut [role=alert]').waitFor();
    assert.match(await q('#dsStatus').textContent(),/cancelled/i); release?.();
    outcome='success';await enter('sam_lens');await q('#dsExport').waitFor();
    assert(await q('#dsOut .ms-insight').count());
    for(const [mode,value] of [['dns','example.org'],['domain','example.org'],['ip','192.0.2.1']]){
      await tab(mode);await enter(value);
      await q('#results .results-bar').waitFor();
      assert.equal(calls.at(-1).loc,'/api/'+mode);
      assert(!await q('.error-box').count());
    }
    await p.goto(base+'/pricing');await q('#signOutBtn').click();await q('#navAccount[role=button]').waitFor();
    await p.reload();assert.equal(await q('#navAccount').innerText(),'Sign in');
    plan='free';eligible=true;outcome='success';
    const beforeEntry=calls.length;
    await p.setViewportSize({width:390,height:844});
    await p.goto(base+'/');
    await p.evaluate(()=>window.MyReconAccount.load());
    await q('#navAccount').click();
    await q('input[value=full]:checked').waitFor({state:'attached'});
    assert.equal(calls.length,beforeEntry);
    for(const width of [320,360,390,430,550,551,768,1024,1440]){
      await p.setViewportSize({width,height:844});
      assert(await q('.ms-header .ms-pro').isVisible(), 'free header '+width);
      assert(await q('.ms-header .nav-inner').evaluate(n=>n.scrollWidth<=n.clientWidth+1), 'header overflow '+width);
    }
    await p.setViewportSize({width:390,height:844});
    assert(!await q('#ms-deep-upgrade').isVisible());
    await shot('free-standard');
    await enter('sam_lens');
    const trial=q('.ms-upgrade [href="/pricing#trial"]');
    await trial.waitFor();
    assert.equal(calls.at(-1).body.scope,'full');
    assert.equal(await q('.extended-offer-card').count(),0);
    assert((await trial.boundingBox()).y < (await q('.card-grid').first().boundingBox()).y);
    // The trial leads. The free check stays, as the second choice.
    assert.match(await q('.ms-upgrade').innerText(), /3,000\+[\s\S]*Deep Search[\s\S]*payment authorization required\. Auto-renews until cancelled/i);
    assert.equal(await q('.ms-upgrade .btn').innerText(), 'Unlock 3,175 sites + Deep Search free for 3 days');
    assert.equal(await q('.ms-upgrade .btn').getAttribute('href'), '/pricing#trial');
    assert((await trial.boundingBox()).y < (await q('.ms-upgrade [data-gate=extended]').boundingBox()).y);
    await shot('free-offer');
    await q('#queryInput').fill('later_edit');
    outcome='locked';
    await q('.ms-upgrade [data-gate=extended]').click();
    await q('.extended-preview [href="/pricing#trial"]').waitFor();
    assert.equal(calls.at(-1).body.username,'sam_lens');
    assert.equal(calls.at(-1).body.scope,'extended');
    assert.equal(await q('.extended-preview a').first().getAttribute('href'),'/pricing#trial');
    assert.equal(await q('.extended-preview [href="/pricing#week-pass"][data-trial-offer]').count(),0);
    await shot('free-locked');
    const beforeReviews=calls.length;
    const checkReview=async plan=>{
      const reviewCalls=calls.length;
      await q('#subscriptionDialog[open]').waitFor();
      assert.equal(await q('#basicPlan').inputValue(),plan);
      assert(!await q('#basicConsent').isChecked());
      assert(await q('#startBasic').isDisabled());
      assert.match(await q('#checkoutHeading').innerText(),/3-day Pro trial/);
      assert.equal(calls.length,reviewCalls);
      await q('#closeSubscription').click();
    };
    await trial.click(); await checkReview('monthly');
    await q('#ms-account-trial').click(); await checkReview('monthly');
    const checkoutCopy=()=>p.evaluate(()=>sessionStorage.getItem('myosint.checkout-return.v1'));
    assert(await checkoutCopy());
    assert.doesNotMatch(await checkoutCopy(),/sam_lens|later_edit|photo\.example/);
    assert(!p.url().includes('sam_lens'));
    await q('#ms-back-results').waitFor();
    await shot('return-button');
    await p.goBack();
    await q('#results .ms-return-note').waitFor();
    assert.equal(await checkoutCopy(),null);
    assert(await q('input[value=extended]').isChecked());
    assert.equal(await q('#queryInput').inputValue(),'sam_lens');
    assert.match(await q('.extended-preview').innerText(),/5 more matches are locked/);
    assert.equal(await q('.card-grid .ms-profile').count(),1);
    assert.equal(calls.length,beforeReviews);
    await shot('restored-preview');
    await q('.extended-preview [href="/pricing#week-pass"]').click();
    await q('#passDialog[open]').waitFor();
    await q('#closePass').click();
    plan='upgraded';
    // A provider return may add entries between pricing and the report.
    if(await p.evaluate(()=>!!window.navigation?.traverseTo)){
      await p.goto('https://provider.test/approval');
      await p.goto(base+'/pricing?pass=cancel');
    }
    await q('#ms-back-results').click();
    await q('#results .ms-return-note').waitFor();
    assert.equal(await q('.extended-preview [href="/pricing#trial"]').count(),0);
    assert.match(await q('.extended-preview').innerText(),/Pro is active/);
    assert.equal(calls.length,beforeReviews);
    assert.equal(await checkoutCopy(),null);
    await p.reload();
    assert.equal(await q('#results .ms-return-note').count(),0);
    plan='free';
    console.log('PASS browser Back and one-time pass return preserve the original preview without replaying the scan');
    // A confirmed payment goes back by itself and runs the full scan, once.
    for(const way of ['trial','pass']){
      plan='free';subscription=null;outcome='success';
      await p.goto(base+'/');await q('.nav-tier').waitFor({state:'attached'});
      await q('input[value=full]').check();await enter('sam_lens');
      await trial.click();await q('#subscriptionDialog[open]').waitFor();
      const beforePaid=calls.length;
      await p.goto('https://provider.test/approval');
      plan='upgraded';
      if(way==='trial')subscription={status:'active',active:true,provider:'paypal',plan:'monthly',id:'fixture'};
      await p.goto(base+(way==='trial'?'/pricing?subscription=return':'/pricing?pass=return&token=ORDER123456'));
      await p.getByText('Taking you back to run your full scan').first().waitFor();
      await p.waitForFunction(()=>{const r=document.querySelector('#subscriptionStatus').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight});
      await shot('paid-'+way);
      assert(!p.url().includes('sam_lens'));
      await p.waitForURL(base+'/');
      await q('#results .ms-report-note').waitFor();
      assert.equal(calls.length,beforePaid+1,way);
      assert.equal(calls.at(-1).body.scope,'extended');
      assert.equal(calls.at(-1).body.username,'sam_lens');
      assert.equal(await checkoutCopy(),null);
      assert.equal(await q('#results .ms-return-note').count(),0);
      assert.equal(await q('#results .ms-upgrade').count(),0,'nothing left to sell');
      await shot('paid-scan-'+way);
      await p.reload();await q('.nav-tier').waitFor({state:'attached'});
      await p.waitForTimeout(300);
      assert.equal(calls.length,beforePaid+1,'never twice');
    }
    // Deep Search has its own locked report, and nothing runs without one.
    plan='free';subscription=null;outcome='deep-preview';
    await p.goto(base+'/');await tab('deepsearch');
    await p.evaluate(()=>window.MyReconAccount.signOut());
    await enter('sam_lens');await q('#dsOut .ds-summary').waitFor();
    const beforeDeep=calls.length;
    await q('.ms-header .ms-pro').click();await q('#ms-back-results').waitFor();
    plan='upgraded';outcome='success';
    subscription={status:'active',active:true,provider:'paypal',plan:'monthly',id:'fixture'};
    await p.evaluate(()=>localStorage.setItem('mr_signed_in','1'));
    await p.goto(base+'/pricing?subscription=return');
    await p.getByText('Taking you back to run your full scan').first().waitFor();
    await p.waitForURL(url=>url.pathname==='/');
    await q('#dsExport').waitFor();
    assert.equal(calls.length,beforeDeep+1);
    assert.equal(calls.at(-1).loc,'/api/investigate/stream');
    // PayPal can confirm late. The status button then starts the scan too.
    plan='free';subscription={status:'approval_pending',active:false,provider:'paypal',plan:'monthly',id:'fixture'};
    outcome='success';await p.goto(base+'/');await q('.nav-tier').waitFor({state:'attached'});
    await q('input[value=full]').check();await enter('sam_lens');await q('#results .ms-report-note').waitFor();
    const beforeLate=calls.length;
    await q('.ms-header .ms-pro').click();await q('#ms-back-results').waitFor();
    await p.waitForLoadState('networkidle'); // the page has read the unfinished checkout
    plan='upgraded';subscription={...subscription,status:'active',active:true};
    await q('#refreshSubscription').click();
    await p.waitForURL(url=>url.pathname==='/');
    await q('#results .ms-report-note').waitFor();
    assert.equal(calls.length,beforeLate+1);
    assert.equal(calls.at(-1).body.scope,'extended');
    // Adding time to Pro keeps the finished report and starts nothing.
    await q('#navToggle').click();await q('#navLinks a[href="/pricing"]').click();
    await q('#ms-back-results').waitFor();
    await p.goto(base+'/pricing?pass=return&token=ORDER123456');
    await p.getByText('Payment confirmed. Pro is active until').first().waitFor();
    assert.equal(await p.getByText('Taking you back').count(),0);
    await p.waitForTimeout(3000);
    assert.equal(new URL(p.url()).pathname,'/pricing');
    await q('#ms-back-results').click();await q('#results .ms-return-note').waitFor();
    assert.equal(calls.length,beforeLate+1);
    await p.goto(base+'/pricing?subscription=return');
    await p.getByText('Pro is ready. Manage or cancel').first().waitFor();
    await p.waitForTimeout(3000);
    assert.equal(new URL(p.url()).pathname,'/pricing');
    assert.equal(calls.length,beforeLate+1);
    plan='free';subscription=null;outcome='locked';
    const beforeRegion=calls.length;
    console.log('PASS confirmed trial, pass and Deep Search payments run the full scan once, and only from a report');
    country='IN';
    await p.goto(base+'/');
    await tab('deepsearch');
    await q('#ms-deep-upgrade').waitFor();
    assert(!await q('#runBtn').isVisible());
    await q('#ms-deep-upgrade').click(); await checkReview('inr_monthly');
    await p.goto(base+'/');await p.goto(base+'/pricing#week-pass');
    await q('#passDialog[open]').waitFor();
    assert.match(await q('#passTerms').innerText(),/₹149/);
    assert.equal(calls.length,beforeRegion);
    subscription={status:'created',provider:'razorpay',plan:'inr_monthly',id:'fixture',active:false};
    await p.goto(base+'/');await p.goto(base+'/pricing#trial');
    await p.waitForURL('**/pricing#plans');
    assert.equal(await q('dialog[open]').count(),0);
    assert(!await q('#ms-account-trial').isVisible());
    subscription=null;
    await p.goto(base+'/');await q('.nav-tier').waitFor({state:'attached'});
    await enter('sam_lens');await trial.waitFor();
    assert.equal(calls.at(-1).body.scope,'standard');
    assert.match(await q('.ms-upgrade').innerText(), /Beyond the Quick scan/);
    assert.equal(await q('.ms-upgrade .btn').innerText(), 'Unlock 3,175 sites + Deep Search free for 3 days');
    assert(await q('.ms-upgrade [data-gate=extended]').isVisible());
    assert.equal(await q('.ms-upgrade [data-gate=full]').count(), 0);
    await shot('free-quick');
    // Once the free check is spent, Standard takes its place as the second choice.
    previewUsed=true;
    await p.reload();await q('.nav-tier').waitFor({state:'attached'});
    await enter('sam_lens');await trial.waitFor();
    assert.equal(await q('.ms-upgrade .btn').innerText(), 'Unlock 3,175 sites + Deep Search free for 3 days');
    assert(await q('.ms-upgrade [data-gate=full]').isVisible());
    assert.equal(await q('.ms-upgrade [data-gate=extended]').count(), 0);
    previewUsed=false;
    await p.reload();await q('.nav-tier').waitFor({state:'attached'});
    await enter('sam_lens');await trial.waitFor();
    outcome='success';
    await q('input[value=extended]').check();await enter('sam_lens');
    await q('.extended-preview').waitFor();
    assert.match(await q('.extended-preview').innerText(),/Nothing is locked/);
    assert.equal(await trial.count(),0);
    // The same report must not be visible to a different account on Back.
    await q('.ms-header .ms-pro').click();
    await q('#ms-back-results').waitFor();
    await p.evaluate(()=>localStorage.setItem('fixture_uid','different'));
    await p.goBack();
    await p.evaluate(()=>window.MyReconAccount.ready);
    assert.equal(await checkoutCopy(),null);
    assert.equal(await q('#results .ms-profile').count(),0);
    await p.evaluate(()=>localStorage.removeItem('fixture_uid'));
    await p.reload();await q('.nav-tier').waitFor({state:'attached'});
    await enter('sam_lens');await trial.waitFor();
    await q('.ms-header .ms-pro').click();
    await q('#ms-back-results').waitFor();
    await p.evaluate(()=>{
      const key='myosint.checkout-return.v1';
      sessionStorage.setItem(key,JSON.stringify({...JSON.parse(sessionStorage.getItem(key)),expires:Date.now()-1}));
    });
    await p.goBack();
    await p.evaluate(()=>window.MyReconAccount.ready);
    assert.equal(await checkoutCopy(),null);
    assert.equal(await q('#results .ms-profile').count(),0);
    await enter('sam_lens');await trial.waitFor();
    await q('.ms-header .ms-pro').click();
    await q('#ms-back-results').waitFor();
    await q('#signOutBtn').click();
    await q('#navAccount[role=button]').waitFor();
    assert.equal(await checkoutCopy(),null);
    await p.goBack();
    await q('#ms-free-signin:enabled').waitFor();
    assert.equal(await q('#results .ms-profile').count(),0);
    assert.equal(await q('#queryInput').inputValue(),'');
    await tab('deepsearch');outcome='deep-preview';await enter('sam_lens');
    await q('#dsOut .ds-summary').waitFor();
    const beforeDeepReturn=calls.length;
    await q('.ms-header .ms-pro').click();
    await q('#ms-back-results').click();
    await q('#dsOut .ms-return-note').waitFor();
    assert.match(await q('#dsOut').innerText(),/1 more locked/);
    assert.equal(calls.length,beforeDeepReturn);
    await tab('password');
    await q('#queryInput').fill('local-only-password');
    await q('.ms-header .ms-pro').click();
    await p.waitForURL('**/pricing#plans');
    assert.equal(await checkoutCopy(),null);
    assert(!await q('#ms-back-results').isVisible());
    outcome='success';
    console.log('PASS checkout expiry, account changes, sign-out, locked Deep Search and password exclusion');
    // Reload the SDK in the slow-Google test, even when the last URL was /.
    await p.goto('about:blank');
    console.log('PASS mobile free header, signup, Quick and Standard offers, locked preview, US/IN review, pending checkout, no automatic payment');
    const beforeSlow = calls.length;
    let finishGoogle;
    slowGoogle = new Promise(resolve=>{finishGoogle=resolve});
    try {
      await p.goto(base+'/#free-account',{waitUntil:'domcontentloaded'});
      await enter('sam_lens');
      await q('#results .ms-report-note').waitFor({timeout:4000});
      assert.equal(calls.length,beforeSlow+1);
      assert.equal(calls.at(-1).body.scope,'standard');
      assert.equal(await p.evaluate(()=>window.authAttempts || 0),0);
    } finally { finishGoogle(); }
    await q('#ms-free-signin:enabled').waitFor();
    console.log('PASS guest access while Google sign-in is still loading');
    assert.deepEqual(errors,[]);
    console.log('PASS cancellation, retry, partial Deep Search, domain/DNS/IP form rendering, logout, no frontend exceptions');
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
