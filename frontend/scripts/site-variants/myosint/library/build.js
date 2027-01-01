// Run once after the shared site's MyOSINT edition has been assembled.
// Reading the final canonicals keeps cross-links independent of the old host.
const fs = require('node:fs');
const path = require('node:path');
const { createDocument } = require('@mixmark-io/domino');
const Turndown = require('turndown');
const { tables } = require('turndown-plugin-gfm');
const { updateGoogleTag } = require('../../../install-google-tag');
const { measurePage } = require('../measurement.cjs');
const { origin, date, listedOn, atlas, searchable, esc, slug, link, links, groupUrl, labels } = require('./shared');
const { researchPages, dataFiles, dataset } = require('./research');
const { fieldPages } = require('./field');
const { sample, inventory, review, study } = require('./outbound');
const { records, enrichStudy, citationLinks, updateCatalog } = require('./catalog');
const { shadyLook } = require('../shady.cjs');
const { listOnGuides, listInDirectory } = require('./listings');

const logo = '/assets/img/brand-logo-192.png';
const cover = origin + '/assets/img/myosint-social-2026-12.png';
const publisher = {'@type':'Organization', name:'MyOSINT', url:origin+'/', logo:origin+logo};
const down = new Turndown({headingStyle:'atx'});
down.use(tables);

