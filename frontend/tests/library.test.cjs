const test = require('node:test');
const assert = require('node:assert/strict');
const { createDocument } = require('@mixmark-io/domino');
const library = '../scripts/site-variants/myosint/library/';
const { render } = require(library+'build');
const { researchPages, counts, reports, dataFiles, categories, states, dataset } = require(library+'research');
const { groups, origin, atlas, searchable, unlisted } = require(library+'shared');
const { fieldPages } = require(library+'field');
const items = Object.values(groups).flat();
const titles = new Map(items.flatMap(i=>i.related.map(url=>[url,url])));
const pages = [...fieldPages(titles),...researchPages()];
const { inventory, study, review } = require(library+'outbound');
const { summarize } = require('../assets/js/link-list');

test('interactive library worksheets inherit the tool analytics preference', () => {
  for (const name of ['check-website-for-spam-links', 'score-ai-answer-citation-coverage']) {
    const { html, markdown } = render(pages.find(page => page.path === '/field/' + name + '.html'));
    const doc = createDocument(html);
    assert.equal(doc.querySelectorAll('footer .ms-measure #ms-measure-choice').length, 1);
    assert.ok(doc.querySelector('main input, main textarea'));
    assert.match(html, /myosint-measurement\.js/);
    assert.doesNotMatch(html, /<script[^>]+googletagmanager\.com/);
    assert.doesNotMatch(markdown, /Tool analytics settings/);
  }
});

test('the research catalog, datasets and downloadable references agree', () => {
  const { work, records, catalog, updateCatalog } = require(library+'catalog');
  const { catalogMarkdown } = require(library+'build');
  const input = require('node:fs').readFileSync(require.resolve('../research/index.html'),'utf8')
    .replaceAll('www.myrecon.xyz','www.myosintapp.com').replaceAll('MyRecon','MyOSINT');
  const html = updateCatalog(input);
  assert.equal(updateCatalog(html),html);
  const doc = createDocument(html);
  assert.equal(doc.querySelectorAll('main h1').length,1);
  assert.equal(doc.querySelectorAll('main tbody tr').length,5);
  const nodes = doc => Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).flatMap(el=>{
    const graph = JSON.parse(el.textContent);
    return graph['@graph'] || [graph];
  });
  const collection = nodes(doc).find(n=>n['@type']==='CollectionPage');
  const directory = nodes(doc).find(n=>n['@id']===catalog);
  assert.equal(collection.name,doc.querySelector('main h1').textContent);
  assert.equal(collection.dateModified,'2026-12-12');
  assert.equal(directory.dataset.length,5);
  const md = catalogMarkdown(html);
  assert.match(md,/\| Question \| Sample \| Download \|/);
  assert.ok(md.includes(origin+'/research/#http-status') && md.includes('600 observations'));
  const files = records();
  assert.equal(Object.keys(files).length,4);
  for(const item of work) {
    assert.ok(md.includes(item.question) && md.includes(origin+item.path));
    const result = render(pages.find(p=>p.path===item.path));
    const node = nodes(createDocument(result.html)).find(n=>n['@type']==='Dataset');
    assert.equal(node.includedInDataCatalog['@id'],catalog);
    assert.ok(directory.dataset.some(rel=>rel['@id']===node['@id']));
    assert.equal(node.identifier,node['@id']);
    assert.ok(node.isBasedOn.some(url=>url.includes(item.sha)));
    for (const ext of ['bib','ris']) {
      const file = item.file+'.'+ext;
      assert.ok(md.includes(origin+file) && result.markdown.includes(origin+file));
      assert.ok(result.html.includes('href="'+file+'" download'));
      for (const field of [item.id, item.title, 'MyOSINT', origin+item.path, item.sha.slice(0,8)]) {
        assert.ok(files[file].includes(field));
      }
    }
  }
});

test('the dated inventory preserves page counts and the distinction between paths and full URLs', () => {
  const rows = inventory.slice(1,-1);
  assert.equal(rows.length,328);
  assert.equal(new Set(rows.map(row=>row[0])).size,328);
  assert.deepEqual(inventory.at(-1),['All pages',1908,776,611,246,1422,246]);
  for (const i of [1,5]) assert.equal(rows.reduce((total,row)=>total+row[i],0),inventory.at(-1)[i]);
  assert.equal(rows.filter(r=>r[1]>r[5]).length,217);
  for (const [url,total,urls,paths,hosts,main,mainHosts] of rows) {
    assert.match(url,/^\/[\w/.-]*$/);
    assert.ok(total>=urls && urls>=paths && paths>=hosts && hosts>=mainHosts && total>=main && main>=mainHosts);
  }
  const sample = render(pages.find(p=>p.path===study));
  assert.ok(sample.html.includes('21.3%') && sample.html.includes('328') && sample.markdown.includes('776'));
  assert.ok(sample.html.includes('"@type":"Dataset"'));
  const tool = render(pages.find(p=>p.path===review));
  assert.ok(tool.html.includes('data-link-list') && tool.html.includes('/assets/js/link-list.js'));
  assert.ok(!tool.markdown.includes('data-link-list') && tool.markdown.includes('Search Console'));
});

