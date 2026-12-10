# SEO indexing recovery, 10 December 2026

Search Console was read on 10 Dec 2026. The Page indexing report was last updated on 7 Dec, and performance data runs to 7 Dec.

## 1. The real page count

| What GSC calls "known pages" | Count | What it really is |
|---|---|---|
| Indexed | 148 | 124 live sitemap pages, plus 24 old URLs that now redirect (Google lags) |
| Page with redirect | 151 | Retired URLs that 308 to a live page. This is correct and needs no fix. |
| Crawled, currently not indexed | 192 | 140 live sitemap pages, plus 52 data files (.json, .csv, .md) and retired URLs |
| Discovered, currently not indexed | 18 | Mostly noindex-by-design breach pages |
| 404 / alternate canonical | 2 | Neither is a problem |
| **Total "known"** | **511** | |

The site never had 500 real pages. On 10 Dec there were **383 URLs in the sitemap**. Google had indexed 124 of them, and 122 more had not been reported on yet. 64 of those 122 were the field-guide pages added on 5 Dec.

**The main finding:** the pages that are not indexed are not mainly weak pages. They include the money pages: username-checker, reverse-email-lookup, deep-search, free-osint-tool (16 clicks in 90 days), about, pricing and every legal page. That is a site-level quality demotion from the November core update, not page-by-page thinness. So "delete everything not indexed" would have deleted the core product. We pruned by quality instead.

Traffic, 28 days to 7 Dec: 121 clicks and 2.78K impressions. 10 to 23 Nov averaged about 7 clicks and 180 impressions a day. 24 Nov to 7 Dec averages about 1.6 clicks and 15 impressions a day.

## 2. Technical checks

- **HTTPS:** http, apex and https all 308 to `https://www.myrecon.xyz/`. OK.
- **Internal links:** 422 internal link targets on the 383 sitemap pages were checked live. There was 1 real broken link (`/field-guide/what-is-a-recycled-handle`, linked from username-reuse-privacy), now fixed. There were no internal links to redirects.
- **Canonical/URL form:** clean and `.html` forms 308 to the canonical form; `/pricing` is canonical without `.html`. Some guides were indexed under the clean form before they moved to `.html`. Do not flip URL forms again: each flip restarts indexing.
- **Sitemap:** only 200, indexable, self-canonical URLs. Now 302 URLs (was 383).
- **robots.txt:** allows Google and the AI crawlers. Unchanged.
- **Mixed-language block:** a Swedish heading and paragraph sat in the middle of the main "best OSINT tools" article. It was removed when the page was rewritten.

## 3. What was pruned, and the keep-gate

**Never pruned:** any page with at least 1 click or more than about 10 impressions in 90 days; every tool, core and legal page; all case files; breach pages that Google indexed.

| Pruned | How | Why |
|---|---|---|
| 64 `/field-guide/` entries + hub | 308 to the closest guide (mapping in `content/editorial-redirects.json`); builder, sources and sitemap removed | Added in one batch on 5 Dec, about 650 words each with 1 citation, 0 impressions and 0 indexed. This is the "scaled content" pattern the core update and the 17 Nov AdSense rejection punished. |
| 18 breach pages | `noindex, follow`, out of the sitemap; they stay live for visitors and the app | Live more than 4 weeks, 0 impressions in 90 days, never indexed: addi, advanceautoparts, canadiantire, castlerat, doublecounter, harvard, mckesson, neogen, notsocradar, pdl, prosper, sberspasibo, suno, both Synthient pages, tokopedia, wattpad, youhack. 7 newer breach pages were left to rank. |

This reverses part of cc65d17c (5 Dec), which had removed noindex from these breach pages. The owner's 10 Dec instruction ("remove pages that aren't indexed") supersedes the 8 Dec choice not to restore it.

## 4. What was added or improved

