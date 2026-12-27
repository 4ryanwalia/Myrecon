'use strict';
// Photo Search (MyOSINT Pro). A build includes its page, home page tab, menu entry,
// promotion and privacy text only when PHOTO_CHECK_PAGE=true, or once LIVE
// is set to true here. The API has its own switch, PHOTO_CHECK_ENABLED.
const LIVE = true;
// PHOTO_CHECK_PAGE=false takes it off the site again without a code change.
const enabled = () => process.env.PHOTO_CHECK_PAGE === 'true' || (LIVE && process.env.PHOTO_CHECK_PAGE !== 'false');
const PAGE = '/photo-search.html';
const title = 'Photo Search: Find Where Your Photo Appears Online | MyOSINT';
const description = 'Upload a photo to find public profiles, posts and web pages that show the same picture. Included with MyOSINT Pro.';

// The tool itself, the same on its own page and inside the home page.
const tool = `<section class="pc-card pc-access" id="pcAccess" aria-label="Photo Search access">
      <div><h2 id="pcAccessTitle">Checking your account</h2><p id="pcAccessNote">This takes a moment.</p></div>
      <div class="pc-actions">
        <button class="btn" id="pcSignIn" type="button" hidden>Sign in with Google</button>
        <a class="btn btn-ghost" id="pcPlans" href="/pricing#plans" hidden>See Pro plans</a>
        <button class="btn btn-ghost" id="pcRetry" type="button" hidden>Try again</button>
      </div>
      <noscript>Turn on JavaScript to use Photo Search.</noscript>
    </section>

    <form class="pc-card" id="pcForm" autocomplete="off" hidden>
      <div class="pc-drop" id="pcDrop">
        <input id="pcFile" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" aria-describedby="pcFormats">
        <label for="pcFile" id="pcPick"><strong>Choose a photo</strong><span>or drop one here</span></label>
        <div class="pc-chosen" id="pcChosen" hidden>
          <div class="pc-stage" id="pcStage"><img id="pcPreview" alt="The photo you chose" draggable="false"><div class="pc-frame" id="pcFrame" role="group" tabindex="0" aria-label="Crop area. Drag it, or move it with the arrow keys." hidden></div></div>
          <div class="pc-choices">
            <strong id="pcName"></strong><label for="pcFile" class="pc-change">Change photo</label>
            <fieldset id="pcParts"><legend>What to search</legend>
              <label><input type="radio" name="pcPart" value="whole" checked> Whole photo</label>
              <label><input type="radio" name="pcPart" value="crop"> A square part of it</label>
              <label id="pcSizeRow" hidden>Size <input type="range" id="pcSize" min="20" max="100" value="65"></label>
            </fieldset>
            <p class="pc-small">Is it a profile photo? Pick the square part and match how it looks there. A wide photo can miss its cropped copy.</p>
          </div>
        </div>
      </div>
      <p class="pc-small" id="pcFormats">JPEG, PNG or WebP. The hidden location and camera details are removed before it is sent.</p>
      <p class="pc-error" id="pcError" role="alert" hidden></p>
      <div class="pc-run"><button class="btn" id="pcRun" type="submit" disabled>Search photo</button><span class="pc-small" id="pcLeft"></span></div>
      <p class="pc-small">Your photo is sent to Google Lens through a service called SerpApi. We do not save it. Use your own photo, or one you have permission to check. <a href="/privacy.html#sharing">Privacy details</a></p>
    </form>

    <p class="pc-status" id="pcStatus" role="status" hidden></p>
    <section class="pc-results" id="pcResults" aria-label="Photo Search results" tabindex="-1" hidden></section>`;

const main = `<main id="main" class="container pc">
    <nav class="search-breadcrumbs" aria-label="Breadcrumb"><ol><li><a href="/">MyOSINT</a></li><li><span aria-current="page">Photo Search</span></li></ol></nav>
    <div class="pc-head"><h1>Photo Search</h1><span class="pc-tag">Pro</span></div>
    <p class="pc-intro">Find public profiles, posts and web pages that show a copy of your photo.</p>

    ${tool}

    <section class="pc-help" aria-labelledby="pcHelp">
      <h2 id="pcHelp">What Photo Search can find</h2>
      <p>It looks for the same picture on pages Google has already seen, including resized copies and close crops. A profile photo used on several sites, or a picture reposted without asking, is what it finds best.</p>
      <details><summary>What it does not do</summary><p>It does not recognize faces. A different photo of the same person will not show up, and it never suggests people who look alike. It cannot see private accounts, pages Google has not visited, or profile photos that a site shows only to signed-in members.</p></details>
      <details><summary>What a match means</summary><p>A match means the page showed this picture. It does not tell you who runs the account, because photos get copied. Open the page and check it before you decide anything.</p></details>
      <details><summary>What happens to my photo</summary><p>Your browser makes a smaller copy without the hidden details, and our server passes that copy to SerpApi, which searches Google Lens. We do not store the photo or the results. Your account keeps only the time of its last photo search.</p></details>
      <h2 id="pcRead">Guides and tests</h2>
      <ul>
        <li><a href="/blog/find-where-your-photo-appears-online.html">Find where your photo appears, and get copies removed</a></li>
        <li><a href="/blog/photo-search-found-nothing.html">What it means when a photo search finds nothing</a></li>
        <li><a href="/blog/photo-search-accuracy-exact-match-vs-face-search.html">Exact match, similar image and face search compared</a></li>
        <li><a href="/blog/reverse-image-search-copy-detection-study.html">Our test: which edits stop a photo from matching</a></li>
      </ul>
    </section>
  </main>`;

