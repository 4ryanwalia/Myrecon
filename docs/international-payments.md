# Earlier Buy Me a Coffee payments

New checkout requests are retired. The site no longer publishes the item URL or issues activation codes. An earlier order may still need a delayed payment notification. Preserve the existing server configuration for `BUYMEACOFFEE_ITEM_ID` and `BUYMEACOFFEE_WEBHOOK_SECRET`, the webhook at `/api/billing/buymeacoffee/webhook` and its two existing events, `extra_purchase.created` and `extra_purchase.updated`.

The pricing page can verify a previous purchase from the original browser session after sign-in. If a code is missing or incorrect, reconcile the provider order with the authenticated account. A screenshot alone is insufficient. Refunds and chargebacks retain the existing operator process. Do not revoke balances during the retirement.

## Data and contracts

Prior checkouts stored a hash of each activation code under
`/web/bmc_checkouts`, alongside UID, creation and expiry times. Paid purchases
are permanently bound to one UID under `/web/bmc_purchases`; paid credits use
the existing atomic grant and payment ledger. These server-only paths remain
under the existing `/web` client-deny rules. Codes are accepted only for purchases
made during their seven-day validity; delayed webhook retries remain valid.
Customer names/emails from Buy Me a Coffee payloads are not copied to MyRecon.
Only successful, live, unrefunded USD Shop purchases for the configured item
are considered. Donations and unrelated products do not grant access.

## Sources
- [Shop documentation](https://help.buymeacoffee.com/en/articles/9905719-a-complete-guide-on-buy-me-a-coffee-shop)
- [Webhook documentation](https://help.buymeacoffee.com/en/articles/15743173-how-to-setup-and-use-buy-me-a-coffee-webhooks)
- [Event schema](https://cdn.buymeacoffee.com/assets/integrations/bmc-webhooks-openapi.json)
