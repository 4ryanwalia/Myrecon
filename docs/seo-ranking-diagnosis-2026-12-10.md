# Why MyRecon is not in the Google top 10 (10 Dec 2026)

Sources: Google Search Console, Performance report, last 3 months, Web search,
domain property; live Google results checked on 10 Dec 2026 (gl=us, signed in,
so treat exact order as approximate).

## 1. The numbers

| Metric | Value |
|---|---|
| Clicks (90 days) | 277 |
| Impressions | 6.83K |
| CTR | 4.1% |
| Average position | 27.6 |
| Distinct queries Google reports | 729 |

Where the 277 clicks come from:

- Brand searches (myrecon, my recon, insta recon, ig recon, ig_recon): about 41 clicks.
- Every other named query: about 45 clicks, almost all 1 or 2 clicks each.
- The rest, about 190 clicks, Google hides as anonymised queries.

Of the 729 queries, only a handful sit on page one, and most of those are
off-topic or tiny:

| Query | Impr. | Pos. | Page Google showed | Note |
|---|---|---|---|---|
| sherlock.xyz alternatives | 160 | 7.9 | /vs/sherlock (139), Sherlock alternatives post (21) | The query names a .xyz domain, not the Sherlock Project. 0 clicks from 160 impressions says searchers want something else; not worth chasing |
| "secured consumer services" linkedin | 158 | 7.7 | /breaches/case-files/vtech-2015.html | Off-topic company name match, 0 clicks |
| osint app for android | 11 | 7.0 | /blog/best-osint-apps-for-android.html (pos 12.2 over all Android queries) | Real, small, nearest win |
| user recon | 9 | 8.0 | | Brand-adjacent |
| instagram osint | 44 | 18.9 | /blog/instagram-osint-public-profile-guide.html (51 impr, pos 25) | Real, page two |

## 2. What we target and whether it is reachable

The site's target list is `frontend/content/keyword-map.json` (47 pages, one
query each). Where those targets actually rank:

| Target query | Our position | Who holds the top 10 | Reachable? |
|---|---|---|---|
| username search | 83.9 | instantusername, revealer.us, fingerprint.to, whatsmynameapp.us, idsnoop, predictasearch, handle.tools | Yes in principle: all small single-tool sites. Needs links |
| reverse username lookup | 54.3 | revealer.us, fingerprint.to, footprintiq, instantusername, whatsmyname.io, socialcatfish | Same |
| username checker | 64.8 | instantusername, handle.tools, dnschecker, namecheckup, namecheckly | Same, but much of this intent is "is this name available", which we do not serve |
| deep search username | 65.0 | deepsearch.bio, deepsearch.app, revealer.us, usersearch.com | Same |
| instagram osint | 18.9 | osint.ly, aware-online, github, osintcombine, authentic8, reddit | Hard: specialist and community pages |
| digital footprint checker | 69.4 | security brands (Aura, Bitdefender and similar) | No, not without brand-level authority |
| find my old accounts | 63.0 | support.google.com, accounts.google.com, consumerreports, reddit, bitdefender | No: Google sends this to its own account help |
| find all accounts linked to my email | (none) | reddit, Google support, footprintiq, predictasearch, findsio, ghostsweep | Partly: three small tools are in the top 10 |
| what information is online about me | (none) | reddit, whatdotheyknow, Google My Activity, privacy regulators, Avira, NordVPN | Low |
| run a background check on yourself | (none) | checkr, goodhire, backgroundchecks.com, indeed, a state bureau | No, and MyRecon does not do background checks |
| employee background check | (none) | justifacts, checkr, indeed, nationalbackgroundcheck | No, same reason |

## 3. Why we are not in the top 10