- **Top 5 OSINT tools for 2027** (`/blog/best-free-osint-tools-for-investigators.html`): ranked Sherlock #1, MyRecon #2 (highlighted, with links), Maigret #3, SpiderFoot #4, Have I Been Pwned #5. It keeps the publisher disclosure and the ranking criteria and has no rating schema. This URL already receives the 308s from every old top-10 and best-of-2026/2027 page, so all the signals consolidate here. WhatsMyName is listed as archived (9 Nov 2026), not ranked: calling it an active #3 would be false.
- **Suspicious link checker** (`/link-checker.html`, new tool) targets "is this link safe", "phishing link checker" and "VirusTotal alternative". It reads the address in the browser for @-tricks, lookalike brands, punycode, shorteners, redirect parameters, risky downloads and raw IPs, gets domain age from our own `/api/whois`, and gives one-click VirusTotal, Safe Browsing and URLhaus checks. No new API or key. It is linked from the footer, the free tools page, the date guide and the top-5 page.
- **How to check someone before a first date** (`/blog/check-someone-before-a-first-date.html`) targets dating-safety, catfish and romance-scam searches. It uses FTC figures (2022: $1.3B reported losses, about 70,000 reports, median $4,400) and is framed as verifying that a match is real.
- **Guest allowance corrected site-wide:** about 30 places said guests see "up to 5 results". The code shows 2 full cards plus Instagram (`GUEST_FULL_CARDS = 2`). The text now matches the code.

## 5. Not done, and why

- **"Find my ex / GF / partner" pages:** refused. Pages that help locate or monitor a specific partner or ex facilitate stalking, breach Google Play's stalkerware policy and AdSense policy, and would put the app and the ads account at risk. The date-safety guide covers the legitimate need.
- **"Google reviews" page:** not written yet. The Google Maps help pages could not be fetched to confirm how contributor profiles and their privacy settings work. It needs those facts first.
- **App features on the website:** this week's app work (live found cards, the in-app Google reviews window, the new breach cards) is in local debug builds, not the Play release. The site should describe it after release.
- **Mass new pages:** only 2 new pages were added. New pages from this site are currently being crawled and declined, so 50 new pages would add to the "crawled, not indexed" pile and to the scaled-content signal.

## 6. Honest expectations

- **50 clicks a day** is about 7 times the site's best-ever level (about 7 a day before the update). It will not come from on-site changes alone while the site-level demotion holds.
- **Recovery usually shows at the next core update** after quality improves, and links from other sites are the biggest missing piece: GSC shows only 8 linking sites.
- **"All 400 pages indexed"** is not something any site controls. Google decides per page and per site. The realistic goal is that the sitemap only lists pages that deserve indexing, which is what this pass does.
- **Re-measure:** a week after the December core update finishes, and again in mid-January 2027. Exclude "myrecon" brand queries.

## 7. After deploy: Search Console steps

1. Sitemaps: resubmit `sitemap-index.xml`. Remove `sitemap-field-guide.xml` if GSC still lists it.
2. URL inspection, request indexing for: `/link-checker.html`, `/blog/check-someone-before-a-first-date.html`, `/blog/best-free-osint-tools-for-investigators.html`.
3. Do **not** request the "Crawled, not indexed" pages again. Repeat requests do not help.
4. Leave the "Page with redirect" validation alone. Those URLs are supposed to redirect.

## 8. Backlinks: your to-do list (I have not contacted anyone)

Only earn links that a real reader would click. Paid links, link exchanges and PBNs break Google's spam policies and can turn a demotion into a manual action.

**This week (highest value, about 2 hours):**
1. **OSINT Framework PR #933:** check it and reply to any review comments.
2. **awesome-osint** (github.com/jivoi/awesome-osint): open a PR adding MyRecon under "Username Check", with one factual line and a link to `https://www.myrecon.xyz/`.
3. **AlternativeTo:** list MyRecon as an alternative to Sherlock, WhatsMyName, Namechk and Maigret, and the link checker as an alternative to VirusTotal URL scan. Write the description yourself.
4. **Google Play listing:** confirm the "Website" field is `https://www.myrecon.xyz/`.
5. **bugsnaps.in** (already 43 links): point its links at the exact pages (`/username-checker.html`, `/link-checker.html`, the top-5 article), not the homepage only, with descriptive anchor text.

