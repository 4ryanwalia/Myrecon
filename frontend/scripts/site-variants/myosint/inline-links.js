// One extra sentence inside a paragraph that already covers the subject, for guides
// that few articles point to. `at` is text that appears once in the page's <main>, in
// a <p> or <li>. The sentence goes at the end of that block. Leave out FAQ answers,
// because their text is repeated in the page's structured data.
const inlineLinks = {
  '/guides/reverse-image-search.html': [
    { at: 'is a result, and it needs interpreting.',
      add: 'See <a href="/blog/photo-search-found-nothing.html">six reasons a photo search comes back empty</a> and how to test each one.' },
    { at: 'Mirroring is a trivial and common evasion',
      add: 'In <a href="/blog/reverse-image-search-copy-detection-study.html">our test of 420 edited copies</a>, neither photo fingerprint matched a single mirrored photo.' },
  ],
  '/guides/photo-metadata-exif.html': [
    { at: 'covers how to search these elements independently of the photograph as a whole.',
      add: 'For a photo of yourself, follow the steps to <a href="/blog/find-where-your-photo-appears-online.html">find where your photo appears online</a>.' },
  ],
  '/blog/username-reuse-privacy.html': [
    { at: 'what is the probability that both accounts belong to the same physical person?',
      add: 'If you cite a paper you found on arXiv, <a href="/field/find-published-version-of-preprint.html">check whether a published version exists</a>.' },
    { at: 'an outside observer can connect them without needing access to private data.',
      add: 'Bio links, profile photos and a shared email address can give the connection away too. See <a href="/blog/how-to-find-hidden-social-media-profiles.html">how alternate accounts get linked</a>.' },
  ],
  '/blog/doxxing-prevention-personal-cybersecurity-guide.html': [
    { at: 'First, break cross-platform username reuse',
      add: 'If you keep a second account, review <a href="/blog/how-to-find-hidden-social-media-profiles.html">the signals that tie two accounts together</a>.' },
  ],
  '/blog/email-header-analysis-spf-dkim-dmarc-spoofing.html': [
    { at: 'where an attacker puts a trusted executive or brand',
      add: 'A familiar example is <a href="/field/boss-gift-card-request.html">a message from your boss asking for gift cards</a>.' },
  ],
  '/blog/report-social-media-impersonation.html': [
    { at: 'suddenly posts something out of character or asks for money',
      add: 'If someone posing as your manager already has gift card codes, <a href="/field/boss-gift-card-request.html">contact each card issuer straight away</a>.' },
    { at: 'victims reported more than $50 billion in losses to the center.',
      add: 'You can <a href="/research/us-internet-crime.html">compare IC3 complaints and losses by state</a> for 2024 and 2025.' },
  ],
  '/blog/verify-a-dating-profile-safely.html': [
    { at: 'you can often uncover stolen stock photography',
      add: 'Choose an exact-match search for this, because <a href="/blog/photo-search-accuracy-exact-match-vs-face-search.html">similar image results often show a different person</a>.' },
    { at: 'Run by the FBI as the central hub for reporting cyber-enabled crime',
      add: 'To look up what was reported in one state, open <a href="/research/us-internet-crime.html">our IC3 comparison by state</a>.' },
  ],
  '/blog/why-online-privacy-matters.html': [
    { at: 'reports of job and employment agency scams tripled from 2020 to 2024',
      add: 'One version to recognize is <a href="/field/remote-job-equipment-check.html">a remote job that sends you a check for equipment</a>.' },
  ],
  '/blog/reverse-phone-lookup-and-osint-techniques.html': [
    { at: 'fake job, gift, lottery, or loan offers',
      add: 'Before you deposit a check from a new employer, read <a href="/field/remote-job-equipment-check.html">how the equipment check scheme works</a>.' },
  ],
  '/guides/how-to-spot-phishing.html': [
    { at: 'If a message wants you to do something final, quickly, by a route it chose',
      add: 'Sellers meet the same pattern when <a href="/field/marketplace-payment-screenshot.html">a buyer sends a payment screenshot</a> and wants the item shipped at once.' },
  ],
  '/guides/public-profile-evidence-logging.html': [
    { at: 'Outside court, the same standard applies informally.',
      add: 'The same caution applies to everyday claims: <a href="/field/marketplace-payment-screenshot.html">a screenshot of a payment</a> does not show that the money reached you.' },
    { at: 'If the URL later redirects, create E-004',
      add: 'For a live chart, log its filters and release date as well, so you can <a href="/field/cite-changing-dashboard-data.html">cite a dashboard whose numbers change</a>.' },
  ],
  '/guides/verify-osint-account-matches.html': [
    { at: 'Check the byline before crediting the project with the post.',
      add: 'If the post quotes someone, <a href="/field/verify-quote-from-ai-search.html">look for the original recording or statement</a>.' },
  ],
  '/blog/osint-tools-for-journalists.html': [
    { at: 'When a breaking claim surfaces online',
      add: 'A claim built on Census survey figures needs a different check: <a href="/field/check-census-estimate-comparisons.html">compare the estimates and their margins of error</a>.' },
    { at: 'Optical Character Recognition (OCR) on screenshots',
      add: 'When the screenshot is a quotation, <a href="/field/verify-quote-from-ai-search.html">trace the words to a recording or transcript</a> before you publish them.' },
  ],
  '/blog/what-to-do-after-data-breach.html': [
    { at: 'If you spot an unfamiliar account or debt',
      add: 'For a card you never applied for, see <a href="/field/credit-card-opened-in-my-name.html">what to ask the issuer and what to keep on file</a>.' },
  ],
  '/blog/data-broker-opt-out-verification-guide.html': [
    { at: 'If exposed personal data leads to impersonation, financial fraud, or identity theft',
      add: 'If someone opened a credit card with your details, <a href="/field/credit-card-opened-in-my-name.html">report it to the card issuer</a> as well.' },
  ],
  '/blog/instagram-username-search.html': [
    { at: 'The absence of results in a',
      add: 'To see what a signed-out visitor gets for one handle, follow the steps in our <a href="/find/instagram-account">Instagram username lookup</a>.' },
  ],
  '/blog/instagram-osint-public-profile-guide.html': [
    { at: 'Open your profile in a logged-out browser window',
      add: 'Our <a href="/find/instagram-account">Instagram visibility check</a> explains how to compare that view with the one in your app.' },
  ],
  '/blog/instagram-privacy-self-audit.html': [
    { at: 'a full audit goes further by examining what signed-out visitors',
      add: 'You can start with <a href="/find/instagram-account">a public check of your Instagram username</a>.' },
  ],
  '/developers.html': [
    { at: 'Fetch it on a schedule and serve from your own store',
      add: 'The <a href="/guides/build-a-breach-monitor.html">breach monitor tutorial</a> does this once a day with a short Python script.' },
  ],
  '/blog/breach-date-vs-disclosure-date.html': [
    { at: 'queries and drives new-breach alerting.',
      add: 'If you want alerts for new entries only, <a href="/guides/build-a-breach-monitor.html">build a small breach monitor</a> that remembers what it has already reported.' },
  ],
  '/guides/two-factor-authentication.html': [
    { at: 'For almost everyone, synced passkeys are the right default.',
      add: 'See <a href="/guides/passkeys-explained.html">what happens to a passkey if you lose your phone</a>.' },
  ],
  '/guides/strong-passwords-guide.html': [
    { at: 'the service stores a public key that is useless to whoever steals it',
      add: 'For setup and the limits that remain, read <a href="/guides/passkeys-explained.html">passkeys explained</a>.' },
  ],
  '/blog/passkeys-vs-password-managers-after-data-breach.html': [
    { at: 'replace typed, memorized secrets with asymmetric public-key cryptography.',
      add: 'For the same idea without the standards, start with <a href="/guides/passkeys-explained.html">what a passkey actually is</a>.' },
  ],
};

function addInlineLinks(html, file) {
  for (const { at, add } of inlineLinks[file] || []) {
    const start = html.indexOf(at, html.indexOf('<main'));
    const end = start < 0 ? -1 : html.slice(start).search(/<\/(?:p|li)>/);
    // Someone else's copy edit must not stop a release. The publication test reports it.
    if (end < 0) { console.warn('[inline-links] Text not found in ' + file + ': ' + at); continue; }
    html = html.slice(0, start + end) + ' ' + add + html.slice(start + end);
  }
  return html;
}

module.exports = { inlineLinks, addInlineLinks };
