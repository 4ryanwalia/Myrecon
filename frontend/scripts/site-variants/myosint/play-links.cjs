// Google Play links for the MyOSINT publication only. site-variant.js calls this
// last, so the MyRecon build never sees it.
const PLAY = 'https://play.google.com/store/apps/details?id=com.Myrecon.osint';

// Play reads one `referrer` parameter and reports the utm values inside it.
const referrer = campaign => '&amp;referrer=' +
  encodeURIComponent(`utm_source=myosintapp.com&utm_medium=website&utm_campaign=${campaign}`);

function campaignFor(page, query) {
  if (query.includes('showAllReviews')) return 'website_reviews';
  if (page === '/app.html') return 'website_app_page';
  return page.startsWith('/blog/') ? 'website_blog' : 'website_general';
}

function playLinks(html, page) {
  // Under the search box: the only other Play button on this page sits near the bottom.
  if (page === '/index.html') {
    html = html.replace(/<a class="ms-sample" href="#example-investigation">[\s\S]*?<\/a>/,
      `$&<a class="ms-sample" href="${PLAY}${referrer('website_home')}">Get the Android app <span aria-hidden="true">↗</span></a>`);
  }
  // The shared footer is the one place every page, articles and pricing included, can offer it quietly.
  html = html.replace('<li><a href="/app.html">Android app</a></li>',
    `$&<li><a href="${PLAY}${referrer('website_footer')}">Get it on Google Play</a></li>`);
  // The footprint tools have their own header and no shared footer.
  if (page === '/assets/footprint/index.html') {
    html = html.replace(/<\/article>(?=\s*<\/main>)/,
      `  <p>On Android? <a href="${PLAY}${referrer('website_footprint')}">Get the MyOSINT app on Google Play</a>.</p>\n      $&`);
  }
  // Tag every remaining Play link in the page. Structured data keeps the clean listing URL.
  return html.replace(/(<a\b[^>]*\bhref="https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.Myrecon\.osint)((?:&(?:amp;)?[^"]*)?)"/g,
    (link, start, query) => (query.includes('referrer=') ? link : `${start}${query}${referrer(campaignFor(page, query))}"`));
}

module.exports = { playLinks };
