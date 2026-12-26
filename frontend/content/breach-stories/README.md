# Breach stories

Plain-language, researched stories for Breach Files articles. The file name is
the breach's HIBP `Name`, the same as in `../breaches/`, for example
`RailYatri.html`. When a story exists, `scripts/build-breaches.js` shows it at
the top of the article in place of the templated "How did it happen? / What was
the motive? / What was the outcome?" blocks. HIBP's description stays on the
page under "The record in Have I Been Pwned", with its CC BY 4.0 credit. If the breach has our own record in `../breach-records/`, that record is shown instead. A researched story also qualifies the article for indexing. Articles without a story use the editorial take.

The Android feed (`assets/data/breaches.json`) does not read these files; it
keeps using `breachStory()`.

## Format

The first line is a JSON comment of dated timeline points. Every date must come
from a listed source. Two to six points, short labels:

```html
<!-- {"timeline":[["2022-12-26","Data taken"],["2023-12-05","Added to HIBP"]]} -->
<h2 id="story">What happened</h2>
<p>...</p>
<h2 id="how">How it happened</h2>
<h2 id="motive">Why it happened</h2>
<h2 id="outcome">What happened next</h2>
<h2 id="prevention">What could have prevented it</h2>  (optional)
<h2 id="for-you">What it means for you</h2>
<h2 id="story-sources">Sources</h2>
<ul><li><a href="https://...">Publisher: title</a>. Supports: ... Read 1 December 2026.</li></ul>
```

Allowed tags: h2 (with exactly those ids), h3, p, ul, ol, li, a, strong, em.
Everything else is stripped. The build fails if `#story` or `#story-sources` is
missing, or if the text contains an en or em dash.

## Rules

- Every factual sentence is backed by a source in the list. Unknowns are stated
  as unknown. No guessed attack methods, motives, numbers or dates.
- No invented people, quotes or dialogue. "Imagine you..." is fine.
- Written so a 12-year-old can follow it, without talking down. Explain terms
  through this breach, not with a generic explainer that would fit any page.
- Length follows the facts: about 500 words when little is public, up to about
  1,200 when the record supports it.
- The optional `#prevention` section is analysis, not reporting. It says so,
  never names an entry point the company has not confirmed, and ties each fix
  to a documented fact of this breach plus a cited standard (OWASP, CISA, NIST,
  RFC). Generic advice that would fit any breach does not belong in it.
