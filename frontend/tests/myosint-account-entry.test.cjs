const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { createDocument } = require('@mixmark-io/domino');
const { workspacePage } = require('../scripts/site-variants/myosint/workspace.cjs');
const { render } = require('../scripts/site-variants/myosint/library/build');
const { researchPages } = require('../scripts/site-variants/myosint/library/research');

function page(route) {
  const html = readFileSync(require.resolve('..' + route), 'utf8');
  return createDocument(workspacePage(html, route));
}

test('secondary pages offer a direct free sign-in route without loading the account SDK', () => {
  for (const doc of [page('/developers.html'), page('/discord-id-lookup.html'),
    page('/breaches/case-files/facebook-scrape-2021.html'), createDocument(render(researchPages()[0]).html)]) {
    const header = doc.querySelector('header');
    const links = header.querySelectorAll('a[href="/#free-account"]');
    assert.equal(links.length, 1);
    assert.equal(links[0].textContent, 'Sign in');
    assert.match(links[0].getAttribute('aria-label'), /Sign in.*free/);
    assert.ok(header.querySelector('#navLinks a[href="/pricing"]'));
    assert.equal(doc.querySelectorAll('script[src*="/account.js"]').length, 0);
  }
});

test('account-enabled headers keep their session-aware controls without a second sign-in link', () => {
  for (const route of ['/index.html', '/pricing.html', '/deep-search.html']) {
    const doc = page(route);
    assert.ok(doc.querySelector('script[src*="/account.js"]'), route);
    assert.equal(doc.querySelectorAll('header a[href="/#free-account"]').length, 0, route);
  }
});

test('the free account destination and username search preview agree on access', () => {
  const home = page('/index.html');
  const { addEditorialLinks } = require('../scripts/site-variants/myosint/editorial-links');
  const route = '/username-checker.html';
  const doc = createDocument(addEditorialLinks(readFileSync(require.resolve('..' + route), 'utf8'), route));
  assert.equal(home.querySelectorAll('#free-account').length, 1);
  assert.equal(home.querySelector('#free-account button').type, 'button');
  assert.match(home.querySelector('#ms-free-benefit').textContent, /5 free Standard scans a day.*560\+ sites/);
  assert.match(doc.title, /100 Sites/);
  assert.equal(doc.querySelector('meta[property="og:title"]').content, doc.title);
  assert.match(doc.querySelector('meta[name="description"]').content, /100 sites.*without signing in/);
  assert.ok(doc.querySelector('.discovery-note a[href="/#free-account"]'));
});
