const test = require('node:test');
const assert = require('node:assert/strict');
const { playLinks } = require('../scripts/site-variants/myosint/play-links.cjs');

const PLAY = 'https://play.google.com/store/apps/details?id=com.Myrecon.osint';
const plays = html => [...html.matchAll(/<a\b[^>]*href="(https:\/\/play\.google\.com[^"]*)"/g)]
  .map(match => new URL(match[1].replaceAll('&amp;', '&')));
const campaign = url => new URLSearchParams(url.searchParams.get('referrer')).get('utm_campaign');

test('untagged Play links get a campaign and keep their other parameters', () => {
  const [plain, reviews] = plays(playLinks(
    `<a href="${PLAY}">App</a><a class="x" href="${PLAY}&amp;showAllReviews=true">Reviews</a>`, '/app.html'));
  assert.equal(campaign(plain), 'website_app_page');
  assert.equal(campaign(reviews), 'website_reviews');
  assert.equal(reviews.searchParams.get('showAllReviews'), 'true');
  assert.equal(new URLSearchParams(plain.searchParams.get('referrer')).get('utm_source'), 'myosintapp.com');
});

test('tagged links, other apps and structured data are left alone', () => {
  const html = `<a href="${PLAY}&amp;referrer=utm_source%3Dkept">A</a>` +
    '<a href="https://play.google.com/store/apps/details?id=org.torproject.android">Tor</a>' +
    `<script type="application/ld+json">{"url":"${PLAY}"}</script>`;
  assert.equal(playLinks(html, '/blog/x.html'), html);
});

test('home, footprint and the shared footer each offer one tagged Play link', () => {
  const footer = '<ul><li><a href="/app.html">Android app</a></li></ul>';
  const home = playLinks('<div class="ms-under"><a class="ms-sample" href="#example-investigation">See</a></div>' + footer, '/index.html');
  assert.deepEqual(plays(home).map(campaign), ['website_home', 'website_footer']);
  assert.deepEqual(plays(playLinks(footer, '/pricing.html')).map(campaign), ['website_footer']);
  const footprint = playLinks('<article><p>x</p>\n      </article>\n    </main>', '/assets/footprint/index.html');
  assert.deepEqual(plays(footprint).map(campaign), ['website_footprint']);
});
