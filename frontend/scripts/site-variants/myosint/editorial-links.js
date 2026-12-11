const contextualLinks = {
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
    paragraph: 'For a wider search that includes shops, apps and subscriptions, see <a href="/blog/find-forgotten-accounts-you-own.html">how to find old accounts linked to your email</a>.',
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
  if (file === '/index.html' || file === '/free-osint-tool.html') {
    return html.replaceAll('href="/blog/find-your-own-old-accounts.html"', 'href="/blog/find-forgotten-accounts-you-own.html"');
  }
  const link = contextualLinks[file];
  if (!link) return html;
  const heading = new RegExp('<h2\\b[^>]*\\bid="' + link.heading + '"[^>]*>[\\s\\S]*?<\\/h2>');
  return html.replace(heading, match => match + '\n<p>' + link.paragraph + '</p>');
}

module.exports = { addEditorialLinks };
