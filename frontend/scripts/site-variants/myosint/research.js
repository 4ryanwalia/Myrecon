// Apply before build-blog renders the article, cards, schema and Markdown.
// Keep the original dataset dates and the three samples separate.
const fs = require('node:fs');
const path = require('node:path');

function chart(caption, rows, total) {
  return `<figure class="study-chart">
  <figcaption>${caption}</figcaption>
  ${rows.map(([name, count]) =>
    `<div><span>${name}</span> <meter min="0" max="${total}" value="${count}" aria-hidden="true"></meter> <strong>${count} of ${total}</strong></div>`).join('\n  ')}
</figure>`;
}

function editArticle(slug, meta, body, date) {
  if (slug === 'find-forgotten-accounts-you-own') {
    meta.dateModified = date;
    body = body.replace('<p><a class="btn" href="/footprint">Search a username in Footprint</a></p>', `<h2 id="account-finder">Which account finder should I use?</h2>
      <ul>
        <li><strong>I know the email.</strong> <a href="#search-your-own-mail-for-proof-of-signups">Look for original confirmations</a>. A welcome message can reveal the username you chose.</li>
        <li><strong>I remember a handle.</strong> Try the <a href="/username-checker.html">free username search</a> for public profiles or <a href="/footprint">Footprint</a> for old developer projects.</li>
        <li><strong>I have a profile bookmark.</strong> Use the <a href="/reverse-username-lookup.html">reverse username lookup</a>. Keep the bookmark as evidence of the old spelling.</li>
        <li><strong>I lost access to the inbox.</strong> <a href="#review-saved-passwords-without-exposing-them">Review saved logins</a> for a service name and sign-in address. Use the service’s official recovery process.</li>
      </ul>
      <p>A private or deleted account may never appear in a public search. Keep it on your checklist if you still have a receipt or an account settings page.</p>`);
  }
  if (slug === 'social-media-username-search') {
    meta.dateModified = date;
    meta.description = 'Search social media by username, tell a handle from a display name and verify old accounts using your own records. See an example with two similar names.';
    body = body.replace('<h2>Build a small list', `<h2 id="handle-or-display-name">Which part of a social profile is the username?</h2>
      <p>A profile might display “Sam Rivers” above <code>@sam_lens</code>. The handle to check is <code>sam_lens</code>. Two people can display the same name, and another person can use the same handle on a different service.</p>
      <p>Suppose you find a photo page and a discussion board under that handle. Your original signup email links to the photo page. You have no record of joining the board. Keep the photo page for review and mark the board unconfirmed. Avoid contacting anyone based on a name match.</p>
      <p><a href="/username-checker.html">Check a handle you use</a> or <a href="/blog/find-forgotten-accounts-you-own.html#account-finder">start from a saved account record</a>.</p>
      <h2>Build a small list`);
  }
  if (slug === 'best-free-osint-tools-for-investigators') {
    meta.title = 'Five Free OSINT Tools Compared by Task | MyOSINT';
    meta.headline = 'Five free OSINT tools and when to use each';
    meta.description = 'Compare five tools by access, setup and evidence. MyOSINT publishes this editorial selection and includes its own product. See the criteria and limitations.';
    meta.dateModified = date;
    const question = meta.faq.find(item => item.question.includes('2027'));
    if (question) {
      const revised = 'Which five free tools did we compare?';
      body = body.replace(question.question, revised);
      question.question = revised;
    }
    meta.keywords = meta.keywords.filter(keyword => !keyword.includes('2027'));
    return body
      .replace(/<p class="lead">[^\n]+<\/p>/, '<p class="lead">Choose a tool for the question you want to answer. A public profile check can help you review an old username, while a breach check can tell you whether an email appears in a reported incident. Neither can list every account you own.</p>')
      .replace(/<p><strong>Publisher disclosure:<\/strong>.*?<\/p>/, '<p><strong>Publisher disclosure.</strong> MyOSINT publishes this comparison and ranks its own product second. The order reflects our editorial preferences in December 2026. The studies linked below use small, dated samples and cannot establish an overall winner.</p>')
      .replace('Top 5 OSINT tools for 2027, by the job each does best', 'Five tools by task and access requirements')
      .replace('#2 Best no-install OSINT tool', '#2 Browser option')
      .replace('a first answer in under a minute on any device', 'to check your own handle in a browser')
      .replace('35 known accounts and made-up handles', '35 platform-specific controls');
  }
  if (slug === 'username-search-benchmark-research') {
    meta.title = 'Username Search Benchmark: 22 Runs on 3 Sites | MyOSINT';
    meta.headline = 'Username search benchmark across 22 runs';
    meta.dateModified = date;
    const plot = chart('Inconclusive checks using HTTP status alone, 1–21 November 2026',
      [['GitHub', 6], ['GitLab', 120], ['Hacker News', 200]], 200);
    return body
      .replace('<p class="lead">', '<p>')
      .replace('<p>', `<p class="lead">A repeatable result can still be wrong. Across 22 runs from 1 to 23 November 2026 on GitHub, GitLab and Hacker News, seven Hacker News controls disagreed with the reference every time in the recorded Sherlock configuration. That accounts for 154 disagreements across just seven controls.</p>
<p><a href="#repeated-tool-checks">Check the 660 observations</a> or <a href="#november-controls">review the separate 600 HTTP status checks</a>. For the single-handle case below, use the <a href="#shared-addresses">210 shared addresses</a> when comparing the same URLs.</p>
<p>`)
      .replace('<h3 id="http-200-username-evidence">', `${plot}
<p><strong>Reading the chart.</strong> Each bar covers 20 checks of the same ten fixtures per service. The 326 inconclusive responses include 65 observations where the separate reference found a profile. Treating every inconclusive check as an absence would hide those 65 observations.</p>
<h3 id="http-200-username-evidence">`)
      .replace(/<li><strong>Datacenter runner artifact:<\/strong>.*?<\/li>/, '<li><strong>Environment.</strong> All 200 Hacker News checks returned HTTP 419 in this environment. These observations cannot isolate a cause or predict what another network would return.</li>')
      .replace('<h2 id="reproduce">', `<p><time datetime="${date}">12 December 2026</time> · We recounted the two published CSV files and added the chart. The original observations and release dates are unchanged. Use the <a href="/research/#http-status">HTTP status citation</a> for this chart and the <a href="/research/#repeatability">repeatability citation</a> for the 22-run comparison.</p>
<h2 id="reproduce">`);
  }
  if (slug === 'username-search-controlled-study-2026') {
    meta.title = 'Username Search Accuracy Study: 35 Controls | MyOSINT';
    meta.headline = 'Username search accuracy on 35 controls across eight platforms';
    meta.description = 'See how many of 35 checks each tool could score. Review false positives, unresolved cases and the evidence for MyOSINT, Sherlock and Maigret.';
    meta.dateModified = date;
    meta.dataset.description = '35 platform-specific controls on eight developer and community sites, tested with MyOSINT, Sherlock and Maigret. The study records unresolved checks and exclusions. The reference and MyOSINT share some sources.';
    const file = path.resolve(__dirname, '../../../assets/downloads/username-controls-2026-11-01/study.json');
    const { summaries } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const plot = chart('Scored controls, 1 November 2026', [
      ['MyOSINT', summaries.myrecon.scored],
      ['Sherlock', summaries.sherlock.scored],
      ['Maigret', summaries.maigret.scored],
    ], summaries.myrecon.total);
    return body
      .replace('under its current upstream policy', 'under the policy recorded that day')
      .replace('a normalized positive agrees with current, account-specific reference evidence', 'a positive result agrees with the account-specific reference recorded that day')
      .replace('<table id="study-results">', `${plot}
<p>Each bar counts checks with both a usable reference and a definitive prediction. A longer bar means more checks could be scored. To assess errors, use the separate counts below. The 35 controls cover developer and community sites, and MyOSINT shares some sources with the reference.</p>
<p><a href="#cite-study-data">Cite this study</a> · <a href="#downloads">Inspect the evidence files</a> · <a href="/guides/username-osint-search.html#why-found-isn-t-proof">What a match says about ownership</a></p>
<table id="study-results">`)
      .replace('<h3 id="cite-study-data">', `<p><strong>Check the counts offline.</strong> In the CSV, group by <code>tool</code> and count the rows for each <code>outcome</code>. Each group has 35 rows. Keep <code>unscored_reference</code> and <code>unresolved_prediction</code> outside the scored total. The original files use the project name <code>myrecon</code> for MyOSINT.</p>
<p><time datetime="${date}">12 December 2026</time> · We checked the published counts against the original CSV and added this chart. No new searches were run. Compare the downloaded files with the <a href="/assets/downloads/username-controls-2026-11-01/SHA256SUMS.txt" download>original checksums</a> before reusing them.</p>
<h3 id="cite-study-data">`)
      .replace(/<li><strong>Platform mix bias:<\/strong>.*?<\/li>/, '<li><strong>Platform mix.</strong> All eight platforms serve developers or technical communities. This sample cannot estimate error rates for consumer social networks.</li>')
      .replace('All raw payloads, rule hashes and SHA-256 checksums remain downloadable above.', 'The downloads contain selected observations, rule hashes and SHA-256 checksums. Full profile bodies are excluded.');
  }
  return body;
}

module.exports = { editArticle };
