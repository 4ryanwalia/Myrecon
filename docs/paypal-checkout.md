# Legacy PayPal pack settlement

New one-time orders and quotes are closed. Recurring subscriptions share their provider configuration with existing order confirmation. Keep the live server settings and webhook registration in place, including subscription lifecycle and sale events, `CHECKOUT.ORDER.APPROVED` and `PAYMENT.CAPTURE.COMPLETED`. See [Pro subscriptions](basic-subscriptions.md) for current billing choices.

## Reconciliation

- PayPal verifies the signature. The server independently retrieves each known order before granting any credits. Existing captures still require the original owner, currency, amount and binding.
- Returns, query parameters, emails and screenshots cannot prove payment. A pending or failed capture grants no access. Contact support with the original payment reference if settlement is delayed.
- Refunds and chargebacks require operator handling. Automatic revocation is
  outside this checkout integration. Review the provider record and scan usage
  before adjusting access. Pending purchases should be reconciled from PayPal
  if webhook retries are exhausted.

Server-only order records live under `/web/paypal_orders/<environment>/<order>`
with UID, random binding and grant status. PayPal customer emails/names are not
copied to MyRecon. The existing atomic entitlement/payment ledger prevents
double grants and remains safe across database retries.

## References

[Orders capture](https://developer.paypal.com/api/orders/v2/orders-capture),
[Webhook signature verification](https://developer.paypal.com/api/webhooks/v1/verify-webhook-signature).
