const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/js/subscriptions.js'), 'utf8');

test('pricing switches periods and providers, requires fresh consent, and fits responsive themes', async () => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1366,height:900}});
    const errors = []; const creations = []; const cancellations = []; let currentSubscription = null;
    await page.addInitScript(() => {
      window.funnel = [];
      window.MyReconAnalytics = {
        trialOfferView: () => window.funnel.push('offer'),
        subscriptionStep: step => window.funnel.push(step),
      };
    });
    // One checkout is shown per visitor; this flips between PayPal (intl) and Razorpay (in).
    const useRegion = async (region) => {
      if (await page.locator('.provider-buttons').getAttribute('data-region') !== region) await page.locator('#regionSwitch').click();
      assert.equal(await page.locator('.provider-buttons').getAttribute('data-region'), region);
    };
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/plans') return route.fulfill({json:{subscriptions:['monthly','yearly','inr_monthly','inr_yearly'].map(id=>({id,enabled:true}))}});
      if (url.pathname === '/api/billing/subscriptions') {
        if (route.request().method() === 'POST') {
          creations.push(route.request().postDataJSON());
          return route.fulfill({status:503,json:{error:'Test checkout stopped before provider approval.'}});
        }
        return route.fulfill({json:{subscription:currentSubscription}});
      }
      if (url.pathname === '/api/billing/subscriptions/cancel') {
        assert.equal(route.request().method(), 'POST');
        cancellations.push(route.request().postDataJSON());
        currentSubscription = {...currentSubscription, status:'cancelled'};
        return route.fulfill({json:{subscription:currentSubscription}});
      }
      if (url.pathname.includes('/assets/')) {
        const clean = url.pathname.replace('/optimized/','/').replace(/\.[a-f0-9]{12}\./,'.');
        const file = path.join(root, clean);
        if (fs.existsSync(file)) return route.fulfill({path:file});
      }
      if (url.pathname === '/pricing') {
        const html = fs.readFileSync(path.join(root,'pricing.html'),'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
        return route.fulfill({contentType:'text/html',body:html.replace('</body>',`<script>window.MYRECON={apiBase:''};window.MyReconAccount={enabled:true,ready:Promise.resolve(),state:()=>({user:{uid:'test'}}),authHeaders:async()=>({}),refreshAccount:async()=>{},friendly:e=>e.message,onChange:()=>{}};window.Razorpay=function(){};</script><script>${source}</script></body>`)});
      }
      return route.abort();
    });
    await page.goto('https://pricing.test/pricing?region=intl');
    await page.locator('[data-subscribe="paypal"]:enabled').waitFor();
    // Outside India: PayPal in USD only, never both buttons.
    assert.equal(await page.locator('.plan .provider-btn:visible').count(), 1);
    assert.equal(await page.locator('[data-subscribe="razorpay"]').isVisible(), false);
    assert.match(await page.locator('[data-subscribe="paypal"]').innerText(), /Try Pro free for 3 days/);
    assert.equal(await page.locator('#proPrice').innerText(), '$3.99');
    assert.deepEqual(await page.evaluate(()=>window.funnel), ['offer']);
    assert.match(await page.locator('#proPriceCaption').innerText(), /US\$22\.99\/year .*US\$1\.92\/month/);
    assert.equal(await page.locator('.plans > section').count(),2);
    assert.equal(await page.locator('select').count(),0);
    assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 0, 0)');
    await page.screenshot({path:process.env.PRICING_SCREENSHOT || path.join(require('node:os').tmpdir(),'myrecon-pricing-desktop.png'),fullPage:true});
    await page.setViewportSize({width:1366,height:768});
    // The Black Friday / Cyber Monday sale ended; no sale banner or sale wording may remain.
    assert.equal(await page.locator('#blackFridayBanner').count(), 0);
    assert.doesNotMatch(await page.locator('main').innerText(), /cyber monday|black friday|limited-time/i);
    assert.match(await page.locator('meta[name="description"]').getAttribute('content'), /US\$22\.99 for a year/);
    assert.equal(await page.locator('#proAnchor').isVisible(), false);
    assert.equal(await page.locator('#proDiscount').isVisible(), false);
    for (const vp of [{width:1366,height:768},{width:1280,height:720}]) {
      await page.setViewportSize(vp);
      assert.ok(await page.locator('[data-plan-card="free"]').evaluate(el=>el.getBoundingClientRect().bottom <= window.innerHeight), `Free card fits above fold at ${vp.width}x${vp.height}`);
      assert.ok(await page.locator('[data-plan-card="basic"]').evaluate(el=>el.getBoundingClientRect().bottom <= window.innerHeight), `Pro card fits above fold at ${vp.width}x${vp.height}`);
      assert.ok(await page.locator('[data-subscribe="paypal"]').evaluate(el=>el.getBoundingClientRect().bottom <= window.innerHeight), `PayPal button fits above fold at ${vp.width}x${vp.height}`);
    }
    await page.setViewportSize({width:1366,height:768});
    assert.ok(await page.locator('.plan .provider-btn').first().evaluate(el=>el.getBoundingClientRect().height) >= 44);
    await page.locator('[data-billing="yearly"]').click();
    assert.equal(await page.locator('#proPrice').innerText(),'$22.99');
    assert.match(await page.locator('#proPriceCaption').innerText(), /US\$1\.92\/month .*US\$22\.99 billed annually/);
    // Yearly saving is measured against 12 monthly payments (12 x $3.99 = $47.88).
    assert.equal(await page.locator('#proAnchor').innerText(),'$47.88');
    assert.equal(await page.locator('#proDiscount').innerText(),'52% OFF');
    await page.waitForTimeout(360);
    const slider = page.locator('.billing-slider');
    assert.ok(await slider.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).m41 > 100));
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.ok(await slider.evaluate(el => parseFloat(getComputedStyle(el).transitionDuration) <= .001));
    await page.emulateMedia({reducedMotion:'no-preference'});

    assert.match(await page.locator('#proCredits').innerText(),/Unlimited Extended/);
    await useRegion('in');
    // India: Razorpay in INR only, with the label "Try Pro free for 3 days".
    assert.equal(await page.locator('.plan .provider-btn:visible').count(), 1);
    assert.equal(await page.locator('[data-subscribe="paypal"]').isVisible(), false);
    assert.match(await page.locator('[data-subscribe="razorpay"]').innerText(), /Try Pro free for 3 days/);
    assert.equal(await page.locator('#proPrice').innerText(), '₹2,299');
    assert.equal(await page.locator('#proAnchor').innerText(), '₹4,788');
    assert.equal(await page.locator('#yearlyBadge').innerText(), '52% OFF');
    assert.match(await page.locator('#proPriceCaption').innerText(), /₹192\/month .*₹2,299 billed annually/);
    assert.match(await page.locator('#trialSummary').innerText(), /₹2,299\/year/);
    assert.equal(await page.locator('[data-subscribe="razorpay"]').isEnabled(),true);
    await page.locator('[data-subscribe="razorpay"]').click();
    assert.equal(await page.locator('#basicPlan').inputValue(),'inr_yearly');
    assert.equal(await page.evaluate(()=>window.funnel.at(-1)), 'checkout_review');
    assert.match(await page.locator('#basicTerms').innerText(),/₹2,299\/year/);
    await page.keyboard.press('Escape');
    await useRegion('intl');
    await page.locator('[data-subscribe="paypal"]').click();
    assert.equal(await page.locator('#basicPlan').inputValue(),'yearly');
    assert.match(await page.locator('#basicTerms').innerText(),/US\$22.99\/year/);
    assert.equal(await page.locator('#startBasic').isDisabled(),true);
    await page.locator('#basicConsent').check();
    await page.locator('#startBasic').click();
    await page.locator('#checkoutStatus').getByText('Test checkout stopped before provider approval.').waitFor();
    assert.deepEqual(creations,[{plan:'yearly',consent:true,method:'paypal'}]);
    await page.keyboard.press('Escape');
    await page.locator('[data-billing="monthly"]').click();
    await useRegion('in');
    await page.locator('[data-subscribe="razorpay"]').click();
    assert.equal(await page.locator('#basicConsent').isChecked(),false);
    assert.equal(await page.locator('#basicPlan').inputValue(),'inr_monthly');
    assert.match(await page.locator('#basicTerms').innerText(),/₹399\/month/);
    await page.locator('#basicConsent').check(); await page.locator('#startBasic').click();
    await page.waitForFunction(()=>document.querySelector('#checkoutStatus').textContent.includes('Test checkout stopped'));
    assert.equal(creations[1].plan,'inr_monthly');
    await page.locator('#closeSubscription').click();
    for (const width of [320,360,375,390,414,768,1024,1280,1366,1440,1920]) {
      await page.setViewportSize({width,height:900});
      for (const theme of ['light','dark']) {
        await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),`${width} ${theme} overflow`);
        if (width <= 390) assert.ok(await page.locator('.plan.featured').evaluate(el => el.getBoundingClientRect().top < document.querySelector('[data-plan-card="free"]').getBoundingClientRect().top));
        if (width===390) await page.screenshot({path:path.join(require('node:os').tmpdir(),`myrecon-pricing-mobile-${theme}.png`),fullPage:true});
      }
    }
    await useRegion('intl');
    await page.locator('[data-subscribe="paypal"]').click();
    assert.equal(await page.locator('#basicPlan').inputValue(),'monthly');
    assert.equal(await page.locator('#basicConsent').isChecked(),false);
    await page.keyboard.press('Escape');

    // Unauthorized Razorpay checkout is replaceable: notice explains it and customer can proceed with PayPal or resume Razorpay.
    currentSubscription = {id:'sub_TEST123456',provider:'razorpay',plan:'inr_monthly',status:'created',active:false,trial_eligible:true};
    await page.reload();
    await page.locator('#resumeRazorpay').waitFor({state:'visible'});
    assert.equal(await page.locator('#cancelSubscription').innerText(), 'Cancel unfinished checkout');
    await page.locator('#resumeRazorpay').click();
    assert.equal(await page.locator('#basicPlan').inputValue(),'inr_monthly');
    assert.equal(await page.locator('#basicConsent').isChecked(),false);
    await page.locator('#closeSubscription').click();

    const createsBefore = creations.length;
    await page.locator('[data-subscribe="paypal"]').click();
    assert.match(await page.locator('#checkoutNotice').innerText(), /never authorized/);
    await page.locator('#basicConsent').check();
    assert.equal(await page.locator('#startBasic').isEnabled(),true);
    await page.locator('#startBasic').click();
    await page.locator('#checkoutStatus').getByText('Test checkout stopped before provider approval.').waitFor();
    assert.equal(creations.length, createsBefore + 1);
    assert.equal(creations[creations.length - 1].plan, 'monthly');
    await page.keyboard.press('Escape');

    // Confirmed active subscription is a hard conflict and cannot be replaced silently.
    currentSubscription = {id:'sub_TEST123456',provider:'razorpay',plan:'inr_monthly',amount:29900,status:'active',active:true,until:Date.now() + 86400000,trial_eligible:false};
    await page.reload();
    await page.locator('[data-subscribe="paypal"]').click();
    assert.match(await page.locator('#checkoutStatus').innerText(), /already have a Razorpay/);
    assert.deepEqual(await page.evaluate(()=>window.funnel), [], 'Managing active access is outside the checkout funnel');
    assert.match(await page.locator('#checkoutProvider').innerText(), /Razorpay .*₹299\/month/);
    assert.doesNotMatch(await page.locator('#basicTerms').innerText(), /starting today/);
    assert.equal(await page.locator('#startBasic').isVisible(), false);
    assert.equal(await page.locator('#basicConsent').isVisible(), false);
    assert.equal(await page.locator('#startBasic').isDisabled(),true);
    await page.locator('#checkoutManage').click();
    assert.equal(await page.locator('#subscriptionDialog').isVisible(),false);
    assert.match(await page.locator('#subscriptionDetails').innerText(), /Pro/);
    assert.equal(await page.locator('#cancelSubscription').innerText(), 'Cancel subscription');
    assert.doesNotMatch(await page.locator('#pricingHeading').innerText(), /free/i);
    assert.equal(await page.locator('#trialTimeline').isVisible(),false);

    await page.setViewportSize({width:320,height:640});
    const cancel = page.locator('#cancelSubscription');
    const dialog = page.getByRole('dialog', {name:'Cancel subscription?'});
    const input = dialog.getByRole('textbox', {name:'Type CANCEL to confirm.'});
    const confirm = dialog.getByRole('button', {name:'Cancel subscription'});
    await cancel.click();
    assert.match(await dialog.innerText(), /Your Pro access ends on/);
    assert.ok(await dialog.evaluate(el => el.getBoundingClientRect().width < innerWidth));
    assert.equal(await input.evaluate(el => document.activeElement === el), true);
    await input.fill('wrong');
    assert.equal(await confirm.isDisabled(), true);
    await input.press('Enter');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.equal(await cancel.evaluate(el => document.activeElement === el), true);
    await cancel.click();
    assert.equal(await input.inputValue(), '');
    await input.fill('CANCEL');
    await dialog.getByRole('button', {name:'Keep subscription'}).click();
    assert.deepEqual(cancellations, []);
    await cancel.click();
    await input.fill(' cAnCeL ');
    await confirm.click();
    await page.locator('#cancelSubscriptionStatus').getByText('Subscription cancelled.', {exact:false}).waitFor();
    assert.deepEqual(cancellations, [{subscription_id:'sub_TEST123456'}]);
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await cancel.isVisible(), false);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});
