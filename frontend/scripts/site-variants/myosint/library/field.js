const { atlas, esc, paras, link, links, groupUrl, articleUrl, groups, labels, tool, directory, table } = require('./shared');

const { reviewPage, review, study } = require('./outbound');
const specificActions = {
  'unexpected-password-reset-email': {
    target:'/guides/see-devices-signed-in-to-your-account.html', action:'Review signed-in devices',
    reason:'Open your account separately and check which sessions you recognize.',
  },
  'unexpected-shared-document-invitation': {
    target:'/field/privacy.html', action:'Review sharing settings',
    reason:'For files you own, check who still has access to the original link.',
  },
};

const outlines = {
  verification: {
    title: 'How to fact-check AI answers and Deep Search citations',
    description: 'Trace a quote, check a research paper, score citation coverage or test a statistic. Use these worked examples to review an AI answer before you cite it.',
    intro: 'Start with the claim that would change your decision. Open its source and underline the words that support it. If the answer relies on a number, check the denominator and the date before repeating it.',
    parts: [['Check a paper', 3], ['Follow a claim back to its source', 7], ['Audit an answer', 10], ['Test a statistic', 14]],
    queries: ['how to fact check AI answers', 'AI citation verification checklist', 'how to evaluate sources in AI research'],
  },
  privacy: {
    title: 'How to remove personal information from apps and search',
    description: 'Find the right control for a public photo, location, playlist, payment or document. Check who can still see it after you change the setting.',
    intro: 'Find out how someone can still see the item. A search result, a shared link and a direct invitation give people different routes to it. Pick the app below, make one change and check the same route again.',
    parts: [['Data brokers and location', 4], ['Transactions and shared documents', 7], ['Photos and video', 10], ['Profiles, contacts and file links', 14]],
    queries: ['remove my digital footprint from apps', 'how to stop sharing old public links', 'privacy settings cleanup guide'],
  },
  fraud: {
    title: 'How to verify a suspicious message or identity theft alert',
    description: 'Choose the message or account activity you saw. Get official US reporting links, a verification checklist and an example for each situation.',
    intro: 'Put the message aside. Check the claim through a channel you already use, such as a billing portal you bookmarked or the official number on a statement. Pick the situation that fits what happened.',
    parts: [['Delivery, toll and job messages', 4], ['Calls and urgent requests', 7], ['Payments and transactions', 11], ['When someone uses your identity', 15], ['Unwanted texts, invitations and account messages', 18]],
    queries: ['how to verify a suspicious text message', 'what to do if someone uses my identity', 'where to report different types of scams in the US'],
  },
};

function calculator() {
  return `<section class="panel" data-score hidden><h2>Calculate citation coverage</h2>
    <p>Start with the example, then try your own counts. This calculation runs in your browser. The result measures support in the cited passages, independent of factual accuracy.</p>
    <div class="inputs">${[['Factual claims', 4], ['Fully supported claims', 2], ['Citation occurrences', 3], ['Relevant occurrences', 2]]
      .map(([key, value]) => `<label>${key}<input type="number" min="0" max="1000000" required value="${value}"></label>`).join('')}</div>
    <output aria-live="polite"></output></section>`;
}

function fieldPages(titles) {
  const pages = [];
  for (const [key, items] of Object.entries(groups)) {
    const { title, description, intro, queries, parts } = outlines[key];
    const path = groupUrl(key);
    const landing = { path, title, description, queries, intro, section: labels[key], parent: ['/guides/', 'Guides'], kind: 'CollectionPage' };
    const [target, action, reason] = tool[key];
    landing.body = '';
    let start = 0;
    for (const [heading, end] of parts) {
      const entries = items.slice(start, end);
      landing.body += `<h2>${heading}</h2>` + directory(entries.map(item => ({ ...item, path: articleUrl(item) })));
      for (const item of entries) {
        const related = item.related.map(url => {
          if (!titles.has(url)) throw new Error('Missing internal reference ' + url);
          return { url, label: titles.get(url) };
        });
        const steps = item.sections.map(({heading,body},i) => `<section id="step-${i+1}"><h2>${esc(heading)}</h2>${paras(body)}</section>`);
        const {caption,headers,rows} = item.table;
        const example = `<aside class="panel"><small>Illustrative example</small><h2>${esc(item.example.heading)}</h2>${paras(item.example.body)}</aside>`;
        const list = entries.filter(x => x !== item).map(x => ({url:articleUrl(x), label:x.title}));
        const extra = item.slug === 'score-ai-answer-citation-coverage' ? calculator() : '';
        pages.push({
          path: articleUrl(item), title: item.title, description: item.description, intro: item.answer, kind: 'Article',
          section: heading, parent: [path, labels[key]], sources: item.sources, queries: item.queries,
          body: `${steps.shift()}${table(caption,headers,rows.map(row => row.map(esc)), 'case-table')}
            ${steps.join('\n')}${example}${extra}
            <h2 id="sources">Sources and further reading</h2>${links(item.sources)}
            <h2>Related questions</h2>${links([...list,...related])}`,
          cta: specificActions[item.slug] || { target, action, reason },
        });
      }
      start = end;
    }
    if (start !== items.length) throw new Error('Update the directory for ' + key);
    landing.body += key === 'fraud'
      ? `<h2>Research the numbers</h2><p>${link(atlas, 'Compare reported losses across US states')} for 12 IC3 categories. These figures provide context for reporting and cannot tell you if a particular message is genuine.</p>`
      : key === 'verification' ? `<h2>Try it on a real source</h2><p>Use the ${link(atlas, 'two-year US crime report comparison')} to reproduce one calculation, or follow the ${link('/guides/verify-osint-account-matches','original Deep Search verification walkthrough')}.</p>`
      : `<h2>Track what changed</h2><p>${link('/templates/digital-footprint-audit-template.html','Download a digital footprint worksheet')} to record which links you checked and what remains visible.</p>`;
    if (key === 'fraud') landing.body += `<h2>Checking your own website?</h2><p>If you run a site, ${link(review,'review a list of incoming or outgoing links')} to identify repeated placements and choose which pages to check manually.</p>`;
    if (key === 'verification') landing.body += `<p>See how ${link(study, 'counting citations by URL, path or host')} changes the number of apparent sources on 328 real pages.</p>`;
    pages.push({ ...landing, cta: { target, action, reason } });
  }
  return [...pages,reviewPage()];
}
module.exports = { fieldPages };
