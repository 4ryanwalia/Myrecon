const { normalizeAnalyticsBootstrap } = require('./install-google-tag');

// IndexNow and sitemap dates compare the public document, excluding asset
// cache versions. Keep asset names, paths outside these bundles, and other
// query parameters so a different dependency still registers as a change.
function normalizeDiscoveryHtml(html) {
  return normalizeAnalyticsBootstrap(html)?.replace(
    /(\s(?:src|href)\s*=\s*)(['"])\/assets\/(?:optimized\/)?(css|js)\/([\w-]+)(?:\.[a-f0-9]{12})?\.\3(?:\?v=(?:[a-f0-9]{10}|\d+))?\2/g,
    '$1$2/assets/$3/$4.$3$2'
  );
}

module.exports = { normalizeDiscoveryHtml };
