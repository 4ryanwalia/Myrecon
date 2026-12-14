const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { createDocument } = require('@mixmark-io/domino');
const { analyze } = require('../assets/js/link-checker');
const { improveLanding } = require('../scripts/site-variants/myosint/landing-pages');

const source = readFileSync(require.resolve('../link-checker.html'), 'utf8');
const doc = createDocument(improveLanding(source, '/link-checker.html', '2026-12-14'));

test('the free link checker describes the same URL check in search, previews and structured data', () => {
  const title = doc.querySelector('title').textContent;
  const description = doc.querySelector('meta[name="description"]').content;
  assert.match(title, /^Free Link Checker/);
  assert.match(description, /free link checker.*without opening/i);
  for (const [key, text] of [['title', title], ['description', description]]) {
    assert.equal(doc.querySelector(`meta[property="og:${key}"]`).content, text);
    assert.equal(doc.querySelector(`meta[name="twitter:${key}"]`).content, text);
  }
  const graph = JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
  const page = graph.find(node => node['@type'] === 'WebPage');
  assert.equal(page.name, title);
  assert.equal(page.description, description);
});

test('the example explains a fictional redirect without a form action, external link or input replacement', () => {
  const example = doc.querySelector('#link-form[data-local-first] details#link-example');
  assert.ok(example.querySelector('summary'));
  assert.equal(doc.querySelectorAll('#link-sample,[data-sample]').length, 0);
  assert.equal(example.querySelectorAll('a, button, input, [src]').length, 0);
  const url = example.querySelector('p code').textContent;
  const report = analyze(url);
  assert.equal(report.host, 'track.parcel.example');
  assert.ok(report.flags.some(flag => flag.detail.includes('billing.example')));
  assert.match(example.querySelector('dl').textContent, /track\.parcel\.example.*billing\.example/s);
});
