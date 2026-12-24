(() => {
  'use strict';

  const page = document.querySelector('[data-domain-tool]');
  if (!page) return;

  const isDns = page.dataset.domainTool === 'dns';
  const form = page.querySelector('[data-lookup-form]');
  const domainInput = form.elements.domain;
  const submit = form.querySelector('[type="submit"]');
  const example = form.querySelector('[data-lookup-example]');
  const status = page.querySelector('[data-lookup-status]');
  const results = page.querySelector('[data-lookup-results]');
  const config = window.MYRECON;
  const endpoint = config?.endpoints[isDns ? 'dns' : 'whois'];
  const recordTypes = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'CAA'];
  const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
  const inputError = 'Enter a valid domain name or web address, such as example.com.';

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text != null) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function setStatus(message, state) {
    status.textContent = message;
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
  }

  function normalizeHostname(value) {
    const text = value.trim();
    if (!text || /[\u0000-\u001f\u007f\\]/.test(text)) return '';
    try {
      const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : 'https://' + text);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
      const hostname = url.hostname.replace(/\.$/, '');
      const labels = hostname.split('.');
      if (hostname.length > 253 || labels.length < 2 || /^\d+$/.test(labels.at(-1))) return '';
      if (!labels.every(label => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label))) return '';
      return hostname;
    } catch {
      return '';
    }
  }

  function formatDate(value) {
    const date = new Date(value || NaN);
    return Number.isFinite(date.getTime()) ? dateFormat.format(date) : 'Not returned';
  }

  function registrationAge(value) {
    const date = new Date(value || NaN);
    const now = new Date();
    if (!Number.isFinite(date.getTime()) || date > now) return 'Not available';

    let months = (now.getUTCFullYear() - date.getUTCFullYear()) * 12;
    months += now.getUTCMonth() - date.getUTCMonth();
    if (now.getUTCDate() < date.getUTCDate()) months -= 1;
    if (months < 1) return 'Less than one month';
    const years = Math.floor(months / 12);
    const monthRemainder = months % 12;
    return [
      ...(years ? [years + (years === 1 ? ' year' : ' years')] : []),
      ...(monthRemainder ? [monthRemainder + (monthRemainder === 1 ? ' month' : ' months')] : []),
    ].join(', ');
  }

  function definitionList(rows) {
    const list = node('dl', null, 'lookup-kv');
    for (const [label, value] of rows) {
      const entry = node('div');
      entry.append(node('dt', label), node('dd', value));
      list.append(entry);
    }
    return list;
  }

  function detailList(title, values) {
    const section = node('section', null, 'lookup-card');
    section.append(node('h3', title));
    if (!Array.isArray(values) || !values.length) {
      section.append(node('p', 'Not returned'));
      return section;
    }
    const list = node('ul', null, 'lookup-values');
    for (const value of values) list.append(node('li', value));
    section.append(list);
    return section;
  }

  function resultHeading(title, headline) {
    const header = node('div', null, 'lookup-result__head');
    const heading = node('h2', headline);
    heading.id = 'lookup-result-heading';
    header.append(node('p', title, 'lookup-label'), heading);
    return header;
  }

  function copyAction(label, text) {
    const actions = node('div', null, 'lookup-result-actions');
    const copy = node('button', label, 'btn');
    copy.type = 'button';
    const feedback = node('span', null, 'lookup-copy-feedback');
    feedback.setAttribute('role', 'status');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
        feedback.textContent = 'Copied to clipboard.';
      } catch {
        feedback.textContent = 'Clipboard unavailable. You can select and copy the results.';
      }
    });
    actions.append(copy, feedback);
    return actions;
  }

  // For people who looked up their own site. The address is fixed: never add
  // the domain or anything else a visitor typed.
  function siteCheckNote() {
    const note = node('p', 'Own a website? ', 'site-check-note');
    const link = node('a', 'Check its security free');
    link.href = 'https://bugsnaps.in/free-website-security-check?utm_source=myrecon&utm_medium=referral&utm_campaign=domain_lookup_result';
    link.target = '_blank';
    link.rel = 'noopener';
    note.append(link, ' with BugSnaps, a tool from the maker of MyRecon. No account needed.');
    return note;
  }

  function renderWhois(domain, record) {
    results.append(resultHeading('Registration record', domain));
    if (record.error) {
      results.append(node('p', 'The registration service did not return a usable response. Try again in a moment.', 'lookup-empty'));
      return { state: 'error', message: 'Could not retrieve a registration record.' };
    }
    if (!record.found) {
      results.append(node('p', 'No registration record was returned for this name. Check the registered domain and try again.', 'lookup-empty'));
      return { state: 'success', message: 'No registration record returned.' };
    }
    const definitions = [
      ['Registrar', record.registrar || 'Not returned'],
      ['Registration date (UTC)', formatDate(record.created)],
      ['Domain age', registrationAge(record.created)],
      ['Updated (UTC)', formatDate(record.updated)],
      ['Registry expiry (UTC)', formatDate(record.expires)],
      ['DNSSEC', record.dnssec === true ? 'Signed' : record.dnssec === false ? 'Unsigned' : 'Not returned'],
    ];
    const grid = node('div', null, 'lookup-grid');
    grid.append(detailList('Nameservers', record.nameservers), detailList('Registration statuses', record.statuses));
    const summary = [domain, ...definitions.map(([label, value]) => label + ': ' + value)];
    if (record.nameservers?.length) summary.push('Nameservers: ' + record.nameservers.join(', '));
    if (record.statuses?.length) summary.push('Registration statuses: ' + record.statuses.join(', '));
    results.append(definitionList(definitions), grid, copyAction('Copy summary', summary.join('\n')), siteCheckNote());
    return { state: 'success', message: 'Registration details loaded.' };
  }

  function dnsTable(rows) {
    const table = node('table', null, 'lookup-table');
    const thead = node('thead');
    const head = node('tr');
    for (const label of ['Type', 'Value', 'TTL (seconds)']) {
      const cell = node('th', label);
      cell.scope = 'col';
      head.append(cell);
    }
    thead.append(head);
    const tbody = node('tbody');
    for (const row of rows) {
      const tr = node('tr');
      const recordValue = node('td');
      recordValue.append(node('code', row.value));
      tr.dataset.recordType = row.type;
      tr.append(node('td', row.type), recordValue, node('td', row.ttl));
      tbody.append(tr);
    }
    table.append(thead, tbody);
    const wrapper = node('div', null, 'lookup-table-wrap');
    wrapper.append(table);
    return { wrapper, tbody };
  }

  function recordFilters(rows, tbody) {
    const list = node('div', null, 'lookup-filters');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'Filter by DNS record type');
    const types = [...new Set(rows.map(row => row.type))];
    for (const type of ['All', ...types]) {
      const button = node('button', type);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(type === 'All'));
      button.addEventListener('click', () => {
        for (const filter of list.children) filter.setAttribute('aria-pressed', String(filter === button));
        for (const row of tbody.rows) row.hidden = type !== 'All' && row.dataset.recordType !== type;
      });
      list.append(button);
    }
    return list;
  }

  function mailRecords(mail) {
    const section = node('section', null, 'lookup-card lookup-mail');
    section.append(node('h3', 'Published email records'));
    const list = node('dl', null, 'lookup-mail__rows');
    const spf = mail.spf?.record || 'No SPF record returned';
    const dmarc = mail.dmarc?.record || 'No DMARC record returned';
    for (const [type, value] of [['SPF', spf], ['DMARC', dmarc]]) {
      const item = node('div');
      const description = node('dd');
      description.append(node('code', value));
      item.append(node('dt', type), description);
      list.append(item);
    }
    section.append(list);
    return section;
  }

  function renderDns(domain, record, mail) {
    const rows = recordTypes.flatMap(type => {
      const answers = record.records?.[type];
      if (!Array.isArray(answers)) return [];
      return answers.filter(answer => typeof answer?.value === 'string' && answer.value)
        .map(answer => ({ type, value: answer.value, ttl: Number.isFinite(answer.ttl) ? String(answer.ttl) : '—' }));
    });
    results.append(resultHeading('DNS record results', domain));
    if (!rows.length) {
      results.append(node('p', 'The resolver returned no records of the supported types for this hostname.', 'lookup-empty'));
    } else {
      const { wrapper, tbody } = dnsTable(rows);
      const lines = rows.map(row => [row.type, row.value, row.ttl].join('\t'));
      results.append(recordFilters(rows, tbody), wrapper);
      results.append(copyAction('Copy all records', [domain, 'Type\tValue\tTTL (seconds)', ...lines].join('\n')));
    }
    if (mail && (rows.length || mail.spf?.record || mail.dmarc?.record)) results.append(mailRecords(mail));
    if (rows.length) results.append(siteCheckNote());
    const message = rows.length ? rows.length + (rows.length === 1 ? ' DNS record returned.' : ' DNS records returned.') : 'No DNS records returned.';
    return { state: 'success', message };
  }

  async function lookup(domain, signal) {
    if (!endpoint) throw new Error('The lookup service is unavailable. Try again in a moment.');
    const response = await fetch(config.apiBase + endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(isDns ? { domain, exact_host: true } : { domain }),
      signal,
    });
    if (response.status === 429) throw new Error('Too many lookups. Wait a moment and try again.');
    if (response.status === 400) throw new Error(inputError);
    if (!response.ok) throw new Error('The lookup service is temporarily unavailable. Try again in a moment.');
    const data = await response.json();
    const card = kind => data?.cards?.find(entry => entry?.kind === kind)?.data;
    const record = card(isDns ? 'dns' : 'whois');
    if (!record) throw new Error('The lookup service returned an incomplete response. Try again.');
    return { record, mail: card('mail_security'), hostname: data.query?.domain || domain };
  }

  domainInput.addEventListener('input', () => {
    domainInput.removeAttribute('aria-invalid');
    if (status.dataset.state === 'error') setStatus('');
  });

  example.addEventListener('click', () => {
    domainInput.value = example.dataset.lookupExample;
    form.requestSubmit();
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;

    results.hidden = true;
    results.replaceChildren();
    const domain = normalizeHostname(domainInput.value);
    if (!domain) {
      domainInput.setAttribute('aria-invalid', 'true');
      setStatus(inputError, 'error');
      domainInput.focus();
      return;
    }

    domainInput.removeAttribute('aria-invalid');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90000);
    form.setAttribute('aria-busy', 'true');
    submit.disabled = true;
    example.disabled = true;
    domainInput.readOnly = true;
    setStatus('Looking up ' + domain + '…', 'working');

    try {
      const { record, mail, hostname } = await lookup(domain, controller.signal);
      const outcome = isDns ? renderDns(hostname, record, mail) : renderWhois(hostname, record);
      results.hidden = false;
      setStatus(outcome.message, outcome.state);
    } catch (error) {
      const networkError = error instanceof TypeError || error instanceof SyntaxError;
      const message = controller.signal.aborted ? 'The lookup timed out. Try again in a moment.'
        : networkError ? 'Could not reach the lookup service. Check your connection and try again.'
          : error.message;
      setStatus(message, 'error');
    } finally {
      clearTimeout(timeout);
      form.removeAttribute('aria-busy');
      submit.disabled = false;
      example.disabled = false;
      domainInput.readOnly = false;
    }
  });
})();
