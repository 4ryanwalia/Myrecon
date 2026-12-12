# MyOSINT release review • 12 December 2026

This is a local MyOSINT build from revision 8636240a plus the changes in this branch. Production observations are recorded in [the baseline](seo-audit-before.md). No listing, Google report or customer record was changed.

## What a visitor sees

| Area | Previous experience | Release candidate |
|---|---|---|
| Title | MyOSINT &#124; Official Website and Username Search | Free OSINT Tools & Username Search &#124; MyOSINT |
| Search snippet | Emphasized the official domain before describing the service | Search usernames across 100 platforms without signing up or 560+ with a free account. Check email breaches and review your digital footprint with MyOSINT. |
| Heading | Small keyword line with animated phrases | “Discover your digital footprint.” appears in static HTML. The introduction links the headline to the action. |
| Tool | Generic input and “Investigate” | Labeled username or profile link field. “Search free” on Quick, “Search” when a different mode or tier is selected. An empty input regains focus and announces the expected entry. |
| Plans | Monthly, yearly and a one-time purchase | Monthly or yearly subscription, with currency switching, full renewal cost and comparison. Existing purchases remain supported. |
| Evidence | Rebranding invalidated published checksums | The original evidence bytes stay unchanged. Two study pages present counts, accessible charts and limits. |
| Articles | Same four calls to action on every article | One contextual next step and up to three related articles selected by topic. |

The homepage is a starting point for a range of free tools. The dedicated username checker, reverse lookup and footprint pages retain their respective tasks. Official publisher context remains on About and in the organization graph. The existing 1200 × 630 social image, logo, radar, monochrome palette and burgundy controls remain. The image describes public profile coverage. The new copy specifies which coverage requires an account.

## Crawl and publication

The isolated release retains all 218 sitemap pages and eight child sitemaps. All 15,531 same-host links passed checks for missing files, redirects and fragments. The visible password tab replaces a link to an unsupported password mode fragment. Every page is reachable within two steps. A single public URL set still does not establish Google indexing.

The HTML audit found five pairs of similar titles. Four are distinct breach records with shared terminology. The fifth pair concerns two old-account articles. The narrower page covers public traces of known handles, the broader guide starts from account records and email. Keep distinct pages until query and task data justify consolidation. See the [intent map](seo-keyword-map.md).

The builder preserves crawler restrictions, canonical paths and linkable dataset paths. The /footprint page gains missing social tags. The sitemap index reads last modification dates from the retained entries in each child. The old /vs/ date incorrectly reflected an excluded document. Fifteen entries lack a reliable date in the Git-free staging build, so their dates are omitted. Subsequent builds should use the source history when available and explicit editorial dates for substantive changes.

## What remains uncertain

Search Console’s submitted count will change as Google processes the domain. The HTTP apex chain, provider-hosted pack listing, external Play description and account-level Analytics configuration remain outside the local build. No improvement in rankings, traffic, revenue, customer retention or AI citations has been measured. See [technical validation](seo-technical-validation.md), [performance](performance-report.md) and the [measurement plan](analytics/measurement-plan.md).
