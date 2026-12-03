const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const block = read('content/play-reviews.html').trim();
const pages = ['index.html', 'pricing.html', 'is-myrecon-legit.html', 'content/is-myrecon-legit-main.html'];

test('every page carries the same Google Play reviews block as content/play-reviews.html', () => {
  for (const page of pages) {
    const html = read(page);
    assert.ok(html.includes(block), `${page} must contain content/play-reviews.html exactly (paste the updated block after editing it)`);
    assert.equal(html.split('class="play-reviews"').length - 1, 1, `${page} must have exactly one reviews block`);
    if (!page.startsWith('content/')) assert.ok(html.includes('/assets/css/play-reviews.css'), `${page} must load play-reviews.css`);
  }
});

test('reviews block is visible text only, never rating markup Google would treat as self-serving', () => {
  // Google does not allow review or rating markup for ratings copied from another site (Google Play).
  assert.doesNotMatch(block, /itemprop|itemscope|itemtype|ld\+json|aggregateRating|ratingValue/i);
  for (const page of pages) {
    assert.doesNotMatch(read(page), /"@type"\s*:\s*"(Review|AggregateRating|Rating)"|itemprop="(ratingValue|reviewRating|aggregateRating)"/,
      `${page} must not mark up reviews or ratings`);
  }
});

test('reviews block states the per-country spread, links to all reviews and uses no em dashes', () => {
  assert.match(block, /4\.4 to 4\.7/);
  assert.match(block, /datetime="\d{4}-\d{2}-\d{2}"/, 'the rating must carry the date it was checked');
  assert.match(block, /play\.google\.com\/store\/apps\/details\?id=com\.Myrecon\.osint/);
  assert.doesNotMatch(block, /—|&mdash;/);
});