test('pasted link counts keep queries and subdomains but discard fragments, credentials and malformed rows', () => {
  const r = summarize(['https://library.example/record?id=4','https://LIBRARY.example/record?id=5',
    'https://library.example/record?id=4#notes','https://a.library.example','A.library.example.',
    'Header','https://user@example.org/','file:///doc','ftp://example.com','127.0.0.1','bad input','-name.example','+x.example',''].join('\r\n'));
  assert.deepEqual(r,{rows:5,urls:3,paths:2,skipped:8,hosts:[['library.example',3,2,1],['a.library.example',2,1,1]]});
  assert.doesNotMatch(JSON.stringify(r),/record|user|notes/);
  for (const text of ['   ','sample.example\n'.repeat(5001),'x'.repeat(500001)]) assert.ok(summarize(text).error);
  assert.equal(summarize('sample.example\n'.repeat(5000)).rows,5000);
});

test('list review renders text, clears old results and exports only host totals', async () => {
  const { createWindow } = require('@mixmark-io/domino');
  const vm = require('node:vm');
  const fs = require('node:fs');
  const win = createWindow(render(pages.find(p=>p.path===review)).html);
  const document = win.document;
  const field = document.querySelector('textarea');
  let file;
  class TestURL extends URL { static createObjectURL(blob){ file=blob;return 'blob:test'; } static revokeObjectURL(){} }
  win.HTMLAnchorElement.prototype.click = () => {};
  const ctx = { document,window:win,URL:TestURL,Blob,setTimeout:fn=>fn() };
  vm.runInNewContext(fs.readFileSync(require.resolve('../assets/js/link-list'),'utf8'),ctx);
  const btn = name=>document.querySelector('[data-'+name+']');
  btn('example').click();
  assert.equal(btn('results').hidden,false);
  assert.match(document.querySelector('output').textContent,/Accepted rows 5 · Hosts 2 · Distinct URLs 3/);
  assert.equal(document.querySelectorAll('[data-results] tbody tr').length,2);
  assert.equal(document.querySelectorAll('[data-results] a').length,0);
  btn('export').click();
  const csv = await file.text();
  assert.match(csv,/library.example,3,2,1/);
  assert.doesNotMatch(csv,/record|notes|https|[?]/);
  const ev = document.createEvent('Event');
  ev.initEvent('input',true,true);
  field.dispatchEvent(ev);
  assert.equal(btn('results').hidden,true);
  btn('clear').click();
  assert.equal(field.value,'');
});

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

test('near-identical tables and short unread guides stay out of search while the rest stay in', () => {
  const hidden = pages.filter(p=>!searchable(p.path));
  assert.equal(hidden.length,states.length+categories.length+unlisted.size);
  for (const route of unlisted) assert.ok(pages.some(p=>p.path===route),route);
  assert.ok(searchable(atlas) && searchable(study) && searchable(review));
  for (const page of pages) {
    const robots = createDocument(render(page).html).querySelector('meta[name=robots]');
    assert.equal(robots?.getAttribute('content') || '',hidden.includes(page) ? 'noindex, follow' : '',page.path);
  }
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

test('retired guide addresses lead MyOSINT visitors straight to a live page', () => {
  const { redirects } = require('../vercel.json');
  const own = redirects.filter(r=>r.has?.length===1 && r.has[0].value==='(?:www\\.)?myosintapp\\.com');
  assert.equal(own.length,25);
  const published = new Set(require('../scripts/site-variants/myosint/published-pages.json'));
  for (const {source,destination} of own) {
    assert.ok(!own.some(r=>new RegExp('^'+r.source+'$').test(destination)),source);
    assert.ok(!new RegExp('^'+source+'$').test(destination),source);
    assert.ok(!published.has(source.replace(/\((.+\.html)\|.*\)$/,'$1').replace('\\','')),source);
    assert.ok(!redirects.some(r=>!r.has && r.source===destination),destination);
  }
});

test('the guide index and directory list every searchable field guide once', () => {
  const { listOnGuides, listInDirectory } = require(library+'listings');
  const read = file => require('node:fs').readFileSync(require.resolve('../'+file),'utf8');
  const listed = pages.filter(p=>searchable(p.path));
  const guides = listed.filter(p=>p.path.startsWith('/field/'));
  for (const [file,list,expected] of [['guides/index.html',listOnGuides,guides],['directory.html',listInDirectory,listed]]) {
    const html = list(read(file),listed);
    assert.equal(list(html,listed),html,file);
    const doc = createDocument(html);
    const hrefs = Array.from(doc.querySelectorAll('main a')).map(a=>a.getAttribute('href'));
    const schema = Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).map(s=>s.textContent).join('');
    for (const p of expected) {
      assert.equal(hrefs.filter(href=>href===p.path).length,1,file+' '+p.path);
      if (!Object.keys(groups).some(key=>p.path==='/field/'+key+'.html')) assert.equal(schema.split(origin+p.path+'"').length,2,file+' '+p.path);
    }
    assert.ok(!hrefs.some(href=>unlisted.has(href)));
  }
});
