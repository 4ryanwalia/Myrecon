# Pricing and earlier purchases

**12 December 2026 · local implementation.** The public site and provider dashboards have not been changed by this work. The frontend and backend serve both MyOSINT and MyRecon. Retirement applies to both builds so an old client cannot open the same product through the shared API. The unrelated platform named Buy Me a Coffee remains in research records and in platform coverage.

## What customers see

| Visitor or plan | Before | Candidate |
| --- | --- | --- |
| Guest and signed-in free | Quick preview and three daily signed-in scans | Same access rules and Google sign-in |
| Pro billed in USD | US$3.99/month or US$19.99/year, competing US$3.99 one-time option | Only recurring plans. The monthly view also shows the annual amount and monthly equivalent. The annual view shows the full renewal amount. |
| Pro billed in INR | ₹299/month or ₹1,999/year | Same Razorpay choice, regional detection and manual switch. Annual equivalent is about ₹167/month. |
| Existing subscriber | Review dialog could display a new charge despite blocking checkout | Existing provider and plan, management action and no new payment consent |
| Previous pack owner | Available balance alongside another offer | Existing credits and unlimited Standard access remain visible. Prior payment status can be checked without restoring a purchase link. |

Twelve monthly USD payments total US$47.88. Annual billing saves US$27.89, or 58% rounded. US$19.99 divided by twelve rounds to US$1.67. Twelve monthly INR payments total ₹3,588, so annual billing saves ₹1,589, or 44% rounded. The equivalent is illustrative. Customers pay the annual charge in full.

Eligible accounts have one seven-day trial with three Extended scans. Monthly paid periods include 10 and annual periods include 120. Subscription credits expire each period. Previous packs retain non-expiring credits. Cancelling stops renewal and retains confirmed access through the end of the current period. The service catalog, trial configuration, renewal rules and payment verification remain unchanged.

## Application and API

- `frontend/pricing.html`, `assets/js/pricing.js`, `assets/css/pricing.css` and `assets/js/subscriptions.js` remove the sales UI, strengthen renewal disclosure and preserve the account and management paths. The old PayPal pack script is removed. The asset version list now covers subscription JavaScript and pricing CSS. The pricing content record and its documentation mirror hold the four visible FAQ answers. The page defines four recurring offers with price, currency and billing duration.
- The username, footprint, comparison, trust and legal pages and their source records distinguish current pricing from prior purchases. The application balance note separates expiring credits from non-expiring ones. The old sales message no longer appears when one-time payment flags are off.
- `backend/app.py` retains the former endpoints. Authenticated Buy Me a Coffee checkout, PayPal pack quotes and PayPal pack orders return HTTP 410. An unauthenticated request still requires authentication. Razorpay one-time orders remain HTTP 410. Existing capability flags stay false for old clients. No new activation code or order URL is returned.
- `backend/core/buymeacoffee.py` now accepts historical status checks and signed confirmations without the storefront URL. `backend/core/paypal.py` keeps the common provider transport, subscription webhook dispatch and outstanding order capture, including old non-USD amounts. `backend/core/plans.py` isolates legacy pack settlement. See [earlier international payments](international-payments.md), [PayPal reconciliation](paypal-checkout.md) and [subscriptions](basic-subscriptions.md).
- No database reset, entitlement migration, card charge, refund, provider configuration change or production rollout occurred. Old account balances survive subscription expiry. A retry of the same payment cannot duplicate credits. A delayed webhook remains eligible when the recorded purchase time falls within the original code validity window.

## Release checks

Use the authorized release process for the shared backend and both site variants. Retire initiation on the backend first. Keep the original item ID, signing configuration, payment ledgers and webhook routes available. Confirm the deployed pricing HTML, plan response, eligibility and sign-in behavior after release. A cached pre-release tab, saved external link or listing hosted by the payment provider is outside this application. Ask an authorized operator to verify that the external item is no longer listed for new sales while keeping payment reconciliation available. No provider account should be disabled.

Review pricing-to-checkout conversion, successful paid starts and annual share over two to six weeks. Keep trial authorizations separate from payments. No revenue increase has been measured.

## Local validation

The final focused suites passed 233 backend tests and 11 frontend tests, with zero failures.

Run from the repository root.

```powershell
python -m pytest backend/tests/test_buymeacoffee.py backend/tests/test_accounts.py backend/tests/test_subscriptions.py backend/tests/test_paypal.py -q --disable-warnings --tb=short
Set-Location frontend
node --test --test-concurrency=1 tests/pricing-retirement.test.cjs tests/pricing-layout.test.cjs tests/pricing-region.test.cjs tests/subscriptions-browser.test.cjs tests/plan-access.test.cjs
```

The backend baseline passed 236 tests. The revised suite passed 233. Tests for issuing new codes and quoting retired one-time orders were replaced by rejection, old-code, delayed callback and foreign-currency settlement fixtures. The original frontend subset passed 17 of 18. The regional test incorrectly required an expired monthly promotion while the current layout test explicitly required its absence. Both tests now check that monthly pricing has no promotional strike-through. Obsolete one-time checkout browser tests were replaced with checks for missing purchase links, recurring prices, FAQ parity and status-only recovery. Chrome scenarios use synthetic accounts and intercepted API responses. They cover region selection, billing periods, sign-in reconsent, management, cancellation and overflow at widths from 320 to 1920 px. No Google or payment provider credentials were used.
