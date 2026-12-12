const fs = require('node:fs');
const path = require('node:path');
const { improveLanding } = require('./landing-pages');
const fragment = name => fs.readFileSync(path.join(__dirname, name + '.html'), 'utf8');
const tutorial = '/guides/verify-osint-account-matches';
const interactive = new Set(['/blog/find-forgotten-accounts-you-own.html', '/blog/what-to-do-after-data-breach.html']);
const styled = new Set([...interactive, tutorial + '.html', '/blog/breach-check-no-results-meaning.html', '/blog/breach-date-vs-disclosure-date.html']);

// Substantive revisions only. Use the same date for visible copy, schema and sitemap.
const editorialDates = {
  '/blog/best-free-osint-tools-for-investigators.html': '2026-12-12',
  '/blog/username-search-benchmark-research.html': '2026-12-12',
  '/blog/username-search-controlled-study-2026.html': '2026-12-12',
  '/digital-footprint-checker.html': '2026-12-12',
  '/footprint': '2026-12-12',
  '/free-osint-tool.html': '2026-12-12',
  '/guides/username-osint-search.html': '2026-12-12',
  '/reverse-username-lookup.html': '2026-12-12',
  '/username-checker.html': '2026-12-12',
  '/username-sweep-vs-deep-search.html': '2026-12-12',
};

const contextualLinks = {
  '/blog/free-osint-tools-for-beginners.html': {
    heading: 'choose-a-first-exercise-with-a-known-answer',
    paragraph: 'Try the <a href="/guides/verify-osint-account-matches#how-to-verify-ai-deep-search-results">Deep Search verification exercise</a> to check a citation and record your decision.',
  },
  '/assets/footprint/index.html': {
    heading: 'footprint-walkthrough',
    paragraph: 'If you forgot both the login and the username, follow the guide to <a href="/blog/find-forgotten-accounts-you-own.html">finding original signups in your own inbox and connected apps</a>.',
  },
  '/blog/after-finding-an-old-account.html': {
    heading: 'confirm-that-the-account-is-yours',
    paragraph: 'Still making your list? <a href="/blog/find-forgotten-accounts-you-own.html">Find accounts you forgot about</a> and confirm ownership before you change anything.',
  },
  '/blog/find-your-own-old-accounts.html': {
    heading: 'records-first',
    paragraph: 'For an account you own, use the official <a href="https://www.facebook.com/login/identify/">Facebook recovery page</a> or <a href="https://www.instagram.com/accounts/password/reset/">Instagram login help</a>. For a wider search that includes shops, apps and subscriptions, see <a href="/blog/find-forgotten-accounts-you-own.html">how to find old accounts linked to your email</a>.',
  },
  '/digital-footprint-checker.html': {
    heading: 'run-a-footprint-check-in-four-passes',
    paragraph: 'To find public mentions of a name or handle you use, try <a href="/deep-search.html">Deep Search for posts and references</a>. Open each original page to see what it actually says about you. If you find an old address, number, or account reference, follow the guide to <a href="/blog/remove-old-personal-info-from-search.html">removing personal information from search</a>.',
  },
  '/blog/report-social-media-impersonation.html': {
    heading: 'know-what-a-report-can-and-cannot-establish',
    paragraph: 'If a match shared a profile and you want to check it before meeting, use the <a href="/blog/verify-a-dating-profile-safely.html">dating profile verification guide</a>.',
  },
  '/breaches/index.html': {
    heading: 'breachFaqHeading',
    paragraph: 'You can <a href="/guides/check-email-data-breach.html">check your email for a breach</a> or <a href="/blog/data-breach-alerts-monitoring.html">set up alerts</a>. If you received a notice, <a href="/guides/read-a-breach-notification.html">check whether it is genuine</a> and <a href="/blog/what-to-do-after-data-breach.html">choose your next steps by the data exposed</a>.',
  },
  '/guides/check-email-data-breach.html': {
    heading: 'security-actions',
    paragraph: 'For a checklist specific to passwords, payment details or identity records, see <a href="/blog/what-to-do-after-data-breach.html">what to do after a data breach</a>.',
  },
  '/guides/read-a-breach-notification.html': {
    heading: 'what-to-do-in-order',
    paragraph: 'Once you verify the notice, use the <a href="/blog/what-to-do-after-data-breach.html">breach response guide</a> to prioritize the accounts and records at risk.',
  },
  '/blog/breach-date-vs-disclosure-date.html': {
    heading: 'what-to-do-when-the-incident-is-old',
    paragraph: 'If the company confirms your information was involved, <a href="/blog/what-to-do-after-data-breach.html">check which protections still matter for the data exposed</a>.',
  },
  '/dns-lookup.html': {
    heading: 'dns-verification-steps',
    paragraph: 'If the verifier still shows pending, follow the <a href="/blog/verify-dns-record-domain-ownership.html">walkthrough for DNS TXT verification, caching and DNSSEC</a>.',
  },
  '/link-checker.html': {
    heading: 'how-to-see-a-link-without-opening-it',
    paragraph: 'For a code on a sign or in a message, <a href="/blog/check-qr-code-before-opening.html">preview the QR code before opening it</a>. For a video offer, <a href="/blog/check-youtube-link-channel.html">check the YouTube host, uploader and next link</a>.',
  },
  '/guides/ip-geolocation-reverse-dns.html': {
    heading: 'why-an-address-is-not-a-person',
    paragraph: 'Reading an unexpected security alert? See what an <a href="/blog/ip-address-login-alert.html">IP address in a login alert</a> can tell you and which account changes to check.',
  },
};

