const { createDocument } = require('@mixmark-io/domino');

// Work on the existing plan and checkout controls. Preserve the page metadata,
// account management, payment recovery, consent links and review attribution.
function pricingPage(html) {
  if (html.includes('data-pricing-review')) return html;
  return html
    .replace('data-theme="light"', 'data-theme="dark"')
    .replace('<meta name="theme-color" content="#f7f7f4">', '<meta name="theme-color" content="#101111">')
    .replace(/<link\b[^>]*href="\/assets\/css\/pricing\.css[^"]*"[^>]*>/, '')
    .replace(/<main\b[^>]*>[\s\S]*?<\/main>/, main => {
      const doc = createDocument(main);
      const find = selector => {
        const element = doc.querySelector(selector);
        if (!element) throw new Error(`Missing pricing element ${selector}`);
        return element;
      };
      const page = find('main');
      page.setAttribute('data-pricing-review', '');
      page.setAttribute('data-region-pending', '');
      const free = find('[data-plan-card="free"]');
      const pro = find('[data-plan-card="basic"]');
      const intro = find('.pricing-intro');
      const pill = find('#trialPill');
      pill.textContent = '7-day trial';
      find('.plan-chip').replaceWith(pill);
      find('#pricingHeading').textContent = 'Choose your coverage';
      find('#pricingIntroCopy').textContent = 'Try Pro for 7 days with 3 Extended scans. One trial per account.';
      intro.appendChild(find('.billing-switch'));
      find('[data-billing="yearly"]').firstChild.textContent = 'Annual ';
      find('[data-billing="yearly"]').setAttribute('aria-describedby', 'savingsBasis');
      find('.billing-switch').insertAdjacentHTML('afterend',
        '<p class="visually-hidden" id="savingsBasis">Annual savings are compared with twelve monthly payments.</p>');

      free.querySelector('.plan-description').textContent = 'Everyday checks of your digital footprint';
      pro.querySelector('.plan-description').textContent = 'Wider coverage and public mentions';
      find('#proPrice').parentNode.setAttribute('aria-live', 'polite');
      find('#proPeriod').after(find('#proAnchor'));
      find('#proAnchor').setAttribute('title', 'Cost of 12 monthly payments');
      find('#proAnchor').setAttribute('aria-hidden', 'true');
      find('#proPrice').parentNode.insertAdjacentHTML('beforebegin',
        '<p class="pricing-loading" role="status">Checking your billing region…</p>');
      free.querySelector('.plan-cta').classList.add('btn-ghost');
      free.querySelector('.price-caption').textContent = 'No payment details required';
      free.querySelector('.plan-includes').textContent = 'With a free account';
      pro.querySelector('.plan-includes').textContent = 'Everything in Free, plus';
      free.querySelector('.plan-features').innerHTML = `
        <li><strong>5 Standard scans a day</strong> · 560+ platforms</li>
        <li>Complete results with in-browser export</li>
        <li>Email exposure and breach checks</li>`;
      free.querySelector('.plan-actions').insertAdjacentHTML('beforeend',
        '<p class="provider-note">Daily scans reset at midnight UTC.</p>');
      free.querySelector('.plan-foot').innerHTML = `
        <p class="plan-footnote"><a href="/#tool">Try a Quick scan</a> across 100 platforms without signing in. Guest results show a limited number of complete cards.</p>`;
      find('#proCredits').nextSibling.textContent = ' · 3,000+\u00a0platforms';
      find('.provider-note .via-paypal').textContent = 'Debit or credit card where available · PayPal';
      find('.provider-note .via-razorpay').textContent = 'Payment approval through Razorpay';
      pro.querySelector('.provider-buttons').insertAdjacentHTML('afterend',
        '<p id="planAvailability" role="status"></p>');
      // Keep the currency override within reach on mobile, ahead of the primary action.
      pro.querySelector('.plan-top').appendChild(find('.region-switch'));
      find('#regionSwitchLead').classList.add('visually-hidden');
      find('#regionSwitch').setAttribute('aria-controls', 'plans');
      find('#regionSwitch').textContent = 'Switch to INR';
      find('#priorPayment').insertAdjacentHTML('afterend', `
        <div class="pricing-sample">
          <div><h2>See what a report includes</h2>
            <p>Compare coverage and review a fictional example without running a search.</p>
          </div>
          <a href="/#example-investigation">See a sample report <span aria-hidden="true">→</span></a>
        </div>`);
      find('.trial-guide > a').remove();
      find('.trial-use-cases article:last-child p').textContent =
        'Compare candidate profiles with their original sources. A matching username alone cannot confirm identity.';
      find('.pricing-faq h2').textContent = 'Billing and cancellation';

      const dialog = find('#subscriptionDialog');
      dialog.setAttribute('aria-describedby', 'checkoutProvider checkoutBenefits');
      dialog.querySelector('.pricing-eyebrow').textContent = 'Review your plan';
      find('#checkoutProvider').insertAdjacentHTML('afterend',
        '<p id="checkoutBenefits"><strong>Unlimited Standard scans</strong> and Deep Search</p>');
      const timeline = find('#trialTimeline');
      timeline.innerHTML = `
        <li><b>Today</b><span>Authorize your trial with 3 Extended scans.</span></li>
        <li><b>Before renewal</b><span>Cancel in Manage Pro to avoid the first charge.</span></li>`;
      find('#basicTerms').before(timeline);
      find('#basicTerms').insertAdjacentHTML('beforebegin', '<b id="timelineCharge">After 7 days</b>');
      const allowance = find('#basicAllowance');
      allowance.insertAdjacentHTML('beforebegin',
        '<details id="extendedAllowance"><summary>Extended scan allowance and expiry</summary></details>');
      const details = find('#extendedAllowance');
      details.appendChild(allowance);
      details.insertAdjacentHTML('afterend', '<p id="authorizationNote"></p>');
      find('#basicConsent').setAttribute('aria-describedby', 'basicTerms authorizationNote');
      find('#basicConsent').setAttribute('autocomplete', 'off');
      find('#closeSubscription').setAttribute('autofocus', '');
      find('#startBasic').textContent = 'Continue to checkout';
      return page.outerHTML;
    });
}

module.exports = { pricingPage };
