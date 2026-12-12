# MyOSINT baseline • 12 December 2026

## What the public site served

On HTTPS the [homepage](https://www.myosintapp.com/) used **MyOSINT | Official Website and Username Search**. Its description read “MyOSINTApp.com is the official website for MyOSINT. Search public usernames, check email breaches and explore your digital footprint on the web or Android.” A small keyword line and two rotating lines shared the H1. The headline had a pause control but its accessible content differed from the large visible message. The Android and About paths already communicated ownership.

Direct HTTP GET checks of the public [sitemap](https://www.myosintapp.com/sitemap.xml) and [index](https://www.myosintapp.com/sitemap-index.xml) distinguished 218 page locations from nested image locations. All 218 HTML locations served 200 with one matching canonical and one H1. The homepage advertised Brotli compression, revalidation and a large image preview. HTTP apex redirected twice through HTTPS apex to secure www. HTTPS apex, HTTP www, /index.html, /pricing.html, /pricing/, /blog and /username-checker resolved to their intended page. A made-up page returned 404 and a campaign URL retained a clean canonical. The extra apex hop is upstream of the app. Avoid speculative host redirects in shared configuration.

A fresh MyOSINT build had an outdated child date in the sitemap index for /vs/, missing Open Graph tags on /footprint, and a password link pointing at an unsupported fragment. The branding pass modified downloadable evidence covered by SHA256SUMS.txt. The [pricing page](https://www.myosintapp.com/pricing) and service both had paths to one-time sales. Retire initiation separately from customer settlement. Baseline mobile Quick button top was 755 CSS px at width 390 and 808 at 320.

## Search Console, domain property myosintapp.com

The [sitemap report](https://search.google.com/search-console/sitemaps?resource_id=sc-domain%3Amyosintapp.com) showed Success on 12 December, with 167 discovered pages and 8 videos. This is a submission snapshot. Page indexing was processing. Links reported zero and no rows for both internal and external links, including links we could directly observe. Do not infer a backlink total. Core Web Vitals showed insufficient usage on desktop and mobile for the last 90 days, last updated 10 December.

[Web performance](https://search.google.com/search-console/performance/search-analytics?resource_id=sc-domain%3Amyosintapp.com) had no complete 28-day history. The refreshed preliminary 24-hour view covering 11–12 December showed 25 impressions, 0 clicks, 0% CTR and average position 39.9. Desktop contributed 16 impressions and mobile 9. The US had 6, Australia 3 and four countries had 2 each. Search appearance had no rows. The leading page was reverse username lookup with 4 impressions at 48.0. The home URL had 1 at 18.0. The apps article had 2 at 8.0.

| Visible sample | Category | Impressions | Average position |
|---|---|---:|---:|
| myosint | Branded | 2 | 9.5 |
| osint apps android | Non-branded | 1 | 9.0 |
| free username search | Non-branded | 1 | 18.0 |
| username search | Non-branded | 2 | 50.0 |
| data breach monitoring | Non-branded | 2 | 53.0 |

These are selected rows from a preliminary period. Neither aggregate branded share nor query-to-page competition can be inferred. Sample size precludes a forecast. Recheck after two complete periods. No changes to Search Console were made.

## Source and build path

- Base revision 8636240a. Node scripts in frontend/package.json generate static pages from handwritten HTML, content/blog, discovery and other templates. build-site.js restores the hand-authored homepage, then runs link, Markdown, llms and sitemap generation. site-variant.js filters and brands the output. optimize-assets.js uses esbuild and content hashes, then localize-photos.js replaces supported remote photo URLs. The build rewrites the staging tree. Vercel uses frontend/vercel.json for paths, headers and rewrites.
- The shared CSS, homepage tab interface, app.js, account.js and payment scripts drive interaction after initial HTML. The Flask service in backend/app.py calls plan, subscription, PayPal and legacy receipt code. The product’s Android, CLI and desktop code share compatibility concerns. Preserve client API and auth contracts. Use controlled fixtures for billing.
- The inline Google tag and recommendation-analytics.js required a privacy review before adding events. VibeSEO and SubmitForBacklinks were absent from available connected tools and searches. No active project, credit balance, submission count or metrics were assumed. ChatGPT Space returned an empty list. A Google Analytics dashboard opened without a verifiable property attribution during the session. No GA4 totals are used.

## Reproduction

The fresh source run of npm run test:seo passed 77/79. Both failures involved links to Markdown built later. The full Node suite passed 300 of 309 with 8 failures and 1 skip. Failures involved an incomplete email form fixture, generated Markdown (three), historical article fixtures (three) and an expired price presentation (one). The full Python suite passed 1,518, skipped 11 and failed one rate-limit assertion. Full production build in an isolated staging copy with SITE_VARIANT=myosint succeeded. See the [technical report](seo-technical-validation.md) and [performance report](performance-report.md) for post-change evidence and limitations.
