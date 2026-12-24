# MyOSINT product measurement

## Consent and scope

On the MyOSINT homepage, pricing, Deep Search, cookie settings and interactive pages processed by the site variant, tool analytics starts off. The footer choice under **Tool analytics settings** stores only `yes` or `no` in `ms_tool_analytics_v1`. Clearing site data clears the preference. If storage is unavailable, a visitor can allow measurement on the current page. A change in another tab applies through the storage event. Withdrawal removes the analytics document. It does not erase previously transmitted data or existing cookies.

The original GA4 property and conversion destination are retained. The library generator applies the same tool preference to the link and citation worksheets. Read-only editorial pages retain their separate site analytics configuration. The Google advertising consent control is independent of this setting. The tool permission never grants ad storage, ad user data or personalization. The isolated document sets all three to denied. No new SDK, fingerprint, identifier, scan history, backend write or server cost was added.

Only an affirmative Analytics update permits product events. Global Privacy Control, Do Not Track, the GA opt-out flag, benchmark traffic and unrecognized addresses suppress measurement. The tag runs in an empty document so listeners for forms, outbound links, downloads and navigation cannot directly observe the product DOM. The existing bootstrap uses bounded campaign labels. No tag is loaded on a URL containing an arbitrary input, receipt or provider token. The empty document is same-origin and limits automatic event collection. The vendor still has same-origin privileges, so these protections depend on trusting its code.

The legacy attribution and billing modules still own their existing bounded referral data and checkout deduplication. Event payloads contain fixed tool, UI, subscription period, public plan and outcome categories. There are no customer, transaction or subscription identifiers, search text, findings, result links, filenames, payment credentials, exception messages or free-form analytics properties. Subscription conversion values represent advertised plan prices or zero for trials.

## Event map

Existing event names are retained so that each transition has one owner. Use event-scoped dimensions for `scan_tool`, `scan_scope`, `scan_outcome`, `coverage`, `error_category`, `result_action`, `entry_point`, `offer_surface`, `offer_kind`, `payment_provider`, `billing_interval`, `subscription_plan`, `subscription_phase` and `pricing_version`. Provider and interval can also be derived from the four public plan keys. Scope labels in the historical API differ from the UI. Both `quick` and `standard` correspond to Quick, `full` to Standard and `extended` to Extended. The new `coverage_selected` uses the displayed labels in lowercase.

| Stage | Events and interpretation |
| --- | --- |
| Entry | `homepage_view` or `pricing_viewed` once on a measured page. Exclude GA automatic page views from this denominator. Opting in mid-page counts the current page and later actions only. |
| Intent | `tool_selected` reflects a mode change. `coverage_selected` reflects a changed coverage control. `tool_cta_submit` and `scan_start` distinguish a submission from an actual start. A pre-request sign-in restriction can fail before `scan_start`. |
| Outcome | `scan_complete` separates complete and partial responses. `search_failed` records only bounded categories. Explicit cancellation is `search_cancelled`. Leaving the page or switching tools can interrupt tracking. |
| Review | `results_viewed` requires a visible completed report element. `result_action` counts the first export click, view change or detail interaction per rendered report and category. It does not prove a successful download. |
| Sister site | `site_check_click` counts a click on the BugSnaps website check link. `link_place` is `domain_lookup_result` or `footer`. The link address is fixed and never carries the domain that was looked up. |
| Example | `sample_report_link_clicked` tracks pricing entry. `sample_report_opened` records a direct anchor or interaction and `sample_report_completed` the first arrival at the last chapter, including direct jumps. |
| Google sign-in | `sign_up_start` counts Google sign-in attempts. A confirmed new account emits `sign_up` and a returning login emits `login`. Session restoration emits neither. `sign_in_cancelled` and `sign_in_failed` distinguish dismissals from errors. Group by `entry_point` and `error_category`. |
| Upgrade | `trial_offer_view` counts a rendered offer once per surface on a page. It does not establish visibility. `trial_offer_click` identifies existing tagged offers. Other pricing links use `pricing_link_click` with results, sample, navigation or other entry. |
| Billing | `subscription_billing_select` records an interval control. `payment_region_switched` reports the newly displayed provider. `trial_cta_clicked` indicates a trial review opened. `subscription_checkout_review` covers valid trial and paid reviews. `checkout_review_closed` covers closing a review before handoff. `subscription_checkout_submit` follows consent and eligibility checks. |
| Provider | `subscription_provider_handoff` means server checkout preparation returned. `payment_provider_opened` means a validated PayPal redirect was initiated or the Razorpay open call returned. Neither proves the provider UI loaded. `checkout_failed` is a local checkout exception. `payment_provider_failed` and `payment_provider_dismissed` distinguish Razorpay callbacks. Dismissal following a failure is deduplicated. PayPal abandonment is inferred from cohort outcomes. |
| Access | Existing `subscription_confirmed` with phase `trial` or `paid` requires a matching untracked, browser-initiated subscription and an active, provider-verified server response. A URL, CTA or checkout callback alone cannot activate it. `first_pro_feature_used` is the first completed Extended or Deep Search with the Pro account state on this page. It resets on navigation. `subscription_cancelled` follows confirmed cancellation of active renewal. |

