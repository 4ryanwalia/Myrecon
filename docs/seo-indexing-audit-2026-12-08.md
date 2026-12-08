# Indexing and thin-page audit, 8 December 2026

Read from Search Console (property `sc-domain:myrecon.xyz`) on 8 Dec 2026, plus a crawl of the built site in this repo.

## What Search Console actually shows

| Metric | Value |
|---|---|
| Indexed pages | 156 (report last updated 4 Dec) |
| Not indexed | 354 |
| Crawled, currently not indexed | 180 |
| Discovered, currently not indexed | 18 |
| Page with redirect (expected, retired URLs) | 154 |
| Not found (404) | 1 |
| URLs in sitemap.xml | 383 (was 229 on 1 Dec) |

The "600" figure is most likely the top of the chart's y-axis (600 is the highest gridline); the other plausible source is 156 + 354 = 510 known pages. Search Console has never shown this site near 3,500 indexed pages, so that figure came from the pasted advice, not from this property.

**What this means:** "Crawled, currently not indexed" means Google found the page, fetched it and chose not to index it. Discovery is not the bottleneck, so internal links and recrawl requests will not fix these pages. Quality and site-level trust after the November 2026 core update will.

## Backlinks (Search Console > Links)

89 external links from 8 sites: bugsnaps.in 43, github.com 21, chrome-stats.com 8, appagg.com 7, google.com 6, medium.com 2, billboardo.com 1, vibeheatmap.com 1. 65 of the 89 point at the homepage.

- There is no 9 to 12 month old link campaign to recover. The site's whole link profile is these 8 sites.
- bugsnaps.in still links to myrecon.xyz (checked 8 Dec).
- The other sites link from deep pages. To check those, open each site's row in GSC Links ("Top linking sites" > click the site) to get the exact source URLs, then open them.
- Google cannot be asked to recrawl other people's pages. New links have to come from your own outreach: the OSINT Framework PR, directory listings and articles written in your own voice.

## Internal linking

Every sitemap page has at least 3 in-body links from other pages. The hubs (/guides/, /blog/, /breaches/, /field-guide/) link to all of their children, and the footer links to the core tools. Internal linking is adequate and is not why pages are being dropped.

## Regression found: noindex removed on 5 and 6 December

Commits cc65d17c and 566427f3 removed `noindex` from pages pruned on purpose on 30 Nov and 1 Dec:
- the 4 self-ranking "best" lists
- the Black Friday guide and upcoming-osint-tools-2027
- about 30 low-demand breach stubs
- the 10 /videos/ pages

They also added the 64 new /field-guide/ pages, about 600 words each with 1 citation. Together these took the sitemap from 229 to 383 URLs, at a time when Google is already declining 180 of the existing pages. Restoring `noindex` on the previously pruned set is recommended, but that is the owner's decision, so it is NOT done in this branch.

## Batch 1, upgraded 8 Dec (commit 24c08b21)

