/* Breach Files, static article generator.
 *
 * Builds /breaches/ from Have I Been Pwned's public breach catalogue: one
 * article per tracked breach, an index with the running totals and a
 * year-by-year view, and a JSON feed the Android app reads later.
 *
 * WHY IT IS BUILT RATHER THAN FETCHED
 * The obvious version calls HIBP from the browser, the API is keyless and
 * sends Access-Control-Allow-Origin: *, so it would work. It would also ship
 * a megabyte to every visitor and leave the articles invisible to search
 * engines, which for a page whose whole purpose is to be found and read is
 * the wrong trade. Generating real pages costs one build and earns indexing.
 *
 * OUR OWN RECORDS COME FIRST
 * A file in content/breach-records/<Name>.json replaces the HIBP entry for that
 * breach everywhere: page, Android feed and API. Its facts come from company
 * statements, regulators, courts and news reports. See breach-records.js.
 *
 * WHAT IS OURS AND WHAT IS NOT (entries without a record of our own)
 * HIBP's breach data is licensed CC BY 4.0, so its description may be
 * republished with attribution, and every page does attribute it, in the
 * article body rather than buried in a footer. Everything around that
 * description is generated here from the structured fields: the severity
 * score, what each leaked data class means for a person, the scale
 * comparison, the timeline, and what to do now. Every sentence in that
 * generated section derives from a number or a flag in the record, so the
 * analysis cannot drift from the evidence, which is the whole reason it is
 * computed rather than written.
 *
 * Where a hand-written take exists in content/breaches/<Name>.html it is
 * placed above the generated analysis under a clear byline. That is the seam
 * for editorial: write one when a breach deserves it, leave it alone
 * otherwise, and the page still stands up.
 *
 * Run: node scripts/build-breaches.js
 */

const fs = require("fs");
const path = require("path");
const { PAGE_LOCATION } = require('./install-google-tag');
const breachPageFooter = require('./breach-page-footer');
const { breachStory, unknownMotive } = require('./breach-story');
const { OWN_SOURCE, applyRecords, attribution, countText, loadRecords } = require('./breach-records');
const { attribute, toUrlPath, fileForUrl, validDate } = require('./build-sitemap');
const archiveRevisions = require('../content/breach-archive-revisions.json');

const numCompact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 0 }).format;
const ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(ROOT, "breaches");
const DATA_DIR = path.join(ROOT, "assets", "data");
const EDITORIAL_DIR = path.join(ROOT, "content", "breaches");
// Researched, plain-language stories (added 2026-12-01). One optional file per
// breach: content/breach-stories/<Name>.html. When it exists it replaces the
// templated how/motive/outcome blocks on the web page only; the Android feed
// keeps using breachStory(). Every fact in a story must cite a source listed in
// its own Sources section. See content/breach-stories/README.md.
const STORY_DIR = path.join(ROOT, "content", "breach-stories");
const STORY_IDS = new Set(["story", "how", "motive", "outcome", "prevention", "for-you", "story-sources"]);

const SITE = "https://www.myrecon.xyz";
const SOURCE = "https://haveibeenpwned.com/api/v3/breaches";
const LICENCE = "https://creativecommons.org/licenses/by/4.0/";
const archiveUpdates = new Map(Object.entries(archiveRevisions)
  .sort(([first], [second]) => first.localeCompare(second))
  .flatMap(([date, { revision, records }]) => {
    if (validDate(date) !== date || !/^[a-f0-9]{40}$/.test(revision)) {
      throw new Error(`Invalid breach archive revision for ${date}`);
    }
    return records.map(name => [name, { date, revision }]);
  }));

// Use the default Play listing; this referrer distinguishes breach pages in
// acquisition reports without being interpreted as an app invite.
const PLAY_ALERTS =
  "https://play.google.com/store/apps/details?id=com.Myrecon.osint" +
  "&referrer=utm_source%3Dmyrecon.xyz%26utm_medium%3Dbreach_page%26utm_campaign%3Dbreach_alerts";

/** How far back the archive reaches. */
const YEARS = 7;

/**
 * The seed set that opens the archive.
 *
 * Split rather than simply "the biggest", because the biggest are almost
 * entirely credential dumps and stealer-log collections, enormous, genuinely
 * important, and completely faceless. There is no company to name, no incident
 * to describe and no logo to show, so an archive of those is one nobody wants
 * to read. Weighting toward named companies gives the archive the thing it is
 * for: a story with somebody in it. The largest aggregates still get their
 * slots, because leaving out the biggest exposures on record to make the page
 * prettier would be its own kind of dishonesty.
 *
 * FIVE PER YEAR, AND EVERY ONE OF THEM WRITTEN ON
 * The seed is bounded rather than "everything HIBP has", and the bound is not
 * really a number, it is how many entries somebody has written a take for.
 * These pages quote HIBP's description under CC BY and generate the rest from
 * the record, which makes them genuinely useful and also makes them thin if
 * there are enough of them: a site whose bulk is templated summaries of
 * somebody else's dataset reads as replicated content however good the
 * analysis is. What stops that is content/breaches/<Name>.html. Raising these
 * numbers without writing those files is the one move that makes the archive
 * worse while appearing to make it bigger, so the build prints the count of
 * articles carrying a take next to the total, if those two numbers are not
 * equal, the gap is the work that has not been done yet.
 *
 * The long-form original reporting lives in /breaches/case-files/, and the
 * ratio between the two sections is a thing to keep an eye on: the archive
 * should stay the index, not the body of work.
 */
const SEED_NAMED_TOTAL = 35;
const SEED_AGGREGATE = 6;

/**
 * Everything HIBP publishes from this date onward gets an article.
 *
 * Keyed on AddedDate, not BreachDate: a breach from 2021 disclosed next month
 * is news next month. Older material stays out unless it made the seed set,
 * which is what keeps the archive a curated thing rather than a dump.
 */
const TRACK_ADDED_SINCE = "2026-09-07";

// ── Analysis ─────────────────────────────────────────────────────

/**
 * What each leaked field actually costs the person it belongs to.
 *
 * `weight` drives the severity score; `why` is printed verbatim. Both are
 * deliberately about consequences rather than categories, "passwords were
 * exposed" tells a reader nothing they can act on, and "anyone who reused
 * that password elsewhere has those accounts exposed too" tells them exactly
 * what to go and do.
 */
const DATA_CLASSES = {
  "Passwords": { weight: 30, why: "Anyone reusing this password elsewhere has those accounts exposed too, credential stuffing is automated and tries them all within days." },
  "Historical passwords": { weight: 26, why: "Old passwords reveal the pattern people build new ones from, which makes the current one guessable." },
  "Auth tokens": { weight: 28, why: "A stolen session token can be used without ever knowing the password, and password changes do not always invalidate it." },
  "Security questions and answers": { weight: 24, why: "These are reused across banks and email providers, and unlike a password almost nobody ever changes them." },
  "Password hints": { weight: 18, why: "A hint written by the account holder often gives the password away to anyone who knows a little about them." },
  "Social security numbers": { weight: 32, why: "A government identifier cannot be reissued on request. This is the raw material for opening credit in someone else's name." },
  "Government issued IDs": { weight: 30, why: "Passport and licence numbers are used to prove identity to banks and telecoms, and they are effectively permanent." },
  "Credit cards": { weight: 28, why: "Directly spendable until the card is cancelled, and card numbers circulate for years after a breach." },
  "Partial credit card data": { weight: 14, why: "Not enough to spend, but enough to convince a victim that a caller is genuinely from their bank." },
  "Payment histories": { weight: 14, why: "Shows what someone buys and from whom, the detail that makes a phishing message land." },
  "Bank account numbers": { weight: 26, why: "Enables direct-debit fraud and gives a caller the detail needed to sound like the bank." },
  "Health insurance information": { weight: 24, why: "Medical identity fraud is slow to detect and hard to unwind, and the data itself is sensitive for life." },
  "Private messages": { weight: 26, why: "Content nobody wrote expecting an audience. The damage here is not fraud, it is exposure." },
  "Sexual orientation": { weight: 28, why: "In some countries this information puts people in physical and legal danger, regardless of how the breach happened." },
  "Physical addresses": { weight: 20, why: "Where someone actually lives. Combined with a name this moves the risk off the internet." },
  "Phone numbers": { weight: 18, why: "Enables SIM-swap attacks against SMS two-factor codes, and puts the number on scam-call lists indefinitely." },
  "Dates of birth": { weight: 16, why: "One of the three things call centres ask to verify identity, and it never changes." },
  "Names": { weight: 10, why: "Turns an anonymous address into an identified person, which is what makes targeted phishing possible." },
  "Email addresses": { weight: 8, why: "An exposed address may be used in phishing attempts. Treat unexpected messages with caution." },
  "Usernames": { weight: 8, why: "A matching handle can be a lead to other profiles, but does not prove shared ownership." },
  "IP addresses": { weight: 10, why: "Approximate location at the time of use, and a way to correlate accounts across services." },
  "Geographic locations": { weight: 12, why: "Where the account was used, which narrows a person down further than most people expect." },
  "Genders": { weight: 4, why: "Small on its own; useful to anyone assembling a fuller profile." },
  "Employers": { weight: 10, why: "Connects a personal account to a workplace, which is how attackers pivot from a person to a company." },
  "Job titles": { weight: 8, why: "Identifies who has access to what, which is how targets for business email compromise are picked." },
  "Bios": { weight: 6, why: "Self-written detail that often contains far more identifying information than people remember putting there." },
  "Browsing histories": { weight: 20, why: "A record of interests and habits that most people would consider private." },
  "Website activity": { weight: 12, why: "What was done on the site and when, which can be sensitive depending on the site." },
  "Device information": { weight: 8, why: "Fingerprints a device across services and helps an attacker imitate a trusted login." },
  "Purchases": { weight: 10, why: "What was bought and when, detail that makes an impersonation convincing." },
  "Physical attributes": { weight: 8, why: "Descriptive personal detail, sensitive in combination with a name and address." },
};

