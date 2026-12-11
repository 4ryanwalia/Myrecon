const contextualLinks = {
  '/assets/footprint/index.html': {
    heading: 'footprint-walkthrough',
    paragraph: 'If you forgot both the login and the username, follow the guide to <a href="/blog/find-forgotten-accounts-you-own.html">finding original signups in your own inbox and connected apps</a>.',
  },
  '/blog/after-finding-an-old-account.html': {
    heading: 'confirm-that-the-account-is-yours',
    paragraph: 'Still making your list? <a href="/blog/find-forgotten-accounts-you-own.html">Find accounts you forgot about</a> and confirm ownership before you change anything.',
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
    paragraph: 'For your own email address, see <a href="/blog/data-breach-alerts-monitoring.html">where to get breach alerts</a>. If an alert already arrived, check <a href="/blog/verify-data-breach-notice.html">whether the notice is genuine</a> and <a href="/blog/what-to-do-after-data-breach.html">what to do about each type of exposed data</a>.',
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
  '/deep-search.html': {
    heading: 'dsHelp',
    paragraph: 'See an example of <a href="/blog/verify-ai-deep-search-results.html">checking AI Deep Search results against original public sources</a> with dates and an evidence log.',
  },
};

function addEditorialLinks(html, file) {
  const link = contextualLinks[file];
  if (!link) return html;
  const heading = new RegExp('<h2\\b[^>]*\\bid="' + link.heading + '"[^>]*>[\\s\\S]*?<\\/h2>');
  return html.replace(heading, match => match + '\n<p>' + link.paragraph + '</p>');
}

module.exports = { addEditorialLinks };
