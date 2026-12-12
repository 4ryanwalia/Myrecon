// Review a pasted public URL column in memory. Nothing here resolves a hostname,
// fetches an address or makes a link out of user input.
(function () {
  'use strict';
  function summarize(value) {
    if (value.length > 500000) return { error: 'Use at most 500,000 characters. Split the column into smaller batches.' };
    const lines = value.split(/\r\n?|\n/).map(s => s.trim()).filter(Boolean);
    if (lines.length > 5000) return { error: 'Use up to 5,000 nonblank rows at a time.' };
    if (!lines.length) return { error: 'Paste a column of public links or try the example.' };
    const sites = new Map();
    let skipped = 0;
    for (const line of lines) {
      let u;
      try {
        if (/\s|[\\<>"]/.test(line)) throw new Error();
        const full = /^https?:\/\/[^/]/i.test(line);
        if (!full && /[:/?#@]/.test(line)) throw new Error();
        u = new URL(full ? line : 'https://' + line);
        u.hostname = u.hostname.replace(/\.$/, '');
        const labels = u.hostname.split('.');
        if (u.username || u.password || labels.length < 2 || u.hostname.length > 253 ||
            labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
            !/[a-z]/.test(labels[labels.length-1])) throw new Error();
      } catch {
        skipped++;
        continue;
      }
      const group = sites.get(u.hostname) || { rows: 0, urls: new Set(), paths: new Set() };
      group.rows++;
      u.hash = '';
      group.urls.add(u.href);
      group.paths.add(u.origin + u.pathname);
      sites.set(u.hostname,group);
    }
    const hosts = Array.from(sites, ([name,g]) => [name,g.rows,g.urls.size,g.paths.size]);
    hosts.sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0],'en'));
    const sum = i => hosts.reduce((total,row)=>total+row[i],0);
    return { rows: sum(1), urls: sum(2), paths: sum(3), skipped, hosts };
  }

  function start(panel) {
    const find = sel => panel.querySelector(sel);
    const input = find('textarea');
    const message = find('output');
    const results = find('[data-results]');
    const body = find('tbody');
    let report;
    const empty = () => {
      report = null;
      results.hidden = true;
      body.textContent = '';
      message.textContent = '';
    };
    function show() {
      empty();
      report = summarize(input.value);
      if (report.error || !report.rows) {
        message.textContent = report.error || 'No valid rows. Use one public hostname or full HTTP or HTTPS link per line.';
        return;
      }
      const {rows,urls,paths,hosts,skipped} = report;
      message.textContent = 'Accepted rows '+rows+' · Hosts '+hosts.length+' · Distinct URLs '+urls+
        ' · Without query strings '+paths+' · Skipped '+skipped+(hosts.length>25 ? '. Showing 25 hosts. Download the CSV for all hosts.' : '');
      for (const values of hosts.slice(0,25)) {
        const row = document.createElement('tr');
        values.forEach((value,i)=>{
          const cell = document.createElement(i ? 'td' : 'th');
          if (!i) cell.scope = 'row';
          cell.textContent = String(value);
          row.appendChild(cell);
        });
        body.appendChild(row);
      }
      results.hidden = false;
    }
    find('[data-run]').addEventListener('click',show);
    find('[data-example]').addEventListener('click',()=>{
      input.value = ['https://library.example/record?id=4','https://library.example/record?id=5',
        'https://library.example/record?id=4#notes','https://news.example/article','https://news.example/article'].join('\n');
      show();
    });
    find('[data-clear]').addEventListener('click',()=>{
      input.value = '';
      empty();
      input.focus();
    });
    input.addEventListener('input',empty);
    find('[data-export]').addEventListener('click',()=>{
      if (!report || !report.rows) return;
      const rows = [['host','rows','distinct_urls','without_query_strings'], ...report.hosts];
      const file = new Blob([rows.map(r=>r.join(',')).join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'});
      const anchor = document.createElement('a');
      const href = URL.createObjectURL(file);
      anchor.href = href;
      anchor.download = 'link-host-counts.csv';
      anchor.click();
      setTimeout(()=>URL.revokeObjectURL(href),1000);
    });
    window.addEventListener('pagehide',()=>{
      input.value = '';
      empty();
    });
    panel.hidden = false;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { summarize, start };
  else {
    const panel = document.querySelector('[data-link-list]');
    if (panel) start(panel);
  }
})();
