# MyOSINT technical validation

**12 December 2026.** These are local release checks against the MyOSINT edition built from 8636240a plus the branch changes. [Production baseline](seo-audit-before.md) records independent read-only HTTP and Search Console observations. No production checkout or account changes were made.

## Publication checks

| Gate | Evidence in the candidate |
|---|---|
| Inventory | The aggregate sitemap equals the union of eight nonempty child maps. There are 218 unique page locations. Core has 41, blog 62, breaches 70, find 3, guides 31, privacy 1, videos 9 and vs 1. Nested image locations are excluded from the page count. |
| Serving and privacy | Every page resolves to a built document via the path or hosting rewrites. There are no sitemap redirect sources, alternate hosts, parameters, fragments, private routes or HTML noindex conflicts in this inventory. API and worker-console disallows and the public sitemap declaration remain in robots.txt. The public test fixtures use no customer records. |
| Freshness | The index uses the maximum retained date per child, including the corrected comparison map. No future dates or conflicting child dates were found. Fifteen entries have no reliable date in the history-free staging copy. Their dates are omitted. A production build with Git history can supply different source dates. |
| Metadata | All 218 have language, one H1, a distinct title and description, a single matching canonical, Open Graph title, description, URL and image plus an X card type. The homepage title, description, coverage, social fields and PNG dimensions of 1200 × 630 agree. /footprint gained missing previews. |
| Links | 15,531 same-host anchors checked, including repeats. No missing files, broken local destinations, invalid checked section IDs, redirect hops, or orphan pages. Each canonical page is within two links of home. The old password fragment now targets the visible control. [Link analysis](seo-internal-linking.md) describes the counting rules. |
| Page semantics | 188 pages with at least 900 words all have H2s. 186 have IDs on every H2. Five title pairs share substantial wording. Four involve distinct breach records and one involves related account articles. No exact duplicate titles or descriptions, or pages below the audit's 300-word threshold. Word count does not establish content quality. |
| Structured data | JSON-LD parsed across the inventory. Selected required-field checks cover applications, articles, datasets, breadcrumb lists, organizations, site and FAQs. Observed 204 breadcrumb lists, 137 Articles, 119 FAQPages, 12 WebApplications, 9 VideoObjects, 5 Datasets, 2 SoftwareApplications, 1 MobileApplication and 1 Person. Home publisher IDs, service description, WebPage title, pricing FAQ parity and all four subscription price/currency/duration combinations passed targeted checks. |
| Research and discovery | All five pinned SHA-256 digests match after branding. Both llms.txt and llm.txt contain the same text. Same-host Markdown links in the discovery files resolve. The original observations and older publisher names remain in the historical data. No crawler access policy change or AI citation guarantee. |

[The Python validator](../frontend/tests/validate_myosint.py) walks built markup and sitemaps. [The secondary audit](../frontend/scripts/seo-audit.js) reports editorial heuristics such as title similarity. Validation does not emulate all edge rules, render every external embed, assess every schema property, establish rich-result eligibility or show Google’s selected canonical. The separate HTTP check found all 218 currently published page URLs returned 200 with the expected canonical and H1. The full aggregate sitemap URL sets also match exactly. An independent check of all 218 candidate pages found no direct shop link or one-time Buy Me a Coffee initiation URL. All changed content, response headers and deployed cache behavior still need a post-release check.

## Regression tests

| Scope | Baseline | Candidate and interpretation |
|---|---|---|
| MyOSINT production build | Passed | Passed in a disposable copy. Final inventory was checked after variant filtering, asset optimization and image localization. |
| Node suite | 300 passed, 8 failed, 1 skipped | 305 passed, 0 failed, 1 skipped. The opt-in MyRecon live-site probe did not run. Direct public checks used MyOSINT. |
| SEO subset | 77 passed, 2 failed | 81 passed. Generated public Markdown was prepared before the final source run. |
| Backend suite | 1,518 passed, 1 failed, 11 skipped | 1,515 passed, 1 failed, 11 skipped in each of three candidate runs. See the open issue below. |
| Backend billing, subscriptions and accounts | 236 passed | 233 passed. Tests for creating retired products were replaced with refusal and earlier-purchase cases. |
| Frontend billing | 17 of 18 passed | 11 of 11 current cases passed. The separate optimized build passed all three retirement checks. |
| Analytics and related browser checks | No comparable subset recorded | 25 of 25 passed, including synthetic consent, withdrawal, redaction, deduplication, app links and billing interactions. |
| Browser journeys | See [measurements](performance-report.md) | Guest access and profile input scripts both passed on the optimized edition. Two guest cards remain visible, gated actions still require sign-in and synthetic signed-in results update. Paste, ambiguity, cancellation and duplicate handling passed. |
| Responsive checks | Nine routes at ten widths | All 90 candidate combinations passed overflow checks. The smoke test reported no uncaught page errors, unexpected error responses or captured console errors. Provider responses were simulated. |

