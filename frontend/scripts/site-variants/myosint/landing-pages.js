// These are the MyOSINT editions of the shared landing pages. The form,
// result components, access notes and all public fragment IDs stay in place.
const pages = {
  '/free-osint-tool.html': {
    title: 'Free OSINT Tools by Task for a Privacy Audit | MyOSINT',
    description: 'Choose a free browser tool for your own privacy review. Compare public profile checks, email breach records, photo metadata and domain information.',
    heading: 'Choose a free OSINT tool for your privacy audit',
    intro: 'Start with one question. For public profiles, use a username you own. For a breach notice, check your email. To review a photo before sharing it, <a href="/exif-viewer.html">inspect its metadata</a>.',
    edit: html => html
      .replace('Reverse username search &amp; lookup across 560+ platforms', 'Reverse username lookup from a saved profile link')
      .replace('href="/vs/sherlock">MyRecon and Sherlock', 'href="/blog/sherlock-vs-maigret-vs-myrecon.html">MyOSINT, Sherlock and Maigret')
      .replace('href="/blog/find-your-own-old-accounts.html"', 'href="/blog/find-forgotten-accounts-you-own.html"'),
  },
  '/digital-footprint-checker.html': {
    heading: 'Check your digital footprint and plan a cleanup',
    intro: 'Start with your own email to check for reported breaches, or <a href="/username-checker.html">review a username you use</a> for public profiles. Add a result to your cleanup list only after you confirm it belongs to you.',
    edit: html => html
      .replaceAll('/guides/digital-footprint-audit-checklist', '/templates/digital-footprint-audit-template.html')
      .replace('follow the full audit checklist', 'get the audit spreadsheet and worked example')
      .replace(/<p>Follow the <a href="\/blog\/find-your-own-old-accounts.html">[\s\S]*?<\/p>/, '<p>If a service looks familiar, <a href="/blog/find-forgotten-accounts-you-own.html">look for the original signup record</a>. If you already made a change, <a href="/blog/digital-footprint-checker.html">verify the removal at the source and in search results</a>. Read the <a href="/privacy.html">privacy policy</a> and <a href="/osint-glossary.html">OSINT glossary</a> before you start.</p>'),
  },
  '/username-checker.html': {
    heading: 'Free social media username checker',
    intro: 'Check a username you use for public profiles. A matching handle can belong to someone else. Confirm ownership in your own records before you change an account.',
    edit: html => html
      .replace(/<p>For a single known service,[\s\S]*?<\/p>/, '<p>Choosing a new handle? Read <a href="/blog/username-looks-free-but-says-taken.html">why a name can look free but still be taken</a>. If you use a handle on several sites, <a href="/blog/username-reuse-privacy.html">review what connects your accounts</a>.</p>')
      .replace('The historical benchmark describes its own sample and methods.', 'See <a href="/blog/username-search-controlled-study-2026.html#results">how many checks could be scored</a> in the separate eight-platform study.')
      .replace('Updated 23 November 2026.', 'Updated 12 December 2026.'),
  },
  '/reverse-username-lookup.html': {
    title: 'Free Reverse Username Search by Handle or Profile URL | MyOSINT',
    description: 'Check your username or profile URL for free. Search 100 sites as a guest, see two full result cards and learn how to verify which profiles belong to you.',
    heading: 'Free reverse username search',
    intro: 'Enter a username you use or paste your public profile link. A guest search checks 100 sites and shows two full result cards. With a free account you can check 560+ sites. Confirm each match against your own records.',
    edit: html => html.replace('<section id="sample-result">', '<section id="sample-result"><h2 id="review-your-own-results">Which profiles belong on my cleanup list?</h2><p>Imagine the same handle appears twice. An old photo account matches a signup receipt you saved, while a forum page lists a different author. Put the photo account on your list once you confirm access. Leave the forum page out. A third site that could not be checked belongs in a separate recheck list.</p><p>Use the <a href="/templates/digital-footprint-audit-template.html">free audit worksheet</a> to record the profile URL, evidence and next step. If the account is yours, <a href="/field/privacy.html">check which old links and shared items are still public</a>.</p>').replace(/<p><a href="\/videos\/reverse-username-search.html">[^<]+<\/a>\.<\/p>/,
      '<p>Changed your handle? <a href="#old-profile-link-after-rename">Check what happened to the old address</a> before treating a result as yours.</p>'),
  },
  '/footprint': {
    title: 'Find Old Online Accounts and Compare Usernames | MyOSINT',
    description: 'Review public projects tied to an old username on GitHub, DEV and Hacker News, or compare up to three handles before choosing a new one.',
    edit: html => html.replace('>Find my forgotten internet</h2>', '>Find old accounts and projects</h2>'),
  },
  '/guides/username-osint-search.html': {
    title: 'Username OSINT Guide: How to Check a Match | MyOSINT',
    heading: 'How to read a username search result',
    description: 'Learn what a public username match can tell you, how to handle an inconclusive check and how to confirm which old accounts are yours.',
    intro: 'A username search can point to a public profile. It cannot tell you who controls it. When reviewing your own digital footprint, record the profile you can see and confirm ownership separately.',
    edit: html => html
      .replace('Updated 12 July 2026 · 6 min read', 'Updated <time datetime="2026-12-12">12 December 2026</time> · <a href="/founder.html">Aryan Walia</a>')
      .replace(/<p>Choosing a username is a personal decision,[\s\S]*?same individual\.<\/p>/, '<p>Suppose an old forum and a new portfolio show the same handle. You might have reused it, someone else might have chosen it independently, or the name might have changed hands. <a href="/blog/username-reuse-privacy.html">Review the connections between your own profiles</a> before drawing a conclusion.</p>')
      .replace(/<p>MyRecon builds this into its [\s\S]*?<\/p>/, '<p>For your own profiles, look for a saved login or a link from an account you control. In your notes, keep “the profile is public” separate from “I control the profile”. See <a href="/guides/verify-osint-account-matches#shared-usernames">a worked example with two identical usernames</a>.</p>')
      .replace(/Testing whether a tool is honest<\/h2>[\s\S]*?(?=<h2 id="handle-variations-worth-trying")/, 'What makes a match uncertain?</h2>\n<p>A page can load successfully even when it shows an error. In the <a href="/blog/username-search-benchmark-research.html#http-200-username-evidence">November status comparison</a>, one GitLab fixture returned a success response 20 times while the reference found no account. Repetition alone added no new evidence.</p>\n<p>For a different question, see <a href="/blog/username-search-controlled-study-2026.html#results">how many checks could be scored</a> when the tool and the reference both needed a clear answer.</p>\n')
      .replace(/<p>The most valuable use of username enumeration[\s\S]*?(?=<h2 id="turning-a-username-into-a-fuller-picture")/, '<p>Use the <a href="/username-checker.html">username checker</a> to review one of your old handles. Put accounts you recognize in a private list. For anything unfamiliar, <a href="/blog/find-forgotten-accounts-you-own.html">check your own signup records</a> before taking action.</p>\n')
      .replace('run a username across 560+ platforms in the username checker', 'check a username across 560+ supported sites with a free account'),
  },
  '/username-sweep-vs-deep-search.html': {
    title: 'Username Search vs Deep Search: Which to Use | MyOSINT',
    heading: 'Username search vs Deep Search',
    description: 'A username search checks supported profiles. Deep Search looks for public mentions. Learn which to use when reviewing your own online footprint.',
    intro: 'Looking for an account you used to run? Start with a <a href="/username-checker.html">username search</a>. Looking for an old mention of a handle you used? <a href="/deep-search.html">Deep Search</a> can surface indexed references. Check each source before acting on a match.',
    edit: html => html
      .replace('“what has been written down about this handle, anywhere?”', '“where has this handle appeared in indexed pages?”')
      .replace(/<p>\s*That third category is where most tools quietly cheat[\s\S]*?<\/p>/, '<p>Keep unresolved checks separate. In our <a href="/blog/username-search-benchmark-research.html#november-controls">HTTP status comparison</a>, the status alone left 326 of 600 observations inconclusive. The reference found a profile in 65 of those observations.</p>')
      .replace(/<p>\s*<strong>Start with the sweep\.<\/strong>[\s\S]*?(?=<h2 [^>]*id="why-they-are-separate-tools")/, '<p>To review your old accounts, start with the handle you remember. Verify each result against a login you control or a signup record. If the source is unavailable, keep it on a recheck list.</p>\n<p>For a mention, open the original page and read the surrounding text. If the same name belongs to several people, leave the connection unresolved. An empty search says only that this check found no results. <a href="/guides/verify-osint-account-matches">Check a source before trusting a summary</a>.</p>\n'),
  },
};

