// The field guides are added after the guide index and the directory have been
// built, so both pages get their entries here. Only searchable pages are passed in.
const { origin, esc, groupUrl, articleUrl, groups, labels } = require('./shared');

function insert(html, marker, addition, page) {
  if (html.split(marker).length !== 2) throw new Error(page + ' no longer matches the field guide listing');
  return html.replace(marker, () => addition + marker);
}

function updateSchema(html, type, update, page) {
  let updated = 0;
  html = html.replace(/(<script\b[^>]*\btype="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/g, (full, open, json, close) => {
    const data = JSON.parse(json);
    const node = (data['@graph'] || [data]).find(n => n['@type'] === type);
    if (!node) return full;
    update(node);
    updated++;
    return open + JSON.stringify(data).replaceAll('<', '\\u003c') + close;
  });
  if (updated !== 1) throw new Error(page + ' needs one ' + type);
  return html;
}

function listOnGuides(html, pages) {
  if (html.includes('id="field-guides"')) return html;
  const byPath = new Map(pages.map(p => [p.path, p]));
  const sections = ['privacy', 'fraud', 'verification'].map(key => {
    return { key, items: groups[key].map(item => byPath.get(articleUrl(item))).filter(Boolean) };
  });
  const placed = new Set(sections.flatMap(s => s.items.map(p => p.path)));
  const hubs = new Set(Object.keys(groups).map(groupUrl));
  const rest = pages.filter(p => p.path.startsWith('/field/') && !hubs.has(p.path) && !placed.has(p.path));
  // The website-owner worksheet sits outside the JSON groups; the fraud hub is the page that links to it.
  sections.find(s => s.key === 'fraud').items.push(...rest);

  const cards = items => items.map(p =>
    `      <a href="${esc(p.path)}"><strong>${esc(p.title)}</strong><br><span>${esc(p.description)}</span></a>`).join('\n');
  const markup = `<h2 id="field-guides">Step-by-step field guides</h2>
<p>Short answers to one question each, with the official source to check.</p>
${sections.map(({ key, items }) => `<h3 style="margin:28px 0 12px"><a href="${groupUrl(key)}">${esc(labels[key])} <span aria-hidden="true">→</span></a></h3>
<div class="seo-link-grid">
${cards(items)}
</div>`).join('\n')}
`;
  html = insert(html, '<section class="seo-section" id="section-1">', markup, '/guides/');
  return updateSchema(html, 'CollectionPage', node => {
    const list = node.mainEntity.itemListElement;
    for (const p of sections.flatMap(s => s.items)) {
      list.push({ '@type': 'ListItem', position: list.length + 1, name: p.title, url: origin + p.path });
    }
  }, '/guides/');
}

function listInDirectory(html, pages) {
  if (html.includes('id="fieldGuides"')) return html;
  const items = [...pages].sort((a, b) => a.title.localeCompare(b.title));
  html = insert(html, '<a class="btn btn-ghost btn-sm" href="#privacy">',
    '<a class="btn btn-ghost btn-sm" href="#fieldGuides">Field guides</a>\n', '/directory.html');
  html = insert(html, '<section class="directory-section" id="privacy">', `<section class="directory-section" id="fieldGuides">
      <h2>Field Guides &amp; US Research Data <span class="directory-count">(${items.length})</span></h2>
      <p class="directory-section-desc">Short guides to one privacy setting, scam message or source check each, plus our US data studies.</p>
      <ul class="directory-grid">
        ${items.map(p => `<li class="directory-item"><a href="${esc(p.path)}">${esc(p.title)}</a><p class="directory-item-desc">${esc(p.description)}</p></li>`).join('\n')}
      </ul>
    </section>

    `, '/directory.html');
  return updateSchema(html, 'CollectionPage', node => {
    node.hasPart.push(...items.map(p => ({ '@type': 'WebPage', name: p.title, url: origin + p.path })));
  }, '/directory.html');
}

module.exports = { listOnGuides, listInDirectory };
