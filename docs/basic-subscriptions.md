# Pro subscriptions

PayPal charges USD 3.99 monthly or USD 19.99 yearly. Razorpay charges INR 299 monthly or INR 1,999 yearly.
Eligible new subscribers receive one seven-day trial across providers, with 3 Extended
scans. Paid monthly periods reset to 10 Extended scans. Yearly periods reset
to 120. Unlimited standard scans and Deep Search last through confirmed access.
Subscription credits do not roll over. Existing packs retain their entitlements.
Pack sales have ended. See [historical payment handling](international-payments.md).

### International checkout

After sign-in and plan review, the pricing pages load PayPal’s subscription
buttons SDK with the public app ID returned by the authenticated status endpoint.
The only requested button is PayPal’s hosted debit or credit card button.
PayPal determines eligibility for each visit and may still require an account.
If the button is unavailable, the buyer can explicitly continue on PayPal’s
approval page. India uses the existing Razorpay checkout.

Both paths use the same server-created subscription ID. Consent and trial
eligibility are checked before creation. A failed or dismissed popup must never
start a second subscription. Check Manage Pro to resume an existing approval.
PayPal handles card details. Only verified provider status can activate access.

From `frontend`, run `node --test tests/paypal-card-subscriptions.test.cjs` for
the simulated browser flows. To verify guest access for a particular buyer,
distinguish the button being offered, completing approval without signing into
or creating a PayPal account, and a successful first charge after the trial.
See [PayPal’s subscription FAQ](https://www.paypal.com/in/cshelp/article/merchant-subscription-faqs-help289)
and [subscription buttons](https://developer.paypal.com/subscriptions/integrate/v5).

Provider plans are public IDs in backend/core/billing_catalog.json, scoped to
a hash of the merchant API client ID. Environment BASIC_*_PLAN_ID overrides
are optional. Credentials and webhook secrets remain in the service environment.
Checkout verifies the provider plan amount and frequency before creating a
subscription. Production requires persistent account storage and live credentials.

PayPal app Subscriptions was enabled and live plans created on 12 November 2026.
Existing PayPal webhook includes subscription lifecycle and sale events.
Razorpay live plan plan_Tz2E3sFSVc4DU4 charges INR 299 every month;
its existing webhook now includes all subscription events (12 events total).
Razorpay schedules end after 120 monthly or 10 yearly charges.

Manage Pro refreshes provider state and cancels billing immediately while
retaining confirmed access until the trial/paid period ends. Signed provider
webhooks independently update access. Browser callbacks alone cannot grant it.
Creation timeouts retain a reservation to prevent duplicate billable contracts.
Operators must reconcile such attempts against provider records before clearing
web/users/<uid>/subscription. Attempt bindings are under web/subscription_attempts.
Never delete a reservation until the provider confirms no live subscription.

Validation covers mocked provider lifecycle, ownership, concurrency, period rollover,
expiry, cancellation, free-trial reuse and legacy-credit compatibility tests.
No customer purchase or real automatic renewal was performed during release.
