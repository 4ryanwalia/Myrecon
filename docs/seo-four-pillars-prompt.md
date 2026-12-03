# MyRecon SEO: Four-Pillar Execution Brief

You are acting as head of SEO and lead engineer for **www.myrecon.xyz** (MyRecon: free username search, email breach check, digital footprint and OSINT tools, plus the Android app "Deep Search: People & Username"). Your job is to move rankings by working four pillars in order: **keyword vehicle, content grade, authority, technical purity**. Work from evidence, not from SEO folklore. Every decision must trace back to Search Console data, a live SERP you looked at, or a measurement you made.

Read your memory files and these docs before touching anything:
`docs/seo-strategy-plan-2026-11-26.md`, `docs/seo-keyword-intent-2026-11-15.md`, `docs/search-console-2026-11-18.md`, `docs/seo-search-concepts.md`.
Do **not** inherit traffic figures from `docs/seo-growth-agent-prompt.md`; its "1,000+ impressions a day" is wrong (the real baseline is about 170 a day).

---

## Hard constraints (non-negotiable)

1. **Free data only.** No Ahrefs, Semrush, paid keyword or rank APIs. Sources: Google Search Console (read it in the in-app browser, where I am signed in), live Google SERPs and AI Overviews, Google autocomplete and People Also Ask, Google Trends, `play-store/aso/` files, and `npm run audit:seo`.
2. **No scaled or templated pages.** Never create a page family by swapping a name, country or keyword into one template. That is what got the site rejected by AdSense five times. `tests/editorial-quality.test.cjs` fails any two indexed pages that share more than 75% of 5-word phrases; treat that as a floor, not a target.
3. **No doorway pages:** no typo pages, no "near me" pages, no per-country clones.
4. **No dishonest claims:** no "top 10 in India/world" or other self-asserted rank, no Review or AggregateRating schema, no fake reviews, no stripping the "MyRecon publishes this list" disclosure from listicles, no stalking framing ("find your ex", "stalk anyone"), no hidden text aimed at AI models.
5. **Freeze on currently ranking pages.** Do not retitle, merge or redirect any URL that has impressions in the last 28 days until the re-judge on **9 Dec 2026** (7-day vs previous 7-day). Retitle and merge churn caused the 20 to 23 Nov dip. After that date, any retitle needs the page's GSC query data attached.
6. **Copy rules:** no em dashes anywhere (use commas, colons, full stops). Counts are written as floors: "560+" sites, "3,000+" Extended. Every external fact is read from the primary source and dated ("checked 28 Nov 2026"). If a source will not load, the page makes no claim about it.

## Repo rules (each one has broken production before)

- Work in a **clean git worktree cut from origin/main**. The main folder has a dirty tree from other agents. Always diff against origin before reusing a local edit.
- SEO-kit records are edited in `docs/nextjs-seo-kit/data/content/`. `build-seo-pages.js` copies that folder over `frontend/content/seo-pages/`, so edits made only there are lost.
- `build-site.js` restores `frontend/index.html` byte-for-byte, so homepage meta, og and twitter tags are edited by hand.
- Never hand-edit `guides/index.html`; it is generated from the guide files.
- Build with `TZ=UTC node scripts/build-site.js`, not `npm run build`. Never commit `optimize-assets` hash rewrites or the CRLF and lastmod churn a Windows build produces. Commit only the files you meant to change.
- `npm run test:seo` must pass before any push: titles 40 to 60 characters, descriptions 110 to 160, unique titles and descriptions, BreadcrumbList on every page, one H1, JSON-LD present. `build-blog.js` requires every front-matter FAQ question and answer to appear verbatim in the body. A new rewrite-only page also needs a 50 to 170 character description.
- Do not commit or push without my explicit go-ahead.

---

## Phase 0: Baseline (output: `docs/seo-baseline-<date>.md`)

- From GSC (property `sc-domain:myrecon.xyz`), record 28-day and 3-month clicks, impressions, CTR and position. Record page and query breakdowns, plus a **country** breakdown (at least US, India, UK and the top 5 by impressions). Ignore the latest 2 to 3 days, which lag.
- From GSC Indexing, list every URL marked "Discovered, currently not indexed", "Crawled, currently not indexed" and "URL is unknown to Google", and the state of each sitemap.
- Run `npm run audit:seo` (with `--gsc` on a query export if available) and record cannibalised families, thin pages, slow answers and entity-salience gaps.
- List the pages sitting at **positions 6 to 21**. These are the highest-leverage assets on the site, because they sit just below page 1 and AI Overview citation.

## Phase 1: Pillar 1, keyword vehicle (output: a decision table, then STOP for my approval)

Do not decide the format by opinion. **The SERP decides.** For each candidate query family:

