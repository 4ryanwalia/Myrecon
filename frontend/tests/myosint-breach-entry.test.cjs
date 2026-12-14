const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { createDocument } = require('@mixmark-io/domino');
const { workspacePage } = require('../scripts/site-variants/myosint/workspace.cjs');
const { measurePage } = require('../scripts/site-variants/myosint/measurement.cjs');
const { breachEntry } = require('../scripts/site-variants/myosint/breach-entry.cjs');
const pages = require('../scripts/site-variants/myosint/published-pages.json');

function source(page) {
  const html = readFileSync(require.resolve('..' + page), 'utf8');
  return measurePage(workspacePage(html, page), page);
}

test('the Facebook case keeps its check anchor and analytics consent without asking for an email', () => {
  const page = '/breaches/case-files/facebook-scrape-2021.html';
  const html = breachEntry(source(page), page);
  const doc = createDocument(html);
  assert.ok(doc.querySelector('a[href="#cfEmail"]'));
  assert.ok(doc.querySelector('#cfEmail #were-you-part-of-this-breach'));
  assert.match(doc.querySelector('#cfEmailNote').textContent, /no email lookup for this incident/);
  assert.match(doc.querySelector('#cfEmail a[href="/#tool=email"]').textContent, /other reported breaches/);
  assert.equal(doc.querySelectorAll('input[type="email"], [data-breach-check], label[for="cfEmail"]').length, 0);
  assert.ok(doc.querySelector('#ms-measure-choice'));
  assert.match(html, /analytics_storage:'denied'/);
  assert.doesNotMatch(html, /<script[^>]+googletagmanager\.com/);
});

test('published incidents offer a single follow link and retain every working check or sensitive notice', () => {
  for (const page of pages.filter(p => p.startsWith('/breaches/') && !p.endsWith('/index.html'))) {
    const original = source(page);
    const html = breachEntry(original, page);
    const doc = createDocument(html);
    assert.equal(breachEntry(html, page), html, page);
    assert.equal(doc.querySelectorAll('.bx-check + [data-breach-follow]').length, 1, page);
    assert.ok(doc.querySelector('[data-breach-follow] a[href="/breaches/"]'), page);
    assert.ok(doc.querySelector('[data-breach-follow] a[href="/breaches/feed.xml"]'), page);
    assert.match(doc.querySelector('[data-breach-follow]').textContent, /RSS reader.*new reports/, page);
    if (original.includes('data-targets="[]"')) {
      assert.equal(doc.querySelectorAll('[data-breach-check], input[type="email"]').length, 0, page);
      assert.ok(doc.querySelector('.bx-check a[href="/#tool=email"]'), page);
      assert.ok(doc.querySelector('#ms-measure-choice'), page);
    } else {
      const block = original.match(/<form class="bx-check"[\s\S]*?<\/form>|<aside class="bx-check"[\s\S]*?<\/aside>/);
      assert.ok(block && html.includes(block[0]), page);
      assert.equal(doc.querySelectorAll('.bx-check a[href="/#tool=email"]').length, 0, page);
    }
  }
});

test('other pages and archive indexes stay unchanged', () => {
  for (const page of ['/breaches/index.html', '/breaches/case-files/index.html', '/index.html']) {
    const html = source(page);
    assert.equal(breachEntry(html, page), html, page);
  }
});
