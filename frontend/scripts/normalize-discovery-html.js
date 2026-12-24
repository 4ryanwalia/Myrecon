const { normalizeAnalyticsBootstrap } = require('./install-google-tag');
const { normalizePublisherLogo } = require('./publisher-logo');

// IndexNow and sitemap dates compare the document's content. Asset cache
// versions, publisher artwork, responsive image hints and links to identical
// Markdown do not change it.
function normalizeDiscoveryHtml(html) {
  return normalizeAnalyticsBootstrap(normalizePublisherLogo(html))?.replace(
    /(\s(?:src|href)\s*=\s*)(['"])\/assets\/(?:optimized\/)?(css|js)\/([\w-]+)(?:\.[a-f0-9]{12})?\.\3(?:\?v=(?:[a-f0-9]{10}|\d+))?\2/g,
    '$1$2/assets/$3/$4.$3$2'
  ).replace(
    /  <link rel="alternate" type="text\/markdown" href="\/blog\/[a-z0-9-]+\.md">\r?\n  <link rel="describedby" href="\/llms\.txt">\r?\n(?=<\/head>)/g,
    ''
  // optimize-assets.js adds srcset/sizes to story photos on Vercel and in a
  // local `npm run build`, but the daily CI build does not. It is the same
  // image either way, so it must not count as a page change; it was bumping
  // sitemap lastmod and IndexNow for dozens of untouched pages.
  ).replace(/\s(?:srcset|sizes)="[^"]*"/g, '')
  // add-sister-link.js puts this footer link in the deployed pages. MyOSINT's
  // IndexNow step compares two finished builds, so without this the first
  // release would submit every page as changed.
    .replace(/<li><a href="https:\/\/bugsnaps\.in\/free-website-security-check\?[^"]*utm_campaign=footer"[^>]*>[^<]*<\/a><\/li>/g, '');
}

module.exports = { normalizeDiscoveryHtml };
