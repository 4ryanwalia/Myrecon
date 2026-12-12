# MyOSINT measurement plan

## Baseline on 12 December 2026

Search Console reported **Success** for the sitemap index with **167 discovered pages and 8 videos**. The indexing report was processing, Links had no data and no field performance data or complete 28-day search comparison was available. These counts describe sitemap discovery only. Do not infer indexed totals, ranking changes, backlink count, revenue or conversion rates from them. The shared website tag in the source is `G-3L8YYC6NKF`. Verify its actual destination and filter the web stream to **www.myosintapp.com** before making comparisons with the prior site. Keep Android app data separate.

A direct check of the 218 candidate canonical documents found 217 Google tag loaders and 217 instances of the restricted campaign list. The standalone /footprint experience is served from assets/footprint/index.html outside the existing tag installer. It remains untagged. Do not treat missing visits or actions there as zero. The browser fixtures cannot prove real collection on the tagged pages either.

## Collection and consent

The existing [privacy notice](https://www.myosintapp.com/privacy.html) describes separate advertising and Analytics controls. The site's Google ad consent control in `consent.js` reopens the advertising dialog. No confirmed Analytics grant was present in that code. No consent settings, payment records or provider integrations were changed.

- The Google tag continues to provide the single initial GA4 page view. Keep automatic duplicate history views, site search, form, outbound-click and download collection off in the stream if they would capture queries, report destinations or duplicate these metrics. Confirm the actual [page view settings](https://developers.google.com/analytics/devguides/collection/ga4/views) before release. This repository cannot prove console settings or delivery.
- New action measurements below require a positive [Analytics consent update](https://developers.google.com/tag-platform/security/guides/consent) in the page's Google tag queue. Have the approved consent manager set the appropriate default before configuration, then send an `analytics_storage` update after a choice, on subsequent pages with a valid stored choice and on withdrawal. An ad grant, a default, missing signals and a benchmark visit cannot enable the new events. No replay queue stores past actions. Test the actual connector on each navigation. Integrations that update consent only inside Tag Manager may not expose an update in the page queue.
- Unknown consent leaves the previously installed events unchanged. Explicit denial or the GA disable flag suppresses the site's custom event function. Provider-managed tags and cookies need their own configuration and review. Never manually force a grant to collect production data. No new banner, storage identifier, analytics endpoint or tracking vendor was added.
- Only fixed categories, public canonical paths, static titles and referrer origins are used for custom events. The initial page view retains only pre-approved labels for `utm_source`, `utm_medium` and `utm_campaign` in `frontend/scripts/install-google-tag.js`. Raw campaign terms, content, click IDs and unrelated fields are removed from that configured URL. This can reduce ad attribution. Subscription IDs stay in the checkout's existing local deduplication store and billing requests. They are no longer sent to GA or Ads. Trial conversion value is zero. A successful trial authorization is not collected revenue.
- Verify with synthetic data in an isolated preview, mock the providers and inspect the tag queue and actual network payloads separately. Check an unknown choice, grant, denial, renewal and withdrawal. Include URLs with dummy queries, fragments, callback parameters and an unknown path. Confirm no search input, result content, target link text, account, payment ID or sensitive query is transmitted. Block third-party collection in routine automation. Use the benchmark flag `?mr_benchmark=1` to suppress instrumented visitor events during other QA.
- From `frontend` run `node --test tests/recommendation-analytics.test.cjs tests/conversion-events.test.cjs tests/subscriptions-browser.test.cjs tests/app-nudge.test.cjs`. Local checks passed 25 of 25, including mocked Chrome billing and withdrawal. These test code paths and emitted payloads, not live reporting.

## Events and denominators

Custom events use the existing bounded AI source and attribution-method fields. In GA4 register low-cardinality dimensions only when needed. Do not sum overlapping stages. Use an ordered session funnel within the same host, consent cohort and device segment. Compare verified billings separately.

| Event | Trigger and allowed parameters | Counting and interpretation |
|---|---|---|
| `page_view` | Initial Google configuration, page path / or /pricing | One existing page-view mechanism. Use distinct sessions on each path. Exclude return visits to checkout when evaluating first-time pricing visits where possible. |
| `ai_referred_visit` | Recognized referral host or registered source label | Once per tracked AI entrance, 30-minute same-tab inactivity expiry. No evidence of AI citation without separate review. |
| `tool_cta_submit` | Primary submit or supported landing form, scan_tool and cta_surface | UI intent only. A single action can also start a scan. |
| `scan_start` **new** | Dispatch in the main tool or Deep Search after local validation, scan_tool, scan_scope, signed_in | One per request attempt before stream reconnect. Username and Deep Search distinguish guests. Other sign-in states are unknown. |
| `scan_complete` | Terminal result, scan_tool, scan_scope, scan_outcome | One terminal event, separate partial and complete. No interrupted streams or restored reports. |
| `sign_up_start` **new** and `sign_up` | Shared Google entry and Firebase-confirmed new account respectively, method Google | Sign-in also serves returning visitors. Popup fallback is one attempt. Count new accounts only on isNewUser. |
| `trial_offer_view` and `trial_offer_click` | Known offer_surface. Views include signed_in and offer_kind | One view per surface per document. Marked clicks take precedence over generic pricing links. |
| `pricing_link_click` **new** | Other internal links to /pricing | Includes navigation, separate from upgrade offers. |
| `subscription_billing_select` | Explicit monthly or yearly switch, subscription_plan | Count one final period per checkout using the submitted plan. A default choice can bypass this switch. |
| `subscription_checkout_review`, `subscription_checkout_submit`, `subscription_provider_handoff` | Plan dialog, accepted checkout request, provider checkout created or resumed. subscription_plan and pricing_version | Distinct stages. Normalize monthly/yearly and inr_monthly/inr_yearly for period mix. A provider response alone is not revenue. |
| `subscription_confirmed` and Ads `conversion` | Same browser pending checkout and matching active or authenticated subscription. Plan, amount and currency. With consent the **new** subscription_phase dimension separates trial and paid. | Count trial starts as confirmed trial phase. Count once locally per subscription, last 20 remembered. No return-query-only success. GA and Ads represent the same action. Cross-device returns and blocked storage can undercount. Trial-to-paid transitions are checked in reconciled billing records. |
| `subscription_cancelled` **new** | Active plan, matching confirmed cancellation response, subscription_plan | Excludes closing an unfinished checkout. Provider-side cancellations require reconciliation. |
| `android_app_click` **new**, `app_nudge_click` | App page or official Play destination, plus existing nudge platform | The nudge emits only its own event. Count outbound Play clicks separately from visits to the app page. Neither confirms an install. |
| `guide_to_tool` **new** | Blog or guide link to a recognized tool, destination category | One delegated click. Confirm onward engagement via a subsequent scan_start. |
| `research_download_click` **new** | Recognized benchmark JSON, controls, repeatability or HTTP-status dataset link | One click per action. No assumption of successful transfer, readership or citation. |

## Search Console workflow

1. Select the domain property for myosintapp.com. If absent, have a verified owner grant access or use [DNS ownership verification](https://support.google.com/webmasters/answer/9008080?hl=en). Preserve existing verification records. Inspect the canonical HTTPS host separately when comparing against other hostnames.
2. Review the [Sitemaps report](https://support.google.com/webmasters/answer/7451001?hl=en) for https://www.myosintapp.com/sitemap-index.xml and its children. Record last read, errors and counts. Submit only if missing and authorized. Avoid duplicate submissions. In Page indexing filter by sitemap, compare submitted and indexed URLs, sample blocked, duplicate, redirected, discovered and crawled exclusions. Inspect declared and Google-selected canonical and rendered HTML. Check host availability and errors in Crawl stats. In Core Web Vitals separate mobile and desktop URL groups and field availability.
3. In [Search results](https://support.google.com/webmasters/answer/7576553?hl=en) choose Web, end on the latest fully processed date D, compare D−27 through D against D−55 through D−28 inclusive. Record date boundaries and source time zone. Save aggregate totals before filtering, then split queries using case-insensitive `my[ ._-]*osint(app)?|my[ ._-]*recon` and its exclusion. Review ambiguous terms manually. Anonymized queries can make filtered totals differ.
4. Compare query × canonical page, device, country and search appearance independently. Prioritize non-branded queries averaging positions 5–20 with material impressions, low CTR relative to like pages at similar positions or falling clicks. Review alternate URLs by actual intent before consolidating. Keep cohorts stable and flag seasonal effects, deployment dates and missing days.
5. Restrict exports to authorized storage outside Git. Report totals, date coverage, definitions and gaps only. Do not paste raw search queries, payment records or individual identifiers into shared reports.

## Reusable scorecard

Copy for each review. Record capture date, source time zone, baseline and evaluation windows, release date, consent coverage, numerators and denominators. A dash is unmeasured. Set a numeric target after collecting a valid baseline. No projections are justified yet.

| Metric | Verified baseline | Target | Actual | Direction and review window | Measurement date | Source and limits |
|---|---|---|---|---|---|---|
| Sitemap discovery | 167 pages, 8 videos | Reconcile with deployed sitemap | — | Monitor each read | 2026-12-12 | Search Console, discovery only |
| Indexed submitted canonicals | — | — | — | Increase, 2–8 weeks | — | Page indexing, allow processing time |
| Organic impressions, clicks, CTR and non-branded clicks | — | — | — | Increase, 2–6 weeks | — | Search Console, clicks divided by impressions |
| Average position and top 3 / top 10 high-intent queries | — | — | — | Lower position number and more visible queries, 4–12 weeks | — | Fixed query panel, average position proxy |
| Guest starts and completed searches | — | — | — | Increase, 1–2 weeks | — | Guest username starts per observed home session, ordered completions per start session. Guest-only denominator needs separate guest exposure data. |
| Signup conversion | — | — | — | Increase, 1–2 weeks | — | New account sessions per Google start session, includes returning attempts |
| Pricing conversion and annual selection | — | — | — | Increase, 2–6 weeks | — | Confirmed sessions after pricing visits, annual submits per submit session. Check paid mix in billing. |
| Trial adoption, trial-to-paid and paid conversion | — | — | — | Increase, 2–6 weeks | — | Confirmed trials per eligible checkout, first payments per matured trial cohort, first paid orders per checkout cohort. Use backend trial records and settled provider aggregates. |
| MRR and ARR | — | — | — | Increase, monthly | — | Active paid recurring amounts normalized to month, yearly divided by 12. ARR equals 12 × MRR. Separate currencies, exclude free trials, packs and nonrenewing contracts. |
| Referring domains, editorial links, citations, referral traffic | — | — | — | Increase, 1–6 months | — | Search Console Links, manual review, GA4 referral sessions. Samples can lag. |
| Mobile engagement, guide → tool and tool completion | — | — | — | Increase, 1–8 weeks | — | Engaged mobile sessions and ordered events by content cluster |
| LCP, INP, CLS at p75 | — | ≤2.5 s, ≤200 ms, ≤0.1 | — | Decrease, inspect lab immediately and field after 28 days | — | Field reports when eligible. Keep local lab metrics separate. |
