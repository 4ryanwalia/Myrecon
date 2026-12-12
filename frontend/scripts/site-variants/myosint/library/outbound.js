const { origin, link, links, table } = require('./shared');
const inventory = require('./link-snapshot.json');
const sample = '/data/link-inventory-2026-12-12';
const review = '/field/check-website-for-spam-links.html';
const study = '/research/counting-external-links.html';
const revision = '81abee993a5b969bd6b35fc5d8c9e86a865e9de9';
const repo = 'https://github.com/4ryanwalia/Myrecon/tree/' + revision + '/frontend';
const panel = `<section class="panel link-list" data-link-list hidden>
  <h2>Group your links by host</h2>
  <label for="public-links">Paste one public URL or hostname per line</label>
  <textarea id="public-links" rows="5" placeholder="https://library.example/record?id=4" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="list-limit"></textarea>
  <p class="note" id="list-limit">Up to 5,000 rows and 500,000 characters. This list stays in this tab. Leave out private invitations and account links.</p>
  <div class="list-controls"><button type="button" data-run>Review links</button><button type="button" data-example>Try the example</button><button type="button" data-clear>Clear</button></div>
  <output aria-live="polite" for="public-links"></output>
  <div data-results hidden><div class="scroll" role="region" aria-label="Link groups" tabindex="0">
    <table><caption>Hosts by row count</caption><thead><tr><th scope="col">Host</th><th scope="col">Rows</th><th scope="col">Distinct URLs</th><th scope="col">Without queries</th></tr></thead><tbody></tbody></table>
  </div><div class="list-controls"><button type="button" data-export>Download host counts (CSV)</button></div></div>
</section>`;

function reviewPage() {
  const sources = [
    {label:'Google Search Console · What the Links report includes',url:'https://support.google.com/webmasters/answer/9049606?hl=en'},
    {label:'Google Search Central · Link spam policies',url:'https://developers.google.com/search/docs/essentials/spam-policies#link-spam'},
    {label:'Google Search Central · Paid placements and community links',url:'https://developers.google.com/search/docs/crawling-indexing/qualify-outbound-links'},
    {label:'Google Search Console · When disavowal is appropriate',url:'https://support.google.com/webmasters/answer/2648487?hl=en'},
  ];
  return {
    path:review, title:'How to check your website for spam links', kind:'Article', section:'Website owner guide',
    description:'Review a list of backlinks or outgoing links in your browser. Group repeated hosts, see what a URL count misses and decide which placements need attention.',
    intro:'First check the direction. For sites linking to you, start with the Links report in Google Search Console. For links you publish, start with your own pages and templates. Paste one list at a time to see where links repeat. The tool never visits the sites or assigns a spam score.',
    parent:['/guides/','Guides'], sources, script:'/assets/js/link-list.js',
    queries:['check website for spam links','group backlinks by hostname','how to check outgoing links for spam','why do I have so many backlinks from one website','review a Search Console links export','remove duplicate URLs from a link list by host'],
    body:`${panel}
      <noscript><p>To group links automatically, enable JavaScript. You can also review a spreadsheet using the steps below.</p></noscript>
      <p>Checking a single address from a text instead? Use the ${link('/link-checker.html','spam link checker')} to read warning signs in the address.</p>
      <h2>Choose the right list</h2>
      ${table('Which links are you concerned about?', ['Question','Starting point','What to verify'],[
        ['Who links to us?', 'Search Console Links report', 'What the source says about your page'],
        ['What do we link to?', 'Links from your CMS or publishing records', 'Who approved the placement and why'],
        ['Why does one site appear everywhere?', 'A few different pages containing that link', 'Shared footer, author credit or separate recommendations'],
        ['Did we pay for a placement?', 'Campaign record and the published link', 'How the publisher labels the relationship'],
      ],'case-table')}
      <h2>Read a Search Console export</h2>
      <p>Choose your property, open Links and look under External links. In Top linking sites, select a site, then a target page to see examples. For a larger sample, export external links and copy just the column of source URLs. Skip column headings, dates and totals. Keep the original export in a private file with the date and property name.</p>
      <p>Google groups sites in this report by root domain and shows a sample. Some historical links can remain after removal. This tool groups exact hostnames, so <code>news.example.org</code> and <code>www.example.org</code> get separate rows. Pasting a list of domain names cannot recover individual page URLs.</p>
      <h2>Read the counts before making a decision</h2>
      <p>The example contains five rows. Three point to the library. One is a repeat with a section marker, leaving two distinct record URLs. Removing the query strings turns those two records into one path. A difference between columns is a reason to check the source. It says nothing about whether either record is spam.</p>
      <p>The tool accepts full HTTP or HTTPS URLs and plain hostnames. It treats a bare hostname as HTTPS, skips IP addresses and entries with login credentials, and drops fragment identifiers when comparing URLs. The CSV contains only hostnames and counts. Clear the list before handing your device to anyone else.</p>
      <p>On ${link(study,'our own 328-page site')}, grouping URLs without their query strings merged 165 distinct addresses into other groups. Keep an original copy when investigating a change.</p>
      <h2>Check outbound placements you control</h2>
      <p>Imagine a former sponsor appears on 80 event pages. Review the event template and one page from each publication year. A shared footer might account for 79 appearances while the last one comes from a separate review. Log the source page, destination, responsible editor, purpose, action and recheck date. Fixing the template alone would leave the article unchanged.</p>
      <p>For a paid placement, Google prefers <code>rel="sponsored"</code>. For contributions such as forum posts, it recommends <code>rel="ugc"</code>. Remove unrelated insertions you did not approve and review how they entered your publishing process.</p>
      <h2>Do I need to disavow unfamiliar links?</h2>
      <p>Usually, no. Google's guidance reserves disavowal for a substantial volume of problematic backlinks that caused or are likely to cause a manual action. Check the Manual actions report and your own placement records. A high row count alone is insufficient. An incorrect disavowal can harm search visibility.</p>
      <h2 id="sources">Sources and further reading</h2>${links(sources)}`,
    cta:{target:'/link-checker.html',action:'Check one public URL',reason:'For an unfamiliar URL in a message, inspect its address without opening the destination.'},
  };
}

