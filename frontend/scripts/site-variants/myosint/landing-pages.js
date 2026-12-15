// These are the MyOSINT editions of the shared landing pages. The form,
// result components, access notes and all public fragment IDs stay in place.
const linkFaq = [
  ['Is this link safe to open?', 'A URL alone cannot answer that. Compare the starting host with the address you expected. If a message asks for an account action, open the service independently.'],
  ['Can I check a link for viruses without opening it?', 'This tool reads the URL without downloading a file. It cannot detect a virus inside a download. For a public link, the result offers separate reputation services. Do not share private links with them.'],
  ['How can I check links to my website?', 'For incoming links, start with the Links report for your site in Google Search Console. Export the source URLs and use the website link review worksheet to group them by host. This single URL checker cannot discover backlinks.'],
  ['Does this checker follow shortened links?', 'No. The report can identify some shorteners and possible forwarding instructions. The final page remains unknown. For a delivery or billing message, open the provider’s app independently.'],
  ['What happens to the address I paste?', 'The address check runs in this tab. Choosing a registration lookup sends the displayed domain to MyOSINT. Opening a third-party reputation check can share the full address with that service. Keep private links out of those services.'],
  ['What if I already entered my password?', 'Go straight to the service through your usual app or bookmark. Change the affected password, review signed-in devices and turn on two-factor authentication. If you also shared payment details, contact your bank through its official channel.'],
  ['Is a new domain proof of a scam?', 'No. A legitimate business can have a new domain and an old domain can change hands. The registration date describes a domain record. It cannot establish when a particular page appeared.'],
];

