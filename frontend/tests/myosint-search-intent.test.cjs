const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const { createDocument } = require('@mixmark-io/domino');
const { addEditorialLinks, editorialDates } = require('../scripts/site-variants/myosint/editorial-links');
const { editArticle } = require('../scripts/site-variants/myosint/research');

const pages = {
  'username-checker': ['#find-my-username', 'username-search-input'],
  'reverse-username-lookup': ['#handle-or-link', 'username-search-input'],
  'reverse-email-lookup': ['#recover-handle', 'username-search-input'],
  'digital-footprint-checker': ['#repeat-audit', 'username-search-input'],
  'discord-id-lookup': ['#discord-account-age', 'form'],
  'link-checker': ['#read-link-result', '#link-form[data-local-first]'],
  'guides/dns-records-explained': ['#dns-record-history', 'a[href="/dns-lookup.html"]'],
  'guides/spf-dkim-dmarc-explained': ['#authentication-example', 'a[href="/email-header-analyzer.html"]'],
  'free-osint-tool': ['a[href="/blog/find-forgotten-accounts-you-own.html"]', 'a[href="/link-checker.html"]'],
};
for (const [name, selectors] of Object.entries(pages)) {
  test(name + ' preserves the canonical and the route to the relevant tool', () => {
    const route = '/' + name + '.html';
    const html = fs.readFileSync(require.resolve('..' + route),'utf8');
    const doc = createDocument(addEditorialLinks(html,route));
    for (const sel of selectors) assert.ok(doc.querySelector('main ' + sel), sel);
    assert.equal(doc.querySelectorAll('h1').length, 1);
    if (name.startsWith('guides/')) {
      assert.equal(doc.querySelector('meta[property="og:title"]').content,doc.title);
      assert.equal(doc.querySelector('meta[name="twitter:title"]').content,doc.title);
    }
    assert.equal(doc.querySelector('link[rel="canonical"]').href, createDocument(html).querySelector('link[rel="canonical"]').href);
    if (name === 'discord-id-lookup') assert.equal(doc.title,createDocument(html).title);
    if (name === 'link-checker') {
      const visible = Array.from(doc.querySelectorAll('.faq summary'), el=>el.textContent);
      const schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent);
      assert.deepEqual(schema['@graph'].find(n=>n['@type']==='FAQPage').mainEntity.map(n=>n.name),visible);
    }
  });
}
for (const [slug,anchor] of [['find-forgotten-accounts-you-own','account-finder'],['social-media-username-search','handle-or-display-name']]) {
  test(slug + ' keeps its title and offers an actionable start', () => {
    const raw = fs.readFileSync(require.resolve('../content/blog/'+slug+'.html'),'utf8');
    const [,json,body] = raw.match(/<!--([\s\S]+?)-->([\s\S]*)/);
    const meta = JSON.parse(json);
    const result = editArticle(slug,meta,body,editorialDates['/blog/'+slug+'.html']);
    assert.equal(meta.title,JSON.parse(json).title);
    assert.equal(createDocument(result).querySelectorAll('#'+anchor).length,1);
    assert.match(result,/href="\/username-checker.html"/);
  });
}
