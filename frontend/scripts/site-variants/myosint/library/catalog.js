// Dataset records for the two December studies. These point to the stable
// study URLs, with source snapshots pinned to the revisions that published them.
const { origin, atlas, date, link, esc } = require('./shared');
const { dataset } = require('./research');
const { study, sample } = require('./outbound');
const catalog = origin + '/research/#catalog';
const hubTitle = 'US Internet Crime, Web Links and Username Research';
const description = 'Download US internet crime data, an external link inventory and username search benchmarks. Compare sample sizes, reproduce results and cite the datasets.';
const intro = 'Choose a question below to see the sample, method and downloadable evidence. Each study is free to read and cite without an account.';
const work = [
  {
    id: 'myosint2026ic3', path: atlas, file: dataset, label: 'US internet crime',
    title: 'IC3 complaint counts and reported losses by state and category, 2024 and 2025',
    question: 'Did internet crime complaints and reported losses move together?',
    scope: '612 comparisons across 50 states, Washington, DC and 12 categories',
    finding: 'In 163 comparisons, reports and losses moved in opposite directions. These are reported complaints and dollar amounts. The counts cannot tell us how many unique people experienced a crime.',
    sha: '6f84b3d07c9ed8d009548586a4ee83b36ba6c456', source: 'ic3.json',
  },
  {
    id: 'myosint2026links', path: study, file: sample, label: 'External links',
    title: 'External link counts on 328 MyOSINT pages',
    question: 'How does removing query strings change a link count?',
    scope: '1,908 outbound links across 328 pages on one site',
    finding: 'Keeping query strings gave 776 distinct URLs. Removing them left 611. Some parameters select different documents, so the shorter list can hide separate sources. We counted links without visiting the destinations.',
    sha: '3aa95023db2b349189120612a38d8125b818e8ce', source: 'link-snapshot.json',
  },
];
const lookup = path => work.find(entry=>entry.path===path);
const snapshot = item => 'https://raw.githubusercontent.com/4ryanwalia/Myrecon/'+item.sha+'/frontend/scripts/site-variants/myosint/library/'+item.source;
const reference = (item,ext) => item.file + '.' + ext;
function downloads(item) {
  return ['bib','ris'].map(ext=>`<a href="${reference(item,ext)}" download>${ext==='bib'?'BibTeX':'RIS'}</a>`).join(' · ');
}

function records() {
  const files = {};
  for (const item of work) {
    const url = origin+item.path;
    files[reference(item,'bib')] = `@misc{${item.id},
  author = {{MyOSINT}},
  title = {{${item.title}}},
  year = {2026},
  month = dec,
  url = {${url}},
  note = {Data release of December 12, 2026. Source revision ${item.sha.slice(0,8)}}
}
`;
    files[reference(item,'ris')] = [
      'TY  - DATA','ID  - '+item.id,'AU  - MyOSINT','TI  - '+item.title,
      'PY  - 2026','DA  - 2026/12/12','UR  - '+url,'L1  - '+origin+item.file+'.csv',
      'N1  - Source revision '+item.sha.slice(0,8),'ER  - ','',
    ].join('\r\n');
  }
  return files;
}

function enrichStudy(graph,page) {
  const item = lookup(page.path);
  if (!item) return;
  const node = graph.find(n=>n['@type']==='Dataset');
  if (!node || node.name !== item.title) throw new Error('Mismatched dataset '+item.id);
  node.includedInDataCatalog = { '@type':'DataCatalog','@id':catalog, name:'MyOSINT research datasets',url:origin+'/research/' };
  node.version = item.sha.slice(0,8);
  node.identifier = node['@id'];
  node.isBasedOn = [node.isBasedOn,snapshot(item)];
}

function citationLinks(path) {
  const item = lookup(path);
  return item ? `<p>Download this citation in ${downloads(item)} format. ${link(snapshot(item),'View the versioned source data')}.</p>` : '';
}

function updateCatalog(html) {
  if (html.includes('id="december-data"')) return html;
  const rows = work.map(item=>`<tr><th scope="row">${link(item.path,item.question)}</th><td>${esc(item.scope)}</td><td>${link(item.file+'.csv',item.label+' CSV')}</td></tr>`).join('\n');
  const summaries = work.map(item=>`<p><strong>${link(item.path,item.label)}.</strong> ${esc(item.finding)}</p>
<p>Cite this dataset · ${downloads(item)} · ${link(snapshot(item),'Source snapshot')}</p>`).join('\n');
  const result = html
    .replace(/Username Search Research and Datasets/gi,hubTitle)
    .replace(/(<meta (?:name|property)="(?:og:|twitter:)?description" content=")[^"]*"/g,'$1'+description+'"')
    .replace(/<p>Choose a dataset to check a claim[^<]+<\/p>/,'<p>'+intro+'</p>')
    .replace('<tbody>','<tbody>\n'+rows)
    .replace(/<section>\s*<h2 id="http-status">/, `<section>
<h2 id="december-data">December 12, 2026 data releases</h2>
${summaries}
</section>
<section>
<h2 id="http-status">`)
    .replace('What these datasets cannot show','What the username studies cannot show')
    .replace('Every study measures whether a profile exists','These studies measure whether a profile exists')
    .replace(/(<script[^>]+type="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/g, (full,open,json,close)=>{
      const graph = JSON.parse(json);
      const nodes = graph['@graph'] || [graph];
      const data = nodes.find(n=>n['@type']==='DataCatalog');
      if (!data) return full;
      const collection = nodes.find(n=>n['@type']==='CollectionPage');
      Object.assign(collection,{name:hubTitle,description,dateModified:date});
      data.name = 'MyOSINT research datasets';
      data.description = description;
      data.dateModified = date;
      data.dataset.unshift(...work.map(item=>({'@id':origin+item.path+'#data'})));
      return open+JSON.stringify(graph).replaceAll('<','\\u003c')+close;
    });
  if (!result.includes('id="december-data"') || !result.includes(intro) ||
      !work.every(item=>result.includes(item.question) && result.includes(item.path+'#data'))) {
    throw new Error('Research page no longer matches the catalogue');
  }
  return result;
}

module.exports = { catalog, work, records, enrichStudy, citationLinks, updateCatalog };
