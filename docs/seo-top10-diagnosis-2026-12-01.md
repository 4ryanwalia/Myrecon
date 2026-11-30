# Why MyRecon is not ranking: top 10 reasons (1 December 2026)

Written from Search Console, Keyword Planner and the repo on 1 Dec 2026. Every number below was read that day, and each reason says where its evidence came from.

## Read this first: why this pass adds 2 pages, not 20

The request was "add more pages, add everything". The data points the other way:

- **New pages from this site are not being indexed right now.** The Discord ID lookup (28 Nov), the Telegram and Reddit guides, the settlement-claims guide and the GitHub deletion guide were all crawled and then left out of the index ("Crawled - currently not indexed", GSC Page indexing, last updated 27 Nov).
- **The site's own core pages are in that bucket too:** reverse-username-lookup, digital-footprint-checker, deep-search, free-osint-tool, reverse-email-lookup, about, founder, developers, and the /guides/, /blog/ and /breaches/ hubs. Google is choosing not to index them, not failing to find them.
- **Publishing at scale is what this core update penalises.** About 250 pages went up in roughly two months, and about 100 commits a week landed around the update. The 17 Nov AdSense "low value content" rejection was triggered by the same pattern.

So this pass adds **two** pages. Both are working tools with measured demand and no paid API. Everything else here is either a fix or held back on purpose.

## The numbers

| Window | Impressions/day | Clicks/day | Avg position |
|---|---|---|---|
| 1-19 Nov 2026 | ~190 | ~7 | ~24 |
| 24-28 Nov 2026 | ~18 | ~1 | ~60 |

- In 24-30 Nov the homepage had 103 of about 125 impressions, at position 64.
- The brand query "myrecon" moved from position 2.0 to 4.5.
- Indexed pages: 254 on 28 Nov, 170 on 27 Nov's report. 141 are "Crawled - currently not indexed" and 31 are "Discovered - currently not indexed".

## The 10 reasons

Each reason is tagged with what can be done about it now:
- **[fixed today]**: changed in this pass.
- **[frozen to 9 Dec]**: waits for the freeze to lift and for GSC query data.
- **[time]**: only time can fix it.
- **[user/off-site]**: needs the user, or happens off the site.

### 1. The site was demoted as a whole by the November 2026 core update. [time]

The update ran from 10 Nov to about 24 Nov.

Pages that were in the top 10 and had **not** been edited fell as hard as edited ones:

| Page | Position, 1-19 Nov | Position, 24-30 Nov |
|---|---|---|
| /find/github-profile | 6.9 | 64.6 |
| /vs/sherlock | 8.8 (175 impressions) | about 1 impression |
| /find/instagram-account | 9.5 (155 impressions) | none |

A drop that falls evenly on untouched pages is a site-level quality judgment, not a page-level one. Core updates are re-evaluated at the next core update. The December 2026 core update was preannounced on 24 Nov, so that is the earliest realistic recovery window. Nothing typed into a page this week brings the old positions back by itself.

### 2. Churn: too many edits, too fast, during the update. [fixed by process: stop]

- About 100 commits went out from 19 to 28 Nov.
- 21 of the 34 ranking pages were retitled.
- Sitemap lastmod showed nearly every URL as changed within 8 days. That came from the daily CI job plus local builds flip-flopping on srcset; 64ec39e8 stopped the srcset part.

Constant rewrites tell Google the content is not stable, and they reset what it had learned about each page.

**Rule from here:** no titles, no URLs, no merges and no new articles before 9 Dec.

### 3. Rankers were removed by us before their replacements had earned trust. [frozen; do not reverse now]

These pages had 1-19 Nov impressions and have since been redirected or noindexed:

| Page | Impressions (position) |
|---|---|
| the comparison post | 206 |
| /directory.html | 164 (10.4) |
| two /videos/ pages | 116 |
| reverse-username-lookup-guide | 91 (9.2) |
| best-sherlock-alternatives | 53 (7.0) |
| best-osint-apps-for-android | 44 |
| best-username-search-apps | 37 |

That is about 711 impressions, roughly 18% of the 3,899 in that window. The targets they were folded into have not picked the traffic up yet.

Undoing these now would add more churn (reason 2), so they stay as they are. Re-judge on 9 Dec.

### 4. Most pages exist mainly to rank, not to be used. [fixed today, partly]

The site's original assets are:
- the tools (username sweep, email breach check, Discord ID lookup, GitHub lookup);
- the measured studies (the 690-rule WhatsMyName replay, the daily benchmark).

Around them sit about 100 guides and blog posts. Many are rewrites of topics other sites already cover, written in one voice inside two months.

Google's helpful-content signals reward a page that does something the searcher can't get elsewhere.

