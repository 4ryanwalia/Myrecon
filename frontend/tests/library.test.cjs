const test = require('node:test');
const assert = require('node:assert/strict');
const { createDocument } = require('@mixmark-io/domino');
const library = '../scripts/site-variants/myosint/library/';
const { render } = require(library+'build');
const { researchPages, counts, reports, dataFiles, categories, states, dataset } = require(library+'research');
const { groups, origin, atlas } = require(library+'shared');
const { fieldPages } = require(library+'field');
const items = Object.values(groups).flat();
const titles = new Map(items.flatMap(i=>i.related.map(url=>[url,url])));
const pages = [...fieldPages(titles),...researchPages()];

test('each paired IC3 row joins the same category and location in both years', () => {
  assert.equal(new Set(states).size,51);
  assert.equal(new Set(categories).size,12);
  assert.equal(reports.length,612);
  assert.equal(new Set(reports.map(r=>r.state+'/'+r.category)).size,612);
  for (const row of reports) {
    assert.equal(row.source2024.replace('2024State','2025State'),row.source2025);
    assert.ok([row.c,row.c0,row.l,row.l0].every(n=>Number.isInteger(n) && n >= 0));
  }
  assert.deepEqual(counts(reports),{higher:20,lower:143,opposite:163});
  assert.deepEqual(counts([{c:1,c0:1,l:1,l0:2},{c:1,c0:2,l:2,l0:2}]),{higher:0,lower:0,opposite:0});
  const files = dataFiles();
  assert.deepEqual(JSON.parse(files[dataset+'.json']),reports);
  const lines = files[dataset+'.csv'].trim().split('\r\n');
  assert.equal(lines.length,613);
  assert.match(lines[0],/^state,category,c0,c,l0,l,source2024,source2025$/);
  assert.ok(lines.some(s=>s.startsWith('Texas,Real Estate,1078,1084,11920253,26668041,')));
  assert.ok(lines.some(s=>s.startsWith('California,Identity Theft,2717,4805,33959038,30520530,')));
});

test('field guides give each task its own example, evidence and decision table', () => {
  assert.ok(items.length>=43);
  assert.equal(new Set(items.map(i=>i.example.body)).size,items.length);
  for (const item of items) {
    assert.ok(item.sections.length>=2 && item.sources.length>=1,item.slug);
    assert.ok(item.sources.every(s=>s.label && new URL(s.url).protocol==='https:'),item.slug);
    assert.equal(item.table.headers.length,3);
    assert.ok(item.table.rows.length>=3 && item.table.rows.every(r=>r.length===3),item.slug);
    assert.ok(item.queries.length>=4);
    assert.equal(new Set(item.related).size,2,item.slug);
  }
});

test('the MyOSINT edition renders distinct HTML, matching schema and standalone Markdown', () => {
  for (const key of ['path','title','description','intro']) assert.equal(new Set(pages.map(p=>p[key])).size,pages.length,key);
  const queries = pages.flatMap(p=>p.queries.map(q=>q.toLowerCase()));
  assert.equal(queries.length,new Set(queries).size);
  const config = require('../vercel.json');
  for (const page of pages) {
    const {html,markdown} = render(page);
    const doc = createDocument(html);
    assert.equal(doc.querySelectorAll('h1').length,1,page.path);
    assert.equal(doc.querySelector('h1').textContent,page.title);
    assert.equal(doc.querySelector('link[rel=canonical]').getAttribute('href'),origin+page.path);
    const md = doc.querySelector('link[rel=alternate]').getAttribute('href');
    assert.ok(config.headers.some(rule=>new RegExp('^'+rule.source+'$').test(md) && rule.headers.some(h=>h.value==='noindex')));
    assert.ok(!config.redirects.some(rule=>!rule.has && rule.source===page.path));
    const ids = Array.from(doc.querySelectorAll('[id]'),e=>e.id);
    assert.equal(ids.length,new Set(ids).size,page.path);
    const graph = JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
    assert.equal(graph[0].url,origin+page.path);
    assert.equal(graph[1].itemListElement.at(-1).item,origin+page.path);
    if(page.path===atlas) assert.equal(graph[2].distribution.length,2);
    assert.ok(markdown.includes(origin+page.path));
    assert.ok(!markdown.includes('myrecon.xyz'));
    for (const source of page.sources || []) assert.ok(markdown.includes(new URL(source.url).hostname),page.path);
    if (html.includes('<table')) assert.match(markdown,/\| --- \| --- \|/);
    assert.ok(doc.querySelector('main article').textContent.trim().length>900,page.path);
  }
});