function improveLanding(html, route, date) {
  const page = pages[route];
  if (!page) return html;
  const { title, heading, description, intro, edit } = page;
  if (heading) html = html.replace(/(<h1\b[^>]*>)[\s\S]*?<\/h1>/, '$1' + heading + '</h1>');
  if (intro) html = html.replace(/(<p class="(?:sub|lead)"[^>]*>)[\s\S]*?<\/p>/, '$1' + intro + '</p>');
  if (title) html = html.replace(/<title>[^<]*<\/title>/, '<title>' + title + '</title>')
    .replace(/(<meta (?:name|property)="(?:og|twitter):title" content=")[^"]*"/g, '$1' + title + '"');
  if (description) html = html.replace(/(<meta (?:name|property)="(?:(?:og|twitter):)?description" content=")[^"]*"/g, '$1' + description + '"');
  if (route === '/footprint' && !html.includes('property="og:title"')) {
    const image = 'https://www.myosintapp.com/assets/img/myosint-social-2026-12.png';
    html = html.replace('</head>', [
      '<meta property="og:type" content="website">',
      '<meta property="og:url" content="https://www.myosintapp.com/footprint">',
      '<meta property="og:title" content="' + title + '">',
      '<meta property="og:description" content="' + description + '">',
      '<meta property="og:image" content="' + image + '">',
      '<meta name="twitter:card" content="summary_large_image">',
      '<meta name="twitter:title" content="' + title + '">',
      '<meta name="twitter:description" content="' + description + '">',
      '<meta name="twitter:image" content="' + image + '">',
      '</head>',
    ].join('\n  '));
  }
  // The comparison is an article with no visible FAQ. Keep its breadcrumb.
  return edit(html).replace(/(<script\b[^>]*type="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/g, (full, open, json, close) => {
    const data = JSON.parse(json);
    for (const node of data['@graph'] || [data]) {
      if (route === '/username-sweep-vs-deep-search.html' && node['@type'] === 'FAQPage') {
        node['@type'] = 'WebPage';
        delete node.mainEntity;
      }
      if (node['@type'] === 'BreadcrumbList' && heading) node.itemListElement.at(-1).name = heading;
      if (node['@type'] === 'WebApplication' && description) node.description = description;
      if (!['WebPage', 'Article'].includes(node['@type'])) continue;
      if (title && node['@type'] === 'WebPage') node.name = title;
      if (heading && node['@type'] === 'Article') node.headline = heading;
      if (description) node.description = description;
      node.dateModified = date;
    }
    return open + JSON.stringify(data).replaceAll('<', '\\u003c') + close;
  });
}

module.exports = { improveLanding };
