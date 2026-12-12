# MyOSINT implementation checklist

**12 December 2026 · local release review.** Work on codex/myosint-growth-1212 started from origin/main at 8636240a. The original checkout had 532 changes and remains untouched. CONTRIBUTING.md asks for synthetic fixtures, backend tests and desktop/mobile checks. The deployment build rewrites its inputs, so each comparison uses a disposable build tree.

A checked item describes completed work within this repository or the named observation. It does not mean the candidate is live. Begin with the [before audit](seo-audit-before.md), [after audit](seo-audit-after.md) and [report](seo-final-report.md).

## Work by priority and phase

- [x] **P0 · 1** Inspect the site, generators, service, tests, hosting rules, repository state and integration availability. Capture public GET, Search Console, local build, lab and test baselines.
- [x] **P0 · 4** Remove active Buy Me a Coffee and other one-time Extended offers, buttons, catalog configuration and checkout issuance. Retain earlier payment handling, status, credits, refunds, trial, existing subscribers and regional prices. Verify subscription selection, consent, management, annual calculation and schema with fixtures. See [billing changes](pricing-changes.md).
- [x] **P1 · 2–3** Give the MyOSINT homepage a static heading, task-led title, access-specific description, matching previews and publisher data. Preserve the palette, free tier, mode defaults and coverage. Test keyboard, guest and synthetic signed-in paths. The main changes are in frontend/scripts/site-variant.js, its MyOSINT assets and frontend/assets/js/app.js.
- [x] **P1 · 7** Audit canonical inventory, HTTP responses, title and description duplication, child sitemaps, crawler access, links, fragments, publisher and offer data. Correct generation and add repeatable checks in frontend/tests/validate_myosint.py. [Technical validation](seo-technical-validation.md) details the scope.
- [x] **P2 · 5–6** Group intent, review overlap and assign priority pages. Separate the few observed queries from unverified opportunities in the [keyword map](seo-keyword-map.md).
- [x] **P2 · 8 and 16** Compare nine routes on ten widths. Improve primary action placement, tab targets, focus, error handling, motion and initial layout stability. Investigate higher local paint times. Retain the measured increases in the [performance report](performance-report.md).
- [x] **P2 · 9–10** Improve existing introductions, page distinctions and article next steps. Check paths back to tools, guides and studies. See [content strategy](seo-content-strategy.md) and [internal links](seo-internal-linking.md).
- [x] **P2 · 11, 14 and 15** Improve citation instructions, study limits, text-backed charts, author paths and published downloads. Verify checksums, site identity, organization, FAQ, crawler policy and discovery files. Keep source records and existing public URLs.
- [x] **P3 · 12** Prepare a [referral strategy](growth/backlink-strategy.md), [submission register](growth/directory-submissions.md), [listing copy](growth/product-listing-copy.md) and [editorial drafts](growth/outreach-templates.md). Keep everything unsent.
- [x] **P3 · 13 and 18** Check available integrations and domain reports. Implement consent-gated aggregate events and tighter URL and identifier filtering. Test with fixtures. Define KPI windows and limitations in the [measurement plan](analytics/measurement-plan.md).
- [x] **P3 · 19** Write the [first month](growth/30-day-roadmap.md) and [90-day review](growth/90-day-roadmap.md). Use a verified release date as day zero.
- [x] **Engineering · 17** Run fresh builds, source checks, optimized output validation and browser journeys. Correct introduced issues and stale fixtures. Record the full backend run separately from the clean focused billing and module reruns.
- [x] **Delivery · 20–21** Review staged scope, documentation and validation evidence. Deliver the requested reports, mobile and desktop comparisons, source paths and release limitations.

## Verification and remaining work

- **Verified on production before these changes** — 218 sitemap HTML URLs returned 200, page identity and pricing were checked, and the domain property reported a successful sitemap read. Search performance was preliminary. This is the only live release covered here.
- **Implemented and verified locally** — The candidate build, 81 SEO checks, 305 passing Node tests with one skip, guest and subscription fixtures, 15,531 same-host links and 90 candidate layout checks. The [test record](seo-technical-validation.md) retains the full-suite backend exception.
- [ ] **Awaiting release authorization** — Review the shared service change and full-suite evidence, then deploy and verify the public build and API together. Check live sign-in, device clients, provider integrations, hosted shop item availability and the five original file digests. No live charge is part of this release review.
- [ ] **Awaiting integration access or configuration** — Verify the correct GA4 host stream and approved Analytics consent path. VibeSEO and SubmitForBacklinks were unavailable through connected tools. No Space project was returned. Reuse the search and editorial registers when access exists.
- [ ] **Awaiting publication authorization** — Recheck each listing, avoid duplicates, and submit only approved material. Preserve the separation of independent editorial decisions from publisher claims.
- [ ] **Awaiting data** — Review Google-selected canonicals, exclusions, field vitals, query and conversion cohorts, referring domains, citations and reconciled paid revenue after release. No outcome is forecast from the preliminary data.