Picked from pages live 6+ weeks with 5 or fewer impressions in 3 months and real search demand (Google autocomplete). Titles and URLs are unchanged. Every new fact is from a primary page read on 8 Dec. One claim that could not be read directly (X's 30-day username release, page behind a bot challenge) was generalised rather than stated.

| Page | Added |
|---|---|
| /blog/why-online-privacy-matters | Pew 2023 + FTC 2024 data table, with each source's limits |
| /blog/username-reuse-privacy | 2011 INRIA username-linkability study; released handles can be re-registered |
| /blog/free-osint-tools-for-beginners | Bellingcat toolkit, Trace Labs, Berkeley Protocol |
| /guides/public-profile-evidence-logging | Screenshots as evidence: FRE 901, 902(13)/(14); what strengthens a capture |
| /guides/spf-dkim-dmarc-explained | Real google.com / example.com records; Google 2024 and Microsoft 2025 sender rules |
| /guides/whois-rdap-explained | ICANN 28 Jan 2025 cut-over and RDRS; real RDAP response read field by field |
| /guides/dns-records-explained | Table of 10 real DNS answers with TTLs |

Request indexing for these 7 after deploy, at about 3 per day (the GSC quota is small). Re-measure 4 to 6 weeks after deploy.

## Queue for later batches

These are pages live 6+ weeks with 5 or fewer impressions, sorted by fewest citations. Do no more than about 8 to 12 per batch, and check demand first. Excluded: pages added after 28 Oct (too new to judge), /videos/ and /watch.

| Page | Live since | Words | External cites | 3-mo impr |
|---|---|---|---|---|
| /username-sweep-vs-deep-search | 2026-09-25 | 1506 | 2 | 0 |
| /guides/verify-osint-account-matches | 2026-09-27 | 781 | 3 | 1 |
| /blog/irhythm-october-2026-data-breach-notice | 2026-10-26 | 861 | 3 | 0 |
| /breaches/case-files/irhythm-2026 | 2026-10-25 | 1108 | 3 | 0 |
| /breaches/case-files/dropbox-2012 | 2026-09-14 | 1555 | 3 | 1 |
| /breaches/case-files/twitter-2022 | 2026-09-14 | 1624 | 3 | 3 |
| /breaches/case-files/sony-pictures-2014 | 2026-09-14 | 1626 | 3 | 1 |
| /breaches/case-files/air-india-2021 | 2026-09-14 | 1629 | 3 | 0 |
| /breaches/case-files/snowflake-2024 | 2026-09-14 | 1746 | 3 | 0 |
| /breaches/case-files/national-public-data-2024 | 2026-09-14 | 1767 | 3 | 1 |
| /breaches/case-files/moveit-2023 | 2026-09-14 | 1804 | 3 | 0 |
| /breaches/case-files/t-mobile-2021 | 2026-09-14 | 1811 | 3 | 1 |
| /breaches/case-files/marriott-starwood-2018 | 2026-09-14 | 1814 | 3 | 0 |
| /breaches/case-files/ebay-2014 | 2026-09-14 | 1880 | 3 | 0 |
| /breaches/case-files/colonial-pipeline-2021 | 2026-09-14 | 1886 | 3 | 3 |
| /breaches/case-files/morrisons-2014 | 2026-09-14 | 1931 | 3 | 0 |
| /breaches/case-files/home-depot-2014 | 2026-09-14 | 1949 | 3 | 0 |
| /breaches/case-files/linkedin-2012 | 2026-09-14 | 1962 | 3 | 0 |
| /breaches/case-files/opm-2015 | 2026-09-14 | 2015 | 3 | 3 |
| /breaches/case-files/british-airways-2018 | 2026-09-14 | 2022 | 3 | 1 |
| /breaches/case-files/anthem-2015 | 2026-09-14 | 2044 | 3 | 1 |
| /breaches/case-files/capital-one-2019 | 2026-09-14 | 2047 | 3 | 1 |
| /breaches/case-files/talktalk-2015 | 2026-09-14 | 2080 | 3 | 5 |
| /guides/account-enumeration-false-positives | 2026-09-27 | 945 | 4 | 4 |
| /breaches/playcybergames | 2026-09-25 | 1656 | 4 | 1 |
| /breaches/case-files/tjx-2007 | 2026-09-14 | 1669 | 4 | 5 |
| /breaches/bloomstoday | 2026-09-25 | 1766 | 4 | 0 |
| /breaches/paidwork | 2026-09-07 | 1801 | 4 | 3 |
| /breaches/addi | 2026-09-07 | 1815 | 4 | 0 |
| /breaches/case-files/optus-2022 | 2026-09-14 | 1835 | 4 | 1 |
| /breaches/case-files/23andme-2023 | 2026-09-14 | 1862 | 4 | 0 |
| /breaches/case-files/jpmorgan-2014 | 2026-09-14 | 1874 | 4 | 0 |
| /breaches/eye4fraud | 2026-09-07 | 1888 | 4 | 2 |
| /breaches/case-files/collection-1-2019 | 2026-09-14 | 1908 | 4 | 0 |
| /breaches/case-files/lastpass-2022 | 2026-09-14 | 1910 | 4 | 0 |
| /breaches/case-files/medibank-2022 | 2026-09-14 | 1963 | 4 | 1 |
| /breaches/case-files/accellion-2021 | 2026-09-14 | 1993 | 4 | 0 |
| /breaches/case-files/mgm-resorts-2023 | 2026-09-14 | 2035 | 4 | 0 |
| /breaches/case-files/uber-2016 | 2026-09-14 | 2051 | 4 | 0 |
| /breaches/case-files/british-library-2023 | 2026-09-25 | 2072 | 4 | 0 |
