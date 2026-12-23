const origin = 'https://www.myosintapp.com';
const date = '2026-12-12';
const atlas = '/research/us-internet-crime.html';
// The state and crime-type tables share most of their text, so search engines
// get the national overview only. Visitors can still open every table.
const searchable = route => route === atlas || !/^\/research\/[a-z-]+-(?:internet-crime|by-state)\.html$/.test(route);
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const slug = value => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const paras = value => value.split(/\n\s*\n/).map(p => `<p>${esc(p)}</p>`).join('\n');
const link = (url, label) => `<a href="${esc(url)}">${esc(label)}</a>`;
const links = items => `<ul>${items.map(({url, label}) => `<li>${link(url, label)}</li>`).join('')}</ul>`;
const groupUrl = key => '/field/' + key + '.html';
const articleUrl = item => groupUrl(item.slug);
const labels = {
  verification: 'AI search and source verification',
  privacy: 'Digital footprint cleanup',
  fraud: 'Scam checks and identity theft',
};
const groups = {
  verification: require('./verification.json'),
  privacy: require('./privacy.json'),
  fraud: require('./fraud.json'),
};
const tool = {
  verification: ['/deep-search.html', 'Explore Deep Search', 'Review how MyOSINT finds public references and what you need to verify yourself.'],
  privacy: ['/digital-footprint-checker.html', 'Review your digital footprint', 'Use your own email or a username you remember to plan your next cleanup step.'],
  fraud: ['/link-checker.html', 'Check a suspicious link', 'Use a public URL only. Leave out personal links, login codes and tracking details. A clean result cannot prove an offer is genuine.'],
};
function directory(items) {
  return `<ul class="directory">${items.map(i =>
    `<li><a href="${esc(i.path)}">${esc(i.title)}<span aria-hidden="true">↗</span></a><p>${esc(i.description)}</p></li>`).join('')}</ul>`;
}
function table(caption, headers, rows, kind = '') {
  return `<div class="scroll" role="region" aria-label="${esc(caption)}" tabindex="0"><table class="${kind}">
    <caption>${esc(caption)}</caption><thead><tr>${headers.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([name, ...rest]) => `<tr><th scope="row">${name}</th>${rest.map(v => `<td>${v}</td>`).join('')}</tr>`).join('\n')}</tbody>
  </table></div>`;
}

module.exports = { origin, date, atlas, searchable, slug, esc, paras, link, links, groupUrl, articleUrl, groups, labels, tool, directory, table };
