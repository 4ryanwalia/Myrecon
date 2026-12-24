const { origin, atlas, slug, esc, paras, link, groupUrl, groups, table } = require('./shared');
const data = require('./ic3.json');
const notes = require('./state-notes.json');
const topics = require('./category-notes.json');
const { inventoryPage } = require('./outbound');

const stateUrl = name => '/research/' + slug(name) + '-internet-crime.html';
const topicUrl = name => '/research/' + slug(name) + '-by-state.html';
const source = (year,id) => `https://www.ic3.gov/AnnualReport/Reports/${year}State/?s=${id}`;
const annual = 'https://www.ic3.gov/AnnualReport/Reports/2025_IC3Report.pdf#page=62';
const dataset = '/data/us-ic3-2024-2025';
const states = Object.keys(data);
const categories = Object.keys(topics);
const num = n => n.toLocaleString('en-US', { maximumFractionDigits: 0 });
const usd = n => '$' + num(n);
const percent = n => (100*n).toFixed(1) + '%';
const change = (a,b) => a === 0 ? 'n/a' : (b > a ? '+' : '') + percent((b-a)/a);
const measure = (c,l) => c === 0 ? 'n/a' : usd(l/c);
const reports = states.flatMap(state => categories.map(category => {
  const {id,2024: before,2025: after} = data[state];
  const [c0,l0] = before[category];
  const [c,l] = after[category];
  return {state,category,c0,c,l0,l,source2024:source(2024,id),source2025:source(2025,id)};
}));
function counts(rows) {
  const higher = rows.filter(r => r.c < r.c0 && r.l > r.l0).length;
  const lower = rows.filter(r => r.c > r.c0 && r.l < r.l0).length;
  return { higher, lower, opposite: higher+lower };
}
const byState = state => reports.filter(r => r.state === state);
const byType = category => reports.filter(r => r.category === category);
const citation = (title, path) => `<h2 id="citation">Suggested citation</h2><p>MyOSINT (2026). <cite>${link(origin+path,title)}</cite>. Analysis of FBI IC3 state reports, 2024 and 2025. Data snapshot of December 12, 2026.</p>`;
const files = `<nav class="files" aria-label="Download comparison data">${link(dataset+'.csv','Download CSV')} ${link(dataset+'.json','Get JSON')} ${link(dataset+'-source.txt','Extraction code')}</nav>`;
const caution = `<p class="note">IC3 counts complaints with location information. The same person can file more than once. Reported losses are in US dollars. Reporting behavior, classification and large individual losses can affect the comparison. These figures cannot measure your personal risk.</p>`;
const context = `<p>See ${link(atlas+'#methods','how we joined the two years and calculated changes')}. The download covers all 50 states and DC across 12 categories.</p>${files}`;
const authorSources = [{label:'FBI IC3 annual and state report directory', url:'https://www.ic3.gov/annualreport/reports'}, {label:'FBI 2025 report, Appendix C on reading the data (PDF)',url:annual}];

