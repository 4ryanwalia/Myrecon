const { normalizeAnalyticsBootstrap } = require('./install-google-tag');

// IndexNow and sitemap dates compare the document's content. Asset cache
// versions and generated links to identical Markdown do not change it.
function normalizeDiscoveryHtml(html) {
  return normalizeAnalyticsBootstrap(html)?.replace(
    /(\s(?:src|href)\s*=\s*)(['"])\/assets\/(?:optimized\/)?(css|js)\/([\w-]+)(?:\.[a-f0-9]{12})?\.\3(?:\?v=(?:[a-f0-9]{10}|\d+))?\2/g,
    '$1$2/assets/$3/$4.$3$2'
  ).replace(
    /  <link rel="alternate" type="text\/markdown" href="\/blog\/[a-z0-9-]+\.md">\r?\n  <link rel="describedby" href="\/llms\.txt">\r?\n(?=<\/head>)/g,
    ''
  );
}

module.exports = { normalizeDiscoveryHtml };