**Today:** two new pages, each a working tool:
- `/email-header-analyzer.html`: "email header analyzer" is searched 10K-100K times a month worldwide; "email header analysis" and "check email headers" 1K-10K each.
- `/exif-viewer.html`: "exif viewer" 10K-100K, "exif data viewer" 10K-100K, "remove exif data" 1K-10K, "photo metadata viewer" 1K-10K.

Both run entirely in the visitor's browser, so nothing is uploaded. Both connect to existing guides (reading an email header, phishing, password-reset emails, digital footprint).

### 5. The programmatic breach archive is most of the index and mostly restates HIBP. [ongoing]

The sitemap has 99 breach URLs, against 63 guides and 39 blog posts.
- An archive page restates a Have I Been Pwned record with a template around it. Google already ranks HIBP for those names.
- 294a8ea4 and 78db4a6e noindexed 37 archive pages with 5 or fewer impressions in 90 days.
- The case files are original writing and stay.

**Next step (9 Dec or later):** apply the same 5-impressions-in-90-days rule to archive pages as they reach 6 to 12 weeks old. Don't mass-noindex today, because that is churn too.

### 6. The commercial pages read like the vendor talking about itself. [frozen]

- The /vs/ pages carry 18 to 26 "MyRecon" mentions in about 800 words.
- Only 1 of 8 /vs/ pages was indexed on 30 Nov.
- Four "best X" lists ranked MyRecon #1. They were noindexed on 30 Nov (a9433cc3), which was the right call.

Comparison pages need the competitor's strengths stated as plainly as our own, with the measured benchmark table up front. That is body text, but it touches pages Google is judging right now, so it waits until 9 Dec.

### 7. The root tool pages compete with each other for one intent. [frozen]

These pages all answer "search a username" or "check my footprint":
- username-checker
- reverse-username-lookup
- free-osint-tool
- digital-footprint-checker
- username-sweep-vs-deep-search
- whatsmyname-alternatives
- deep-search

On 30 Nov only 4 of 28 root pages were indexed. Measured text overlap between them is low (6-word shingles, under 5%). The exception is /deep-search.html, which is 80% the homepage's text because it embeds the same app. So the problem is the same **intent** on many URLs, not copied text.

**After 9 Dec:** pick one canonical page per intent and give the others a distinct job, or fold them in, using GSC query data per URL.

### 8. No off-site authority. [user/off-site]

- For "myrecon", the brand SERP puts the Play listing, recon.com, GitHub and bugsnaps.in above the site.
- The AI Overview cites bugsnaps.in.
- Almost nothing independent links to the site.
- The OSINT Framework PR (#933) is still open.

A site-level quality demotion lifts faster when other people vouch for the site. The drafts in `docs/seo-offsite-authority-2026-11-28.md` are ready to post. Posting has to be the user's own action: Dev.to's rules forbid AI-written posts, and Reddit and Hacker News need a real account and a real voice.

### 9. Thin news rewrites of other companies' incidents. [frozen]

blog/ahold-delhaize-october-2026-cyber-incident (573 words), irhythm-october-2026-data-breach-notice (609) and genesys-october-2026-security-incident (668) summarise press releases without original reporting. Once they are 6 weeks old, apply the impressions rule and noindex them if they have earned nothing.

### 10. The head terms are out of reach for now, and that should be said plainly. [time]

| Query | Position, 24-30 Nov |
|---|---|
| username search | 85.7 |
| reverse username search | 101 |
| username finder | 95 |
| free username search | 90 |
| digital footprint checker | 70 |

Top 10 for these is not possible this month from on-page work. Sherlock, WhatsMyName, namechk, instantusername and IDCrawl hold them with years of links.

Realistic targets are tool queries with low competition, where a working tool can win on usefulness:
- Discord ID lookup (10K-100K a month)
- email header analyzer
- EXIF viewer
- long-tail questions on the questions hub

## What was checked and is NOT a problem

- No manual action.
- robots.txt allows Googlebot and every AI crawler.
- Canonicals are self-referencing and apex 308s to www. Most .html and extensionless variants 308 to one form. One known gap: the `/guides/:slug` rewrite still serves newer guides such as /guides/delete-github-account with a 200. The page carries a canonical to the .html URL, so Google folds the two together. Low priority.
- No mojibake in any HTML file.
- Bylines exist: every article's Person schema points to /founder.html, and founder.html links GitHub, HackerOne and bugsnaps.in.
- Live /footprint returns 200.
- Breadcrumb schema has 0 invalid items.

## Re-measure

- **9 Dec:** 7 days vs the previous 7 days, excluding "myrecon" queries.
- **After the December core update finishes:** wait one more week, then compare.
- Do not request indexing for "Crawled - currently not indexed" pages. Requesting again does nothing for a quality decision.