function dataFiles() {
  const keys = Object.keys(reports[0]);
  const csv = [keys.join(','),...reports.map(r => keys.map(k => {
    const s = String(r[k]);
    return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"','""') + '"' : s;
  }).join(','))].join('\r\n')+'\r\n';
  return { [dataset+'.csv']:csv, [dataset+'.json']:JSON.stringify(reports,null,2)+'\n' };
}
function comparison(rows, title, stateMode) {
  const headers = [stateMode?'IC3 category':'Location','Reports 2024','Reports 2025','Count change','Loss 2024','Loss 2025','Loss change','2025 loss / report'];
  const body = rows.map(({state,category,c0,c,l0,l}) => [
    stateMode ? link(topicUrl(category),category) : link(stateUrl(state),state),
    num(c0),num(c),change(c0,c),usd(l0),usd(l),change(l0,l),measure(c,l)
  ]);
  return `<h2 id="comparison">Compare the two years</h2>
    <p>Scroll across for reported dollars and loss per complaint. Select a ${stateMode?'category to compare all locations':'location to compare all 12 categories'}.</p>
    ${table(title, headers, body, 'numbers sortable')}
    <p class="note">Each change uses 2024 as the starting value. Loss per report divides the total reported loss by all complaints in that row, including any with zero loss. One large loss can move this ratio. The tables do not give a median.</p>`;
}
function bars(rows) {
  return `<figure><figcaption>Where complaint counts and reported losses moved in opposite directions</figcaption>
    <p>Each bar shows how many of the 51 locations fit that pattern.</p>
    ${rows.map(([category,n])=>`<div class="bar">${link(topicUrl(category),category)}<span class="track"><span style="width:${percent(n/51)}"></span></span><strong>${n}</strong></div>`).join('')}</figure>`;
}
function overview() {
  const {opposite,higher,lower} = counts(reports);
  const directions = categories.map(k=>[k,counts(byType(k)).opposite]).sort((a,b)=>b[1]-a[1]);
  const title = 'US internet crime by state, 2024 vs. 2025';
  const locations = states.map(name => `<li>${link(stateUrl(name),name)}</li>`).join('');
  const body = `<p>We compared 12 categories in each of the 50 states and Washington, DC. In ${higher} comparisons, fewer complaints came with higher losses. In another ${lower}, complaints rose while losses fell.</p>
    ${caution}${files}
    <nav class="jump"><a href="#states">Find your state</a><a href="#topics">Browse categories</a><a href="#methods">Methods</a></nav>
    <h2 id="states">State reports and Washington, DC</h2>
    <ul class="places">${locations}</ul>
    <h2 id="topics">Which categories showed the biggest split?</h2>
    <p>${link(topicUrl(directions[0][0]),directions[0][0])} led the 12 selected categories with ${directions[0][1]} locations. This measures how often the two indicators disagreed. The size of each dollar change has no effect on the tally.</p>
    ${bars(directions)}
    <h2>Why a second measure changes the story</h2>
    <p>Look at ${link(stateUrl('Texas'),'Texas')}. IC3 recorded 1,078 real estate complaints in 2024 and 1,084 in 2025. An editor looking only at the six extra complaints might describe a quiet year. The loss column went from $11,920,253 to $26,668,041. Both measures rose, so even this striking difference in scale falls outside our opposite-direction tally.</p>
    <p>Now look at ${link(stateUrl('California'),'California')}. Identity theft complaints rose from ${num(data.California[2024]['Identity Theft'][0])} to 4,805 while reported losses fell from $33,959,038 to $30,520,530. This row counts once. We cannot tell from those two columns whether the mix of complaints changed.</p>
    <p>These are totals, so a large state will usually report more than a small one. If you set them against American Community Survey figures, such as household internet access, ${link('/field/check-census-estimate-comparisons.html','check the years covered and the margins of error')} first.</p>
    <h2 id="methods">How to reproduce the comparison</h2>
    <ol>
      <li>Use the victim count and victim loss tables in the 2024 and 2025 IC3 reports for each state and DC. Exclude subject tables, descriptors and territories. Follow the two links in each row to audit the original values.</li>
      <li>Match the same location and IC3 category label in both years. We selected categories relevant to online identity, impersonation and consumer transactions that appear in both years. We left out catch-all categories, including Other, and kept Personal Data Breach separate from Data Breach. This selection does not represent all internet crime.</li>
      <li>The CSV uses <code>c0</code> and <code>c</code> for 2024 and 2025 complaints, and <code>l0</code> and <code>l</code> for reported dollars. In a spreadsheet, enter <code>=(D2-C2)*(F2-E2)&lt;0</code> in row 2. Fill down to row 613 and count the TRUE results. A tie on either measure fails the test.</li>
      <li>Each pair has equal weight. For percentage change we divide the difference by the prior value and show one decimal. A zero baseline has no percentage change estimate. Loss per report is rounded to the nearest dollar. The dollar amounts are nominal.</li>
    </ol>
    <p>Run the linked Python extractor to rebuild the source tables. Compare the resulting JSON by state, year and label with this snapshot. IC3 may revise reports, so follow our guide to ${link('/field/cite-changing-dashboard-data.html','citing figures that can change')} if you quote them. The 102 state reports reflect information reported to the FBI, with incomplete geographic coverage, possible duplicates and changes in classification. The comparisons here describe reporting patterns and cannot establish causes, prevalence or unique victim counts.</p>
    <p>For a practical example of checking the calculation, see ${link('/field/fact-check-percent-increase.html','percentage change versus percentage points')}. For help with a message you received, see ${link(groupUrl('fraud'),'US scam verification guides')}.</p>
    ${citation(title,atlas)}`;
  return {
    title, path:atlas, kind:'CollectionPage', section:'US data study', parent:['/research/','Research'], body,
    intro:`Complaint counts and reported losses moved in opposite directions in ${opposite} of 612 state and category comparisons (${percent(opposite/612)}) between 2024 and 2025. This is MyOSINT’s analysis of FBI Internet Crime Complaint Center (IC3) data.`,
    description:'Compare FBI IC3 complaints and reported losses in 50 states and DC. Download 612 paired observations, source links and the calculation behind each comparison.',
    sources:authorSources, dataset, queries:['internet crime statistics by state','online scam losses by state 2025','2024 vs 2025 IC3 complaints','download FBI internet crime data CSV','internet fraud reports by state'],
  };
}