const DEFAULT_CLASS = { weight: 6, why: "Adds detail to a profile that can be assembled from several breaches at once." };

/** Rounded reference populations, for making a raw count mean something. */
const POPULATIONS = [
  ["the world", 8_100_000_000],
  ["India", 1_430_000_000],
  ["China", 1_420_000_000],
  ["the United States", 340_000_000],
  ["Brazil", 217_000_000],
  ["Russia", 144_000_000],
  ["Japan", 124_000_000],
  ["Germany", 84_000_000],
  ["the United Kingdom", 68_000_000],
  ["Canada", 40_000_000],
  ["Australia", 27_000_000],
];

/**
 * Severity, 0–100.
 *
 * Three parts: how many people, how damaging the specific fields are, and
 * whether the breach is confirmed. Scale is logarithmic because the step from
 * ten thousand to a million matters far more than a million to two, and the
 * sensitivity term uses diminishing returns so a long list of minor fields
 * can never outweigh one catastrophic one.
 */
function severity(b) {
  const count = Math.max(b.PwnCount || 0, 1);
  const scale = Math.min(45, Math.max(0, (Math.log10(count) - 4) * 9));

  const weights = (b.DataClasses || [])
    .map((c) => (DATA_CLASSES[c] || DEFAULT_CLASS).weight)
    .sort((a, z) => z - a);
  const sensitivity = Math.min(
    40,
    weights.reduce((sum, w, i) => sum + w * Math.pow(0.55, i), 0),
  );

  let flags = 0;
  if (b.IsVerified) flags += 5;
  if (b.IsSensitive) flags += 5;
  if (b.IsMalware || b.IsStealerLog) flags += 5;

  const score = Math.round(Math.min(100, scale + sensitivity + flags));
  const band =
    score >= 80 ? "Critical" : score >= 60 ? "Severe" : score >= 40 ? "Serious" : "Moderate";
  return { score, band };
}

/** Compare the address count to a familiar scale. */
function scaleLine(count) {
  if (!count) return null;
  for (const [place, pop] of POPULATIONS) {
    if (count >= pop) {
      const times = count / pop;
      if (times >= 1.5) {
        return `The address count is about ${times.toFixed(1)}× the population of ${place}.`;
      }
      return `The address count is roughly the size of the population of ${place}.`;
    }
  }
  const [place, pop] = POPULATIONS[POPULATIONS.length - 1];
  const share = Math.round((count / pop) * 100);
  if (share >= 5) return `The address count is about ${share}% of the population of ${place}.`;
  return null;
}

/**
 * What the reader should actually do, derived from what leaked.
 *
 * Ordered by urgency and de-duplicated, because advice that lists everything
 * is advice nobody follows.
 */
function actions(b) {
  const has = (c) => (b.DataClasses || []).includes(c);
  const out = [];

  if (has("Passwords") || has("Historical passwords")) {
    out.push("Change this password anywhere you reused it, starting with your email account, that is the one that can reset all the others.");
  }
  if (has("Auth tokens")) {
    out.push("Sign out of all sessions in the account's security settings. Changing a password does not always kill an existing session.");
  }
  if (has("Security questions and answers") || has("Password hints")) {
    out.push("Change your security answers on other sites too. Treat them as passwords, and there is no rule that says they have to be true.");
  }
  if (has("Phone numbers")) {
    out.push("Move two-factor authentication off SMS and onto an authenticator app, which a SIM swap cannot intercept.");
  }
  if (has("Credit cards") || has("Bank account numbers") || has("Payment histories")) {
    out.push("Check statements for the months after the breach date and ask your bank for a replacement card if the number was full.");
  }
  if (has("Social security numbers") || has("Government issued IDs")) {
    out.push("Consider a credit freeze. A government identifier cannot be changed, so limiting what can be opened in your name is the only real control.");
  }
  if (has("Physical addresses")) {
    out.push("Be sceptical of post and callers who already know your address, knowing it is no longer evidence of anything.");
  }
  out.push("Be alert to phishing. A message may use details from exposed or collected records to appear familiar; verify requests through the service directly.");
  return out;
}

/**
 * Guides worth linking from a breach, chosen by what leaked.
 *
 * Internal links only earn anything when the anchor describes the
 * destination and the destination genuinely follows from the page. Keying
 * them on the data classes does both: a breach that exposed passwords links
 * to the password guide because that is the next thing that reader needs,
 * not because a template had a slot for it.
 */
const CLASS_GUIDES = [
  ["Passwords", "/guides/strong-passwords-guide.html", "how to build passwords that survive a breach"],
  ["Historical passwords", "/guides/strong-passwords-guide.html", "how to build passwords that survive a breach"],
  ["Phone numbers", "/guides/two-factor-authentication.html", "why SMS two-factor is the weakest kind"],
  ["Auth tokens", "/guides/two-factor-authentication.html", "why SMS two-factor is the weakest kind"],
  ["Email addresses", "/guides/how-to-spot-phishing.html", "how to spot the phishing that follows a breach"],
  ["Physical addresses", "/guides/reduce-your-digital-footprint.html", "how to reduce what is public about you"],
  ["Names", "/guides/how-data-brokers-work.html", "how data brokers turn a leak into a profile"],
  ["Usernames", "/guides/username-osint-search.html", "what a single username reveals across platforms"],
];

function guideLinks(b) {
  const seen = new Set();
  const out = [];
  (b.DataClasses || []).forEach((c) => {
    const hit = CLASS_GUIDES.find((g) => g[0] === c);
    if (hit && !seen.has(hit[1])) {
      seen.add(hit[1]);
      out.push(hit);
    }
  });
  if (!seen.has("/guides/check-email-data-breach.html")) {
    out.push(["", "/guides/check-email-data-breach.html", "how to check whether your email is in a breach"]);
  }
  return out.slice(0, 4);
}

// ── Selection ────────────────────────────────────────────────────

function withinWindow(b, cutoffISO) {
  return (b.BreachDate || "") >= cutoffISO;
}

function select(all) {
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - YEARS);
  const cutoffISO = cutoff.toISOString().slice(0, 10);

  const window = all
    .filter((b) => withinWindow(b, cutoffISO))
    .filter((b) => !b.IsFabricated && !b.IsRetired);

  const biggest = (list) => [...list].sort((a, b) => (b.PwnCount || 0) - (a.PwnCount || 0));

  // A breach with a domain of its own is an incident at an identifiable
  // organisation; everything else is an aggregate someone assembled.
  const isNamed = (b) => !!b.Domain && !b.IsStealerLog && !b.IsSpamList;

  // Spread the seed across the window rather than taking the ten biggest
  // outright. Ranked purely by size the archive collapses into the last two
  // years, recent aggregates dwarf everything before them, and an archive
  // that claims five years while showing two is not an archive. Two named
  // breaches per year covers the span and keeps every entry a company with a
  // story attached.
  const thisYear = new Date().getFullYear();
  const perYear = Math.max(1, Math.round(SEED_NAMED_TOTAL / YEARS));
  const named = [];
  for (let y = thisYear; y > thisYear - YEARS; y -= 1) {
    const inYear = window.filter((b) => isNamed(b) && (b.BreachDate || "").startsWith(String(y)));
    named.push(...biggest(inYear).slice(0, perYear));
  }

  // The largest aggregates still earn their slots. They are faceless, but
  // they are also the biggest exposures on record, and dropping them to make
  // the page tidier would misrepresent the scale of the problem.
  const aggregate = biggest(window.filter((b) => !isNamed(b))).slice(0, SEED_AGGREGATE);

  // From the cutoff onward everything is covered, whichever kind it is,
  // curation applies to the back catalogue, not to the news.
  const fresh = all.filter(b => !b.IsFabricated && !b.IsRetired).filter((b) => (b.AddedDate || "").slice(0, 10) >= TRACK_ADDED_SINCE);

  const byName = new Map();
  const withEditorial = all.filter(b => !b.IsFabricated && !b.IsRetired && (b.Own || readEditorial(b.Name)));
  [...named, ...aggregate, ...fresh, ...withEditorial].forEach((b) => byName.set(b.Name, b));
  return [...byName.values()].sort((a, b) => (b.BreachDate || "").localeCompare(a.BreachDate || ""));
}

// ── Rendering ────────────────────────────────────────────────────

const esc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const slug = (s) =>
  String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * Titles and descriptions that survive the search results page.
 *
 * Google cuts a title around 60 characters and a description around 160. The
 * breach names come from HIBP and vary enormously, "Suno" and
 * "SynthientCredentialStuffingThreatData" go through this same template, so
 * one format string cannot serve both. The old one produced a 95-character
 * title, cut mid-phrase in the results.
 *
 * So instead of truncating the finished string and leaving a severed word in
 * front of searchers, the title is offered as a list of progressively shorter
 * phrasings and the longest one that fits is chosen. Every candidate is a
 * complete, readable line, so even the shortest reads as written.
 */