/** Build the page from a finished tool page, so the header and footer always match the site. */
function photoCheckPage(shell) {
  const swap = (html, from, to) => {
    if (!from.test(html)) throw new Error(`Photo Search page: the page shell changed (${from})`);
    return html.replace(from, () => to);
  };
  let html = shell.replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
    .replace(/\s*<link rel="stylesheet" href="\/assets\/css\/(?:discovery|tools|android-promo)\.css[^>]*>/g, '')
    .replace(/\s*<script src="\/assets\/js\/(?:exif-viewer|app-nudge)\.js[^>]*><\/script>/g, '');
  html = swap(html, /<title>[\s\S]*?<\/title>/, `<title>${title}</title>`);
  html = swap(html, /<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="https://www.myosintapp.com${PAGE}">`);
  html = swap(html, /<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="https://www.myosintapp.com${PAGE}">`);
  html = html.replace(/(<meta (?:property="og|name="twitter):title" content=")[^"]*/g, (m, start) => start + title)
    .replace(/(<meta (?:name="description|(?:property="og|name="twitter):description)" content=")[^"]*/g, (m, start) => start + description);
  // The main block and the Android panel beside it, up to the footer.
  html = swap(html, /<!-- app-promo-layout:start -->[\s\S]*?(?=<footer class="site-footer">)/, main + '\n\n  ');
  html = swap(html, /<\/head>/, '<link rel="stylesheet" href="/assets/css/search-discovery.css">\n<link rel="stylesheet" href="/assets/css/myosint-photo-check.css">\n</head>');
  return swap(html, /<\/body>/, ['env', 'config', 'account', 'myosint-photo-check']
    .map(name => `<script src="/assets/js/${name}.js" defer></script>\n`).join('') + '</body>');
}

/** The menu entry and privacy text, present only when the page is. */
const menuEntry = () => enabled() ? [['Photo Search', PAGE]] : [];
function privacyText(html) {
  if (!enabled()) return html;
  const row = '<tr><td><strong>SerpApi</strong> and <strong>Google Lens</strong> (Photo Search, Pro)</td>'
    + '<td>Finds public pages that show a copy of a photo you choose. Runs only when you press Search photo.</td>'
    + '<td>A smaller copy of the photo without its hidden details, sent by our backend without your name, email or account ID. We do not store the photo or the results, only the time of your last photo search. SerpApi keeps its own search records under its policy. Result thumbnails load from Google and SerpApi, which receive your IP address.</td></tr>\n            ';
  const before = '<tr><td><strong>SerpApi</strong> (optional, when configured)</td>';
  if (!html.includes(before)) throw new Error('Photo Search: the SerpApi row in the privacy policy moved');
  return html.replace(before, () => row + before);
}

function put(html, before, added) {
  if (html.split(before).length !== 2) throw new Error(`Photo Search: "${before.slice(0, 60)}" moved`);
  return html.replace(before, () => added + before);
}

/** The home page tab. app.js offers the tool only where #toolPhoto exists. */
function homeTab(html) {
  if (!enabled()) return html;
  html = put(html, '<button type="button" class="tab" role="tab" id="tab-domain"',
    '<button type="button" class="tab" role="tab" id="tab-photo" data-tool="photo" aria-controls="toolPanel" aria-selected="false" tabindex="-1"><span class="tab-ico"></span>Photo Search</button>');
  html = put(html, '<div class="examples" id="examples"></div>',
    `<div class="pc-home" id="toolPhoto" hidden>${tool}<p class="pc-small"><a href="${PAGE}">What Photo Search can and cannot find</a></p></div>\n              `);
  return html
    .replace(/(<nav class="tool-support"[^>]*>)/, `$1\n              <a class="tool-support__feature" href="${PAGE}"><span class="tool-support__tag">New</span> Photo Search <span aria-hidden="true">→</span></a>`)
    .replace('</head>', '<link rel="stylesheet" href="/assets/css/myosint-photo-check.css">\n</head>')
    .replace('</body>', '<script src="/assets/js/myosint-photo-check.js" defer></script>\n</body>');
}

/** home.css lays the tool row out in four columns: three tools and More tools. Make it five. */
function homeStyles(css) {
  if (!enabled()) return css;
  for (const [from, to, times] of [['repeat(12,', 'repeat(15,', 1], ['grid-column:10 / span 3', 'grid-column:13 / span 3', 1],
    [':nth-child(4)', ':nth-child(5)', 1], [':nth-child(n+4)', ':nth-child(n+5)', 6], ['px) / 4)', 'px) / 5)', 4]]) {
    if (css.split(from).length !== times + 1) throw new Error(`Photo Search: home.css changed (${from})`);
    css = css.replaceAll(from, to);
  }
  return css;
}

/** Pro's feature list and checkout summary. */
function pricingText(html) {
  if (!enabled()) return html;
  const summary = '</strong>, plus Deep Search</p>';
  if (!html.includes(summary)) throw new Error('Photo Search: the checkout summary moved');
  return put(html, '<li><strong id="proCredits">', `<li><a href="${PAGE}">Photo Search</a> · find public pages that show your photo</li>\n          `)
    .replace(summary, '</strong>, plus Deep Search and Photo Search</p>');
}

/** People cleaning a photo may also want to know where it already is. */
const photoToolLink = html => !enabled() ? html : put(html, '<form id="exif-form"',
  `<p class="sub">Already posted it? <a href="${PAGE}">Photo Search</a> finds public pages that show your photo.</p>\n  `);

/** Pages shared with the original site say there is no photo search. Here there is one. */
function guideNote(html) {
  if (!enabled()) return html;
  const note = /<p><strong>A note on what this site does\.<\/strong>[\s\S]*?<\/p>/;
  if (!note.test(html)) throw new Error('Photo Search: the note in the reverse image search guide moved');
  return html.replace(note, () => `<p><strong>A note on what this site does.</strong> We run <a href="${PAGE}">Photo Search</a>, a Pro tool that lists the pages where Google Lens reports the same picture and leaves lookalikes out. It is one engine out of several, so use it next to the free ones above, not in place of them.</p>`);
}

function assistantText(text) {
  if (!enabled()) return text;
  const limit = /^- \*\*No hosted reverse image search, face recognition or OCR\.\*\*.*$/m;
  const viewer = /^- \[EXIF viewer and remover\].*$/m;
  // An edit to that file must not stop a release. The Photo Search test reports it.
  if (!limit.test(text) || !viewer.test(text)) console.warn('[photo-search] Lines not found in llms.txt');
  const at = slug => `https://www.myrecon.xyz/blog/${slug}.html`;
  return text
    .replace(limit, () => '- **No face recognition or OCR.** Photo Search finds copies of the same picture. It does not recognize faces, suggest people who look alike, or find accounts that use a different photo.')
    .replace(viewer, line => `${line}
- [Photo Search](https://www.myrecon.xyz${PAGE}): Upload a photo to find public social profiles, posts and web pages that show the same picture. It uses Google Lens exact matches only, leaves out similar pictures and lookalikes, sorts profiles first, and removes hidden location and camera details before sending. The photo and results are not stored. Included with MyRecon Pro. It is not face search and cannot see private or unindexed pages, so an empty result does not prove a photo is not online.
- [Find where your photo appears online](${at('find-where-your-photo-appears-online')}): Search for copies of your own photo, save proof, and ask the right place to remove them.
- [Photo search accuracy](${at('photo-search-accuracy-exact-match-vs-face-search')}): What exact match, similar image and face search can each show, and why none is 100% accurate.
- [Photo search found nothing](${at('photo-search-found-nothing')}): Six reasons a reverse image search comes back empty.
- [Photo copy matching study](${at('reverse-image-search-copy-detection-study')}): 420 edited copies of 20 photos, 8,400 comparisons, with CSV and code. Resizing never broke a match. A square profile crop broke both fingerprint methods for all 20 photos.`);
}

/** The matching test belongs in the research catalog with the other datasets. */
const study = '/blog/reverse-image-search-copy-detection-study.html';
function researchPage(html) {
  html = put(html, '<h2 id="http-status">', `<h2 id="photo-copies">Photo copy matching test</h2>
<p>We edited 20 photos 21 ways and compared all 420 copies with the originals. Resizing and compression never broke a match. A square profile crop broke both photo fingerprints for every photo, while a method that compares small details still matched all 20.</p>
<p><a href="${study}">Read the photo matching study</a> · <a href="/assets/downloads/photo-copy-matching-december-2026.csv" download>Download the 8,400 comparisons (CSV)</a></p>
</section>
<section>
`);
  return html.replace(/(<script[^>]+type="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/g, (full, open, json, close) => {
    const graph = JSON.parse(json);
    const data = graph['@graph']?.find(node => node['@type'] === 'DataCatalog');
    if (!data) return full;
    data.dataset.unshift({ '@id': `https://www.myrecon.xyz${study}#dataset` });
    return open + JSON.stringify(graph).replaceAll('<', '\\u003c') + close;
  });
}

/** Runs before the build swaps the original domain for this one. */
const sitemap = xml => xml.replace('</urlset>', () =>
  `  <url><loc>https://www.myrecon.xyz${PAGE}</loc><lastmod>2026-12-27</lastmod><changefreq>monthly</changefreq><priority>0.8</priority></url>\n</urlset>`);

module.exports = { PAGE, main, enabled, photoCheckPage, menuEntry, privacyText, homeTab, homeStyles, pricingText, photoToolLink, guideNote, assistantText, researchPage, sitemap };