function addEditorialLinks(html, file) {
  const route = file === '/assets/footprint/index.html' ? '/footprint' : file;
  if (editorialDates[route]) html = improveLanding(html, route, editorialDates[route]);
  if (file === '/index.html') {
    return html.replaceAll('href="/blog/find-your-own-old-accounts.html"', 'href="/blog/find-forgotten-accounts-you-own.html"');
  }
  if (styled.has(file)) {
    const script = interactive.has(file) ? '<script defer src="/assets/js/guide-tools.js"></script>' : '';
    html = html.replace('</head>', '<link rel="stylesheet" href="/assets/css/guide-tools.css">' + script + '</head>');
  }
  if (file === tutorial + '.html') {
    html = html.replace(/<p class="seo-intro">[\s\S]*?<\/p>/, intro => intro +
      '<p><a href="#how-to-verify-ai-deep-search-results">Verify an AI summary</a> · <a href="#shared-usernames">Compare identical usernames</a> · <a href="/assets/downloads/account-match-decision-log.csv" download>Download the decision log (CSV)</a></p>')
      .replace(/<h2 id="how-to-verify-ai-deep-search-results">[^<]+<\/h2>/, heading => heading + fragment('verify-sources'))
      .replace('<section class="seo-faq">', () => fragment('username-comparison') + '<section class="seo-faq">');
  }
  const link = contextualLinks[file];
  if (!link) return html;
  const heading = new RegExp('<h2\\b[^>]*\\bid="' + link.heading + '"[^>]*>[\\s\\S]*?<\\/h2>');
  return html.replace(heading, match => match + '\n<p>' + link.paragraph + '</p>');
}

// Group existing editorial categories by the next question a reader could ask.
// Never fill a related-article slot with an unrelated story to reach a quota.
const paths = [
  [['Link safety'], '/link-checker.html', 'Review a suspicious link'],
  [['Breach checks', 'Breach evidence and account checks', 'Breach response', 'Recent breach and incident updates', 'Email security'], '/guides/check-email-data-breach.html', 'Check your email for known breaches'],
  [['Account security', 'Account safety'], '/guides/see-devices-signed-in-to-your-account.html', 'Review devices signed in to your account'],
  [['Online safety', 'Instagram safety'], '/guides/verify-osint-account-matches', 'Check what a profile match can establish'],
  [['Account cleanup', 'Self-audit'], '/footprint', 'Review accounts tied to an old username'],
  [['Digital footprint', 'Privacy Audit', 'Privacy', 'Personal Security', 'Account privacy'], '/digital-footprint-checker.html', 'Review your own digital footprint'],
  [['Media & Geo OSINT', 'Photo privacy'], '/exif-viewer.html', 'Check a photo before sharing it'],
  [['Domain checks', 'DNS lookup', 'Infrastructure OSINT'], '/dns-lookup.html', 'Review the DNS records for your domain'],
  [['Research'], '/research/', 'Find dataset citations and pinned downloads'],
  [['OSINT Methodology', 'Research workflows'], '/templates/osint-investigation-report-template.html', 'See how to document evidence and uncertainty'],
  [['OSINT tools', 'OSINT Tools', 'OSINT beginners'], '/free-osint-tool.html', 'Choose a privacy tool by task'],
  [['Username search', 'Tool comparisons', 'Social media search', 'Social OSINT', 'Instagram search', 'Social media OSINT', 'Public profiles'], '/username-checker.html', 'Review your own username'],
];
const byCategory = new Map(paths.flatMap(group => group[0].map(name => [name, group])));

function articleNavigation(article, alternatives) {
  const group = byCategory.get(article.category);
  const [, href, label] = group || [[], '/guides/', 'Explore the guides'];
  const relevant = alternatives.filter(item => item.category === article.category || (group && byCategory.get(item.category) === group));
  return {
    related: relevant.slice(0, 3),
    next: `<a href="${href}">${label}</a>`,
  };
}

module.exports = { addEditorialLinks, editorialDates, articleNavigation };