**This month:**
6. **PyPI:** finish the `myrecon` package publish (the trusted-publish workflow is ready and waits on your PyPI account). pypi.org links back to the site.
7. **Product Hunt:** launch the free link checker as its own product, a free tool with no sign-up.
8. **Bellingcat Online Investigations Toolkit:** suggest MyRecon through their public submission process.
9. **SaaSHub and StackShare:** create free listings.
10. **Your social profiles** (X @4ryanwalia, LinkedIn, Instagram, YouTube): put `https://www.myrecon.xyz/` in each bio. Then send me the profile URLs and I will add them to the Organization `sameAs` so Google ties the brand together.

**Ongoing (one or two a week, written by you):**
11. **Reddit:** answer real questions in r/OSINT, r/privacy, r/Scams and r/OnlineDating (for the date guide) only where a page genuinely answers them. Read each subreddit's self-promotion rules first.
12. **Journalist requests** (Qwoted, Featured.com, Help a B2B Writer): answer data-breach and online-safety queries as the founder. Quotes in news articles are the strongest links you can get for free.
13. **Guest articles:** write your own (Dev.to's rules forbid AI-written posts) about the WhatsMyName replay data or the username benchmark, which are original data that other sites cite.

## 9. Second pass (same day): why 170 sitemap pages are not indexed, and the fix

**Measured on all 302 sitemap pages against the Search Console lists (report dated 7 Dec):**

| Signal | Indexed (123) | Crawled, not indexed (137) | Not reported yet (42) |
|---|---|---|---|
| Median words in main content | 1,741 | 1,456 | 979 |
| Median inbound links (all, incl. footer) | 6 | 9 | 6 |
| Median 5-word overlap with the closest page | 0.17 | 0.06 | 0.10 |
| **Median in-content links from indexed pages** | **3** | **1** | **1** |

Length, footer links and duplication do **not** separate indexed from unindexed pages. The basics are clean: canonicals match the URL on every page, titles and H1s are unique, no page under 300 words, no orphans, no redirect hops, robots.txt allows everything public, no blocking headers, and Google's own live test renders the content (checked on /reverse-username-lookup.html). URL Inspection shows Google picks each page as its own canonical, so it is not folding sibling pages together. Last crawls were 5-6 Dec, before the 8 Dec upgrades.

The one measurable gap is in-content links from pages Google already indexes: 54 unindexed pages had none. Many unindexed pages had impressions before ~24 Nov, so the core update's sitewide judgment is still the main cause; links help, they do not override it.

**What shipped:** `scripts/link-related-pages.js` adds a "Related pages" block at the end of each indexed page's article. Up to 6 links per page, picked by text similarity, with breach pages kept on breach, password and email topics. 168 of 170 unindexed pages now get 2-3 such links (the breach hub is already linked from every breach page). The first link to a page uses its primary search query from `content/keyword-map.json` (39 pages; the GSC-backed ones use their own top query). No titles were changed.

**Maintenance:**
- `content/gsc-index-status.json` is a snapshot of the indexed list. Refresh it from a new Search Console export only on purpose: pages that became indexed turn into link sources and stop receiving links. Refresh roughly monthly.
- New pages become link targets on the second build, because the planner reads the previous `sitemap.xml`.
- `tests/related-links.test.cjs` checks: no two pages share a keyword-map query, every unindexed page except the hubs gets two or more links, and blocks sit inside `<main>`.

**Search Console steps after deploy (in order):**
1. Sitemaps: the separate `sitemap.xml` entry shows "Couldn't fetch" since 6 Dec (the live file is valid). Resubmit `sitemap-index.xml`, and remove or resubmit the `sitemap.xml` entry.
2. Request indexing for about 10 pages a day, highest 90-day impressions first: /blog/instagram-osint-public-profile-guide.html, /username-checker.html, /blog/best-free-osint-tools-for-investigators.html, /blog/account-deletion-vs-deactivation.html, /videos/reverse-username-search.html, /free-osint-tool.html, /vs/sherlock, /blog/instagram-username-search.html, /find/github-profile, /blog/delete-old-online-accounts.html; then /about.html, /reverse-username-lookup.html, /blog/instagram-privacy-self-audit.html, /guides/search-usernames-across-social-platforms, /blog/best-data-breach-checkers.html, /app.html, /blog/best-osint-apps-for-android.html, /blog/best-username-search-tools.html, /developers.html, /blog/best-sherlock-alternatives.html.
3. Re-export the Pages report after 3-4 weeks and compare with the table above.