const pages = {
  '/link-checker.html': {
    title: 'Free Link Checker | Is This URL Safe to Open? | MyOSINT',
    heading: 'Free link checker for suspicious URLs',
    description: 'Use this free link checker to spot phishing clues, lookalike domains and possible redirects in a public URL without opening the page. No sign-in needed.',
    intro: 'Paste a public URL to check for suspicious spelling, hidden destinations and possible redirects. The first check runs in your browser without visiting the link. It cannot confirm a page is safe or scan a download for viruses.',
    edit: html => html
      .replace('id="link-form"', 'id="link-form" data-local-first')
      .replace('name="link"', 'aria-describedby="link-privacy" autocapitalize="none"')
      // The shared sample button replaces the visitor's input and report.
      // A worked example can sit beside both without submitting the form.
      .replace(/<button\b[^>]*id="link-sample"[^>]*>[^<]*<\/button>\s*<\/div>/, `</div>
      <details id="link-example">
        <summary><strong>See a sample delivery link</strong></summary>
        <div class="hdr-report">
          <p>Imagine a text says “Your parcel is on hold” and shows this fictional link.</p>
          <p><code>https://<strong>track.parcel.example</strong>/delivery?next=https://<strong>billing.example</strong>/</code></p>
          <dl class="hdr-summary">
            <dt>Starting host</dt><dd>In this example, <code>track.parcel.example</code> appears between the first <code>https://</code> and the next slash.</dd>
            <dt>Possible redirect</dt><dd>The <code>next=</code> value points to <code>billing.example</code>. The address alone cannot tell you whether the first site would send you there.</dd>
          </dl>
        </div>
      </details>`)
      .replace(/<p class="discovery-note">The full link[^<]+<\/p>/, '<p class="discovery-note" id="link-privacy">Keep reset links and personal invitations private. A domain age lookup is optional. External reputation checks can share the full address.</p><noscript>Enable JavaScript for the checker. You can still use the guide below.</noscript>')
      .replace('<h2 id="what-the-link-checker-looks-for">', '<h2 id="choose-a-check">Which link are you checking?</h2><ul><li><strong>Text about a delivery or unpaid toll.</strong> Check the <a href="/field/usps-address-text.html">USPS message</a> or <a href="/field/unpaid-toll-text.html">toll notice</a> independently. You can also <a href="/field/report-spam-text-7726.html">report a spam text to 7726</a>.</li><li><strong>Private invitation or sign-in message.</strong> Leave the full link out of a public scanner. Review an <a href="/field/unexpected-password-reset-email.html">unexpected password reset</a> or <a href="/field/unexpected-shared-document-invitation.html">Google Drive invitation</a> in the service itself.</li><li><strong>Backlinks or links on your own website.</strong> Use the <a href="/field/check-website-for-spam-links.html">website link review tool</a> to group a whole column by host. See how <a href="/research/counting-external-links.html">repeated links changed our count across 328 pages</a>.</li></ul><h2 id="what-the-link-checker-looks-for">')
      .replace('The real destination.</strong> Only the part just before the ending decides who runs a site.', 'The starting host.</strong> Check the complete hostname.')
      .replace('Hidden destinations.</strong> Link shorteners and redirect parameters such as <code>?next=</code> or <code>?url=</code> that bounce you from a trusted site to another one.', 'Possible forwarding.</strong> A shortened address or a second URL in the query can point to a different site. The checker does not follow that route.')
      .replace(/<p>Use both\. [\s\S]*?<\/p>\s*<p>Neither approach[\s\S]*?<\/p>/, '<p>This tool reads the address. External services such as VirusTotal and Google Safe Browsing provide separate reputation information. Use their checks only for public links you are comfortable sharing. A private link can contain an invitation or a one-time code.</p><p>For example, a text about a delayed order may contain a perfectly ordinary retail address. Even if the address looks familiar, check your order inside the app you normally use. The text may still be asking you to call an unrelated number.</p>')
      .replace(/<div class="faq">[\s\S]*?<\/div>/, '<div class="faq">'+linkFaq.map(([q,a])=>'<details><summary>'+q+'</summary><p>'+a+'</p></details>').join('')+'</div>')
      .replace('The domain owner is estimated','The domain name is estimated')
      .replace('<h2 id="choose-a-check">', `<p>Looking for sites that link to yours? <a href="/field/check-website-for-spam-links.html">Review a Search Console export by hostname</a>.</p>
      <section aria-labelledby="read-link-result">
        <h2 id="read-link-result">How to read a link safety check</h2>
        <p>Suppose your delivery company uses <code>parcel.example</code>. Compare these fictional addresses before deciding what to do.</p>
        <ul>
          <li><code>parcel.example/track</code> starts on the expected host. A familiar address alone cannot tell you who sent the message.</li>
          <li><code>billing.example/parcel.example</code> starts on <strong>billing.example</strong>. The company name is part of the path. If you expected the parcel service, check your order in its app.</li>
          <li>A shortened link may show only an intermediary. This tool leaves the final destination unresolved.</li>
        </ul>
      </section><h2 id="choose-a-check">`)
      .replace('Updated <time datetime="2026-12-10">10 December 2026</time>.', 'Updated <time datetime="2026-12-15">15 December 2026</time>. See the <a href="https://consumer.ftc.gov/articles/how-recognize-avoid-phishing-scams">FTC guidance on suspicious messages</a>.'),
  },
  '/free-osint-tool.html': {
    title: 'Free OSINT Tools by Task for a Privacy Audit | MyOSINT',
    description: 'Choose a free browser tool for your own privacy review. Compare public profile checks, email breach records, photo metadata and domain information.',
    heading: 'Choose a free OSINT tool for your privacy audit',
    intro: 'Start with one question. For public profiles, use a username you own. For a breach notice, check your email. To review a photo before sharing it, <a href="/exif-viewer.html">inspect its metadata</a>.',
    edit: html => html
      .replace('<h2 id="core-osint-investigation-modules">', '<p>Forgot which accounts you created? Start with the <a href="/blog/find-forgotten-accounts-you-own.html">account recovery checklist</a>. For a suspicious message, use the <a href="/link-checker.html">link checker</a> for the URL or the <a href="/email-header-analyzer.html">email header analyzer</a> for the sender details.</p><h2 id="core-osint-investigation-modules">')
      .replace('Reverse username search &amp; lookup across 560+ platforms', 'Reverse username lookup from a saved profile link')
      .replace('href="/vs/sherlock">MyRecon and Sherlock', 'href="/blog/sherlock-vs-maigret-vs-myrecon.html">MyOSINT, Sherlock and Maigret')
      .replace('href="/blog/find-your-own-old-accounts.html"', 'href="/blog/find-forgotten-accounts-you-own.html"'),
  },
  '/digital-footprint-checker.html': {
    title: 'Digital Footprint Checker for Email and Usernames | MyOSINT',
    description: 'Check your email for breach records, review old usernames and track what you remove with a free digital footprint audit worksheet.',
    heading: 'Free digital footprint checker',
    intro: 'Start with your own email to check for reported breaches, or <a href="/username-checker.html">review a username you use</a> for public profiles. Add a result to your cleanup list only after you confirm it belongs to you.',
    edit: html => html
      .replace('<h2 id="choose-a-question-you-can-act-on">', `<h2 id="repeat-audit">How do I track changes to my digital footprint?</h2>
      <p>This is a one-time check. To compare results later, keep a private copy of the <a href="/templates/digital-footprint-audit-template.html">audit worksheet</a>. Enter the date, the public page you confirmed and one change you want to make. Leave passwords and recovery codes out.</p>
      <p>For example, if you remove an old phone number from a profile, revisit the public page while signed out. Record whether the number is still visible there. Check the search preview separately and record its date. The two can change at different times.</p>
      <h2 id="choose-a-question-you-can-act-on">`)
      .replaceAll('/guides/digital-footprint-audit-checklist', '/templates/digital-footprint-audit-template.html')
      .replace('follow the full audit checklist', 'get the audit spreadsheet and worked example')
      .replace(/<p>Follow the <a href="\/blog\/find-your-own-old-accounts.html">[\s\S]*?<\/p>/, '<p>If a service looks familiar, <a href="/blog/find-forgotten-accounts-you-own.html">look for the original signup record</a>. If you already made a change, <a href="/blog/digital-footprint-checker.html">verify the removal at the source and in search results</a>. Read the <a href="/privacy.html">privacy policy</a> and <a href="/osint-glossary.html">OSINT glossary</a> before you start.</p>'),
  },
  '/username-checker.html': {
    title: 'Free Username Search Across 100 Sites | MyOSINT',
    description: 'Search 100 sites for your username without signing in. See up to five full result cards, then check your own records to verify which profiles are yours.',
    heading: 'Free username search across social media and other sites',
    intro: 'Looking for an old account? This social media username checker searches 100 sites for free. Someone else may use the same name. Check your saved logins or signup emails before claiming a match.',
    edit: html => html
      .replace('<section id="browser-walkthrough">', `<section id="find-my-username"><h2>How do I find a username I forgot?</h2>
        <p>Check an old welcome email or a profile URL you saved. If the profile says “Sam Rivers” and the address ends in <code>/sam_lens</code>, try <code>sam_lens</code> first. The display name may have changed independently.</p>
        <p>If you have only an email, use the <a href="/blog/find-forgotten-accounts-you-own.html">old account finder checklist</a>. If you still have a public profile link, try a <a href="/reverse-username-lookup.html">reverse username search</a>. To decide which results belong to you, see the <a href="/blog/social-media-username-search.html">social media handle audit</a>.</p>
      </section><section id="browser-walkthrough">`)
      .replace('A free account unlocks Standard searches across 560+ platforms.', '<a href="/#free-account">Sign in with Google</a> for 5 free Standard scans a day across 560+ sites. No payment card required.')
      .replace('As a guest, select Quick and press Investigate.', 'The form above starts a guest Quick scan when you select Search public platforms.')
      .replace(/<p>For a single known service,[\s\S]*?<\/p>/, '<p>Choosing a new handle? Read <a href="/blog/username-looks-free-but-says-taken.html">why a name can look free but still be taken</a>. If you use a handle on several sites, <a href="/blog/username-reuse-privacy.html">review what connects your accounts</a>.</p>')
      .replace('The historical benchmark describes its own sample and methods.', 'See <a href="/blog/username-search-controlled-study-2026.html#results">how many checks could be scored</a> in the separate eight-platform study.')
      .replace('Updated 23 November 2026.', 'Updated 15 December 2026.'),
  },
  '/reverse-username-lookup.html': {
    title: 'Reverse Username Search | Free Profile URL Lookup | MyOSINT',
    description: 'Search 100 sites as a guest and see up to five full results. Check your username or public profile URL for free and verify which accounts belong to you.',
    heading: 'Reverse username search',
    intro: 'Enter a username you use or paste your public profile link. A guest search checks 100 sites and shows up to five full result cards. With a free account you can check 560+ sites. Neither option requires a payment card or a Pro trial. Confirm each match against your own records.',
    edit: html => html.replace('<section id="sample-result">', '<section id="sample-result"><h2 id="review-your-own-results">Which profiles belong on my cleanup list?</h2><p>Imagine the same handle appears twice. An old photo account matches a signup receipt you saved, while a forum page lists a different author. Put the photo account on your list once you confirm access. Leave the forum page out. A third site that could not be checked belongs in a separate recheck list.</p><p>Use the <a href="/templates/digital-footprint-audit-template.html">free audit worksheet</a> to record the profile URL, evidence and next step. If the account is yours, <a href="/field/privacy.html">check which old links and shared items are still public</a>.</p>').replace(/<p><a href="\/videos\/reverse-username-search.html">[^<]+<\/a>\.<\/p>/,
      '<p>Changed your handle? <a href="#old-profile-link-after-rename">Check what happened to the old address</a> before treating a result as yours.</p>')
      .replace('<h2 id="review-your-own-results">', `<h2 id="handle-or-link">Should I use my username or my profile URL?</h2>
        <p>Use a saved public profile link if you want to preserve the source of an old handle. Use the handle alone if you only remember the spelling. Either way, the lookup checks a username. It cannot recover the email behind a profile.</p>
        <p>For example, a bookmark ending in <code>/sam_lens</code> and a signup receipt for <code>sam.lens</code> give you two different spellings. Keep them on separate lines in your audit. A match for one does not confirm the other.</p>
        <p>Only have a signup email? <a href="/reverse-email-lookup.html#recover-handle">Recover your username from your own records</a>.</p>
        <h2 id="review-your-own-results">`),
  },
  '/reverse-email-lookup.html': {
    description: 'Check your email for reported breaches and learn how to find a forgotten username in your own signup records. Linked-account checks are optional.',
    edit: html => html.replace('<h2 id="breach-results">', `<h2 id="recover-handle">Can I find my username by email?</h2>
      <p>Start with the welcome message from the service. Look for a line such as “Your username is sam_lens” or a public profile link. A receipt addressed to “Sam” might only show your display name.</p>
      <p>A breach result cannot recover a missing login or list every username attached to an email. If you find the handle, <a href="/username-checker.html">check your public username</a>. If you remember only the service, use its own account recovery page.</p>
      <h2 id="breach-results">`),
  },
  '/discord-id-lookup.html': {
    edit: html => html.replace('<h2 id="what-a-discord-id-lookup-shows">', `<h2 id="discord-account-age">Which ID should I use to check Discord account age?</h2>
      <p>Use the numeric user ID for the account creation date. A message ID gives the time of that message, and a server ID gives the creation time of the server. A username alone does not contain a creation date.</p>
      <p>If you joined a server today with a five-year-old account, the user ID will still give the older date. It cannot establish when you joined that community. See the <a href="/find/discord-user">Discord ID guide</a> for help choosing the right input.</p>
      <h2 id="what-a-discord-id-lookup-shows">`).replace('datetime="2026-11-28">28 November 2026','datetime="2026-12-15">15 December 2026'),
  },
  '/guides/dns-records-explained.html': {
    title: 'DNS Records Explained: A, MX, TXT, NS and More | MyOSINT',
    heading: 'DNS records explained with A, NS, MX and TXT examples',
    description: 'Read DNS records with examples for website addresses, nameservers, mail routing and TXT values. Learn why a current lookup cannot show a zone’s history.',
    intro: 'A DNS record is a named answer of a particular type. An A record gives an IPv4 address, NS identifies a nameserver, MX points to a mail exchanger and TXT holds text. A lookup asks for one name and type at a time.',
    edit: html => html.replace('Updated 8 December 2026','Updated 15 December 2026')
      .replace('<h2 id="the-record-types-and-what-each-one-tells">', `<h2 id="dns-record-history">Can a DNS lookup show record history?</h2>
        <p>A current answer has no change log. Suppose your notes show <code>www.example.org</code> at <code>192.0.2.10</code> on Monday and <code>192.0.2.20</code> on Friday. You have two observations. They cannot tell you the exact time of a change or whether both addresses were in use.</p>
        <p>For your own domain, compare dated exports or the change history in your DNS provider’s dashboard. Compare the same hostname and type each time. An NS record for the domain and an A record for www answer different questions.</p>
        <p><a href="/dns-lookup.html">Read current DNS answers</a> or review <a href="https://www.cloudflare.com/learning/dns/dns-records/">Cloudflare’s record type reference</a>.</p>
        <h2 id="the-record-types-and-what-each-one-tells">`),
  },
  '/guides/spf-dkim-dmarc-explained.html': {
    title: 'SPF, DKIM and DMARC Explained for Email Security | MyOSINT',
    description: 'Compare SPF, DKIM and DMARC with a worked email example. See why SPF can pass while DMARC fails and where to look for the results in a message header.',
    intro: 'SPF checks whether a sending server is authorized for the envelope domain. DKIM checks a domain signature on the message. DMARC checks whether a passing SPF or DKIM domain aligns with the address shown in From.',
    edit: html => html.replace('Updated 8 December 2026','Updated 15 December 2026')
      .replace('<h2 id="the-hole-all-three-are-patching">', `<h2 id="authentication-example">Why can SPF pass while DMARC fails?</h2>
        <p>Imagine the visible From address ends in <code>shop.example</code>. SPF passes for <code>mailer.example</code>, and DKIM passes for <code>mailer.example</code> too. Neither domain aligns with <code>shop.example</code>, so DMARC fails. A passing DKIM signature for <code>shop.example</code> would change that result.</p>
        <p>Use the <a href="/email-header-analyzer.html">email header analyzer</a> to read the receiving service’s results and compare them with <a href="https://support.google.com/a/answer/81126?hl=en">Google’s sender guidelines</a>.</p>
        <h2 id="the-hole-all-three-are-patching">`),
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
      if (route === '/link-checker.html' && node['@type'] === 'FAQPage') {
        node.mainEntity = linkFaq.map(([name,text])=>({'@type':'Question', name, acceptedAnswer:{'@type':'Answer',text}}));
      }
      if (route === '/link-checker.html' || route === '/reverse-username-lookup.html') delete node.reviewedBy;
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