/**
 * "<name> Data Breach", except that several HIBP titles already end in the
 * word Data, "Synthient Credential Stuffing Threat Data", which produced
 * "Threat Data Data Breach" in the results page.
 */
const breachPhrase = (title) =>
  /\bdata$/i.test(title.trim()) ? `${title} Breach` : `${title} Data Breach`;

const TITLE_MIN = 40;
const TITLE_MAX = 60;
function fitTitle(candidates) {
  for (const c of candidates) if (c.length >= TITLE_MIN && c.length <= TITLE_MAX) return c;
  for (const c of candidates) if (c.length <= TITLE_MAX) return c;
  // Every phrasing is still over: the name alone is enormous. Cut on a word
  // boundary and mark the cut rather than slicing through a word.
  const last = candidates[candidates.length - 1];
  const cut = last.slice(0, TITLE_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut).trimEnd() + "…";
}

/**
 * Trim to the description limit on a sentence boundary where there is one and
 * a word boundary otherwise. The previous .slice(0, 180) was both over the
 * limit and liable to stop mid-word.
 */
const DESC_MAX = 160;
const DESC_MIN = 140;
function fitDescription(text) {
  if (text.length <= DESC_MAX) return text;
  const window = text.slice(0, DESC_MAX);
  // A clean full stop is the nicest ending, but only if it still leaves a
  // description worth showing. Dropping a whole sentence to land on 127
  // characters wastes a third of the space Google gives us, so below the
  // useful floor we keep the words and mark the trim instead.
  const stop = window.lastIndexOf(". ");
  if (stop >= DESC_MIN) return window.slice(0, stop + 1);
  const space = window.lastIndexOf(" ");
  return (space > 0 ? window.slice(0, space) : window).trimEnd() + "…";
}

const num = (n) => Number(n || 0).toLocaleString("en-GB");

function prettyDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function sourceDate(label, iso) {
  const day = (iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return "";
  return `${label} <time datetime="${day}">${esc(prettyDate(day))}</time>`;
}

/**
 * HIBP descriptions contain anchors and paragraph markup by design.
 *
 * They are allowed through, but only those tags: the field is third-party
 * content rendered into our pages, and a permissive pass-through of arbitrary
 * HTML from any upstream source is how a content pipeline becomes an XSS
 * vector. Everything else is escaped.
 */
function sanitise(html) {
  if (!html) return "";
  const allowed = /^<\/?(?:a|b|strong|i|em|p|br|ul|ol|li)(?:\s[^<>]*)?>$/i;
  return String(html).replace(/<[^>]*>/g, (tag) => {
    if (!allowed.test(tag)) return "";
    if (/^<a\s/i.test(tag)) {
      const href = /href\s*=\s*["']([^"']*)["']/i.exec(tag);
      const url = href && /^https?:\/\//i.test(href[1]) ? normaliseUrl(href[1]) : null;
      return url
        ? `<a href="${esc(url)}" target="_blank" rel="noopener nofollow">`
        : "<span>";
    }
    return tag;
  });
}

/**
 * Collapse redirect hops in links that arrive inside HIBP's descriptions.
 *
 * twitter.com/... has 301'd to x.com/... since the rename, so every one of
 * these was costing a reader, and a crawler following the link, an extra
 * round trip to land in the same place. The text is HIBP's under CC BY and is
 * not touched; only the href target is pointed at where it already ends up.
 */
function normaliseUrl(url) {
  let out = url.replace(/^https?:\/\/(?:www\.)?twitter\.com\//i, "https://x.com/");
  // troyhunt.com -> www.troyhunt.com -> trailing slash is a two-hop chain.
  out = out.replace(/^https?:\/\/troyhunt\.com\//i, "https://www.troyhunt.com/");
  if (/^https:\/\/www\.troyhunt\.com\/[^?#]*[^/?#]$/.test(out)) out += "/";
  return out;
}

const HEAD = (opts) => `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=G-3L8YYC6NKF"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    var analyticsPage = new URL(window.location.href);
    var analyticsReferrer = document.referrer ? new URL(document.referrer).origin : '';
    gtag('config', 'G-3L8YYC6NKF', {
      ${PAGE_LOCATION}
      page_referrer: analyticsReferrer
    });
  </script>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(opts.title)}</title>
  <meta name="description" content="${esc(opts.description)}">
  <meta name="robots" content="${esc(opts.robots || "index, follow")}">
  <meta name="theme-color" content="#f7f7f4">
  <link rel="canonical" href="${esc(opts.url)}">
  <meta property="og:type" content="${opts.ogType || "website"}">
  <meta property="og:site_name" content="MyRecon">
  <meta property="og:title" content="${esc(opts.ogTitle || opts.title)}">
  <meta property="og:description" content="${esc(opts.description)}">
  <meta property="og:url" content="${esc(opts.url)}">
  <meta property="og:image" content="${SITE}/assets/img/og-image-2026-12.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:alt" content="MyRecon: investigate any digital footprint">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(opts.ogTitle || opts.title)}">
  <meta name="twitter:description" content="${esc(opts.description)}">
  <meta name="twitter:image" content="${SITE}/assets/img/og-image-2026-12.png">
  <meta name="twitter:image:alt" content="MyRecon: investigate any digital footprint">
  <link rel="icon" type="image/svg+xml" href="/assets/img/favicon.svg?v=2">
  <link rel="apple-touch-icon" href="/assets/img/favicon.svg?v=2">
  <link rel="manifest" href="/site.webmanifest">
  <style>/* Inlined so the first paint is already correct. Without it the
     browser paints one frame using its own default body{margin:8px}, then
     drops it when styles.css applies, a whole-page shift measured at
     0.1225 CLS, over Google's 0.1 threshold, on every page. */
  *{box-sizing:border-box;margin:0;padding:0}</style>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/css/styles.css?v=16">
  <link rel="stylesheet" href="/assets/css/fx.css?v=10">
  <link rel="stylesheet" href="/assets/css/breaches.css?v=4">${opts.extraCss ? `
  <link rel="stylesheet" href="${opts.extraCss}">` : ""}
${opts.jsonLd ? `  <script type="application/ld+json">${opts.jsonLd}</script>\n` : ""}${opts.extraLd ? `  <script type="application/ld+json">${opts.extraLd}</script>\n` : ""}  <link rel="alternate" type="application/rss+xml" title="MyRecon: The Breach Files" href="${SITE}/breaches/feed.xml">
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="nav">
    <div class="container nav-inner">
      <a class="brand" href="/" aria-label="MyRecon OSINT: home"><img class="logo" src="/assets/img/logo.svg?v=2" alt="" width="32" height="32"> MyRecon <small>OSINT</small></a>
      <nav class="nav-links" id="navLinks" aria-label="Primary"><a href="/#tool">Tool</a><a href="/services.html">Services</a><a href="/breaches/">Breaches</a><a href="/guides/">Guides</a><a href="/app.html">App</a><a href="/vs/">Compare</a><a href="/pricing.html">Pricing</a><a href="/about.html">About</a></nav>
      <button class="icon-btn" id="themeToggle" type="button" aria-label="Toggle theme"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" stroke-linejoin="round"/></svg></button>
      <button class="icon-btn nav-toggle" id="navToggle" type="button" aria-label="Toggle menu"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16" stroke-linecap="round"/></svg></button>
    </div>
  </header>
`;

const bandClass = (band) => "sev-" + band.toLowerCase();

function logoFor(b) {
  // HIBP serves a generic list icon for collections that are not one company.
  const p = b.LogoPath || "";
  return p && !/List\.png$/i.test(p) ? p : null;
}

// An entry becomes indexable with a researched story or a substantial take. The scheduled
// Breach Files job adds new HIBP records with no take; without this they would
// go live as record-derived pages, the "low value content" AdSense rejected
// (fifth notice, 2026-11-17). They still build for visitors, but noindex.
const MIN_TAKE_WORDS = 250;
function takeWords(editorial) {
  return editorial ? String(editorial).replace(/<[^>]*>/g, " ").split(/\s+/).filter(Boolean).length : 0;
}

/** Read content/breach-stories/<Name>.html: a JSON timeline comment, then HTML. */
function readStory(name, dir = STORY_DIR) {
  const file = path.join(dir, `${name}.html`);
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").trim();
  const head = raw.match(/^<!--\s*(\{[\s\S]*?\})\s*-->/);
  let timeline = [], longform = false, checked = null;
  if (head) {
    const meta = JSON.parse(head[1]);
    // Long researched stories carry their own byline and check date.
    longform = meta.longform === true;
    checked = validDate(String(meta.checked || "")) === String(meta.checked) ? String(meta.checked) : null;
    timeline = (meta.timeline || [])
      .filter((t) => Array.isArray(t) && validDate(String(t[0])) === String(t[0]) && t[1])
      .map(([date, label]) => [String(date), String(label).slice(0, 48)])
      .sort((x, y) => x[0].localeCompare(y[0]));
  }
  const html = sanitiseStory(head ? raw.slice(head[0].length) : raw);
  if (!/<h2 id="story">/.test(html) || !/<h2 id="story-sources">/.test(html)) {
    throw new Error(`${name}: a breach story needs an h2#story and an h2#story-sources`);
  }
  if (/[\u2013\u2014]/.test(html)) throw new Error(`${name}: breach story contains an en or em dash`);
  return { html, timeline, longform, checked };
}

/** Like sanitise(), plus h2/h3, blockquote, and trusted figures/images. Only known section ids survive on h2. */
function sanitiseStory(html) {
  const allowed = /^<\/?(?:a|strong|em|p|ul|ol|li|h2|h3|blockquote|figure|figcaption|img)(?:\s[^<>]*)?>$/i;
  return String(html).replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "").replace(/<[^>]*>/g, (tag) => {
    if (!allowed.test(tag)) return "";
    if (/^<a\s/i.test(tag)) {
      const href = /href\s*=\s*["']([^"']*)["']/i.exec(tag);
      const url = href && /^https?:\/\//i.test(href[1]) ? normaliseUrl(href[1]) : null;
      return url ? `<a href="${esc(url)}" target="_blank" rel="noopener">` : "<a>";
    }
    if (/^<\/a/i.test(tag)) return "</a>";
    if (/^<img\s/i.test(tag)) {
      const src = /src\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] || "";
      const alt = /alt\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] || "";
      if (!/^https:\/\/images\.unsplash\.com\//i.test(src) && !/^\/assets\//.test(src)) return "";
      return `<img src="${esc(src)}" alt="${esc(alt)}" width="1200" height="800" loading="lazy" decoding="async">`;
    }
    if (/^<figure\b/i.test(tag)) return `<figure class="story-inline-photo">`;
    if (/^<h2\s/i.test(tag)) {
      const id = /id\s*=\s*["']([^"']*)["']/i.exec(tag);
      return id && STORY_IDS.has(id[1]) ? `<h2 id="${id[1]}">` : "<h2>";
    }
    return tag.replace(/^<(\/?)(\w+)[\s\S]*>$/, "<$1$2>");
  }).trim();
}

/**
 * A timeline drawn from the story's own dated, sourced points. Points are
 * evenly spaced in date order (the gaps are not to scale), and the same dates
 * are repeated as text in the caption, so nothing lives only in the picture.
 */
function storyTimeline(points) {
  if (!points || points.length < 2) return "";
  const W = 760, H = 210, pad = 74, y = 104;
  const step = (W - pad * 2) / (points.length - 1);
  const wrap = (text) => {
    const words = text.split(/\s+/); const lines = [""];
    for (const w of words) {
      if ((lines[lines.length - 1] + " " + w).trim().length > 16 && lines[lines.length - 1]) lines.push(w);
      else lines[lines.length - 1] = (lines[lines.length - 1] + " " + w).trim();
    }
    return lines.slice(0, 3);
  };
  const marks = points.map(([date, label], i) => {
    const x = Math.round(pad + i * step);
    const up = i % 2 === 0;
    const lines = wrap(label);
    const dateY = up ? y - 20 : y + 32;
    const labelY = up ? y - 40 - (lines.length - 1) * 17 : y + 52;
    return `<g><circle cx="${x}" cy="${y}" r="7" class="bx-tl-dot"/>` +
      `<text x="${x}" y="${dateY}" text-anchor="middle" class="bx-tl-date">${esc(prettyDate(date))}</text>` +
      lines.map((l, k) => `<text x="${x}" y="${labelY + k * 17}" text-anchor="middle" class="bx-tl-label">${esc(l)}</text>`).join("") + `</g>`;
  }).join("");
  const caption = points.map(([date, label]) => `${prettyDate(date)}: ${label}`).join(" · ");
  return `<figure class="bx-tl"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Timeline: ${esc(caption)}" xmlns="http://www.w3.org/2000/svg"><line x1="${pad}" y1="${y}" x2="${W - pad}" y2="${y}" class="bx-tl-line"/>${marks}</svg><ol class="bx-tl-list">${points.map(([date, label]) => `<li><b>${esc(prettyDate(date))}</b> ${esc(label)}</li>`).join("")}</ol><figcaption>Timeline in date order; the spacing is not to scale. Dates come from the sources listed below.</figcaption></figure>`;
}

// The email check matches our date against another provider's catalogue. Our
// dates can differ from theirs by weeks, so our records match on the year.
const checkTarget = b => ({ name: b.Name, breach_date: b.BreachDate, ...(b.Own ? { match_year: true } : {}) });

function buildMetaDescription(b, own, isProfileScrape, isPostMillennial) {
  const year = (b.BreachDate || "").slice(0, 4);
  const compact = numCompact(b.PwnCount);
  const classes = (b.DataClasses || []).map((c) => c.toLowerCase());
  const top3 = classes.slice(0, 3).join(", ");
  const hasPii = (b.DataClasses || []).some((c) =>
    /date of birth|physical address|phone number|social security|government|credit card|bank account|financial|passport|driver/i.test(c)
  );
  const trimSafe = (text) => {
    const s = String(text || "").replace(/\s+/g, " ").trim();
    if (s.length <= 158) return s;
    const cut = s.slice(0, 155);
    const sp = cut.lastIndexOf(" ");
    return (sp > 100 ? cut.slice(0, sp) : cut).replace(/[,;:\-\s]+$/, "") + ".";
  };
  if (own && own.lead) {
    const leadClean = trimSafe(own.lead);
    if (leadClean.length >= 115) return leadClean;
  }
  const suffix = hasPii
    ? "Check if your email leaked and how to report identity theft."
    : "Check your email free and see what steps to take now.";
  const candidates = [];
  if (isProfileScrape) {
    candidates.push(`LinkedIn scraped data (${year || "2021"}): ${compact} email addresses listed (${top3}). Check if your email appears and lock down public profiles.`);
  } else if (isPostMillennial) {
    candidates.push(`The Post Millennial breach (${year || "2024"}): ${compact} emails exposed (${top3}). Check if your address was listed and see next steps.`);
  } else if (b.IsStealerLog) {
    candidates.push(`${b.Title} (${year}): ${compact} email addresses in stealer logs (${top3}). ${suffix}`);
    candidates.push(`${b.Title} (${year}): ${compact} emails in stealer logs. ${suffix}`);
  } else {
    if (top3) candidates.push(`${b.Title} data breach (${year}): ${compact} accounts exposed (${top3}). ${suffix}`);
    if (classes.length >= 2) candidates.push(`${b.Title} data breach (${year}): ${compact} accounts exposed (${classes.slice(0, 2).join(", ")}). ${suffix}`);
    candidates.push(`${b.Title} data breach (${year}): ${compact} accounts exposed. ${suffix}`);
  }
  for (const c of candidates) {
    if (c.length >= 115 && c.length <= 158) return c;
  }
  return trimSafe(candidates.at(-1));
}

function article(b, editorial, siblings, tale = readStory(b.Name)) {
  const story = breachStory(b, editorial);
  const archiveUpdate = archiveUpdates.get(b.Name);
  const indexable = Boolean(tale) || takeWords(editorial) >= MIN_TAKE_WORDS;
  const storyParagraphs = values => values.map(value => `<p>${esc(value)}</p>`).join('\n');
  const storySections = tale
    ? [['story', 'What happened'], ['how', 'How'], ['motive', 'Why'], ['outcome', 'What happened next'], ['prevention', 'Prevention']]
      .filter(([id]) => tale.html.includes(`<h2 id="${id}">`))
    : [['story', 'The story'], ['how', 'How it happened'], ['motive', 'The motive'], ['outcome', 'The outcome']];
  const storyLinks = storySections.map(([id, label]) => `<a href="#${id}">${label}</a>`).join('');
  const sev = severity(b);
  const url = `${SITE}/breaches/${slug(b.Name)}.html`;
  const recordUrl = `https://haveibeenpwned.com/Breach/${encodeURIComponent(b.Name)}`;
  const logo = logoFor(b);
  const classes = (b.DataClasses || []).map((c) => ({
    name: c,
    why: (DATA_CLASSES[c] || DEFAULT_CLASS).why,
  }));
  const acts = actions(b);
  const year = (b.BreachDate || "").slice(0, 4);
  const isProfileScrape = b.Name === "LinkedInScrape";
  const isPostMillennial = b.Name === "ThePostMillennial";
  const own = b.Own;
  if (own && !tale) throw new Error(`${b.Name}: our own record needs a story in content/breach-stories/`);
  const emailCollection = isProfileScrape || isPostMillennial || b.IsStealerLog;
  const timeline = own ? [
    sourceDate(`${own.incident.label}:`, own.incident.date),
    sourceDate(`${own.public.label}:`, own.public.date),
    esc(b.Domain),
  ].filter(Boolean).join(" · ") : [
    sourceDate(b.IsStealerLog ? "HIBP record date" : "Incident date in HIBP", b.BreachDate),
    sourceDate("Added to HIBP", b.AddedDate),
    b.ModifiedDate?.slice(0, 10) !== b.AddedDate?.slice(0, 10) && sourceDate("HIBP record updated", b.ModifiedDate),
    b.Domain && esc(b.Domain),
  ].filter(Boolean).join(" · ");

  const lead = own ? own.lead : isProfileScrape
    ? `In 2021, public LinkedIn profile data was scraped and circulated. HIBP lists ${num(b.PwnCount)} unique email addresses in the collection.`
    : isPostMillennial
    ? `In May 2024, The Post Millennial was defaced and several datasets circulated. HIBP lists ${num(b.PwnCount)} email addresses across the collection, including mailing lists.`
    : b.IsStealerLog
    ? `HIBP lists ${num(b.PwnCount)} unique email addresses in the ${b.Title} collection. A website in the logs identifies where credentials were used.`
    : `HIBP records the ${b.Title} breach${b.BreachDate ? ` on ${prettyDate(b.BreachDate)}` : ""} and lists ${num(b.PwnCount)} email addresses.` +
      (classes.length ? ` Reported data includes ${classes.slice(0, 3).map((c) => c.name.toLowerCase()).join(", ")}.` : "");

  const phrase = isProfileScrape ? "LinkedIn Scraped Data (2021)" : b.IsStealerLog ? b.Title : breachPhrase(b.Title);

  // "22M Email Addresses" or "4M Customer Accounts": the unit is part of the claim.
  const ownCount = own?.count && `${numCompact(b.PwnCount)} ${own.count.unit.replace(/\b[a-z]/g, letter => letter.toUpperCase())}`;

  const crumbs = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "MyRecon", item: `${SITE}/` },
      { "@type": "ListItem", position: 2, name: "The Breach Files", item: `${SITE}/breaches/` },
      { "@type": "ListItem", position: 3, name: b.Title, item: url },
    ],
  });

  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: own ? `${phrase}: ${countText(b)}` : `${phrase}: ${num(b.PwnCount)} email addresses listed`,
    description: lead,
    // Use the dated MyRecon revision. HIBP dates belong to the source record.
    dateModified: tale?.checked || (own ? own.checked : archiveUpdate?.date),
    citation: own ? Object.values(own.sources).map(s => ({ "@type": "CreativeWork", name: `${s.publisher}: ${s.title}`, url: s.url })) : { "@type": "CreativeWork", name: `${b.Title} entry in Have I Been Pwned`, url: recordUrl },
    author: { "@type": "Organization", name: "MyRecon", url: `${SITE}/about.html` },
    editor: { "@type": "Person", "@id": `${SITE}/founder.html#person`, name: "Aryan Walia", url: `${SITE}/founder.html` },
    publisher: { "@type": "Organization", "@id": `${SITE}/#organization`, name: "MyRecon", url: `${SITE}/`, logo: { "@type": "ImageObject", url: `${SITE}/assets/img/og-image-2026-12.png`, width: 1200, height: 630 } },
    mainEntityOfPage: url,
    image: logo || `${SITE}/assets/img/og-image-2026-12.png`,
  });

  // Rotate the window rather than always taking the first three siblings.
  // .slice(0, 3) pointed every article at the same three, which left the rest
  // of the archive with a single inbound link each, from the index, and
  // concentrated all the internal signal on whichever three sorted first.
  // Starting at this article's own position and wrapping gives every article
  // three inbound links from its siblings instead of none.
  const pool = siblings.filter((s) => s.Name !== b.Name);
  const start = Math.max(0, siblings.findIndex((s) => s.Name === b.Name));
  const related = Array.from({ length: Math.min(3, pool.length) }, (_, i) => pool[(start + i) % pool.length])
    .map(
      (s) =>
        `<li><a href="/breaches/${slug(s.Name)}.html">${esc(s.Title)}</a>: ${s.Own ? esc(countText(s)) : `${num(s.PwnCount)} email addresses listed`}</li>`,
    )
    .join("");

  return (
    HEAD({
      title: own ? fitTitle([ownCount && `${phrase}: ${ownCount} | MyRecon`, ownCount && `${phrase}: ${ownCount}`, `${phrase}, What Was Exposed | MyRecon`, `${phrase} | MyRecon`, phrase].filter(Boolean)) : b.IsStealerLog ? fitTitle([`${b.Title}: ${numCompact(b.PwnCount)} Email Addresses Explained`, `${b.Title}: Reading the Email Count`]) : isProfileScrape ? "LinkedIn Public Profile Scrape (2021) | MyRecon" : isPostMillennial ? "The Post Millennial Breach and Mailing Lists | MyRecon" : fitTitle([
        `${phrase}: ${numCompact(b.PwnCount)} Email Addresses Listed | MyRecon`,
        `${phrase}: ${numCompact(b.PwnCount)} Email Addresses Listed`,
        `${phrase}: ${numCompact(b.PwnCount)} Email Addresses | MyRecon`,
        `${phrase}: ${numCompact(b.PwnCount)} Email Addresses`,
        `${phrase}, What Was Exposed | MyRecon`,
        `${phrase}, What Was Exposed`,
        `${phrase} | MyRecon`,
        phrase,
      ]),
      description: buildMetaDescription(b, own, isProfileScrape, isPostMillennial),
      url,
      ogType: "article",
      // Social cards want 1200x630. The HIBP logo is a small square, so it
      // stays in the JSON-LD (where a logo is the right shape) and the card
      // uses the site image rather than a letterboxed mark.
      ogTitle: phrase,
      robots: indexable ? "index, follow" : "noindex, follow",
      extraCss: tale ? "/assets/css/breach-story.css" : "",
      jsonLd,
      extraLd: crumbs,
    }) +
`  <main id="main" class="container">
    <article class="article breach-article">
      <nav class="breadcrumb bx-crumb" aria-label="Breadcrumb">
        <a href="/">Home</a> <span aria-hidden="true">/</span> <a href="/breaches/">The Breach Files</a> <span aria-hidden="true">/</span> <span aria-current="page">${esc(b.Title)}</span>
      </nav>

      <header class="bx-head">
        ${logo ? `<img class="bx-logo" src="${esc(logo)}" referrerpolicy="no-referrer" alt="" width="72" height="72" loading="lazy">` : ""}
        <div>
          <span class="kicker">${esc(year)} · ${b.IsStealerLog ? "Stealer log collection" : isProfileScrape ? "Public data scrape" : "Data breach"}</span>
          <h1>${esc(b.Title)}</h1>
          ${own ? `<p class="meta">Sources last checked <time datetime="${own.checked}">${prettyDate(own.checked)}</time></p>` : archiveUpdate ? `<p class="meta">MyRecon source notes updated <time datetime="${archiveUpdate.date}">${prettyDate(archiveUpdate.date)}</time> · <a href="https://github.com/4ryanwalia/Myrecon/commit/${archiveUpdate.revision}">View the update</a></p>` : ""}
          ${timeline ? `<p class="meta">${timeline}</p>` : ""}
        </div>
      </header>

      <div class="bx-stats">
        <div class="bx-stat"><b>${own ? (own.count ? `${own.count.approximate ? "About " : ""}${num(b.PwnCount)}` : "Not known") : num(b.PwnCount)}</b><span>${own ? esc(own.count ? own.count.unit.replace(/^./, c => c.toUpperCase()) : "Number affected") : emailCollection ? "Email addresses listed" : "Email addresses in HIBP"}</span></div>
        <div class="bx-stat ${bandClass(sev.band)}"><b>${sev.score}/100</b><span>${esc(sev.band)} severity</span></div>
        <div class="bx-stat"><b>${classes.length}</b><span>Types of data</span></div>
        <div class="bx-stat"><b>${own ? (b.IsVerified ? "Confirmed" : "Not confirmed") : b.IsVerified ? "Verified" : "Unverified"}</b><span>${own ? "By the company" : "By HIBP"}</span></div>
      </div>

      <p class="lead">${esc(lead)}</p>

      <!-- Above the fold on purpose. Someone arriving from "was my email in
           the X breach" wants the answer, not a link to it further down. -->
      <nav class="bx-story-nav" aria-label="In this story">${storyLinks}${b.IsSensitive ? "" : `<a href="#bxEmail">Were you part of it?</a>`}</nav>
      <!-- Sensitive entries (HIBP IsSensitive: adult sites, political
           correspondence, health-adjacent data) get no lookup. A form that
           answers for any typed address would tell a stranger whether someone
           was on, say, an adult site. HIBP shows these only to a verified owner. -->
${b.IsSensitive ? `      <aside class="bx-check" id="bxSensitive">
        <h2>Why there is no email check on this page</h2>
        <p>Have I Been Pwned flags this breach as sensitive, because appearing in it can reveal something private about a person. It shows sensitive breaches only to someone who has verified they own the address, and MyRecon follows the same rule: this page does not answer for an address typed into it. To check your own address, use <a href="https://haveibeenpwned.com/NotifyMe" target="_blank" rel="noopener">Have I Been Pwned's notification service</a>, which verifies ownership by email first.</p>
      </aside>
` : `      <form class="bx-check" data-breach-check data-targets="${esc(JSON.stringify([checkTarget(b)]))}">
        <h2>Was your email in this ${isProfileScrape ? "collection" : "breach"}?</h2>
        <label for="bxEmail">Check your email for ${esc(b.Title)}</label>
        <div class="bx-check-row">
          <input id="bxEmail" type="email" disabled inputmode="email" autocomplete="email"
                 placeholder="you@example.com" required aria-describedby="bxEmailNote">
          <button class="btn btn-sm" type="submit" disabled>Check my address</button>
        </div>
        <p class="bx-check-note" id="bxEmailNote">Only a result for this incident is shown. On submission, your email is sent through MyRecon to XposedOrNot for a breach lookup. MyRecon does not save this check to your history. Provider coverage can be incomplete.</p>
        <p class="bx-check-result" role="status" aria-live="polite" hidden></p>
        <noscript><p>Enable JavaScript to check your email here.</p></noscript>
      </form>
`}
${tale ? `      <section class="bx-tale" data-story-timeline aria-label="The story of the ${esc(b.Title)} breach">
        <span class="bx-byline">${tale.longform ? "MyRecon research · the story in plain words" : "The story, in plain words"}</span>
${tale.longform && tale.checked ? `        <p class="bx-check-note">Researched and written by MyRecon from the public sources listed at the end of this story. Last checked <time datetime="${tale.checked}">${prettyDate(tale.checked)}</time>.</p>\n` : ""}${tale.html.replace(/<h2 id="how">/, heading => storyTimeline(tale.timeline) + heading)}
      </section>
` : ""}${editorial ? `      <section class="bx-editorial">
        <span class="bx-byline">MyRecon's take</span>
${editorial}
      </section>\n` : ""}
${own ? ownRecord(own) : `      <h2 id="${tale ? "record" : "story"}">${tale ? "The record in Have I Been Pwned" : `The story behind the ${isProfileScrape ? "scrape" : "breach"}`}</h2>
      <div class="bx-source">
        ${storyParagraphs(story.background)}
        <p class="bx-credit">Breach description from the <a href="${esc(recordUrl)}" target="_blank" rel="noopener">Have I Been Pwned record for ${esc(b.Title)}</a>, used under a <a href="${LICENCE}" target="_blank" rel="noopener">CC BY 4.0 licence</a>.${b.Attribution ? ` Data provided to HIBP by ${esc(b.Attribution)}.` : ""}</p>
      </div>`}
${b.DisclosureUrl ? `      <p><a class="btn btn-ghost btn-sm" href="${esc(b.DisclosureUrl)}" target="_blank" rel="noopener nofollow">Read the original disclosure ↗</a></p>\n` : ""}
${tale ? "" : `      <section class="bx-story-section"><h2 id="how">How did it happen?</h2>${storyParagraphs(story.how)}</section>
      <section class="bx-story-section"><h2 id="motive">What was the motive?</h2>${storyParagraphs(story.motive.length ? story.motive : [unknownMotive])}<p class="bx-check-note">Reported demands or attempts to sell data describe what happened, rather than prove every attacker's intention.</p></section>
      <section class="bx-story-section"><h2 id="outcome">What was the outcome?</h2>${storyParagraphs(story.outcome)}</section>
`}
      <h2>What was exposed, and why it matters</h2>
      <ul class="bx-classes">
${classes.map((c) => `        <li><b>${esc(c.name)}</b><span>${esc(c.why)}</span></li>`).join("\n")}
      </ul>

      <h2>What to do if you were in it</h2>
      <ol class="bx-actions">
${acts.map((a) => `        <li>${esc(a)}</li>`).join("\n")}
      </ol>

      <!-- AdSense "low value content" (5th notice, 2026-11-17): a 60-page
           archive that repeats the same promo blocks and a templated FAQ
           (which only restated the stats bar) reads as scaled content. The
           page-specific record carries the article now; the two offers are
           one line each, and the FAQ is gone. Do not reintroduce shared
           paragraphs here: tests/editorial-quality checks the overlap. -->
      <p class="bx-check-note">Do not know where all your old accounts are? <a href="/contact.html#report">Ask about a personal report</a> (paid, only for identifiers you own). For alerts on the next breach, <a href="${esc(PLAY_ALERTS)}" target="_blank" rel="noopener">MyRecon for Android</a> checks daily.</p>

${guideLinks(b).length ? `      <h2>Read next</h2>
      <ul class="bx-related">
${guideLinks(b).map((g) => `        <li><a href="${g[1]}">${esc(g[2].charAt(0).toUpperCase() + g[2].slice(1))}</a></li>`).join("\n")}
      </ul>\n` : ""}

${related ? `      <h2>Also in the archive</h2>\n      <ul class="bx-related">${related}</ul>\n` : ""}      <p class="bx-crumb" style="margin-top:18px"><a href="/breaches/case-files/">Case Files: how the landmark breaches actually happened →</a></p>


      <p class="bx-method">${own ? `This record was compiled by MyRecon from the sources above, last checked ${prettyDate(own.checked)}. We do not hold the leaked data.` : "Description quoted from Have I Been Pwned (CC BY 4.0)."} Severity and advice are computed from the record; "MyRecon's take" is editorial opinion.${own ? "" : " The HIBP catalogue date does not establish when the data first became public."} <a href="/breaches/#method">How these pages are made</a>.</p>

      <p style="margin-top:28px"><a class="btn btn-ghost" href="/breaches/">← All breaches</a></p>
    </article>
  </main>` +
    breachPageFooter(!b.IsSensitive)
  );
}