## Dashboard definitions

Restrict the product dashboard to the MyOSINT host and opted-in traffic. Segment the review and provider steps by provider, period and `pricing_version = myosint_workspace_v1` where present. Use unique consenting browsers as an approximation of visitors. Use ordered session funnels for same-session measures. Avoid joining raw events to account, report or billing identifiers. Mark empty denominators unavailable. Review weekly trends and show sample sizes alongside percentages.

| Measure | Calculation |
| --- | --- |
| Visitor to search | Measured homepage visitors with a subsequent `scan_start` divided by measured homepage visitors. |
| Search completion | Terminal `scan_complete` events divided by `scan_start` events in the same tool and time window. Report partial responses separately. Exclude pre-start gate events from the denominator. |
| Search to signup | Signed-out search sessions followed by `sign_up` divided by signed-out search sessions. Exclude unknown authentication states. |
| Google completion | Measured sessions with a Google attempt followed by either `sign_up` or `login` divided by sessions with an attempt. Review cancellations, failures and missing outcomes separately. A closed tab or change in consent may leave no outcome. |
| Results to Pro | Sessions with `results_viewed` followed by a results pricing link or a tagged report offer click divided by sessions with `results_viewed`. Compare with the share using `result_action`. |
| Sample engagement | Sessions reaching `sample_report_completed` divided by sessions with `sample_report_opened`. Compare subsequent pricing engagement for sample and non-sample sessions. |
| Pricing to trial | Unique measured pricing visitors with a confirmed trial within seven days divided by unique measured pricing visitors in a mature cohort. |
| Authorization completion | Measured sessions initiating provider handoff that reach confirmed access within 24 hours divided by sessions initiating handoff. Use the checkout ledger for actual authorization rates. |
| Trial activation | Eligible trial reviews followed by a confirmed trial within 24 hours divided by eligible trial reviews. Use `trial_cta_clicked` for the client estimate and separate users whose later sign-in revealed ineligibility. |
| Trial to paid | In a restricted backend report, count distinct verified trials whose first nonzero recurring charge succeeded, divided by verified trials whose first billing date and retry window have elapsed. Compare monthly and annual cohorts separately. |
| Repeat use | Consenting browsers completing another search on a later day within 28 days divided by first-completing browsers with 28 days of follow-up. No new client identifiers are necessary. |
| Provider abandonment | For each provider, report the percentage of started checkouts without a verified authorization after 24 hours. Break out explicit failures and dismissals. Unobserved returns can inflate this proxy. |

A successful first search with few pricing clicks suggests weak differentiation or adequate free coverage. Views without a click suggest testing offer relevance. Drop-off between review and consent suggests reviewing terms or eligibility. Failure after handoff suggests provider friction. These hypotheses need validation against measured outcomes.

## Release checks and limits

Run `node --test tests/myosint-measurement.test.cjs tests/recommendation-analytics.test.cjs tests/conversion-events.test.cjs tests/subscriptions-browser.test.cjs` from the frontend source. The isolated browser test intercepts every request, supplies a local fake tag under the configured content security policy and checks both product events and excluded data. No account, live lookup, payment or analytics traffic is required.

Before release, inspect the real GA4 and Ads configuration using authorized test traffic. Disable unnecessary enhanced measurement, user-provided data, form, search, download, outbound and history tracking. Confirm manual page views, session attribution and Ads consent handling, including browser restrictions on framed tags. Review the policy text and preference scope with the owner. Monitoring of live dashboards, provider delivery and configuration changes is outside this implementation.

Opt-in, browser privacy, blocked scripts, long-running requests, redirect tokens and cross-device checkouts can all reduce or bias the observed sample. A protected return URL can postpone a verified browser conversion until a later clean visit to pricing. The client intentionally deduplicates the initial confirmation per subscription. A later trial renewal requires provider-verified billing records. No new backend dashboard, data warehouse, linkage or payment reporting system has been provisioned.
