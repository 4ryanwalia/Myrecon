# Internal links and reading paths

## Decisions

The old article footer offered the same four actions regardless of the question. A breach story and a username study had identical onward choices. The MyOSINT edition now uses one next step and up to three articles sharing the same category or subject group. There is no unrelated fallback to fill space. The guide hub remains the fallback for unclassified subjects. Shared navigation and footer links continue to provide broader discovery.

| Starting point | Next useful step | Reason |
|---|---|---|
| Home | Username form, sample search and research | A visitor can try a fictional example or learn how to judge a match before using their own information. |
| Username checker | Study results, handle availability and reuse | Distinguish a public response from ownership or registration availability. |
| Reverse lookup | Saved-address explanation and privacy guide | A renamed profile may make an old URL misleading. |
| Account cleanup articles | /footprint | Review activity associated with a handle the reader used. |
| Email and breach articles | /guides/check-email-data-breach.html | Review an address the reader owns and proceed to response guidance. |
| Account security articles | /guides/see-devices-signed-in-to-your-account.html | Give a concrete account protection step. |
| Published studies | /research/ and pinned downloads | Preserve provenance and allow readers to check the denominators. |
| Introductory tools and education | /free-osint-tool.html | Select a check by question before opening a tool. |

## Verification

Count rendered same-host anchors on sitemap pages, including shared navigation. Collapse multiple links from one source to one destination when computing inbound pages. Exclude self-links. Traverse from the homepage using the shortest path to each destination. Treat fragment-based tool selection separately from ordinary heading IDs. The app intentionally rejects password query handoffs, so a legacy password link now points directly to the visible tab without prefilling anything.

| Measure | Baseline | Candidate |
|---|---:|---:|
| Sitemap pages | 218 | 218 |
| Same-site anchors checked, including repetitions | 15,720 | 15,531 |
| Pages with no inbound links | 0 | 0 |
| Pages with just one inbound page | 0 | 0 |
| Maximum shortest path from home | 2 | 2 |

The candidate reaches 46 pages directly and another 171 in two steps. The research index receives links from 11 pages, the repeatability article from 19 and the controlled study from 15. The email guide receives 50. These totals include navigation. They do not measure reader activity or Google’s crawl frequency. The 204 BreadcrumbList objects describe page hierarchy where present. The validator checks for empty lists.

The release tests are in [technical validation](seo-technical-validation.md). The category mapping lives in [editorial-links.js](../frontend/scripts/site-variants/myosint/editorial-links.js). Recheck new categories before publication. Compare guide-to-tool events with consented guide views by cluster and watch for a decline in successful searches after a click.