/** Our record as a table: what we found, and the page each line came from. */
function ownRecord(own) {
  const source = id => `<a href="${esc(own.sources[id].url)}" target="_blank" rel="noopener">${esc(own.sources[id].publisher)}</a>`;
  const rows = [
    [own.incident.label, prettyDate(own.incident.date), own.incident.source],
    [own.public.label, prettyDate(own.public.date), own.public.source],
    ["Company response", own.status.text, own.status.source],
    own.count && ["Number reported", `${own.count.approximate ? "About " : ""}${num(own.count.value)} ${own.count.unit}, counted by ${own.count.by}`, own.count.source],
    // One row per source, not one per data type: five identical rows say nothing.
    ...[...new Set(own.exposed.map(item => item.source))].map(id => ["Data reported in the leak",
      own.exposed.filter(item => item.source === id).map(item => item.data + (item.note ? ` (${item.note.replace(/^./, c => c.toLowerCase())})` : "")).join("; "), id]),
    ...(own.disputed || []).map(item => ["Disputed or unproven", item.text, item.source]),
  ].filter(Boolean);
  return `      <h2 id="record">What we checked, and where</h2>
      <div class="bx-record-wrap"><table class="data-table bx-record">
        <thead><tr><th scope="col">Fact</th><th scope="col">What we found</th><th scope="col">Source</th></tr></thead>
        <tbody>
${rows.map(([fact, found, id]) => `          <tr><td>${esc(fact)}</td><td>${esc(found)}</td><td>${source(id)}</td></tr>`).join("\n")}
        </tbody>
      </table></div>`;
}

