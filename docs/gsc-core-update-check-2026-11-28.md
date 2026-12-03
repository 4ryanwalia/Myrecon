# GSC check after the November 2026 core update (read 28 Nov 2026)

Property `sc-domain:myrecon.xyz`. Read in the in-app browser. Nothing on the site was changed for this check.

## Periods compared

| Period | What it is | Clicks | Impressions | Avg position |
|---|---|---|---|---|
| P1: 27 Oct to 9 Nov (14 d) | before the update | 97 (6.9/d) | 2.4K (~174/d) | 24.9 |
| P2: 10 to 19 Nov (10 d) | update rolling out, before the slide | 66 (6.6/d) | 1.94K (~194/d) | 25.2 |
| P3: 20 to 26 Nov (7 d) | slide | 36 (5.1/d) | 669 (~96/d) | 37.5 |
| P4: 24 to 27 Nov (4 d, **partial**) | after the update ended (24 Nov) | 3 | 62 | 58.6 |

Daily impressions for 24, 25 and 26 Nov were 4, 13 and 28, so they are rising. The newest days are not final. **Re-read on 1 Dec**, which is 7 days after the update finished, as Google's guidance says.

Pages with any impression: 165 in P1, 158 in P2, 95 in P3, **19 in P4**.

## By section (page impressions per day)

| Section | P1 | P2 | P3 | P4 |
|---|---|---|---|---|
| Homepage | 18.6 | 20.4 | 14.3 | 14.0 |
| blog | 54.2 | 79.4 | 37.0 | 0.3 |
| other root pages | 31.9 | 29.6 | 23.6 | 2.0 |
| find | 12.9 | 14.6 | 5.6 | 1.0 |
| vs | 13.7 | 4.7 | 1.4 | 0.8 |
| breaches | 11.6 | 11.1 | 4.4 | 0.8 |
| guides | 9.1 | 17.6 | 8.6 | 0.3 |
| case-files | 4.9 | 3.8 | 0.6 | 0.0 |
| Pages we removed ourselves (see below) | 33.7 | 34.9 | 11.7 | 0.0 |

**Pages we removed ourselves** are kept out of the update signal:
- /directory.html and /videos/ were noindexed on 24 Nov.
- The comparison post, reverse-username-lookup-guide, top-10-osint-tools and two guides now redirect.

The 19 breach pages noindexed on 25 Nov had no impressions, so they don't affect these numbers.

**The 39 indexable pages that had 25+ impressions before**, all still live and indexable, went 121, then 145, then 76, then 17 impressions a day. **The drop is site-wide, not page by page.** Pages that were never retitled fell too, including /about.html, /app.html and the Instagram guides.

## Homepage and brand

- Homepage position went from 11 to 16, then 35, then 59. Its impressions held at about 14 a day, but they now come from broad queries at positions 70 to 100.
- The query "myrecon" was at position 1.8 in P1 (12 clicks from 19 impressions) and 4.5 in P4. That's a small sample.
- A spot check of the live results page (US, 28 Nov, one snapshot) showed:
  1. the Play listing
  2. recon.com
  3. the GitHub repo
  4. bugsnaps.in/myrecon
  5. www.myrecon.xyz

  The Play listing and the GitHub repo are our own, so only recon.com and bugsnaps.in are third-party. The AI Overview cited bugsnaps.in, not myrecon.xyz.

## Timeline against our commits (origin/main)

- **15 Nov:** "SEO pass: intent pages, templates, listicles, heading anchors and page merges". The new listicles got a short test in P2: best-data-breach-checkers at position 11, best-sherlock-alternatives at 7, best-osint-apps-for-android at 11. All of them then fell with the rest of the site.
- **21 Nov:** apex domain now redirects (308) to www.
- **22 and 23 Nov:** 52 commits.
- **24 Nov:** core update completes, and impressions collapse.

Traffic held for the first 10 days of the rollout. GSC alone can't separate the update's effect from the effect of the churn.

## Technical check (curl as Googlebot, 28 Nov)

Every page checked came back as expected:
- Homepage, username-checker, the Instagram OSINT guide and /vs/sherlock all return 200, with `index, follow` and self-canonical tags.
- Apex is a single 308 to www.
- robots.txt allows Googlebot.

Nothing technical explains the drop.

## Context

- Before the update the baseline was thin. Most non-brand queries sat at positions 60 to 97. The largest impression query, "sherlock.xyz alternatives" (139 impressions), is a different product.
- Real search traffic only began around 20 Oct, so the site had about 5 weeks of history when the update landed.
- Getting back to the pre-update level means about 7 clicks a day, not the 20 to 30 a day target.
