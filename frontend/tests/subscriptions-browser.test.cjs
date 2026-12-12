const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs'); const path=require('node:path'); const {chromium}=require('playwright');
const source=fs.readFileSync(path.join(__dirname,'../assets/js/subscriptions.js'),'utf8');
test('returning users must review immediate billing even if account state arrives before sign-in resolves', async () => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  try {
    for (const earlyChange of [false, true]) {
      const page = await browser.newPage();
      let creates = 0;
      await page.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith('https://billing.test/')) return route.abort();
        if (url.endsWith('/api/plans')) return route.fulfill({json:{subscriptions:[{id:'monthly', enabled:true}]}});
        if (url.endsWith('/api/geo')) return route.fulfill({json:{country:'US'}});
        if (url.endsWith('/api/billing/subscriptions')) {
          if (route.request().method() === 'POST') {
            creates++;
            return route.fulfill({status:500, json:{error:'Unexpected creation'}});
          }
          return route.fulfill({json:{subscription:{plan:'monthly', status:'cancelled', trial_eligible:false}}});
        }
        return route.fulfill({contentType:'text/html',body:`
          <select id="basicPlan"><option value="monthly">Monthly</option></select>
          <div id="basicTerms"></div><div id="basicAllowance"></div>
          <input id="basicConsent" type="checkbox"><button id="startBasic"></button>
          <div id="subscriptionStatus"></div><section id="manageSubscription">
          <button id="refreshSubscription"></button><button id="cancelSubscription"></button>
          <p id="subscriptionDetails"></p></section>
          <script>
            let user = null, notify;
            window.steps = [];
            window.MyReconAnalytics = {subscriptionStep: step => steps.push(step)};
            window.MYRECON = {apiBase:''};
            window.MyReconAccount = {
              enabled:true, ready:Promise.resolve(), state:()=>({user}),
              signIn:async()=>{
                user = {uid:'returning'};
                if (${earlyChange}) {
                  // Resolve the auth listener's request before the popup promise.
                  const refreshed = new Promise(resolve => window.afterRefresh = resolve);
                  notify({user});
                  await refreshed;
                }
              },
              authHeaders:async()=>({}), refreshAccount:async()=>window.afterRefresh?.(),
              friendly:e=>e.message, onChange:fn=>{notify=fn}
            };
          </script><script>${source}</script>`});
      });
      await page.goto('https://billing.test/');
      await page.locator('#basicConsent').check();
      await page.locator('#startBasic').click();
      await page.waitForFunction(()=>/used its trial|Unexpected creation/.test(document.querySelector('#subscriptionStatus').textContent));
      assert.equal(creates, 0, 'A changed offer always needs fresh consent');
      assert.deepEqual(await page.evaluate(()=>window.steps), []);
      assert.equal(await page.locator('#basicConsent').isChecked(), false);
      assert.match(await page.locator('#basicTerms').innerText(), /starting today/);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('only matching verified subscriptions convert, once, without sending identifiers',async()=>{
  const browser = await chromium.launch({channel:'chrome', headless:true});
  try {
    const page = await browser.newPage();
    const sub = {id:'I-PAYPAL999ABC',provider:'paypal',plan:'monthly',status:'active',
      active:true,until:Date.now()+86400000,period:'trial',scans_left:3,trial_eligible:false};
    await page.route('**/*', async route=>{
      const url = route.request().url();
      if (!url.startsWith('https://billing.test/')) return route.abort();
      if (url.endsWith('/api/plans')) return route.fulfill({json:{subscriptions:[{id:'monthly',enabled:true}]}});
      if (url.endsWith('/api/geo')) return route.fulfill({json:{country:'US'}});
      if (url.endsWith('/api/billing/subscriptions/cancel')) {
        sub.status = 'cancelled';
        return route.fulfill({json:{subscription:sub}});
      }
      if (url.endsWith('/api/billing/subscriptions')) return route.fulfill({json:{subscription:sub}});
      return route.fulfill({contentType:'text/html', body: '<button data-subscribe="paypal">Review</button><dialog id="subscriptionDialog"></dialog><select id="basicPlan"><option value="monthly">Monthly</option></select>'
        + '<div id="basicTerms"></div><div id="basicAllowance"></div><input id="basicConsent" type="checkbox">'
        + '<button id="startBasic"></button><div id="subscriptionStatus"></div><section id="manageSubscription">'
        + '<button id="refreshSubscription">Refresh</button><button id="cancelSubscription"></button><p id="subscriptionDetails"></p></section>'
        + '<dialog id="cancelSubscriptionDialog"><form><p id="cancelSubscriptionSummary"></p><input id="cancelSubscriptionInput">'
        + '<button type="submit" id="confirmCancelSubscription">Confirm</button></form></dialog><div id="cancelSubscriptionStatus"></div>'
        + '<script>window.calls=[];window.MYRECON={apiBase:""};window.MyReconAnalytics={'
        + 'trialOfferView:()=>calls.push(["trial"]),subscriptionStep:step=>calls.push([step]),'
        + 'subscriptionConversion:(...args)=>calls.push(["conversion",...args]),subscriptionCancelled:(...args)=>calls.push(["cancel",...args])};'
        + 'window.MyReconAccount={enabled:true,ready:Promise.resolve(),state:()=>({user:{uid:"u1"}}),signIn:async()=>{},'
        + 'authHeaders:async()=>({}),refreshAccount:async()=>{},friendly:e=>e.message,onChange:()=>{}};</script><script>'+source+'</script>'});
    });

    await page.goto('https://billing.test/?subscription=return');
    const calls = () => page.evaluate(()=>window.calls);
    const refresh = async () => {
      await page.locator('#refreshSubscription').click();
      await page.waitForFunction(()=>!document.querySelector('#refreshSubscription').disabled);
    };
    await page.locator('#subscriptionDetails').filter({hasText:'active'}).waitFor();
    await page.locator('[data-subscribe]').click();
    await page.locator('#subscriptionDialog').waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual(await calls(), [], 'a query parameter cannot turn an existing plan into a new order');
    await page.evaluate(()=>localStorage.setItem('mr_pending_sub_id','I-DIFFERENT'));
    await refresh();
    assert.deepEqual(await calls(), []);
    await page.evaluate(id=>localStorage.setItem('mr_pending_sub_id',id),sub.id);
    sub.active = false;
    await refresh();
    assert.deepEqual(await calls(), []);
    sub.active = true;
    await refresh();
    await refresh();
    assert.deepEqual(await calls(), [['conversion','monthly','trial']]);
    await page.locator('#cancelSubscription').click();
    await page.locator('#cancelSubscriptionInput').fill('cancel');
    await page.locator('#confirmCancelSubscription').click();
    await page.locator('#cancelSubscriptionStatus').filter({hasText:'Subscription cancelled'}).waitFor();
    assert.deepEqual(await calls(), [['conversion','monthly','trial'],['cancel','monthly']]);
    await page.evaluate(id=>localStorage.setItem('mr_pending_sub_id',id),sub.id);
    await page.reload();
    await refresh();
    assert.deepEqual(await calls(), [], 'cancelled access remaining after cancellation is not a conversion');
    Object.assign(sub, {id:'sub_Tests98765',provider:'razorpay',plan:'inr_yearly',period:'paid:12345',status:'active'});
    await page.evaluate(id=>localStorage.setItem('mr_pending_sub_id',id),sub.id);
    await refresh();
    assert.deepEqual(await calls(), [['conversion','inr_yearly','paid']]);
  } finally { await browser.close(); }
});