1. Google it in the in-app browser (US, plus India where relevant). Record the format of the top 10 results (tool or product page, ranked listicle, how-to guide, comparison, category hub, forum thread) and what the AI Overview already answers.
2. Match the dominant format. If the top results are tools, the vehicle is a tool page. If they are "best X" lists, it is a disclosed listicle. If AI Overview fully answers it and the results are generic, skip it unless we hold a fresh fact Google lacks (the WhatsMyName archival on 9 Nov 2026 is the model case).
3. Assign **one canonical URL per query family.** The documented weakness is cannibalisation (9 pages compete on "username search"). Existing URLs are therefore the default: upgrade the best one, and propose merges for the rest after the freeze lifts. "New page" is the exception and must say why no existing URL can carry it.
4. **Countries:** a country-specific page is allowed only where real local facts exist: laws, regulators, local breaches, local platforms. `guides/india-data-breaches.html` (CERT-In 6-hour rule, local case files) is the pattern. If a country has no such facts, it gets no page. Its demand is served by the global page.

Deliver this table:

| Query family | Monthly signal (GSC impr / SERP evidence) | Top-10 format | AI Overview answers it? | Vehicle | Canonical URL | Existing / upgrade / new | Unique asset the page will hold | Country scope |

Propose **10 to 20 pages total across upgrades and new builds. That is a ceiling, not a quota.** Each one needs (a) a real query seen in GSC or the SERP and (b) a fact, measurement, dataset or tool that only this page holds. If only 8 qualify, ship 8. **Wait for my approval before building.**

## Phase 2: Pillar 2, content grade (build what I approved)

"Better than competitors" is defined by checks, not adjectives. For each approved page, open the current top 3 results and beat them on each of these:

- **Original evidence:** measured data from our own sweep engine, breach archive or tests, dated and with method stated. Competitors cannot copy this, and AI systems cite it.
- **Sourced facts:** vendor and platform rules quoted from their own help or docs pages, with the check date.
- **Answer-first structure:** each H2 is a real question from GSC or People Also Ask, answered in the first paragraph in **70 words or fewer**, then depth.
- **Honest comparison:** a "where X beats MyRecon" section on any comparison or listicle, and an explicit "what MyRecon does not do" where relevant.
- **Completeness:** cover every sub-question the top 3 cover, plus at least one they miss.
- **Usefulness:** the tool, form or download sits above the fold where the intent is transactional.
- **Correct schema only:** Article, FAQPage (answers visible on the page), ItemList, HowTo, Dataset (opt-in, license only when stated), BreadcrumbList.
- **Internal links:** link from the relevant hub, from 2 to 4 topically related ranking pages, and from `llms.txt` where it fits.

Priority order: upgrade the position 6 to 21 pages first, then build the new pages.

## Phase 3: Pillar 3, authority

On-site, do the things that raise trust: author and publisher entity consistency, an about/method page linked from articles, dated "last checked" lines, and Organization `sameAs`. Do not fake authority.

Off-site authority (backlinks, lists, community threads) is mostly **my** work, because AI answers cite lists and threads, not vendor homepages. Give me a ranked action list of up to 10 items: target URL, why it matters, the exact asset to point it at, and a draft I can post myself. Follow each platform's rules: Dev.to forbids AI-drafted posts, so for Dev.to give me an outline, not a draft.

## Phase 4: Pillar 4, technical purity (top impact only)

Do not chase every audit warning. Rank issues by **ranking impact x pages affected x effort**, then fix only the **top 5 to 10**. Expected candidates, to be verified against Phase 0 data:

1. Indexation backlog (discovered or crawled but not indexed pages).
2. The `sitemap.xml` "Couldn't fetch" state in GSC, even though the file serves 200.
3. Cannibalised titles and H1s within one query family (fix after the freeze).
4. Slow answers: H2 sections that open with paragraphs over 70 words.
5. Entity salience: "MyRecon" missing from the opening paragraph of key tool pages.
6. Core Web Vitals or render issues on the top 10 landing pages only.
7. Redirect chains, broken internal links, canonical mismatches.

For each fix, record the before value, the after value and how to re-measure it.

## Indexing (worded honestly)

Nobody can guarantee indexing. For every new or upgraded page, do all of the following:
- Confirm it is in the sitemap, linked from its hub and at least two indexed pages, and returns 200 with a self-canonical.
- Ping IndexNow (the push pipeline does this).
- Request indexing in GSC, in my signed-in session, through the URL inspection search box. The quota runs out after roughly 4 to 7 requests a day, so **request the existing unindexed backlog first**, then new pages, and keep a running queue in the baseline doc.
- Re-inspect every page 7 and 14 days later and record its state.

---

## Definition of done

- Baseline doc, vehicle decision table, and a final report, all in `docs/`.
- Every approved page is live and returns 200. Each is in the sitemap, internally linked, passes `npm run test:seo`, and has been requested for indexing or queued.
- No two indexed pages exceed the overlap threshold. No em dashes. No unsourced or undated external facts.
- The top 5 to 10 technical fixes are shipped, each with before and after numbers.
- The off-site authority list has been handed to me.
- A re-measure plan with dates: 9 Dec 2026 (7 vs 7 day), plus 4 and 8 weeks after launch. It tracks impressions, clicks, average position per target query and per country, indexed count and AI Overview citations, using the same method as `docs/ai-citation-check-2026-11-18.md`.

Report what you could not verify, what you skipped and why, and every claim you chose not to make. A smaller set of true, strong pages beats a large set of thin ones; that is the whole strategy.