function earlierArchiveEntries(items, directory = OUT_DIR, root = ROOT) {
  if (!fs.existsSync(directory)) return [];
  const current = new Set(items.map(item => `/breaches/${slug(item.Name)}.html`));
  const earlier = new Map();
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.html') || entry.name === 'index.html' || entry.name.startsWith('.')) continue;
    const file = path.join(directory, entry.name);
    const html = fs.readFileSync(file, 'utf8');
    // Only full public articles belong here; source fragments and case-file
    // subdirectories have their own discovery paths.
    if (!/<!doctype\s+html\b/i.test(html) || !/<title\b[^>]*>[^<]+<\/title\s*>/i.test(html) || !/<article\b/i.test(html)) continue;
    const blocked = [...html.matchAll(/<meta\b[^>]*>/gi)].some(([tag]) =>
      (/^(?:robots|googlebot|bingbot|applebot)$/i.test(attribute(tag, 'name') || '') && /\b(?:noindex|none)\b/i.test(attribute(tag, 'content') || '')) ||
      /^refresh$/i.test(attribute(tag, 'http-equiv') || ''));
    if (blocked) continue;
    const url = toUrlPath(file, html, root);
    if (!url || !/^\/breaches\/[a-z0-9-]+\.html$/.test(url) || current.has(url) || fileForUrl(url, root) !== file) continue;
    const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i)?.[1];
    if (!heading) continue;
    const entities = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&lt;': '<', '&gt;': '>' };
    const title = heading.replace(/<[^>]+>/g, '').replace(/&(?:amp|quot|apos|lt|gt|#39);/gi, entity => entities[entity.toLowerCase()]).replace(/\s+/g, ' ').trim();
    if (title) earlier.set(url, { url, title });
  }
  return [...earlier.values()].sort((a, b) => a.title.localeCompare(b.title) || a.url.localeCompare(b.url));
}

function index(items, earlier = earlierArchiveEntries(items)) {
  const total = items.reduce((s, b) => s + (b.PwnCount || 0), 0);
  const byYear = new Map();
  items.forEach((b) => {
    const y = (b.BreachDate || "").slice(0, 4);
    if (!y) return;
    const cur = byYear.get(y) || { count: 0, accounts: 0 };
    cur.count += 1;
    cur.accounts += b.PwnCount || 0;
    byYear.set(y, cur);
  });
  const ownRecords = items.filter(b => b.Own).length;
  const compiled = ownRecords
    ? `MyRecon compiled ${ownRecords} of these ${items.length} records from company statements, official notices and news reports. The others use the public Have I Been Pwned breach catalogue under CC BY 4.0. Each page says which. MyRecon adds a severity score, a breakdown of the exposed data and next steps.`
    : "Each archive record cites the public Have I Been Pwned breach catalogue under CC BY 4.0 and pairs it with MyRecon's computed severity score, exposed-field breakdown, and remediation steps.";
  const years = [...byYear.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  const peak = Math.max(1, ...years.map(([, v]) => v.accounts));

  const url = `${SITE}/breaches/`;
  // The November 22 editorial update added the incident and recovery entry points.
  const dateModified = ['2026-11-22', ...items.map(breach => validDate(breach.AddedDate))].sort().at(-1);
  const description =
    `Browse ${items.length} data breach records with sourced dates, reported exposure and next steps. Check what each address count measures.`;

  return (
    HEAD({
      title: "Data Breach Archive: What Was Taken and From Whom | MyRecon",
      description,
      url,
      jsonLd: JSON.stringify({
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: "The Breach Files",
        dateModified,
        description,
        url,
        speakable: { "@type": "SpeakableSpecification", cssSelector: ["h1", ".sub"] },
        isPartOf: { "@id": `${SITE}/#website` },
        publisher: { "@type": "Organization", "@id": `${SITE}/#organization`, name: "MyRecon", url: `${SITE}/`, logo: { "@type": "ImageObject", url: `${SITE}/assets/img/og-image-2026-12.png`, width: 1200, height: 630 } },
      }),
      extraLd: JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "MyRecon", item: `${SITE}/` },
              { "@type": "ListItem", position: 2, name: "The Breach Files", item: url },
            ],
          },
          {
            "@type": "FAQPage",
            "@id": `${url}#faq`,
            mainEntity: [
              { "@type": "Question", name: "How is The Breach Files compiled?", acceptedAnswer: { "@type": "Answer", text: compiled } },
              { "@type": "Question", name: "What does the MyRecon severity score measure?", acceptedAnswer: { "@type": "Answer", text: "The 0 to 100 severity score weighs exposed data classes (such as plaintext passwords, financial records, or government IDs) alongside affected account scale so every rating traces back to fields in the public record." } },
              { "@type": "Question", name: "Does appearing in a stealer log mean the website itself was breached?", acceptedAnswer: { "@type": "Answer", text: "No. Infostealer log collections contain credentials harvested from malware-infected personal devices rather than a server-side compromise of the listed website, though affected users should still change passwords and enable MFA." } },
            ],
          },
        ],
      }),
    }) +
