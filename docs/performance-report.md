# MyOSINT performance and mobile review

12 December 2026 • The homepage became smaller and steadier. The main action moved up 181 CSS pixels on a 390 px screen. **Median local homepage LCP increased by 42 ms** in the primary comparison. There is no basis for a claim that the released site is faster.

## Measured local results

The table reports before → candidate medians. The [108 observations](seo-evidence/paired-loads.csv) include FCP, LCP, load-time layout shift, resource count, decoded bytes and DOM size. Raw data in that file retains six decimals for shift scores.

| Route | LCP, ms | Load CLS | Same-origin bytes |
|---|---:|---:|---:|
| / | 342 → 384 | 0.01936 → 0 | 601,343 → 579,110 |
| /pricing | 308 → 322 | 0.00013 → 0.00013 | 440,534 → 433,186 |
| /username-checker.html | 238 → 266 | 0.02278 → 0.00090 | 257,559 → 260,016 |
| /reverse-username-lookup.html | 278 → 236 | 0 → 0 | 254,494 → 257,333 |
| /digital-footprint-checker.html | 246 → 270 | 0 → 0 | 259,813 → 262,572 |
| /app.html | 218 → 230 | 0 → 0 | 370,519 → 374,033 |
| /blog/ | 194 → 194 | 0 → 0 | 268,062 → 271,186 |
| /blog/username-search-benchmark-research.html | 226 → 234 | 0.00021 → 0.00043 | 265,100 → 269,520 |
| /guides/username-osint-search.html | 192 → 206 | 0 → 0 | 369,323 → 372,107 |

The [browser harness](../frontend/tests/myosint-layout.cjs) used Chrome 158.0.8127.108 on Windows, 390 × 844 CSS px, reduced motion, unthrottled localhost and one page at a time. It alternated the starting build in each pair. Each route had six loads per edition. Playwright routing disabled HTTP caching. The US guest, catalog and external scripts were simulated. Service workers were blocked. We observed buffered paint and shifts without recent input through font readiness plus 700 ms. The shift metric covers initial load only. Bytes sum decoded same-origin document and resources. These are local observations without CDN compression, real ads, provider latencies or human interaction.

## What explains the changes

- The homepage removed the rotating headline assets and extra decorative nodes. DOM elements fell from 862 to 805, same-origin resource entries from 31 to 29 and decoded local bytes by 22,233 (3.7%). The blocking CSS bundle shrank from 171,682 to 170,604 bytes. The build optimizer reported 67 shared assets totaling 630,623 optimized bytes before and 66 totaling 616,247 after. This total spans the site.
- Pricing shed 33 DOM elements and 7,348 decoded bytes. Other pages picked up 2,457–4,420 bytes in the local sample. The shared measurement script accounts for 2,327 extra bytes. Updated explanations, local charts and contextual links add content without extra image or chart-library requests. The observed article resource count remained 11.
- On home the field and sample choices reserve space before interaction code binds. The visible heading is present in HTML. The local monospace font is preloaded and the separate decorative effect is skipped for reduced motion. The username page reserves space while its interactive component initializes. Existing local fonts, image optimization, caching policy and deferred scripts remain in place. Production baseline HTML used Brotli. Cache delivery of the changes is unverified.
- The browser reported FCP and LCP together in the primary comparison. Seven of nine routes had a higher median, one tied and one improved. Home observations ranged from 312 to 644 ms before and 336 to 440 ms after. Host timing varied and the two ranges overlap. The higher medians merit a repeat on representative networks.
- A [separate font check](seo-evidence/home-font.csv) rotated three conditions over 27 loads on home. The median was 336 ms before, 360 ms on the candidate and 364 ms with just its JetBrains Mono preload removed from the locally served markup. The font response ended at 70 ms with the preload and 359 ms without. The largest painted element was a paragraph in all three cases. Removing the preload did not recover the baseline timing and introduced a small shift. Keep the preload. Investigate the initial script and style cost with a production trace before changing shared loading order.

## Layout, access and visual record

The [layout measurements](seo-evidence/layouts.csv) cover nine pages at 320, 360, 375, 390, 414, 768, 1024, 1280, 1440 and 1920 px for both releases. No candidate page showed horizontal overflow. The button moved from y=808 to 575 at 320 × 640 and now ends at 627. At 390 × 844 it moved from 755 to 574. At 1440 × 900 it moved from 597 to 547. The 390 px button is 324 × 52, the field is 324 × 52 and the mobile tool tabs have a 44 px minimum height. White on the default #a00a38 button calculates to 8.09:1 contrast.

The browser checked the input-to-button focus indicator, left-to-right tab movement, all seven selected states and field labels, Quick versus paid messaging, error focus and announcement text, a linked email mode and Escape handling for navigation and the annual review dialog. Billing checks include the disabled confirmation before consent. Separate scripts covered guest and signed-in loading and result states. These viewport checks cannot establish full accessibility conformance, screen-reader behavior, touch keyboard layout on physical devices or a field INP score.

| Page | Phone, 390 px | Desktop, 1440 px |
|---|---|---|
| Homepage | [Before](seo-evidence/before/home-390.png) · [After](seo-evidence/after/home-390.png) | [Before](seo-evidence/before/home-1440.png) · [After](seo-evidence/after/home-1440.png) |
| Pricing | [Before](seo-evidence/before/pricing-390.png) · [After](seo-evidence/after/pricing-390.png) | [Before](seo-evidence/before/pricing-1440.png) · [After](seo-evidence/after/pricing-1440.png) |
| Benchmark | [Before](seo-evidence/before/research-390.png) · [After](seo-evidence/after/research-390.png) | [Before](seo-evidence/before/research-1440.png) · [After](seo-evidence/after/research-1440.png) |

[Reproduction commands](seo-technical-validation.md) describe the two isolated builds. For the diagnostic, use the same home route in the order before, candidate, no preload, candidate, no preload, before, no preload, before, candidate, repeated three times. Record resource responseEnd for the CSS bundle and JetBrains Mono file. Do not combine this diagnostic with the primary run.

Search Console reported insufficient field usage for both device classes. No field p75, Lighthouse score, real-user INP or change in conversion was measured. Recheck [the measurement register](analytics/measurement-plan.md) after release.