1. **Our own pages compete with each other.** For queries containing
   "username", Google showed 23 different MyRecon URLs in 90 days, every one
   between position 37 and 90:

   | Page | Impr. | Pos. |
   |---|---|---|
   | /username-checker.html | 140 | 62.2 |
   | /videos/reverse-username-search.html | 126 | 68.5 |
   | /blog/best-osint-tools-username-search-comparison.html | 77 | 61.3 |
   | / (homepage) | 69 | 57.2 |
   | /blog/instagram-username-search.html | 52 | 37.8 |
   | /guides/search-usernames-across-social-platforms | 35 | 68.5 |
   | /blog/best-username-search-apps.html | 29 | 69.6 |
   | /blog/best-username-search-tools.html | 24 | 46.5 |
   | /reverse-username-lookup.html | 21 | 74.7 |
   | /blog/reverse-username-lookup-guide.html | 13 | 81.8 |
   | /blog/reverse-username-search.html | 12 | 83.6 |
   | /blog/osint-username-tools-and-techniques.html | 6 | 76.2 |
   | /guides/username-osint-search | 5 | 80.4 |
   | ...and 10 more with 1 to 12 impressions | | |

   Google keeps switching which page it tries, so no single page builds up
   the signals needed to climb. More pages on the same topic make this worse,
   not better.

2. **Authority, not word count, is the gap.** The sites above us for
   "username search" are small, often newer single-tool sites. What they have
   that we lack is links: Search Console's Links report showed 8 linking sites on
   8 Dec 2026. Content
   upgrades on 10 Dec cannot move a page from position 60 to the top 10 on
   their own.

3. **The site is broad but thin per topic.** About 300 sitemap URLs across usernames,
   breaches, Instagram, Discord, WHOIS, DNS, EXIF, privacy, footprint, Audio
   Twin and comparisons, and 148 of 511 known URLs indexed (Pages report,
   10 Dec 2026). Hypothesis, not proven: since the November core update, a
   site this spread out may read to Google as less focused than the
   single-tool sites above us.

4. **Several targets are not winnable by any small site.** "find my old
   accounts" goes to Google's own help pages, "digital footprint checker" to
   security brands, background checks to licensed screening companies.

5. **Some impressions are noise.** The two biggest page-one queries
   (sherlock.xyz, "secured consumer services") are not our audience and will
   never click.

## 4. What to do, in order

1. **One owner page per query cluster.** Proposed owners:
   - username search, username checker, username lookup: /username-checker.html
   - reverse username lookup or search: /reverse-username-lookup.html
   - username search tools compared: /blog/best-username-search-tools.html
   - email accounts and breaches: /reverse-email-lookup.html
   - digital footprint: /digital-footprint-checker.html
   - Deep Search: /deep-search.html

   Point internal anchor text for each cluster at its owner (keyword-map plus
   the related-pages linker). Merging or redirecting the other username pages
   is a later step and needs the owner's approval: the 20 to 23 Nov dip came
   right after merges and retitles.
2. **Links to the owner pages.** Listings in OSINT directories (the OSINT
   Framework PR is open), the PyPI package page, GitHub README links, and
   genuine answers on Reddit or forums that link to the tool page. This is
   the main missing piece.
3. **Quick wins already near page one.** /blog/best-osint-apps-for-android.html
   (position 7 to 12) and the Instagram OSINT guide (position 19 to 25):
   tighten titles to the exact query, keep them fresh.
4. **Stop adding pages on overlapping topics** until the owner pages rank.
5. **Do not chase** background-check, "find my old accounts" and
   "digital footprint checker" head terms.

## 5. The topics requested on 10 Dec, and where each one lives

No new pages were added. Section 3 is the reason: 23 pages already split the
username queries, and another page per phrasing would add competitors, not
rankings. The 729 queries Search Console reported over 90 days include no
"accounts linked to my email" searches, so there is no evidence yet that a
new URL for it would be found.

| Topic | Page that already covers it |
|---|---|
| Deep Search by email or username | /deep-search.html |
| Find an Instagram username | /find/instagram-account |
| Your breached accounts | /reverse-email-lookup.html and /guides/check-email-data-breach.html |
| Find your own accounts | /blog/find-your-own-old-accounts.html and /footprint |
| What is online about you | /digital-footprint-checker.html |
| Your own or an employee's background check | No page. MyRecon does not run background checks; licensed screening companies hold those records and the top 10 |

## 6. Topics we will not target

Pages about finding an ex's, partner's or girlfriend's accounts, uncovering a
friend's or partner's secrets, or digging into someone else's background are
not built. They help people stalk others, and they are the same kind of page
that Google's spam policies, AdSense and Play policy act against. A batch of
new pages built to catch query variants would also repeat the pattern behind
the 17 Nov AdSense rejection (about 75 name-swapped pages). Acceptable related
topics are about the reader themself: checking whether someone is
impersonating you, finding your own exposed accounts, and locking down an
account after a breach.