function inventoryPage() {
  const title = 'How 1,908 external links became 776 distinct URLs';
  const sources = [
    {label:'MyOSINT frontend at the measured revision',url:repo},
    {label:'WHATWG · URL parsing and serialization', url:'https://url.spec.whatwg.org/'},
    {label:'Google Search Console · Links report sampling and grouping',url:'https://support.google.com/webmasters/answer/9049606?hl=en'},
  ];
  const rows = inventory.slice(1,-1);
  const [,anchors,urls,paths,hosts,main,mainHosts] = inventory.at(-1);
  const lost = urls-paths;
  return {
    path:study,title,section:'MyOSINT publishing research',parent:['/research/','Research'],kind:'Article',sources,
    description:'A reproducible audit of 328 pages measures how repeated links, query strings and page layout change an external link count. Includes a CSV and analysis code.',
    intro:`Our ${rows.length} pages contained ${anchors.toLocaleString('en-US')} external links to ${urls} distinct URLs on ${hosts} hostnames. Ignoring query strings reduced the URL count to ${paths}, a drop of ${(100*lost/urls).toFixed(1)}%. Some of the addresses that disappeared were separate source documents.`,
    queries:['how to count unique external links','should I remove query strings when deduplicating URLs','how do repeated footer links affect link counts','outbound link audit dataset','difference between page links and unique domains'],
    body:`<nav class="files" aria-label="Study downloads">${link(sample+'.csv','Page counts (CSV)')}${link(sample+'-source.txt','Analysis code')}${link(repo,'Fixed site revision')}</nav>
      <h2>Start with a pair of citations</h2>
      <p>Our ${link('/research/california-internet-crime.html','California')} and ${link('/research/texas-internet-crime.html','Texas')} articles cite different FBI state reports. The 2025 URLs have the same host and path. The query parameter <code>s</code> selects the state. Removing it before counting would group two documents together. Across 50 states and DC, 102 state references for two years reduce to just two paths.</p>
      ${table('Four ways to count the same set of links', ['Unit','Count','What a reviewer learns'],[
        ['Link occurrences','1,908','Number of places a link appears in the HTML'],
        ['URLs without fragments',String(urls),'Different address strings, keeping queries'],
        ['Origin and path',String(paths),'What remains after also dropping queries'],
        ['Hostnames',String(hosts),'Different web hosts, including subdomains'],
      ],'case-table')}
      <h2>How much difference did the page layout make?</h2>
      <p>${rows.filter(r=>r[1]>r[5]).length} pages had at least one external link outside the main element. Restricting the count to that element removed ${anchors-main} links and left ${main.toLocaleString('en-US')}. The number of distinct hosts stayed at ${mainHosts}. Across this site every host seen outside the main region also appeared somewhere inside one.</p>
      <p>This distinction matters for editorial work. Reviewing one example per host can miss a stale link in a repeated template. Conversely, a long list of repeated links can inflate the apparent number of independent sources. Our ${link('/blog/username-search-controlled-study-2026.html','controlled study')} contributed 44 different URLs, 35 origin-and-path combinations and 14 hosts.</p>
      <h2>How to reproduce the counts</h2>
      <ol>
        <li>Use the linked public revision <code>81abee99</code> in a fresh checkout. In the frontend directory run <code>npm ci</code> and set <code>SITE_VARIANT</code> to <code>myosint</code> for the build. Run <code>npm run build</code>. The build changes files in that checkout.</li>
        <li>Save the linked analysis code as <code>link-inventory.cjs</code> in that same directory. Run <code>node link-inventory.cjs</code> to print the CSV. We used Node 22 and the project's locked version of Domino.</li>
        <li>Compare the last row to the table. The two occurrence columns add across pages. The distinct columns use sets across the whole site, so summing the per-page values double counts addresses shared between pages.</li>
      </ol>
      <p>We used the December 12, 2026 sitemap and checked each page's canonical URL. The script reads static anchor elements pointing to HTTP or HTTPS destinations outside myosintapp.com and its subdomains. The URL parser resolves relative addresses and removes fragments. A second set retains only the origin and path. The main columns cover links inside a <code>main</code> element, including any navigation inside it.</p>
      <p>We compared the resulting rows with a separate read of the deployed HTML at the same revision. All 328 matched. Later site changes are outside the sample.</p>
      <h2>What this study cannot tell you</h2>
      <p>This is one publisher's outbound inventory. It omits links created only after interaction, never visits destinations and does not measure backlinks, editorial independence, spam or Google ranking. Two query strings can select different records or simply label campaigns. Read representative examples before choosing your counting rule.</p>
      <p>${link(review,'Compare a public URL list using both counting rules')} in your browser. When assessing sources, also ${link('/field/spot-circular-reporting-ai-search.html','check for repeated reporting')} across different sites.</p>
      <h2>Suggested citation</h2><p>MyOSINT (December 12, 2026). ${link(origin+study,title)}. Revision 81abee99. Page-level counts and extraction code are available above.</p>`,
  };
}

module.exports = { reviewPage, inventoryPage, sample, review, study, inventory };