function render(page) {
  const { title, description, intro, section, parent, kind, body, cta, sources } = page;
  const url = origin + page.path;
  const md = page.path.replace(/\.html$/,'.md');
  const crumbs = [['/', 'MyOSINT'],parent,[page.path,title]];
  const graph = [{
    '@type':kind, '@id':url+'#page', url, name:title, description, inLanguage:'en-US',
    datePublished:date, dateModified:date, publisher,
    ...(kind==='Article' ? {headline:title,author:publisher,mainEntityOfPage:url,image:cover} : {}),
    ...(sources ? {citation:sources.map(s=>s.url)} : {}),
  }, {
    '@type':'BreadcrumbList',itemListElement:crumbs.map(([route,name],i)=>({
      '@type':'ListItem', position:i+1, name, item:origin+route,
    })),
  }];
  if (page.dataset) graph.push({
    '@type':'Dataset','@id':url+'#data',url, name:'IC3 complaint counts and reported losses by state and category, 2024 and 2025',
    description:intro, creator:publisher, datePublished:date, dateModified:date,
    temporalCoverage:'2024/2025', spatialCoverage:'United States, 50 states and District of Columbia',
    variableMeasured:['Complaint count','Reported loss in USD'], isAccessibleForFree:true,
    isBasedOn:sources[0].url,
    distribution:['csv','json'].map(ext=>({'@type':'DataDownload',encodingFormat:ext==='csv'?'text/csv':'application/json',contentUrl:origin+dataset+'.'+ext})),
  });
  if (page.path === study) graph.push({
    '@type':'Dataset','@id':url+'#data',url,name:'External link counts on 328 MyOSINT pages',
    description:intro,creator:publisher,datePublished:date,dateModified:date,
    variableMeasured:['External anchors','URLs without fragments','Origin and path','Hostnames','Main region anchors','Main region hostnames'],
    isAccessibleForFree:true,isBasedOn:sources[0].url,
    distribution:[{'@type':'DataDownload',encodingFormat:'text/csv',contentUrl:origin+sample+'.csv'}],
  });
  if (page.path === review) graph.push({
    '@type':'WebApplication','@id':url+'#app',name:'MyOSINT link list review',url,description,
    applicationCategory:'UtilitiesApplication',operatingSystem:'Any',isAccessibleForFree:true,
    offers:{'@type':'Offer',price:0,priceCurrency:'USD'},
  });
  enrichStudy(graph,page);
  const schema = JSON.stringify({'@context':'https://schema.org','@graph':graph}).replaceAll('<','\\u003c');
  const anchored = body.replace(/<h2>([^<]+)<\/h2>/g, (_,h) => `<h2 id="${slug(h)}">${h}</h2>`);
  const markup = `<!doctype html>
<html lang="en-US" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#101111">
<title>${esc(title)} | MyOSINT</title>
<meta name="description" content="${esc(description)}">
${searchable(page.path) ? '' : '<meta name="robots" content="noindex, follow">\n'}<link rel="canonical" href="${url}">
<link rel="alternate" type="text/markdown" href="${md}">
<link rel="describedby" href="/llms.txt">
<link rel="icon" href="/favicon.ico">
<link rel="apple-touch-icon" href="${logo}">
<meta property="og:type" content="${kind === 'Article' ? 'article':'website'}">
<meta property="og:site_name" content="MyOSINT">
<meta property="og:title" content="${esc(title)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${cover}">
<meta property="og:description" content="${esc(description)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${cover}">
<link rel="stylesheet" href="/assets/css/fonts.css">
<link rel="stylesheet" href="/assets/css/library.css">
<script type="application/ld+json">${schema}</script>
<script defer src="/assets/js/editorial-shell.js"></script>
<script defer src="/assets/js/consent.js"></script>
<script defer src="/assets/js/library.js"></script>${page.script ? '\n<script defer src="'+esc(page.script)+'"></script>' : ''}
</head>
<body>
<a href="#main" class="skip">Skip to content</a>
<header><nav aria-label="Main">
  <a class="brand" href="/"><img width="32" height="32" src="${logo}" alt="">MyOSINT</a>
  <button id="navToggle" type="button" aria-label="Toggle menu" aria-controls="navLinks" aria-expanded="false">
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
  </button>
  <span id="navLinks"><a href="/guides/">Guides</a><a href="/research/">Research</a><a class="mobile-pricing" href="/pricing">Pricing</a></span>
  <button id="themeToggle" type="button" aria-label="Switch to light theme">
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" stroke-linejoin="round"/></svg>
  </button>
  <a class="ms-sign-in" href="/#free-account" aria-label="Sign in with Google or create a free MyOSINT account">Sign in</a>
  <a class="plans" href="/pricing#plans">Try Pro <span aria-hidden="true">↗</span></a>
</nav></header>
<main id="main">
  <nav aria-label="Breadcrumb">${link('/', 'Home')} <span>/</span> ${link(...parent)}</nav>
  <article>
    <small>${esc(section)}</small>
    <h1>${esc(title)}</h1>
    <p class="answer">${esc(intro)}</p>
    <p class="credit">${link('/about.html','MyOSINT')} <span>·</span> <time datetime="${date}">December 12, 2026</time> <span>·</span> ${link(md,'Markdown')}</p>
    ${anchored}${citationLinks(page.path)}
    ${page.path.startsWith('/research/') ? '<h2 id="sources">Sources</h2>'+links(sources) : ''}
    <p class="note">Prepared with AI assistance. Check the linked sources for revisions. ${link('/contact.html','Send a correction')}.</p>
  </article>
  ${cta ? `<aside class="action"><div><small>${/^\/(field|guides)\//.test(cta.target) ? 'Further reading' : 'MyOSINT tools'}</small><p>${esc(cta.reason)}</p></div>${link(cta.target,cta.action+' →')}</aside>` : ''}
</main>
<footer><nav aria-label="Explore MyOSINT">${Object.keys(labels).map(k=>link(groupUrl(k),labels[k])).join(' ')} ${link(atlas,'US internet crime data')}</nav>
<nav aria-label="Company">${link('/about.html','About')} ${link('/directory.html','Directory')} ${link('/privacy.html','Privacy')} ${link('/cookies.html#manage','Cookies')} ${link('/terms.html','Terms')}</nav></footer>
</body></html>`;
  const doc = createDocument(markup);
  const article = doc.querySelector('article');
  for (const e of article.querySelectorAll('.credit,[hidden],[aria-hidden],small,noscript')) e.remove();
  for (const e of Array.from(article.querySelectorAll('a'))) e.setAttribute('href', new URL(e.getAttribute('href'),url).href);
  const markdown = `[Original page](${url}) · MyOSINT · ${date}\n\n${markdownBody(doc,article)}`;
  const html = shadyLook(updateGoogleTag(markup, page.path).replace('<meta charset="utf-8">','').replace('<head>','<head>\n<meta charset="utf-8">'));
  return {html: measurePage(html, page.path), markdown};
}

function markdownBody(doc,article) {
  for (const c of Array.from(article.querySelectorAll('caption'))) {
    const p = doc.createElement('p');
    p.textContent = c.textContent;
    c.parentNode.parentNode.insertBefore(p,c.parentNode);
    c.remove();
  }
  // GFM pipe tables require td cells in the body.
  for (const e of article.querySelectorAll('tbody th')) {
    const cell = doc.createElement('td');
    cell.innerHTML = e.innerHTML;
    e.parentNode.replaceChild(cell,e);
  }
  return down.turndown(article)+'\n';
}

function catalogMarkdown(html) {
  const doc = createDocument(html);
  const main = doc.querySelector('main#main');
  for (const e of main.querySelectorAll('nav, .kicker, script, style, template, form, [hidden], [aria-hidden="true"]')) e.remove();
  const source = doc.createElement('p');
  source.innerHTML = link(origin+'/research/','Original page');
  const heading = main.querySelector('h1');
  heading.parentNode.insertBefore(source, heading.nextSibling);
  for (const e of main.querySelectorAll('a[href], img[src]')) {
    const attr = e.nodeName === 'A' ? 'href' : 'src';
    e.setAttribute(attr,new URL(e.getAttribute(attr),origin+'/research/').href);
  }
  return markdownBody(doc,main);
}

function publish(root) {
  const file = route=>path.join(root,route);
  const read = route=>fs.readFileSync(file(route),'utf8');
  const write = (route,body)=>{
    fs.mkdirSync(path.dirname(file(route)),{recursive:true});
    fs.writeFileSync(file(route),body);
  };
  const xml = read('/sitemap.xml');
  const catalogHtml = updateCatalog(read('/research/index.html'));
  write('/research/index.html',catalogHtml);
  write('/research/index.md',catalogMarkdown(catalogHtml));
  for (const [route,content] of Object.entries(records())) write(route,content);
  const routes = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>new URL(m[1]).pathname);
  const titles = new Map();
  for (const route of routes) {
    if (route.startsWith('/field/') || route.startsWith('/research/') && route.endsWith('.html')) continue;
    const address = route.endsWith('/')?route+'index.html':route==='/footprint'?'/assets/footprint/index.html':route.endsWith('.html')?route:route+'.html';
    if (!fs.existsSync(file(address))) continue;
    const raw = read(address).match(/<title>([^<]+)<\/title>/i)?.[1];
    if (raw) titles.set(route,createDocument('<title>'+raw+'</title>').title.replace(/\s*(?:[|–—-]\s*)?MyOSINT$/i,''));
  }
  const pages = [...fieldPages(titles),...researchPages()];
  const locations = new Set(pages.map(p=>p.path));
  if (locations.size !== pages.length) throw new Error('Duplicate library route');
  const available = new Set([...routes,...locations]);
  for (const [route,content] of Object.entries(dataFiles())) write(route,content);
  write(dataset+'-source.txt',fs.readFileSync(path.join(__dirname,'collect.py'),'utf8'));
  write(sample+'.csv',inventory.map(row=>row.join(',')).join('\r\n')+'\r\n');
  write(sample+'-source.txt',fs.readFileSync(path.join(__dirname,'link-inventory.cjs'),'utf8'));
  for (const p of pages) {
    const {html,markdown} = render(p);
    const md = p.path.replace(/\.html$/,'.md');
    for (const [,href] of html.matchAll(/<a [^>]*href="(\/[^"#?]*)/g)) {
      if (!available.has(href) && href!==md && !href.startsWith('/data/')) throw new Error(p.path+' has invalid href '+href);
    }
    write(p.path,html);
    write(md,markdown);
  }

  const listed = pages.filter(p=>searchable(p.path));
  write('/guides/index.html',listOnGuides(read('/guides/index.html'),listed));
  write('/directory.html',listInDirectory(read('/directory.html'),listed));
  const sections = {
    'sitemap-field.xml':listed.filter(p=>p.path.startsWith('/field/')),
    'sitemap-us-research.xml':listed.filter(p=>p.path.startsWith('/research/')),
  };
  const asUrls = list=>list.map(p=>`  <url><loc>${origin}${p.path}</loc><lastmod>${date}</lastmod></url>`).join('\n');
  let index = read('/sitemap-index.xml');
  for (const [name,items] of Object.entries(sections)) {
    write(name,`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${asUrls(items)}\n</urlset>\n`);
    if (!index.includes('/'+name+'</loc>')) index = index.replace('</sitemapindex>',`  <sitemap><loc>${origin}/${name}</loc><lastmod>${listedOn}</lastmod></sitemap>\n</sitemapindex>`);
  }
  for (const name of ['sitemap-index.xml','sitemap_index.xml']) write(name,index);
  write('sitemap.xml',xml.replace('</urlset>',asUrls(listed.filter(p=>!routes.includes(p.path)))+'\n</urlset>'));
  const entries = pages.map(p=>`- [${p.title}](${origin}${p.path}) · [Markdown](${origin}${p.path.replace(/\.html$/,'.md')})`).join('\n');
  const nav = `## US data and field guides\n\n[2024–2025 IC3 comparison CSV](${origin}${dataset}.csv) · [JSON](${origin}${dataset}.json)\n\n${entries}\n`;
  const discovery = read('llms.txt').split('## US data and field guides')[0].trimEnd()+'\n\n'+nav;
  for (const name of ['llms.txt','llm.txt']) write(name,discovery);
  console.log('[library] '+pages.length+' public articles, directories and research pages');
}
if (require.main === module && process.env.SITE_VARIANT?.trim().toLowerCase() === 'myosint') {
  const root = path.resolve(__dirname,'../../../..');
  publish(root);
  // Last page change of the MyOSINT build; the asset steps follow. Called here because every build chain runs this file.
  require('../../../story-design').run(root);
}
module.exports = { publish, render, catalogMarkdown };
