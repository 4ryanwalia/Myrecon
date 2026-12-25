# Pro subscriptions

PayPal charges USD 3.99 monthly or USD 22.99 yearly. Razorpay charges INR 399 monthly or INR 2,299 yearly.
Eligible new subscribers receive one three-day trial across providers. Standard,
Extended and Deep Search are unlimited through the trial and confirmed access.
Existing packs retain their credits, which are not spent while Pro is active.
Two Extended scans can run at once per account (`EXTENDED_AT_ONCE`), because all
visitors share `SCAN_JOB_LIMIT` slots. Pack sales have ended. See [historical payment handling](international-payments.md).

Subscriptions sold before 15 December 2026 (USD 19.99 yearly, INR 299 monthly,
INR 1,999 yearly) keep renewing at their own price. Each subscription record
stores the amount it was sold at; records without one use LEGACY_AMOUNTS. Never
deactivate or reprice an old provider plan: live subscriptions reference it.

### Failed payments

PayPal charges a failed payment again after 5 and 10 days, then counts one
failure and suspends the subscription. That limit comes from the live plans.
The missed month is never added to a later charge. Pro is off until a payment
succeeds. Cancelling, or buying a pass, ends the retries.

Checkouts opened from 23 to 26 December 2026 overrode the plan to allow two
failures on monthly subscriptions. No buyer approved one in that time, so the
override was removed. Do not add a `plan` object to the checkout again without
testing it with a PayPal account that is not the seller's.

If you collect an unpaid balance from the PayPal dashboard, that payment gives
the customer its month even while PayPal still shows the subscription as paused.
Razorpay runs its own retries and has no setting for them.

### One-time passes

`POST /api/billing/pass` sells 30 days or 365 days at the same two prices, paid
at once, with no trial and no renewal. PayPal uses an Orders v2 checkout that
asks for the card page first; Razorpay uses a normal order. Passes are refused
while a subscription is renewing, and a subscription is refused while a pass is
active. The return page and webhooks share one idempotent grant.

PayPal shows card payment without an account only when "PayPal account optional"
is on in the merchant's Website Payment Preferences, and it still decides per buyer.
The webhook must include CHECKOUT.ORDER.APPROVED and PAYMENT.CAPTURE.COMPLETED.

### International checkout

After sign-in and plan review, the pricing pages load PayPal’s subscription
buttons SDK with the public app ID returned by the authenticated status endpoint.
The review always shows “Continue to PayPal”, and PayPal’s hosted debit or credit
card button appears below it when PayPal offers one. Never hide the first button:
from 14 to 21 December 2026 only the card button was shown and trials fell from
about one a day to two in eight days. PayPal determines eligibility for each visit and may still require an account.
The PayPal button does not wait for the card check. India uses the existing Razorpay checkout.

Each checkout stores the `site` it started on (`myrecon.xyz`, `myosintapp.com` or
`unknown`) in the user, subscription and PayPal order records, and in the notes
of a Razorpay pass order.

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
a hash of the merchant API client ID, and named by price and trial length. A plan
that is missing is created on the first checkout, then verified and remembered.
Environment BILLING_PLAN_* overrides are optional. Credentials and webhook secrets remain in the service environment.
Checkout verifies the provider plan amount and frequency before creating a
subscription. Production requires persistent account storage and live credentials.

PayPal app Subscriptions was enabled and live plans created on 12 November 2026.
Existing PayPal webhook includes subscription lifecycle and sale events.
Razorpay live plan plan_Tz2E3sFSVc4DU4 is the old INR 299 monthly plan;
the account's existing webhook now includes all subscription events (12 events total).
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
