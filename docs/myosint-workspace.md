# MyOSINT workspace

## How the site is assembled

The shared static frontend serves more than one brand. In a clean disposable checkout the existing build command renders the shared content, applies `SITE_VARIANT=myosint`, produces the research library, optimizes assets and localizes photos. The build edits and prunes the copy it runs in. **Never build in a working checkout with edits you want to keep.**

The product layout comes from `frontend/scripts/site-variants/myosint/`. The transform in `scripts/site-variant.js` runs after the existing identity and URL rewrites. Preserve DOM IDs used by account, subscription and search code. Keep essential content and navigation in the HTML. Treat a missing required control as a build or test failure.

| File group | Responsibility |
| --- | --- |
| `workspace.cjs`, `workspace.js`, `orbit.js`, `shared.css`, `home.css`, `reference.css` | Product and editorial navigation, language, responsive search controls, field descriptions, themes, direct links and font declarations. Dedicated library and standalone layouts retain their own navigation. |
| `reports.cjs`, `reports.js`, `reports.css` | Fictional walkthrough, visible report counts, limitations, source evidence, profile cards, page-only ownership controls and shortcuts to existing actions. |
| `pricing.cjs`, `pricing.css` | Transform the existing offer and checkout elements. Reuse the live provider, plan, account management, agreement and legal controls. |
| `measurement.cjs`, `measurement.js`, `library/build.js` | Apply opt-in product measurement to interactive pages, including worksheets produced after the main variant. See [measurement.md](../frontend/scripts/site-variants/myosint/measurement.md). |
| `frontend/assets/js/` | Existing shared scripts continue to own runtime state. Product-specific hooks use the variant markup or optional measurement API. |

There is no new server, model dependency, identity store or billing migration. The backend and verified provider state decide access, trial eligibility and subscription activation. Display names Quick, Standard and Extended correspond to the existing runtime values `standard`, `full` and `extended`. The UI must never manufacture access or extrapolate from withheld findings.

## Design system

The token source is `shared.css`. The search action uses the ivory of the brand mark on charcoal, with dark ink on warm paper for the light theme. Gold distinguishes Pro and its trial controls in both themes. New status labels pair text with color.

On desktop, the orbit sits beside the headline and the search tool spans the row below. The sweep follows the CSS animation clock and lights selected platforms as the arm reaches them. Each icon and connector keeps its own color until the turn ends. The central border follows the latest contact. The illustration receives no query data and shows no verdicts. Compact screens show two rings. The animation suspends offscreen and respects reduced motion.

| Role | Dark | Light |
| --- | --- | --- |
| Background · surface · raised | `#101111` · `#191a1a` · `#222322` | `#f8f7f2` · `#fffefa` · `#f1f0ea` |
| Primary · secondary · muted text | `#f7f5ed` · `#c7c7be` · `#a6a79e` | `#1a1b19` · `#484943` · `#64665e` |
| Accent · action · action text | `#eeeadd` · `#f7f5ed` · `#181814` | `#383830` · `#1c1d1a` · `#fffefa` |
| Pro · Pro action text | `#ffcf6a` · `#241906` | `#885909` · white |
| Success · uncertain · error | `#53d4a5` · `#edbe73` · `#ff8791` | `#116844` · `#89500a` · `#b22136` |

- Use the bundled Inter for reading and JetBrains Mono for identifiers, counters and short technical labels. One variable declaration per Unicode range preserves the existing local files. Check the weight axes before changing those files.
- Use multiples of 4 px. Controls generally use a 10 px corner radius, panels 16 px. Use 1 px borders to separate surfaces. Reserve shadows for overlays.
- The search panel is centered with room on both sides. At 800 px navigation switches to a menu. At small widths the search action stacks below the field. Pricing and report grids collapse independently. Use dynamic viewport height for the menu and checkout, with internal scrolling where needed.
- Focus uses a 2 px outline. Keep native form elements, semantic links, button names, Escape handling and focus restoration. Preserve the existing arrow-key behavior for tabs and the slash shortcut outside text input.
- Fast feedback takes 120 ms and normal transitions 180 ms with `cubic-bezier(.2,.7,.24,1)`. The billing control moves a white selection pill between equal columns in 240 ms. Keep the full annual charge visible. Avoid timed pretend progress. The reduced motion rule removes transitions, animations and smooth scrolling. Keep the navigation above content using `--ms-nav-layer` and local disclosures using `--ms-popover`.
- Keep limited, unknown, failed and absent results distinct. Matching a public username cannot establish ownership. The insight block reads visible evidence in the page. No report text is sent to a model. Keep sample records labeled fictional.

## Verification

Use Node 22, npm, Chrome, and Python 3.9 or newer for the static checks. From the disposable copy's `frontend` directory in PowerShell, run source tests before building. Generated public Markdown is a prerequisite of the repository's editorial tests.

```powershell
npm ci
node -e "require('./scripts/build-public-markdown').buildPublicMarkdown(process.cwd())"
node --test --test-concurrency=4 (Get-ChildItem tests/*.test.cjs,tests/*.test.mjs,scripts/*.test.js -File | ForEach-Object FullName)
$env:SITE_VARIANT = 'myosint'
npm run build
python tests/validate_myosint.py .
node tests/myosint-layout.cjs . ../layout-check
node tests/myosint-journeys.cjs . ../journey-check
node tests/myosint-orbit.cjs . ../orbit-check
```

Review exit codes at each step. The layout and journey scripts use synthetic responses. Run original standalone browser scripts on a separate shared source copy, with third-party traffic blocked and repository photos substituted for remote images. For timing comparisons run `node tests/myosint-layout.cjs . ../comparison --compare <absolute-path-to-built-baseline>`. Use a second clean copy at the base revision with the same site variant. Keep the live probe disabled for offline testing.

## Release and rollback

1. Obtain explicit release approval. Check the current production revision and retain its immutable deployment identifier. Review the integrated diff against the then-current main branch. Keep the normal checks for the shared publication too. A push to a connected branch may publish automatically.
2. Use the existing MyOSINT frontend project with its current domain, redirect rules, environment configuration and secrets. The root directory is `frontend`, the variant is `myosint`, the build command is `npm run build` and output is `.`. Do not upload a working checkout. No server deployment or billing change is needed.
3. On an authorized isolated preview, verify sign-in and sign-out with a test identity, guest restrictions, regional prices, authorization, dismissal and recovery with sandbox accounts. Check a mobile keyboard, screen reader, reduced motion, and the analytics controls with authorized test traffic. Verify canonical URLs, the sitemap and a sample of hashed assets.
4. After explicit approval, promote the approved immutable artifact through the existing project. Check homepage, pricing, Deep Search, sample navigation, static assets, cookie choices and sign-in entry points. Review error rates and compare verified billing outcomes with the prior release. Do not use a real purchase as a smoke test.
5. If access, billing, consent, search or navigation regresses, restore the recorded previous deployment in the host. Verify live routes and old asset hashes. Inspect any affected billing records read-only. Do not reverse provider transactions, alter user accounts or replay webhooks as part of a frontend rollback. Revert the release commit on a clean branch, rerun checks, and obtain approval for any further deployment.
