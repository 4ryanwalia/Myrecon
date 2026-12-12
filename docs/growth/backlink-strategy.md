# MyOSINT editorial and referral strategy

## Baseline, 12 December 2026

Search Console Links had no report data. There is no verified referring-domain total or broken-backlink export. The public SubmitForBacklinks form redirects to sign-in. No authenticated submission count was established. A submission history, even if empty, would not establish a site's backlink count.

Direct checks found working links to the canonical homepage on the [source repository](https://github.com/4ryanwalia/Myrecon), the [Play listing](https://play.google.com/store/apps/details?id=com.Myrecon.osint&hl=en) and [BugSnaps About](https://bugsnaps.in/about). These are owned or affiliated references. Keep them separate from independent editorial citations. The Play support link uses the new host while a public description still referenced the old website and a privacy link points to the old host. Confirm the app-specific legal destination with its publisher before any store edit. AppBrain already has a [record for the same package](https://www.appbrain.com/app/osint-deep-username-search/com.Myrecon.osint). No duplicate listing is needed.

## Order of work after authorization

1. **Recover existing references.** Export Search Console Links for both verified sites when available. Match by actual source page and destination. Check redirects and final canonical in a browser. Suggest a correction only for stale, broken or inaccurate links with an equivalent destination. Skip unrelated categories and pages without an equivalent. Monitor [OSINT Framework #933](https://github.com/lockfale/OSINT-Framework/pull/933), which already reflects MyOSINT and was open at review. An open contribution does not count as a placement.
2. **Earn citations through the datasets.** Offer educators the distinction between observations and independent examples. Offer privacy writers the distinction between a public page and confirmed ownership. Point to the dated publication for scope and caveats, with the relevant CSV as optional evidence. Credit MyOSINT as the publisher evaluating its own product.
3. **Make the product findable in relevant directories.** Prioritize OSINT4ALL and AlternativeTo if no verified existing entry is found. Let editors choose the description, classification, link and timing. Use the [listing kit](product-listing-copy.md) after checking current terms and product state.
4. **Use founder channels for discussion.** Share one concrete question about explaining uncertainty or a tested UX improvement. Check for existing launches, founder participation and community eligibility. A product launch belongs on a day the maker can answer questions. No voting requests, paid links, exchanges, bulk posts or automatic outreach.
5. **Review performance after 30, 60 and 90 days.** Compare useful editorial mentions, unique referring sites, referral sessions, guide-to-tool activity, accepted submissions, corrections and publication quality. Recheck citations at six months. Do not assign ranking impact to an isolated placement.

## Public evidence pack

Direct HTTP reads on 12 December returned 200 for the [research hub](https://www.myosintapp.com/research/), [controlled study](https://www.myosintapp.com/blog/username-search-controlled-study-2026.html), [benchmark](https://www.myosintapp.com/blog/username-search-benchmark-research.html) and [benchmark JSON](https://www.myosintapp.com/data/username-benchmark.json). Rows below exclude the headers and matched the checked-out datasets. This verified accessibility and dimensions only.

| Asset | Best audience | Limitation to preserve |
|---|---|---|
| [105 observations](https://www.myosintapp.com/assets/downloads/username-controls-2026-11-01/checks.csv) | Instructors teaching evidence quality | 35 controls on eight platforms, three tools, 1 November 2026. Some outcomes were excluded or unresolved. |
| [600 observations](https://www.myosintapp.com/assets/downloads/username-http-status-controls-november-2026.csv) | Editors explaining why a responding page can mislead | Historical response data cannot establish ownership of any profile. |
| [660 paired observations](https://www.myosintapp.com/assets/downloads/username-tool-repeatability-november-2026.csv) | Data journalism and reproducibility readers | Repeated observations of the same controls are correlated. Avoid a general platform accuracy percentage. |

## Tracking

The [directory register](directory-submissions.md) is the initial status log. Keep later correspondence, contact data and search exports outside Git. After approval, record one row per destination with review date, source URL, target canonical, audience, affiliation, responsible owner, approval, submitted date, editor decision, publication URL and last link check. Verify each published href, HTTP destination and context before marking it live. Record link attributes separately and leave unverified indexing unknown.

Use the clean canonical for citations. If an approved launch channel permits tracking, a registered example is [Product Hunt](https://www.myosintapp.com/?utm_source=producthunt&utm_medium=referral&utm_campaign=myosint_launch). No personal tags. Review aggregate referral and downstream behavior with the [measurement plan](../analytics/measurement-plan.md). Filed, published, indexed and referred visits are separate states.