These suites overlap and have changed case counts. Do not sum the rows. The baseline lacked ignored public Markdown in a fresh source tree. Other fixes included a missing DOM method in a form fixture, a stale promotion assertion and publication expectations. Ten original articles still have their original paths. The tests follow the other two permanent migrations from /blog/top-10-osint-tools.html and /blog/reverse-username-search.html to /blog/best-free-osint-tools-for-investigators.html and /reverse-username-lookup.html respectively. All twelve original videos and their captions are checked separately from the nine canonical video pages. The retired purchase scripts have been replaced with tests for the active catalog, inaccessible initiation and historical settlement.

**Open test issue.** The baseline failed test_direct_caller_cannot_invent_buckets in test_ratelimit_endtoend.py. The first two full candidate runs failed test_cloudflare_header_wins_over_forged_chain in that module. A standalone rerun of the entire module passed all 20 tests. The last full run, after the browser checks finished, failed test_direct_caller_cannot_invent_buckets again, the same case as the baseline. Cause and suite dependence are unresolved. No related service logic or test thresholds were altered. Recheck in the release environment before rollout. The full backend suite remains non-green.

## Reproduction

Use isolated copies. The build rewrites static sources in place. Keep a clean checkout with Git history for source tests and use separate build copies of both revisions for comparison. Use the project's normal Python test dependencies, Node dependencies and an installed Chrome or CHROME_PATH. Do not copy live environment files. Run the following at the repository root for the backend.

```powershell
python -m pytest backend/tests -q --disable-warnings --tb=short
python -m pytest backend/tests/test_ratelimit_endtoend.py -q --disable-warnings --tb=short
```

In the disposable source checkout, from frontend, prepare public companions before running link tests.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
node -e "require('./scripts/build-public-markdown').buildPublicMarkdown(process.cwd())"
npm run test:seo
node --test --test-concurrency=2 tests/*.test.cjs tests/*.test.mjs
```

In each separate build copy, from frontend, install dependencies and run the production pipeline. Run candidate checks from the built candidate frontend. Use a new output directory outside the built trees. The baseline copy only needs the production build. The Chrome harness in the candidate can serve either tree.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
$env:SITE_VARIANT = 'myosint'
npm run build
node scripts/seo-audit.js
python tests/validate_myosint.py .
node --test tests/pricing-retirement.test.cjs
node tests/guest-access-browser.cjs
node tests/profile-input-browser.cjs
node tests/myosint-layout.cjs . ../../release-proof
node tests/myosint-layout.cjs ../../base/frontend ../../base-proof "--baseline"
node tests/myosint-layout.cjs . ../../pair-proof "--compare" ../../base/frontend
```

## Release controls

1. Reconcile the shared backend scope with the release owner. Confirm the earlier item ID, webhook verification, outstanding capture, ledgers and subscription settings remain available. Recheck the open full-suite failure. Use provider test environments for any authorized integration rehearsal.
2. Once authorized, release the server-side retirement before the site updates. Check disabled capability flags, retired endpoints, previous balance visibility and recurring checkout review. A UI rollback must keep new pack initiation off. Confirm the external storefront separately. See [pricing](pricing-changes.md).
3. Build with the intended variant, invalidate stale public assets and inspect live desktop and mobile HTML, social metadata, sitemaps, robots, redirect samples, caching and research digests. Check the other shared client for billing compatibility. Keep private responses out of reports.
4. Verify the host-specific analytics property, consent updates and network payloads in an approved environment. Use [measurement controls](analytics/measurement-plan.md). Real provider authorization, physical Android, desktop and CLI clients, human screen-reader use, field vitals and Google indexing were outside the automated evidence.