`  <main id="main" class="section">
    <div class="container bx-page">
      <nav class="breadcrumb bx-crumb" aria-label="Breadcrumb"><a href="/">Home</a> <span aria-hidden="true">/</span> <span aria-current="page">The Breach Files</span></nav>
      <span class="kicker">The Breach Files</span>
      <h1 class="bx-title">Every breach worth understanding</h1>
      <p class="sub">See when breaches were reported, what data was exposed and what you can do next. ${ownRecords ? "Some records are compiled by MyRecon; the rest come from Have I Been Pwned." : "The archive uses public records from Have I Been Pwned."}</p>

      <div class="bx-summary">
        <div class="bx-stat"><b>${num(total)}</b><span>${ownRecords ? "Addresses and accounts" : "Address entries"} across records</span></div>
        <div class="bx-stat"><b>${items.length}</b><span>Breaches in the current feed</span></div>
        <div class="bx-stat"><b>${years.length}</b><span>Years covered</span></div>
      </div>
      <p class="bx-check-note">The total adds ${ownRecords ? "the counts, some of them approximate," : "address counts"} across records. One address can appear in more than one record.</p>

      <!-- The archive answers "what was taken". The case files answer "how",
           which is the question people actually arrive with. Promoted here
           rather than buried in the footer, because a reader who wants the
           story of a breach will not find it in a record. -->
      <aside class="bx-offer">
        <h2>Case Files: how the breaches that mattered actually happened</h2>
        <p>Read the evidence and see how the response depends on what was exposed. The <a href="/breaches/case-files/equifax-2017.html">Equifax case file</a> explains how to check eligibility for identity restoration. The <a href="/breaches/case-files/lastpass-2022.html">LastPass case file</a> explains what to review when a copy of an old password vault is stolen.</p>
        <p>If you received a letter or email about an incident, start with the <a href="/guides/read-a-breach-notification.html">guide to reading a breach notice</a>. The <a href="/breaches/case-files/irhythm-2026.html">iRhythm case file</a> gives a worked example of how to read a patient notice. The <a href="/breaches/case-files/home-depot-2014.html">Home Depot case file</a> shows why payment-card and email exposure call for different steps.</p>
        <p><a class="btn btn-sm" href="/breaches/case-files/">Read the case files →</a> <a class="btn btn-ghost btn-sm" href="/#tool=email">Check an email for breach exposure →</a></p>
      </aside>

      <!-- The archive is also a dataset, and saying so here is what turns it
           into distribution. A developer who arrives looking for breach
           information and leaves having embedded the feed links back from
           their own site; a reader who only wanted to look something up
           scrolls straight past an aside. -->
      <aside class="bx-offer">
        <h2>Building something? Take this data</h2>
        <p>The whole archive is published as versioned JSON, no account, no API key, no rate limit, CORS enabled and rebuilt daily. There is a drop-in embed widget too, if you want a live breach list on your own page without writing the rendering. Free under CC BY 4.0. ${ownRecords ? "Each record names the source to credit." : "Credit Have I Been Pwned."}</p>
        <p><a class="btn btn-sm" href="/developers.html">Read the API documentation →</a></p>
      </aside>

${years.length ? `      <h2 class="bx-h2">Address entries by incident year</h2>
      <div class="bx-years">
${years
  .map(
    ([y, v]) => `        <div class="bx-year">
          <span class="bx-year-label">${esc(y)}</span>
          <div class="bx-year-track"><div class="bx-year-fill" style="width:${Math.max(2, Math.round((v.accounts / peak) * 100))}%"></div></div>
          <span class="bx-year-value">${num(v.accounts)}</span>
        </div>`,
  )
  .join("\n")}
      </div>\n` : ""}
      <h2 class="bx-h2">The archive</h2>
      <div class="bx-grid">
${items
  .map((b) => {
    const sev = severity(b);
    const logo = logoFor(b);
    return `        <a class="bx-card" href="/breaches/${slug(b.Name)}.html">
          <div class="bx-card-head">
            ${logo ? `<img src="${esc(logo)}" alt="" width="40" height="40" loading="lazy">` : `<span class="bx-card-mark">${esc((b.Title || "?").slice(0, 2).toUpperCase())}</span>`}
            <div>
              <b>${esc(b.Title)}</b>
              <span>${esc(prettyDate(b.BreachDate))}</span>
            </div>
          </div>
          <p class="bx-card-count">${b.Own && !b.Own.count ? "Number not known" : `${num(b.PwnCount)} <span>${b.Own ? `${esc(b.Own.count.unit)}${b.Own.count.approximate ? " (approx.)" : ""}` : "email addresses"}</span>`}</p>
          <p class="bx-card-classes">${esc((b.DataClasses || []).slice(0, 4).join(" · "))}</p>
          <span class="bx-badge ${bandClass(sev.band)}">${esc(sev.band)} · ${sev.score}</span>
        </a>`;
  })
  .join("\n")}
      </div>

${earlier.length ? `      <section aria-labelledby="earlierArchiveHeading">
        <h2 class="bx-h2" id="earlierArchiveHeading">Earlier archive entries</h2>
        <p>These articles were published in earlier versions of the archive and remain available for context. They are outside the current feed and are not included in the totals above.</p>
        <ul>
${earlier.map(entry => `          <li><a href="${esc(entry.url)}">${esc(entry.title)}</a></li>`).join('\n')}
        </ul>
      </section>

` : ''}
      <section aria-labelledby="breachFaqHeading" style="margin:28px 0">
        <h2 class="bx-h2" id="breachFaqHeading">Frequently asked questions</h2>
        <details style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-bottom:10px;background:var(--surface)"><summary style="cursor:pointer;font-weight:600">How is The Breach Files compiled?</summary><p style="color:var(--text-dim);margin-top:8px">${esc(compiled)}</p></details>
        <details style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-bottom:10px;background:var(--surface)"><summary style="cursor:pointer;font-weight:600">What does the MyRecon severity score measure?</summary><p style="color:var(--text-dim);margin-top:8px">The 0 to 100 severity score weighs exposed data classes (such as plaintext passwords, financial records, or government IDs) alongside affected account scale so every rating traces back to fields in the public record.</p></details>
        <details style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-bottom:10px;background:var(--surface)"><summary style="cursor:pointer;font-weight:600">Does appearing in a stealer log mean the website itself was breached?</summary><p style="color:var(--text-dim);margin-top:8px">No. Infostealer log collections contain credentials harvested from malware-infected personal devices rather than a server-side compromise of the listed website, though affected users should still change passwords and enable MFA.</p></details>
      </section>

      <p class="bx-method" id="method">${ownRecords ? `MyRecon compiled ${ownRecords} of these records itself; each fact on those pages links to its source. The other breach records` : "Breach records"} come from <a href="https://haveibeenpwned.com" target="_blank" rel="noopener">Have I Been Pwned</a> and are used under a <a href="${LICENCE}" target="_blank" rel="noopener">CC BY 4.0 licence</a>. Severity scoring and the analysis of what each exposed field means are MyRecon's own, computed from the record so that every claim traces back to a value in it. Editorial commentary is marked as such on each article, and the long-form reporting lives in the <a href="/breaches/case-files/">case files</a>, where every page cites its sources.</p>
    </div>
  </main>` +
    breachPageFooter()
  );
}

/**
 * RSS.
 *
 * Breach coverage is a news beat, and news beats get syndicated. A feed costs
 * nothing to emit and is the difference between waiting to be discovered and
 * being pulled in by every reader and aggregator that already follows this
 * subject.
 */
