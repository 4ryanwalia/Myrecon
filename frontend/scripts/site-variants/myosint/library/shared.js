const origin = 'https://www.myosintapp.com';
const date = '2026-12-12';
// Day the list of searchable pages last changed. Only the sitemap index uses it.
const listedOn = '2026-12-23';
const atlas = '/research/us-internet-crime.html';
// The state and crime-type tables share most of their text, so search engines
// get the national overview only. Visitors can still open every table.
// The shortest guides that Google showed fewer than five times each between 11 and
// 21 December 2026. Guides Google had not fetched yet are not listed here. Remove a
// slug to put its guide back in search and the sitemap.
const unlisted = new Set([
  'bank-fraud-alert-call',
  'check-if-survey-represents-americans',
  'combine-percentages-different-sample-sizes',
  'fact-check-percent-increase',
  'family-emergency-call',
  'geek-squad-renewal-email',
  'google-snippet-different-from-page',
  'irs-5071c-notice',
  'refund-recovery-fee',
  'rental-listing-deposit',
  'reproduce-ai-deep-research-report',
  'spot-circular-reporting-ai-search',
  'task-scam-withdrawal',
  'unemployment-claim-in-my-name',
  'unfamiliar-health-insurance-claim',
  'unpaid-toll-text',
  'usps-address-text',
  'verify-ai-research-citations',
  'verify-archived-web-page-date',
].map(name => '/field/' + name + '.html'));
const searchable = route => route === atlas ||
  !unlisted.has(route) && !/^\/research\/[a-z-]+-(?:internet-crime|by-state)\.html$/.test(route);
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

module.exports = { origin, date, listedOn, atlas, searchable, unlisted, slug, esc, paras, link, links, groupUrl, articleUrl, groups, labels, tool, directory, table };