function statePage(state) {
  const rows = byState(state).sort((a,b)=>b.c-a.c);
  const {opposite} = counts(rows);
  const examples = rows.filter(r=>(r.c-r.c0)*(r.l-r.l0)<0).slice(0,2).map(r=>
    link(topicUrl(r.category),r.category) + (r.c>r.c0 ? ' had more complaints and lower losses.' : ' had fewer complaints and higher losses.'));
  const detail = examples.join(' ') || 'No category recorded a rise in one measure and a fall in the other.';
  const id = data[state].id;
  const path = stateUrl(state);
  const name = state === 'District of Columbia' ? 'Washington, DC' : state;
  const title = notes[state].headline;
  const identity = rows.find(r=>r.category==='Identity Theft');
  const focus = [...rows].sort((a,b)=>Math.abs(b.l-b.l0)-Math.abs(a.l-a.l0))[0];
  const [intro, ...detailSentences] = notes[state].body.split(/(?<=[.?]) (?=[A-Z])/);
  const identitySummary = `IC3 recorded ${num(identity.c)} identity theft complaints in ${name} in 2025, with ${usd(identity.l)} in reported losses. In 2024 the corresponding figures were ${num(identity.c0)} and ${usd(identity.l0)}.`;
  const peer = states.filter(n=>n!==state).sort((a,b)=>Math.abs(data[a][2025]['Identity Theft'][0]-identity.c)-Math.abs(data[b][2025]['Identity Theft'][0]-identity.c))[0];
  return {
    path, title, kind:'Article', section:'IC3 state comparison · 2024 vs. 2025', parent:[atlas,'US internet crime'], intro,
    description:`Compare ${name} complaints and reported losses in 12 IC3 categories, including ${num(identity.c)} identity theft reports in 2025. Download both years of data.`,
    sources: [2024,2025].map(y=>({label:`FBI IC3 · ${name} · ${y} victim tables`,url:source(y,id)})),
    body: `<h2>${esc(name)} internet crime statistics, 2024 vs. 2025</h2>${paras(detailSentences.join(' '))}
      <aside class="panel"><small>Across 12 categories</small><h2>${opposite} of 12 moved in opposite directions</h2>
      <p>${detail} The largest absolute change in reported dollars was in ${link(topicUrl(focus.category),focus.category)}, ${focus.l>focus.l0?'up':'down'} ${usd(Math.abs(focus.l-focus.l0))}.</p></aside>
      ${comparison(rows,name+' · FBI IC3 victim tables, 2024 and 2025',true)}
      <h2>How does ${name} compare on identity theft?</h2>
      <p>${identitySummary}</p>
      <p>Among the other 50 locations, ${link(stateUrl(peer),peer)} came closest in 2025 identity theft complaint volume at ${num(data[peer][2025]['Identity Theft'][0])}. Its reported losses were ${usd(data[peer][2025]['Identity Theft'][1])}. This is a comparison of raw volumes. Population size and reporting rates differ. ${link(topicUrl('Identity Theft'),'Review the full identity theft table')} before drawing a conclusion.</p>
      ${caution}${context}<p>Need to check a notice? ${link('/field/fraud.html','Find the right US reporting channel for your situation')}.</p>${citation(title,path)}`,
    queries: [`${name} internet crime statistics 2025`, `${name} identity theft reports`, `${name} online scam losses`, `FBI IC3 ${name} 2024 vs 2025`],
  };
}
function typePage(category) {
  const rows = byType(category).sort((a,b)=>b.l-a.l);
  const {label,note,sources,related} = topics[category];
  const path = topicUrl(category);
  const title = `${label} by state, 2024 vs. 2025`;
  const {higher,lower,opposite} = counts(rows);
  const action = groups.fraud.find(x=>x.slug===related);
  const relatedUrl = action ? groupUrl(related) : related;
  return {
    path, title, kind:'Article', section:'IC3 category comparison', parent:[atlas,'US internet crime'],
    description:`Compare ${label.toLowerCase()} reports and losses in all 50 states and DC. Sort the two years of FBI IC3 data or download the full table.`,
    intro:`Across 50 states and DC, ${opposite} locations recorded opposite changes in complaint volume and reported losses for the IC3 category “${category}”. In ${higher}, reports fell while losses rose. In ${lower}, reports rose while losses fell.`,
    sources, body: `<h2>Reading the ${esc(category)} figures</h2>${paras(note)}
      ${caution}${comparison(rows,category+' · FBI IC3 victim tables, sorted initially by 2025 reported loss',false)}
      <h2>Checking a source row</h2><p>Open any location above for both FBI tables. For example, see ${link(rows[0].source2024,rows[0].state+' in 2024')} and ${link(rows[0].source2025,rows[0].state+' in 2025')}. Use the victim tables and find the row labeled “${esc(category)}”.</p>
      ${context}<p>${link(relatedUrl,action?.title || 'Read related consumer guidance')}</p>${citation(title,path)}`,
    queries: [`${label} statistics by state`, `${label} losses 2025`, `${label} reports 2024 vs 2025`, `IC3 ${category} data by state`],
  };
}
const researchPages = () => [overview(), ...states.map(statePage), ...categories.map(typePage), inventoryPage()];
module.exports = { researchPages, dataFiles, counts, reports, categories, states, dataset };