function rssFeed(items, feedPath = "/breaches/feed.xml") {
  const now = new Date().toUTCString();
  const entries = items
    .slice(0, 40)
    .map((b) => {
      const sev = severity(b);
      const link = `${SITE}/breaches/${slug(b.Name)}.html`;
      const countLabel = "email addresses listed";
      const summary =
        `${b.Own ? countText(b).replace(/^./, c => c.toUpperCase()) : `${num(b.PwnCount)} ${countLabel}`}. Severity ${sev.score}/100 (${sev.band}). ` +
        `Data exposed: ${(b.DataClasses || []).join(", ") || "not published"}.`;
      return `    <item>
      <title>${esc(b.Title)}${b.IsStealerLog ? "" : " data breach"}: ${b.Own ? esc(countText(b)) : `${num(b.PwnCount)} ${countLabel}`}</title>
      <link>${link}</link>
      <guid isPermaLink="true">${link}</guid>
      <pubDate>${new Date(b.AddedDate || b.BreachDate || Date.now()).toUTCString()}</pubDate>
      <description>${esc(summary)}</description>
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>MyRecon: The Breach Files</title>
    <link>${SITE}/breaches/</link>
    <atom:link href="${SITE}${feedPath}" rel="self" type="application/rss+xml"/>
    <description>Data breach coverage: who was hit, what was taken, how many people it reached and what to do about it.</description>
    <language>en-GB</language>
    <lastBuildDate>${now}</lastBuildDate>
${entries}
  </channel>
</rss>
`;
}

/**
 * Trim to a word boundary.
 *
 * A hard slice ends sentences mid-word, the app rendered one that stopped at
 * "banki", which reads as broken rather than abbreviated.
 */
function excerpt(text, max) {
  const clean = String(text || "").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[,;:.\s]+$/, "") + "…";
}

// ── Build ────────────────────────────────────────────────────────

function readEditorial(name) {
  const file = path.join(EDITORIAL_DIR, `${name}.html`);
  if (!fs.existsSync(file)) return null;
  const body = fs.readFileSync(file, "utf8").trim();
  return body || null;
}

/** The JSON feed. Everything the article shows, so a client never has to
 *  reproduce the scoring or re-fetch from HIBP. */
function feedFor(items) {
  return {
    generated: new Date().toISOString(),
    source: items.some(b => b.Own) ? `Have I Been Pwned and ${OWN_SOURCE}` : "Have I Been Pwned",
    licence: LICENCE,
    total_accounts: items.reduce((s, b) => s + (b.PwnCount || 0), 0),
    breaches: items.map((b) => {
      const sev = severity(b);
      return {
        name: b.Name,
        title: b.Title,
        // Who compiled this record, so whoever republishes it credits the right source.
        source: b.Own ? OWN_SOURCE : "Have I Been Pwned",
        slug: slug(b.Name),
        url: `${SITE}/breaches/${slug(b.Name)}.html`,
        domain: b.Domain || null,
        breach_date: b.BreachDate,
        added_date: b.AddedDate,
        accounts: b.PwnCount || 0,
        data_classes: b.DataClasses || [],
        verified: !!b.IsVerified,
        sensitive: !!b.IsSensitive,
        stealer_log: !!b.IsStealerLog,
        ...(b.IsStealerLog ? { count_unit: "unique_email_addresses" } : {}),
        ...(b.Own ? {
          count_unit: b.Own.count ? b.Own.count.unit.replace(/ /g, "_") : "not_known",
          count_approximate: !!b.Own.count?.approximate,
          counted_by: b.Own.count?.by || null,
          attribution: attribution(b.Own, SITE),
          sources: Object.values(b.Own.sources),
          checked: b.Own.checked,
        } : {}),
        logo: logoFor(b),
        severity: sev.score,
        band: sev.band,
        // Who supplied the records to HIBP, a requested credit, not blame.
        data_provider: b.Attribution || null,
        summary: excerpt(sanitise(b.Description).replace(/<[^>]*>/g, ""), 400),
        story: breachStory(b, readEditorial(b.Name)),
        check_targets: [checkTarget(b)],
        // The article's analysis, so the app can show it without keeping its
        // own copy of DATA_CLASSES and actions() that would drift from this
        // one. Fields are ordered most damaging first, the order a reader on
        // a phone needs them in, where the article keeps HIBP's order.
        fields: (b.DataClasses || [])
          .map((c) => ({ name: c, weight: (DATA_CLASSES[c] || DEFAULT_CLASS).weight, why: (DATA_CLASSES[c] || DEFAULT_CLASS).why }))
          .sort((a, z) => z.weight - a.weight)
          .map(({ name, why }) => ({ name, why })),
        actions: actions(b),
        scale_line: b.IsStealerLog ? "" : scaleLine(b.PwnCount),
      };
    }),
  };
}

async function main() {
  let all;
  let fromLocal = false;
  const loadLocalBreaches = () => {
    const localPath = path.join(DATA_DIR, "breaches.json");
    if (!fs.existsSync(localPath)) throw new Error("Local assets/data/breaches.json not found");
    const raw = JSON.parse(fs.readFileSync(localPath, "utf8"));
    return (raw.breaches || []).map((b) => ({
      Name: b.name,
      Title: b.title,
      Domain: b.domain || "",
      BreachDate: b.breach_date,
      AddedDate: b.added_date || b.breach_date,
      ModifiedDate: b.added_date || b.breach_date,
      PwnCount: b.accounts || 0,
      DataClasses: Array.isArray(b.data_classes) ? b.data_classes : [],
      IsVerified: !!b.verified,
      IsSensitive: !!b.sensitive,
      IsStealerLog: !!b.stealer_log,
      IsFabricated: false,
      IsRetired: false,
      IsSpamList: false,
      IsMalware: false,
      LogoPath: b.logo || "",
      Attribution: b.data_provider || null,
      Description: b.summary || "",
    }));
  };
  if (process.env.MYRECON_USE_LOCAL_BREACHES === "1") {
    all = loadLocalBreaches();
    fromLocal = true;
  } else {
    let res;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        res = await fetch(SOURCE, {
          signal: AbortSignal.timeout(30000),
          headers: {"User-Agent": "MyRecon-BreachFiles/1.0 (+https://www.myrecon.xyz)", Accept: "application/json"},
        });
        if (!res.ok) throw new Error(`HIBP returned HTTP ${res.status}`);
        break;
      } catch (error) {
        if (attempt === 2) {
          if (process.env.MYRECON_REQUIRE_FRESH_BREACHES === "1") throw error;
          console.warn(`[breaches] HIBP fetch failed (${error.message}); falling back to local assets/data/breaches.json`);
          all = loadLocalBreaches();
          fromLocal = true;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
    if (!fromLocal) all = await res.json();
  }

  if (!Array.isArray(all) || !all.length || all.some(b => !b.Name || !b.BreachDate || !Array.isArray(b.DataClasses))) throw new Error("invalid breach catalogue");
  const items = select(applyRecords(all, loadRecords()));
  if (!items.length) throw new Error("no breaches selected, refusing to publish an empty archive");

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(EDITORIAL_DIR, { recursive: true });

  let edited = 0;
  const unwritten = [];
  items.forEach((b) => {
    const editorial = readEditorial(b.Name);
    if (editorial) edited += 1;
    const tale = readStory(b.Name);
    if (!tale && takeWords(editorial) < MIN_TAKE_WORDS) unwritten.push(b.Name);
    fs.writeFileSync(
      path.join(OUT_DIR, `${slug(b.Name)}.html`),
      article(b, editorial, items, tale),
      "utf8",
    );
  });
  fs.writeFileSync(path.join(OUT_DIR, "index.html"), index(items), "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "feed.xml"), rssFeed(items, "/breaches/feed.xml"), "utf8");
  fs.writeFileSync(path.join(ROOT, "feed.xml"), rssFeed(items, "/feed.xml"), "utf8");
  fs.writeFileSync(path.join(ROOT, "rss.xml"), rssFeed(items, "/rss.xml"), "utf8");

  // breach-archive.json feeds the website and the public API and carries our own
  // records. breaches.json is what installed Android apps read, and they print
  // "Have I Been Pwned" as the source of every entry, so it keeps HIBP's entries
  // only: our numbers must not appear under HIBP's name. Move the app to the
  // archive file once a release that reads "source" is out.
  const upstream = new Map(all.map(b => [b.Name, b]));
  const appItems = items.map(b => b.Own ? upstream.get(b.Name) : b).filter(b => b && !b.IsFabricated && !b.IsRetired)
    .sort((a, b) => (b.BreachDate || "").localeCompare(a.BreachDate || ""));
  const feed = feedFor(items);
  if (!fromLocal) {
    fs.writeFileSync(path.join(DATA_DIR, "breach-archive.json"), JSON.stringify(feed, null, 2), "utf8");
    fs.writeFileSync(path.join(DATA_DIR, "breaches.json"), JSON.stringify(feedFor(appItems), null, 2), "utf8");
  }

  // sitemap.xml is owned by scripts/build-sitemap.js, which walks the output
  // directory after this script has written the articles. Maintaining a block
  // inside a hand-written sitemap from here meant pages outside that block
  // drifted out of date; generating the whole file from disk cannot drift.

  console.log(
    `[breaches] ${items.length} articles (${edited} with an editorial take), ` +
      `${num(feed.total_accounts)} accounts, feed written`,
  );

  // An article with no take is a templated summary of somebody else's record,
  // which is exactly the shape of page this section is not supposed to be. It
  // still builds, a half-finished archive beats a broken one, but it says so
  // by name, because "27 of 43" scrolls past and a list of filenames does not.
  if (unwritten.length) {
    console.warn(
      `[breaches] noindex until a take of ${MIN_TAKE_WORDS}+ words exists, ${unwritten.length}: ${unwritten.join(", ")}
` +
        `[breaches] write content/breaches/<Name>.html for each, then rebuild`,
    );
  }
}

if (require.main === module) main().catch((err) => {
  console.error(`[breaches] ${err.message}`);
  // A failed fetch must not take the whole site build down, the previously
  // generated pages are still on disk and still correct.
  process.exit(process.env.MYRECON_REQUIRE_FRESH_BREACHES === "1" || !fs.existsSync(path.join(OUT_DIR, "index.html")) ? 1 : 0);
});

module.exports = { article, earlierArchiveEntries, index, select, readStory, sanitiseStory, storyTimeline, MIN_TAKE_WORDS };
