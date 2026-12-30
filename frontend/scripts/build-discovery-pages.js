/* Keep public discovery and tool landing pages in the production static build. */
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const site = 'https://www.myrecon.xyz';

function buildDiscoveryPage({ title, description, keywords, url, outFileName, crumbLabel, questions, bodyHtml, videoObject, webApplication, bodyClass, ogImage, modifiedAt = '2026-10-18' }) {
  let html = fs.readFileSync(path.join(root, 'about.html'), 'utf8');
  html = html.replace(/<title>.*?<\/title>/s, `<title>${title.replace(/&/g, '&amp;')}</title>`);
  html = html.replace(/(<meta\b[^>]*(?:name="(?:description|twitter:description)"|property="og:description")[^>]*content=")[^"]*/g, `$1${description}`);
  html = html.replace(/(<meta\b[^>]*(?:name="twitter:title"|property="og:title")[^>]*content=")[^"]*/g, `$1${title.replace(/&/g, '&amp;')}`);
  html = html.replace(/https:\/\/www\.myrecon\.xyz\/about\.html/g, url);
  html = html.replace(/(<meta\b[^>]*name="robots"[^>]*content=")[^"]*/g, '$1index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1');
  html = html.replace(/<script\b[^>]*type="application\/ld\+json"[^>]*>.*?<\/script>/gs, '');

  // A page-specific link preview (og/twitter image). The site banner is the
  // fallback. A new filename makes WhatsApp, X and Facebook fetch it fresh.
  if (ogImage) {
    const img = `${site}${ogImage.src}`;
    html = html.replace(/(<meta\b[^>]*(?:property="og:image"|name="twitter:image")[^>]*content=")[^"]*/g, (all, head) => `${head}${img}`);
    html = html.replace(/(<meta\b[^>]*(?:property="og:image:alt"|name="twitter:image:alt")[^>]*content=")[^"]*/g, (all, head) => `${head}${ogImage.alt}`);
    html = html.replace(/(<meta\b[^>]*property="og:image:type"[^>]*content=")[^"]*/g, (all, head) => `${head}${ogImage.type}`);
  }

  if (!html.includes('property="og:locale"')) {
    html = html.replace(/(<meta\b[^>]*property="og:site_name"[^>]*>)/, '$1\n  <meta property="og:locale" content="en_US">');
  }

  if (keywords) {
    if (html.includes('name="keywords"')) {
      html = html.replace(/(<meta\b[^>]*name="keywords"[^>]*content=")[^"]*/g, `$1${keywords}`);
    } else {
      html = html.replace(/(<meta\b[^>]*name="description"[^>]*>)/, `$1\n  <meta name="keywords" content="${keywords}">`);
    }
  }

  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${url}#page`,
        url,
        name: title,
        description,
        dateModified: modifiedAt,
        inLanguage: 'en',
        isPartOf: { '@id': `${site}/#website` },
        author: {
          '@type': 'Person',
          '@id': `${site}/founder.html#person`,
          name: 'Aryan Walia',
          url: `${site}/founder.html`,
        },
        reviewedBy: {
          '@type': 'Person',
          '@id': `${site}/founder.html#person`,
          name: 'Aryan Walia',
          url: `${site}/founder.html`,
        },
        publisher: {
          '@type': 'Organization',
          '@id': `${site}/#organization`,
          name: 'MyRecon',
          url: `${site}/`,
          logo: {
            '@type': 'ImageObject',
            url: `${site}/assets/img/og-image-2026-12.png`,
            width: 1200,
            height: 630,
          },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'MyRecon', item: `${site}/` },
          { '@type': 'ListItem', position: 2, name: crumbLabel, item: url },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: questions.map(([name, text]) => ({
          '@type': 'Question',
          name,
          acceptedAnswer: { '@type': 'Answer', text },
        })),
      },
    ],
  };

  if (videoObject) {
    graph['@graph'].push(videoObject);
  }
  if (webApplication) {
    graph['@graph'].push(webApplication);
  }
  const discoveryCss = /\/assets\/(?:optimized\/)?css\/discovery(?:\.[a-f0-9]{12})?\.css/.test(html) ? '' : '<link rel="stylesheet" href="/assets/css/discovery.css">\n';
  html = html.replace('</head>', `${discoveryCss}<script type="application/ld+json">${JSON.stringify(graph).replace(/</g, '\\u003c')}</script>\n</head>`);
  html = html.replace(/<main\b[^>]*>.*?<\/main>/s, bodyHtml);
  if (bodyClass) html = html.replace(/<body\b([^>]*)>/i, (all, attrs) => (/\bclass=/.test(attrs) ? all : `<body${attrs} class="${bodyClass}">`));

  // Replace heavy search application with lightweight editorial shell
  html = html.replace(/<script\b[^>]*src="[^"]*\/(?:assets\/(?:optimized\/)?js\/)?app(?:\.[a-f0-9]{12})?\.js(?:\?[^"]*)?"[^>]*><\/script>/gi, '<script src="/assets/js/editorial-shell.js" defer></script>');
  html = html.replace(/<script\b[^>]*src="[^"]*\/(?:assets\/(?:optimized\/)?js\/)?(?:env|config)(?:\.[a-f0-9]{12})?\.js(?:\?[^"]*)?"[^>]*><\/script>\s*/gi, '');

  if (/<username-search-input\b/i.test(bodyHtml) && !/username-search-input\.js/i.test(html)) {
    html = html.replace(/<\/body>/i, '  <script src="/assets/js/username-search-input.js" defer></script>\n</body>');
  }

  if (/id="discord-lookup-form"/.test(bodyHtml) && !/discord-id-lookup\.js/i.test(html)) {
    html = html.replace(/<\/body>/i, '  <script src="/assets/js/env.js"></script>\n  <script src="/assets/js/discord-id-lookup.js" defer></script>\n</body>');
  }

  if (/id="header-analyzer-form"/.test(bodyHtml) && !/email-header-analyzer\.js/i.test(html)) {
    html = html.replace(/<\/body>/i, '  <script src="/assets/js/email-header-analyzer.js" defer></script>\n</body>');
  }

  if (/id="link-form"/.test(bodyHtml) && !/link-checker\.js/i.test(html)) {
    // env.js carries the production API base (Render) for the WHOIS date check.
    html = html.replace(/<\/body>/i, '  <script src="/assets/js/env.js"></script>\n  <script src="/assets/js/link-checker.js" defer></script>\n</body>');
  }

  if (/id="exif-form"/.test(bodyHtml) && !/exif-viewer\.js/i.test(html)) {
    html = html.replace(/<\/body>/i, '  <script src="/assets/js/exif-viewer.js" defer></script>\n</body>');
  }

  if (/id="(?:header-analyzer-form|exif-form|link-form)"/.test(bodyHtml) && !/\/assets\/css\/tools\.css/.test(html)) {
    html = html.replace('</head>', '<link rel="stylesheet" href="/assets/css/tools.css">\n</head>');
  }

  const outPath = path.join(root, outFileName);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.writeFileSync(outPath, html);
      break;
    } catch (err) {
      if (attempt === 4) throw err;
      const wait = 100 * (attempt + 1);
      const start = Date.now();
      while (Date.now() - start < wait) {}
    }
  }
  console.log(`[discovery] Built ${outFileName}`);
}

// 1. Username checker discovery page
const usernameQuestions = [
  ['What is a username checker?', 'A username checker searches supported services for public profiles using a handle. MyRecon returns profile leads for source review. A matching handle does not prove who owns an account.'],
  ['Can I check username availability with MyRecon?', 'MyRecon checks public profile presence. A not-found result does not guarantee that a username is available to register. A platform may reserve a name, suspend an account or restrict its visibility. Confirm availability in the official signup or account settings flow.'],
  ['Is the username checker free?', 'MyRecon offers free guest Quick scans across 100 platforms with no sign-up required. Guests get 3 Quick scans daily with up to five full result cards, plus Instagram when available. Signed-in free accounts get 3 Standard scans daily across 560+ platforms; Quick and Standard share that account allowance. Paid plans add features such as Deep Search and Extended scans; check the current pricing page for limits.'],
  ['Can I search every social media platform?', 'No. MyRecon checks a supported catalogue of more than 500 platforms, not every website. Login walls, anti-bot controls, timeouts and platform changes can leave a check unknown.'],
  ['How do I find my old accounts by username?', 'Search handles you remember using, then open each candidate profile and compare it with your own records. Use saved passwords, signup emails and the official account recovery process to confirm ownership.'],
];

// Daily public-controls benchmark (data/benchmarks.json, refreshed by a scheduled job).
// Scope is stated exactly: 10 fixed usernames on 3 platforms, not the full catalogue.
function dailyBenchmarkSection() {
  let data;
  try { data = JSON.parse(fs.readFileSync(path.join(root, 'data/benchmarks.json'), 'utf8')); } catch { return ''; }
  const run = data && data.latest;
  if (!run || !run.tools || !run.tools.myrecon) return '';
  const day = new Date(run.started_at_utc);
  if (Number.isNaN(day.getTime())) return '';
  const when = day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const rows = [['myrecon', 'MyRecon'], ['sherlock', 'Sherlock (bundled rules)'], ['maigret', 'Maigret (bundled rules)'], ['http200_baseline', 'HTTP 200 only (no rules)']]
    .filter(([key]) => run.tools[key])
    .map(([key, label]) => {
      const t = run.tools[key];
      return `<tr><th scope="row">${label}</th><td>${t.TP}</td><td>${t.TN}</td><td>${t.FP}</td><td>${t.FN}</td><td>${t.unknown}</td><td>${t.unscored}</td><td>${t.coverage_percent}%</td></tr>`;
    }).join('');
  const m = run.tools.myrecon;
  return `<section id="daily-benchmark"><h2>How often does a username checker get it wrong?</h2>
    <p>In our daily test on ${when}, ${m.scored} of ${m.total} MyRecon checks could be scored against an official API. False positives: ${m.FP}. Misses: ${m.FN}. The test covers ${run.username_count} fixed usernames on ${run.platforms.join(', ').replace(/, ([^,]*)$/, ' and $1')}, so results across the full catalogue can differ.</p>
    <details class="fold"><summary>See the full table, with Sherlock and Maigret</summary>
    <div class="discovery-table-wrap"><table><caption>Public-controls benchmark, run ${when} (${run.network_environment}); fixed handles checked against official API answers</caption><thead><tr><th scope="col">Engine</th><th scope="col">Found as expected</th><th scope="col">Absent as expected</th><th scope="col">False positives</th><th scope="col">Misses</th><th scope="col">Tool unknown</th><th scope="col">API unknown</th><th scope="col">Scored coverage</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p>The sample is 5 longstanding public handles and 5 synthetic controls. API unknown means the reference gave no answer, so the check cannot be scored. The reference shares some API evidence with MyRecon’s engine.</p>
    </details>
    <p><a href="/data/benchmarks.json">Raw results for every run</a> · <a href="/blog/username-search-benchmark-research.html">method and history</a></p>
  </section>`;
}

const usernameBody = fs.readFileSync(path.join(root, 'content/discovery/username-checker.html'), 'utf8')
  .replace('<!-- daily-benchmark -->', dailyBenchmarkSection())
  .replace('<!-- faq -->', usernameQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join(''));

buildDiscoveryPage({
  title: 'Free Username Search & Social Media Checker | MyRecon',
  description: 'Free username search across 100+ sites with no sign-up, or 560+ with a free account. Find social media profiles linked to any handle in seconds.',
  keywords: 'username checker, free username checker, username lookup tool, social media username search, check username across platforms, find accounts by username, public profile search, osint username search',
  url: `${site}/username-checker.html`,
  outFileName: 'username-checker.html',
  crumbLabel: 'Username checker',
  questions: usernameQuestions,
  bodyHtml: usernameBody,
  modifiedAt: '2026-12-22',
});

// 2. Free OSINT tool discovery page
const osintQuestions = [
  ['What is a free OSINT tool?', 'An open-source intelligence tool helps you collect and review publicly accessible information. MyRecon combines browser tools for checking your own public usernames, email breach exposure and domain records.'],
  ['Can I use MyRecon without signing in?', 'Yes. Run a guest Quick username check across 100 supported platforms with up to five full result cards plus Instagram when available. Email breach results are available to guests. Sign in for three free Standard username searches per day across 560+ supported platforms, with complete result cards.'],
  ['How does MyRecon compare to Sherlock and Maigret?', 'MyRecon offers username checks and other tools in a browser. Sherlock and Maigret run from your terminal and let you review their source and settings. Results from any tool should be checked against the original profile before you rely on a match.'],
  ['Can a free OSINT tool find private or hidden social accounts?', 'MyRecon searches supported public sources. A blocked request or a sign-in screen leaves the public profile check unresolved.'],
  ['What can I check for free?', 'MyRecon includes free public username checks, email breach lookup, password exposure checks and tools for reviewing domain registration, DNS and IP information. Read the plans page for account and usage limits.'],
];

const osintBody = `<main id="main" class="container prose discovery-page">
  <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <span aria-current="page">Free OSINT tool</span></nav>
  <h1>MyRecon free OSINT tools online for public self-audits</h1>
  <p class="sub">Use MyRecon's free browser OSINT tools to search a username, check an email address for reported breaches, or review public records for a domain you control.</p>
  <nav class="chips" aria-label="Choose what to check">
    <a class="btn btn-sm btn-ghost" href="#username-check">Username</a>
    <a class="btn btn-sm btn-ghost" href="/#tool=email">Email breach check</a>
    <a class="btn btn-sm btn-ghost" href="#password-check">Password exposure</a>
    <a class="btn btn-sm btn-ghost" href="/#tool=domain">Domain records</a>
    <a class="btn btn-sm btn-ghost" href="/#tool=dns">DNS</a>
    <a class="btn btn-sm btn-ghost" href="/#tool=ip">IP address</a>
  </nav>
  <username-search-input id="username-check" sample="octocat"></username-search-input>
  <p class="discovery-note">Guest username checks cover 100 supported platforms and show up to five full result cards plus Instagram when available. A free account includes three Standard username searches a day across 560+ supported platforms. <a href="/pricing">See current plans and limits.</a></p>
  <section class="page-summary" id="summary" aria-label="Summary">
    <p><strong>In short:</strong> an OSINT tool helps you find and check information that is already public. MyRecon runs in your browser with nothing to install. You can search a username on 100 sites, check an email for known breaches, test a password privately and read domain, DNS or IP records for free. Treat every result as a lead and confirm it at the source.</p>
  </section>
  <section>
    <h2 id="core-osint-investigation-modules">Choose a free OSINT tool</h2>
    <ul>
      <li id="username-only"><strong>I remember the username.</strong> Use the <a href="#username-check">username check above</a>, or paste a saved profile link into the <a href="/reverse-username-lookup.html">reverse username lookup</a>.</li>
      <li id="email-only"><strong>I have only my email address.</strong> Run the <a href="/#tool=email">free email breach check</a>, then use the <a href="/blog/find-your-own-old-accounts.html">old-account recovery guide</a> to find sign-ups in your inbox.</li>
      <li id="password-check"><strong>Was my password leaked?</strong> <a href="/#tool">Open the toolbox</a> and select Password. Your browser hashes it and sends only a short prefix of the hash. If you already changed it, read <a href="/blog/password-still-breached-after-change.html">why a warning can remain</a>.</li>
      <li id="suspicious-link"><strong>Is this link safe to open?</strong> Paste it into the <a href="/link-checker.html">suspicious link checker</a>. It reads the address without opening it.</li>
      <li id="suspicious-email"><strong>Who really sent this email?</strong> Paste the full headers into the <a href="/email-header-analyzer.html">email header analyzer</a>.</li>
      <li id="photo-metadata"><strong>Does my photo reveal where I live?</strong> Check and remove GPS and device details with the <a href="/exif-viewer.html">photo metadata viewer</a>. The file stays on your device.</li>
      <li id="domain-records"><strong>I manage a domain or IP.</strong> Use the <a href="/whois-lookup.html">WHOIS and RDAP lookup</a>, the <a href="/dns-lookup.html">DNS lookup</a> or the <a href="/#tool=ip">IP lookup</a>.</li>
    </ul>
  </section>
  <section>
    <h2>What is an OSINT tool and how does it work?</h2>
    <p>Open-source intelligence (OSINT) means using publicly available information to answer a question. Pick one question, run the tool that fits it, then check what the source actually says. A username check returns <strong>found</strong>, <strong>not found</strong> or <strong>unknown</strong>. Unknown means the site did not give a usable answer. The <a href="/guides/what-is-osint.html">OSINT workflow guide</a> shows the full process.</p>
  </section>
  <section>
    <h2>Comparing free OSINT tools: Web scanner vs CLI scripts</h2>
    <p>Choose a browser tool for a quick check, or a terminal tool if you want to inspect its settings and run it locally. Both can be wrong: in <a href="/blog/username-search-benchmark-research.html#http-200-username-evidence">MyRecon's recorded study</a>, one GitLab address loaded normally on 20 attempts although the official API found no account. Compare <a href="/vs/sherlock">MyRecon and Sherlock</a>, or see the <a href="/blog/best-free-osint-tools-for-investigators.html">best free OSINT tools by task</a>.</p>
  </section>
  <section>
    <h2>A beginner-friendly list of free OSINT websites</h2>
    <ul>
      <li><strong>Usernames:</strong> <a href="/username-checker.html">MyRecon username checker</a> and <a href="/whatsmyname-alternatives.html">WhatsMyName alternatives</a>.</li>
      <li><strong>Email breaches and passwords:</strong> <a href="/reverse-email-lookup.html">MyRecon reverse email lookup</a>, <a href="/vs/have-i-been-pwned.html">Have I Been Pwned</a> and <a href="https://haveibeenpwned.com/Passwords" target="_blank" rel="noopener noreferrer">Pwned Passwords</a>.</li>
      <li><strong>Domains, DNS and IP:</strong> <a href="/#tool=domain">MyRecon RDAP lookup</a> and <a href="https://lookup.icann.org/" target="_blank" rel="noopener noreferrer">ICANN Lookup</a>.</li>
      <li><strong>Learning the basics:</strong> <a href="/blog/free-osint-tools-for-beginners.html">beginner OSINT workflow</a>.</li>
    </ul>
  </section>
  <section>
    <h2>More OSINT guides and tools</h2>
    <ul class="link-columns">
      <li><a href="/digital-footprint-checker.html">Digital footprint checker</a></li>
      <li><a href="/deep-search.html">Deep Search: public activity &amp; mentions</a></li>
      <li><a href="/osint-cheat-sheet.html">OSINT cheat sheet &amp; Google dorks</a></li>
      <li><a href="/osint-glossary.html">OSINT glossary</a></li>
      <li><a href="/guides/questions-answered.html">OSINT and privacy questions</a></li>
      <li><a href="/blog/best-username-search-tools.html">Username search tools compared</a></li>
      <li><a href="/find/github-profile">GitHub user search guide</a></li>
      <li><a href="/blog/instagram-username-search.html">Instagram username search guide</a></li>
      <li><a href="/guides/build-a-breach-monitor.html">Build a breach monitor</a></li>
      <li><a href="/guides/photo-metadata-exif.html">EXIF and photo metadata guide</a></li>
      <li><a href="/guides/read-an-email-header.html">How to read an email header</a></li>
      <li><a href="/services.html">Footprint removal service</a></li>
    </ul>
  </section>
  <section>
    <h2>Frequently asked questions about free OSINT tools</h2>
    <div class="faq">${osintQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>
  <section>
    <h2>Ethical OSINT research and guidelines</h2>
    <p>MyRecon only reads publicly available pages and records. Never use these tools for harassment, stalking or illegal access. Read our <a href="/terms.html">terms of use</a>, <a href="/privacy.html">privacy policy</a> and <a href="/about.html#editorial-method">editorial method</a>. Updated <time datetime="2026-12-22">22 December 2026</time>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'Free OSINT Tools Online: No Install Required | MyRecon',
  description: 'Free OSINT tools online with no install: search usernames across 560+ sites, check email breaches, inspect suspicious links, and run DNS or WHOIS lookups.',
  url: `${site}/free-osint-tool.html`,
  outFileName: 'free-osint-tool.html',
  modifiedAt: '2026-12-22',
  crumbLabel: 'Free OSINT tool',
  questions: osintQuestions,
  bodyHtml: osintBody,
});

// 3. Digital footprint checker discovery page
const footprintQuestions = [
  ['Can I check my digital footprint by email?', 'An email breach check can identify exposure in supported breach sources. It does not list every account registered to an address or prove that an account is currently active. Combine it with your own signup emails, saved passwords and username checks.'],
  ['Can I completely clear my digital footprint?', 'You can reduce public exposure by deleting accounts, removing published details and requesting eligible removals. You cannot guarantee complete erasure of backups, archived copies or third-party records. Verify each removal at its source and check again later.'],
  ['What is a digital footprint checker?', 'A digital footprint checker helps you review parts of your online exposure. MyRecon can find public username profile leads and check an email against supported breach sources. Results may be incomplete, so verify matches and review your own account records.'],
  ['How do I check my digital footprint for free?', 'Choose a username check for public profile leads or an email check for supported breach exposure. Free guest Quick username scans cover 100 platforms with limited visible results; Standard scans require sign-in. Review current plan limits and verify each result at its source.'],
  ['What is the difference between active and passive digital footprints?', 'An active digital footprint consists of data you intentionally post online, such as social media posts, public profiles, and forum discussions. A passive digital footprint includes data collected about you without your direct action, such as data broker listings, breach corpora, and server logs. MyRecon checks supported public profiles and breach sources; it cannot audit every passive record or server log.'],
  ['How can I clean up or reduce my digital footprint?', 'Start by reviewing public profile leads and supported email breach results with MyRecon, then confirm your own accounts using saved logins and signup messages. Delete dormant accounts, request opt-outs from people-search data brokers, enable two-factor authentication on critical services, and replace breached passwords. Follow our digital footprint reduction guide for step-by-step instructions.'],
  ['Does a digital footprint check affect my credit score or alert anyone?', 'MyRecon checks supported public sources and breach data; it is not a credit check. Requests can be logged by source services, so do not assume research is invisible. It does not grant access to private accounts.'],
];

const footprintBody = fs.readFileSync(path.join(root, 'content/discovery/digital-footprint-checker.html'), 'utf8')
  .replace('<!-- faq -->', footprintQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join(''));

buildDiscoveryPage({
  title: 'Free Digital Footprint Checker & Online Scan | MyRecon',
  description: 'Free digital footprint checker and online presence scan. Check usernames, email breaches, and dox exposure in seconds, then prioritize cleanup steps.',
  keywords: 'digital footprint checker, free digital footprint checker, digital footprint audit, online presence checker, check digital footprint free, personal privacy audit, footprint cleanup checklist',
  url: `${site}/digital-footprint-checker.html`,
  outFileName: 'digital-footprint-checker.html',
  crumbLabel: 'Digital footprint checker',
  questions: footprintQuestions,
  bodyHtml: footprintBody,
    modifiedAt: '2026-12-22',
});

// 4. Reverse username lookup discovery page
const lookupQuestions = [
  ['What is a reverse username lookup?', 'A reverse username lookup checks supported public sources for a handle you already know. It can return candidate links to public profiles for you to review.'],
  ['Is reverse username lookup free on MyRecon?', 'Guest Quick checks cover 100 supported platforms and show up to five full result cards plus Instagram when available, without a login. A free account includes three Standard username searches per day across 560+ supported platforms, with complete result cards.'],
  ['How does reverse username search differ from searching Google?', 'Google returns pages it has indexed. A reverse username lookup checks supported public sources directly, and some sources may block requests or give an unclear response.'],
  ['Why can reverse username search produce false positives?', 'A source can return HTTP 200 for a generic page or an error message. Open a source and check that it actually identifies the exact handle. If a source is blocked or ambiguous, keep the result unresolved.'],
  ['Can a reverse username search prove who owns an account?', 'A shared handle can belong to different people. For your own accounts, confirm access through the platform. For other authorized work, look for owner-published links or another independent source before connecting profiles.'],
];

// A real, dated reverse lookup for one public handle, taken from the latest scheduled benchmark run.
function octocatSampleSection() {
  let run;
  try { run = JSON.parse(fs.readFileSync(path.join(root, 'data/benchmarks.json'), 'utf8')).latest; } catch { return ''; }
  const checks = run && Array.isArray(run.checks) ? run.checks.filter((c) => c.username === 'octocat' && c.myrecon && c.reference) : [];
  if (!checks.length) return '';
  const when = new Date(run.started_at_utc).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const label = (v) => ({ found: 'Found', not_found: 'Not found', unknown: 'Unknown' }[v] || v);
  const rows = checks.map((c) => `<tr><th scope="row">${c.platform}</th><td>${label(c.myrecon.verdict)}</td><td>${label(c.reference.verdict)}</td><td><code>${c.reference.source_url.replace(/^https:\/\//, '')}</code></td></tr>`).join('');
  const found = checks.filter((c) => c.reference.verdict === 'found').map((c) => c.platform);
  const absent = checks.filter((c) => c.reference.verdict === 'not_found').map((c) => c.platform);
  const verdicts = [];
  if (found.length) verdicts.push(`The official APIs confirmed public profiles on ${new Intl.ListFormat('en').format(found)}.`);
  if (absent.length) verdicts.push(`The reference check found no matching profile on ${new Intl.ListFormat('en').format(absent)}.`);
  return `  <section id="sample-result"><h2>What does a reverse username result look like?</h2>
    <p>On ${when}, MyRecon checked the public handle <code>octocat</code> on ${checks.length} platforms. ${verdicts.join(' ')} The test measured whether a profile existed, not who controls it.</p>
    <details class="fold"><summary>See the recorded checks</summary>
    <div class="discovery-table-wrap" tabindex="0" role="region" aria-label="Recorded reverse lookup and API results"><table><caption>Reverse lookup for octocat, ${when}, compared with each platform's official API</caption><thead><tr><th scope="col">Platform</th><th scope="col">MyRecon verdict</th><th scope="col">Official API verdict</th><th scope="col">Reference source</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p><a href="/data/benchmarks.json">Download the dated checks</a> or see the <a href="/username-checker.html#daily-benchmark">full daily benchmark</a>.</p>
    </details>
  </section>`;
}

const lookupBody = `<main id="main" class="container prose discovery-page">
  <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <span aria-current="page">Reverse username lookup</span></nav>
  <h1>MyRecon free reverse username search and lookup for public profiles</h1>
  <p class="sub">Start with a handle you know or paste an Instagram, TikTok or GitHub profile link. MyRecon reads the handle and looks for public profiles using it. Open the original pages to check each match.</p>
  <p>For example, paste <code>github.com/octocat</code> to search for <code>octocat</code>. <a href="#can-you-paste-a-profile-link-instead-of">See accepted profile link formats</a>.</p>
  <username-search-input sample="octocat"></username-search-input>
  <p class="discovery-note">Guest Quick covers 100 supported platforms and shows up to five full result cards plus Instagram when available. A free account includes three Standard searches a day across 560+ supported platforms. <a href="/pricing">See current plans.</a></p>
  <p><a href="/videos/reverse-username-search.html">Watch the 32-second walkthrough</a>.</p>
  <section class="page-summary" id="summary" aria-label="Summary">
    <p><strong>In short:</strong> a reverse username search starts with a handle or profile link and finds other public profiles that use the same name. MyRecon checks 100 sites as a guest and 560+ with a free account. It is useful for finding your own old accounts. The same name can belong to different people, so confirm each match before acting on it.</p>
  </section>
${octocatSampleSection()}
  <section>
    <h2>How to do a reverse username search</h2>
    <ol>
      <li><strong>Enter a username or profile link.</strong> Use a handle you own or have permission to review.</li>
      <li><strong>Choose a scan.</strong> Quick covers 100 platforms. Sign in for Standard, which covers 560+.</li>
      <li><strong>Read each label.</strong> A blocked site is marked unknown, which is not the same as no account.</li>
      <li><strong>Verify at the source.</strong> Look for a link the owner published, such as two profiles that point to the same website. A copied photo or similar display name is only a clue. See <a href="/guides/verify-osint-account-matches">how to verify an account match</a>.</li>
    </ol>
    <p>If all you have is a numeric Discord user ID, use the <a href="/discord-id-lookup.html">Discord ID lookup</a>.</p>
  </section>
  <section>
    <h2 id="can-you-paste-a-profile-link-instead-of">Can you paste a profile link instead of a username?</h2>
    <p>Yes, for Instagram, TikTok and GitHub. Paste the full profile address, such as <code>instagram.com/example.name</code>, <code>tiktok.com/@example.name</code> or <code>github.com/example-name</code>. Share parameters are ignored. Links to posts, videos and repositories do not work. For other sites, type the handle shown on the profile.</p>
  </section>
  <section>
    <h2 id="overcoming-false-positives-the-synthetic-control-advantage">Why a username result can be unconfirmed</h2>
    <p>A page can load normally and still show a sign-in screen or a "not found" message. Under <a href="https://www.rfc-editor.org/info/rfc9110/" target="_blank" rel="noopener noreferrer">RFC 9110</a>, a 200 OK status only confirms that the server answered. In <a href="/blog/username-search-benchmark-research.html#http-200-username-evidence">MyRecon's recorded checks</a>, one GitLab address returned 200 in 20 observations although the official API found no account.</p>
  </section>
  <section>
    <h2 id="old-profile-link-after-rename">What happens to my old profile link after I change my username?</h2>
    <p>It can stop working or later show a different account, so copy your current address from account settings and update old links.</p>
    <ul>
      <li><strong>GitHub:</strong> the old profile address can return 404, while repository links usually redirect. <a href="https://docs.github.com/en/account-and-profile/concepts/username-changes">GitHub's username change rules</a></li>
      <li><strong>X:</strong> under its standard rename flow, someone else can claim the old handle immediately. <a href="https://help.x.com/en/managing-your-account/change-x-handle">X's username change rules</a></li>
    </ul>
    <p>If the old address still appears in search under your name, <a href="/blog/account-deletion-vs-deactivation.html#deleted-account-still-in-search">check where the search result gets its information</a>.</p>
  </section>
  <section>
    <h2>Related tools and guides</h2>
    <ul class="link-columns">
      <li><a href="/username-checker.html">Username checker</a></li>
      <li><a href="/digital-footprint-checker.html">Digital footprint checker</a></li>
      <li><a href="/free-osint-tool.html">Free OSINT tools</a></li>
      <li><a href="/deep-search.html">Deep Search: comments and mentions</a></li>
      <li><a href="/username-sweep-vs-deep-search.html">Username Sweep vs Deep Search</a></li>
      <li><a href="/blog/best-username-search-tools.html">Best username search tools</a></li>
      <li><a href="/vs/sherlock">MyRecon vs Sherlock</a></li>
      <li><a href="/guides/people-search-apps-what-they-find.html">What people-search apps find</a></li>
      <li><a href="/guides/reverse-gamertag-lookup.html">Reverse gamertag lookup</a></li>
      <li><a href="/guides/reddit-username-lookup.html">Reddit username lookup</a></li>
      <li><a href="/guides/telegram-username-search.html">Telegram username search</a></li>
    </ul>
  </section>
  <section>
    <h2>Frequently asked questions</h2>
    <div class="faq">${lookupQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>
  <section>
    <h2>Ethical investigation guidelines</h2>
    <p>Use this tool for your own privacy checks and authorized security work. MyRecon reads public pages only and does not bypass private account settings. See our <a href="/terms.html">terms of use</a> and <a href="/privacy.html">privacy policy</a>. Updated <time datetime="2026-12-22">22 December 2026</time>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'Reverse Username Search & Lookup (Free) | MyRecon',
  description: 'Run a free reverse username search and lookup across 100 sites as a guest or 560+ signed in. Paste a handle or profile URL and verify each lead.',
  url: `${site}/reverse-username-lookup.html`,
  outFileName: 'reverse-username-lookup.html',
  modifiedAt: '2026-12-22',
  crumbLabel: 'Reverse username lookup',
  questions: lookupQuestions,
  bodyHtml: lookupBody,
});

// 8. Reverse email lookup (24 Nov 2026). The Email tool already ran free for
// every visitor but had no page of its own; this is that page, with the
// lookup form first. Every claim below must match backend/services/email.py,
// modules/email_lookup.py and modules/registered_accounts.py.
const emailQuestions = [
  ['Is the reverse email lookup free?', 'Yes. Email lookups are free for every visitor and need no account. They do not use the username scan allowance, and MyRecon does not save the address to an account history.'],
  ['What does a reverse email lookup show?', 'The lookup shows reported breaches, exposed data categories, linked-account signals across 60+ tested services, public profile leads and the status of each checked source. Uncheck the linked-accounts option for a breach-only lookup. Each result names its source.'],
  ['Does the person who owns the email get notified?', 'Breach and public-profile checks do not contact the address. The linked-account checks send the address to each service they test without triggering password-reset or sign-up emails, and you can uncheck the option for a breach-only lookup.'],
  ['Can it tell me who owns an email address?', 'Not by itself. A public profile, a breach record or a registration signal is a lead about the address, not proof of identity. Confirm anything important with an independent source before you rely on it.'],
  ['Why does an address with no results still matter?', 'No result means the sources checked had nothing they could report. It does not prove the address was never breached or never used to sign up somewhere. Some services block automated checks, and those are shown as unresolved, not as clean.'],
];

const emailBody = `<main id="main" class="container prose discovery-page">
  <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <span aria-current="page">Reverse email lookup</span></nav>
  <h1>Reverse email lookup: find accounts and breaches linked to an email</h1>
  <p class="sub">Check an email address you own for reported data breaches and linked accounts across 60+ tested services. The free lookup shows exposed data categories, matched platforms and which sources completed the check. Uncheck linked-account checks for a breach-only lookup. No sign-in required.</p>
  <username-search-input tool="email"></username-search-input>
  <p class="discovery-note">The lookup opens in the MyRecon tool. Linked-account checks are on by default; uncheck the option for a breach-only lookup. MyRecon sends the address to the sources needed for the selected checks and keeps it out of account history.</p>
  <section class="page-summary" id="summary" aria-label="Summary">
    <p><strong>In short:</strong> a reverse email lookup starts with an address and shows the known data breaches it appears in, the kinds of data exposed and the services where it may have an account. MyRecon's lookup is free and needs no sign-in. It does not reveal who owns an address, and a source that could not be checked is listed as unresolved.</p>
  </section>
  <section>
    <h2 id="breach-results">What does my email breach check result mean?</h2>
    <div class="discovery-table-wrap" tabindex="0" role="region" aria-label="Email breach result labels and what to do">
      <table>
        <caption>Read the breach verdict and source coverage together</caption>
        <thead><tr><th scope="col">What the result says</th><th scope="col">What to check next</th></tr></thead>
        <tbody>
          <tr><th scope="row">Breach exposure detected</th><td>Review the named incident and the exposed data. If passwords were exposed, change that password everywhere you reused it.</td></tr>
          <tr><th scope="row">No match in checked sources</th><td>The sources that answered had no report for this exact address. Check any aliases you use separately.</td></tr>
          <tr><th scope="row">Breach check incomplete</th><td>Some sources did not answer. Retry those later.</td></tr>
          <tr><th scope="row">Breach check unavailable</th><td>No source completed. Retry later or check with a breach provider directly.</td></tr>
        </tbody>
      </table>
    </div>
    <p>After a match, turn on two-factor sign-in and close accounts you no longer use. The <a href="/guides/check-email-data-breach.html">email breach guide</a> walks through each step and includes a <a href="/guides/check-email-data-breach.html#observed-demo">recorded result</a>.</p>
  </section>
  <section>
    <h2 id="what-the-lookup-checks">What the email lookup checks</h2>
    <dl>
      <dt><strong>Reported breaches</strong></dt>
      <dd>The address is checked against <a href="https://leakcheck.io/" target="_blank" rel="noopener noreferrer">LeakCheck</a> and <a href="https://xposedornot.com/" target="_blank" rel="noopener noreferrer">XposedOrNot</a>. You see each named breach, its date where given, and the types of data exposed. Combined lists of old credentials are counted separately.</dd>
      <dt><strong>Public profiles for the exact address</strong></dt>
      <dd>With linked-account checks enabled, results can include a public <a href="https://docs.gravatar.com/json/" target="_blank" rel="noopener noreferrer">Gravatar profile</a>, public GitHub commits found through the <a href="https://docs.github.com/en/rest/users/users" target="_blank" rel="noopener noreferrer">GitHub REST API</a>, and verified keys on <a href="https://keys.openpgp.org/about/" target="_blank" rel="noopener noreferrer">keys.openpgp.org</a>. The owner of the address chose to publish these.</dd>
      <dt><strong>Linked-account checks (on by default, opt-out available)</strong></dt>
      <dd>With "Check linked accounts" enabled (on by default), the lookup checks 60+ tested services, among them Spotify, X, Microsoft, Adobe, Canva, Pinterest and GitHub. It sends the address to every service it tests, so uncheck it if you only want breach results.</dd>
    </dl>
    <p>Breaches that <a href="https://haveibeenpwned.com/API/v3" target="_blank" rel="noopener noreferrer">Have I Been Pwned</a> marks as sensitive, such as dating or adult sites, are never listed against an address.</p>
  </section>
  <section>
    <h2 id="holehe-online">Holehe online, without installing Python</h2>
    <p><a href="https://github.com/megadose/holehe" target="_blank" rel="noopener noreferrer">Holehe</a> is an open-source Python tool that checks whether an email address is registered on a service by reading how its sign-up or password-reset screen answers. The linked-account option runs a pinned copy on MyRecon's server beside MyRecon's own checks, 60 in total. Answers are shown as registered, no signal or could not check. Each tested service receives the address.</p>
    <details class="fold" id="holehe-services-skipped"><summary>Which Holehe checks does MyRecon skip, and why?</summary>
    <p>Most of them. MyRecon pins Holehe at <a href="https://github.com/megadose/holehe/tree/14da70f" target="_blank" rel="noopener noreferrer">commit 14da70f</a>, which has 123 service modules, and tested every one on 8 December 2026. A check stays on only if it can answer and never says "registered" for a random address. 19 passed.</p>
    <div class="discovery-table-wrap"><table><caption>Holehe modules in MyRecon's pinned catalogue, by outcome (tested 8 December 2026)</caption><thead><tr><th scope="col">Outcome</th><th scope="col">Modules</th></tr></thead><tbody><tr><th scope="row">Run: answered correctly in testing</th><td>19</td></tr><tr><th scope="row">Replaced by a MyRecon check for the same service</th><td>10</td></tr><tr><th scope="row">Skipped for safety: the check starts a password reset or sign-up, or MyRecon's guard stops it on every run</th><td>17</td></tr><tr><th scope="row">Skipped: adult site, never reported (anyone can type an address)</th><td>5</td></tr><tr><th scope="row">Skipped: the service blocks automated checks or no longer answers</th><td>64</td></tr><tr><th scope="row">Skipped: answered "no account" even for widely registered addresses</th><td>8</td></tr><tr><th scope="row">Total</th><td>123</td></tr></tbody></table></div>
    <p>The safety skips include Discord, Mail.ru, Samsung, Tumblr, Xing and Yahoo, because their checks can send the address owner an email or create a pending account. A "no signal" never covers a skipped service.</p>
    </details>
  </section>
  <section>
    <h2 id="what-this-lookup-does-not-do">What does this email lookup not do?</h2>
    <ul>
      <li><strong>It does not name the owner.</strong> A breach record or registration signal says the address was used somewhere, not by whom. It cannot find a phone number, home address or private mail.</li>
      <li><strong>It cannot prove absence.</strong> Services block or limit automated checks. Those are counted as unresolved, never as "no account".</li>
      <li><strong>It does not check passwords or mail settings.</strong> For those, <a href="/#tool">open the toolbox</a> and select Password, or use <a href="/#tool=dns">DNS inspection</a> for a domain you manage.</li>
    </ul>
    <p>Got a verification email you did not request? Follow the <a href="/blog/someone-used-my-email-to-create-an-account.html">guide to unexpected sign-up emails</a>.</p>
  </section>
  <section>
    <h2 id="google-reviews-by-email">Find Google reviews by email</h2>
    <p><a href="/deep-search.html">Deep Search</a> takes an exact email and asks a public Google source for a Google Maps contributor profile, then collects any public reviews that come back. Guests can preview one finding; an eligible paid account unlocks the full results. No result does not prove that the address has no Google account.</p>
  </section>
  <section>
    <h2 id="related-tools">Related tools and comparisons</h2>
    <ul class="link-columns">
      <li><a href="/blog/best-email-osint-tools.html">Email OSINT tools compared</a></li>
      <li><a href="/blog/best-data-breach-checkers.html">Breach checkers compared</a></li>
      <li><a href="/reverse-username-lookup.html">Reverse username lookup</a></li>
      <li><a href="/digital-footprint-checker.html">Digital footprint checker</a></li>
      <li><a href="/blog/password-still-breached-after-change.html">Why an old password still shows as breached</a></li>
      <li><a href="/guides/spf-dkim-dmarc-explained.html">SPF, DKIM and DMARC explained</a></li>
    </ul>
  </section>
  <section>
    <h2>Frequently asked questions</h2>
    <div class="faq">${emailQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>
  <section>
    <h2>Using email lookups responsibly</h2>
    <p>Look up your own addresses, or addresses you are authorized to review. Do not use the results to harass, track or impersonate anyone. Read the <a href="/terms.html">terms of use</a>, <a href="/privacy.html">privacy policy</a> and <a href="/about.html#editorial-method">editorial method</a>. Updated <time datetime="2026-12-22">22 December 2026</time>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'Free Reverse Email Lookup & OSINT Search | MyRecon',
  description: 'Free reverse email lookup and email OSINT search with no sign-up. Check data breaches, find old email accounts, and review public linked-account signals.',
  url: `${site}/reverse-email-lookup.html`,
  outFileName: 'reverse-email-lookup.html',
  modifiedAt: '2026-12-22',
  crumbLabel: 'Reverse email lookup',
  questions: emailQuestions,
  bodyHtml: emailBody,
  webApplication: {
    '@type': 'WebApplication',
    name: 'MyRecon reverse email lookup',
    url: `${site}/reverse-email-lookup.html`,
    applicationCategory: 'SecurityApplication',
    operatingSystem: 'Any',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  },
});

// 9. Discord ID lookup (added 2026-11-28). "discord id lookup" is 10K-100K
// searches a month worldwide in Keyword Planner (28 Nov 2026), low competition,
// and the results are single-purpose tools. Everything is decoded in the
// browser by assets/js/discord-id-lookup.js. The public name, avatar and
// badges come from /api/discord/user/<id> (backend/services/discord_lookup.py),
// which needs DISCORD_BOT_TOKEN on Render. Never claim anything private.
const discordQuestions = [
  ['Can I find a Discord user by ID?', 'Yes, for the public profile. Paste a user ID and the lookup shows the current username, display name, avatar, banner and public badges that Discord returns for that ID, plus the creation date decoded from the number. It cannot show an email address, phone number, IP address or location, because Discord does not give those out.'],
  ['How do I tell how old a Discord account is?', 'Copy the user ID with Developer Mode switched on and paste it into the lookup. The first 42 bits of the ID are the creation time, so the result is exact to the millisecond and the account cannot change it.'],
  ['Does a Discord ID ever change?', 'No. Usernames, display names, server nicknames and avatars can all change, but the ID stays the same for the life of the account, server, channel or message.'],
  ['Is it safe to share a Discord ID?', 'A Discord ID is a public identifier. On its own it lets anyone decode the creation timestamp and look up the public profile fields Discord returns for that ID (current username, display name, avatar, banner and public badges), but it cannot reveal your email, phone number, IP address or server list. Share it with Discord or server moderators when reporting abuse, and avoid pairing it with private contact details in public posts.'],
  ['Can this tool see deleted accounts or private servers?', 'For user IDs, MyRecon queries Discord\'s documented Get User API endpoint and decodes the Snowflake timestamp locally. If Discord returns no user for an ID, the number belongs to a server, channel or message, or the user account has been deleted. It cannot see inside private servers, read messages, or explain why an account was banned or removed.'],
];

const discordBody = `<main id="main" class="container prose discovery-page">
  <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <span aria-current="page">Discord ID lookup</span></nav>
  <h1>Discord ID lookup: decode any user, server or message ID</h1>
  <p class="sub">Paste a Discord ID, a mention such as &lt;@175928847299117063&gt;, or a message link. You get the exact creation date, the account age, timestamp codes you can paste into Discord and, for user IDs, the public name and avatar. The date is decoded in your browser; for the profile, only the ID is sent to MyRecon, which asks Discord.</p>
  <form id="discord-lookup-form" class="discord-lookup" autocomplete="off">
    <label for="discord-lookup-input">Discord ID, mention or link</label>
    <input id="discord-lookup-input" inputmode="text" spellcheck="false" placeholder="175928847299117063">
    <details class="discord-compare-toggle">
      <summary>Compare with a second ID (spot a newer copycat account)</summary>
      <label for="discord-lookup-compare">Second Discord ID</label>
      <input id="discord-lookup-compare" inputmode="text" spellcheck="false" placeholder="Another user ID">
    </details>
    <button type="submit" class="btn btn-primary">Look up ID</button>
  </form>
  <div id="discord-lookup-result" aria-live="polite"></div>
  <p class="discovery-note">Try Discord's own documented example, 175928847299117063. It decodes to 30 April 2016, 11:18:25.796 UTC.</p>

  <section>
    <h2>What a Discord ID lookup shows</h2>
    <ul>
      <li><strong>Public profile.</strong> Current username, display name, avatar, banner and public badges, as Discord returns them for a user ID.</li>
      <li><strong>Creation date and time.</strong> Exact to the millisecond, in UTC and in your own time zone.</li>
      <li><strong>Account age.</strong> How many years, months and days ago the account, server, channel or message was created.</li>
      <li><strong>Timestamp codes.</strong> All nine &lt;t:unix:style&gt; formats, ready to copy into a Discord message.</li>
      <li><strong>Default avatar.</strong> Which of Discord's six default avatars a user on the new username system gets if they have not uploaded a picture.</li>
      <li><strong>Which of two accounts is older.</strong> Paste a second ID to compare, which is the quickest check against an impersonator.</li>
    </ul>
    <p>It does not show an email address, phone number, IP address, location or server list. None of those are in the ID, and Discord's API does not give them to anyone looking up a user. A site that promises them from an ID alone is not telling the truth.</p>
    <p>The profile is fetched with Discord's documented "Get User" request through a MyRecon bot account. If Discord says no user has that ID, the number is a server, channel or message ID, or the account was deleted.</p>
  </section>

  <section>
    <h2>What you can paste</h2>
    <p>The lookup reads the ID out of the common forms people copy from Discord:</p>
    <ul>
      <li>A bare ID, 17 to 20 digits for anything created in recent years.</li>
      <li>A user mention, <code>&lt;@ID&gt;</code>, or the older <code>&lt;@!ID&gt;</code> form.</li>
      <li>A role <code>&lt;@&amp;ID&gt;</code>, channel <code>&lt;#ID&gt;</code> or custom emoji <code>&lt;:name:ID&gt;</code>.</li>
      <li>A message link, <code>discord.com/channels/server/channel/message</code>. The server, channel and message are decoded separately.</li>
      <li>A profile link, <code>discord.com/users/ID</code>.</li>
    </ul>
    <p>To copy an ID inside Discord, switch on Developer Mode in the app's Advanced settings, then use Copy User ID, Copy Server ID or Copy Message Link from the right-click or long-press menu. The <a href="/guides/discord-id-creation-date.html">Discord ID creation date guide</a> walks through the menus on desktop and mobile.</p>
  </section>

  <section>
    <h2>How the date is worked out</h2>
    <p>Discord IDs are 64-bit "snowflakes". Discord's developer reference documents the layout: bits 63 to 22 hold milliseconds since the Discord epoch, 1420070400000 (the first second of 2015), and the low 22 bits hold an internal worker ID, process ID and counter. The creation time is <code>(id &gt;&gt; 22) + 1420070400000</code>.</p>
    <p>The tool does that shift with JavaScript's BigInt. Ordinary numbers in a spreadsheet or in JavaScript lose the last digits of an 18-digit integer, which is why some quick converters are off by a few seconds.</p>
  </section>

  <section>
    <h2>Using account age to check an impersonator</h2>
    <p>Copycat accounts take a real person's name and picture, then message their friends or community. They cannot copy the ID. Put the real account's ID in the first box and the suspicious one in the second: if the real account dates from 2019 and the other from last Tuesday, you have your answer, and the ages go straight into your report to the server's moderators or to Discord.</p>
    <p>Age is a signal, not proof. An old account can be stolen and a new one can be genuine, for example when someone has just lost access to their old login. For a full method, see <a href="/guides/identify-impersonation-accounts">how to identify impersonation accounts</a> and <a href="/blog/report-social-media-impersonation.html">how to report impersonation</a>.</p>
  </section>

  <section>
    <h2>Discord timestamp codes</h2>
    <p>Discord turns <code>&lt;t:UNIX:STYLE&gt;</code> into a date shown in each reader's own time zone. The Unix time is in seconds. Styles from Discord's message formatting reference:</p>
    <div class="discovery-table-wrap" tabindex="0" role="region" aria-label="Discord timestamp styles">
    <table>
      <caption>Timestamp styles as listed by Discord</caption>
      <thead><tr><th>Style</th><th>Example display</th></tr></thead>
      <tbody>
        <tr><td><code>t</code></td><td>16:20</td></tr>
        <tr><td><code>T</code></td><td>16:20:30</td></tr>
        <tr><td><code>d</code></td><td>20/04/2021</td></tr>
        <tr><td><code>D</code></td><td>April 20, 2021</td></tr>
        <tr><td><code>f</code> (default)</td><td>April 20, 2021 at 16:20</td></tr>
        <tr><td><code>F</code></td><td>Tuesday, April 20, 2021 at 16:20</td></tr>
        <tr><td><code>s</code></td><td>20/04/2021, 16:20</td></tr>
        <tr><td><code>S</code></td><td>20/04/2021, 16:20:30</td></tr>
        <tr><td><code>R</code></td><td>4 years ago</td></tr>
      </tbody>
    </table>
    </div>
  </section>

  <section>
    <h2>Looking for a person rather than an ID?</h2>
    <p>If you know a handle rather than a number, a <a href="/reverse-username-lookup.html">reverse username lookup</a> checks where the same name appears across 560+ public platforms. Discord does not publish user profiles to the open web, so the <a href="/find/discord-user">Discord user lookup page</a> explains what can and cannot be found from a username.</p>
  </section>

  <section>
    <h2>Discord ID lookup questions</h2>
    <div class="faq">${discordQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>

  <section>
    <h2>Sources</h2>
    <ul>
      <li><a href="https://docs.discord.com/developers/reference" target="_blank" rel="noopener noreferrer">Discord Developer Documentation: API Reference</a> (Snowflakes, Discord epoch 1420070400000, mention formats, message timestamp styles and image formatting; checked <time datetime="2026-11-28">28 November 2026</time>).</li>
      <li><a href="https://docs.discord.com/developers/resources/user" target="_blank" rel="noopener noreferrer">Discord Developer Documentation: User Resource</a> (Get User endpoint, public user fields and user flags; checked <time datetime="2026-11-28">28 November 2026</time>).</li>
    </ul>
    <p>Updated <time datetime="2026-11-28">28 November 2026</time>. Read our <a href="/about.html#editorial-method">editorial method</a>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'Discord Account Age Checker & ID Lookup (Free) | MyRecon',
  description: 'Free Discord account age checker and ID lookup. Paste a numeric user, server, or message ID to decode its exact creation date, avatar, and public badges.',
  url: `${site}/discord-id-lookup.html`,
  outFileName: 'discord-id-lookup.html',
  modifiedAt: '2026-11-28',
  crumbLabel: 'Discord ID lookup',
  questions: discordQuestions,
  bodyHtml: discordBody,
  webApplication: {
    '@type': 'WebApplication',
    name: 'MyRecon Discord ID lookup',
    url: `${site}/discord-id-lookup.html`,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  },
});

// 10. Email header analyzer (added 2026-12-01). Keyword Planner, all
// locations, 1 Dec 2026: "email header analyzer" 10K-100K a month, "email
// header analysis" and "check email headers" 1K-10K, low competition.
// Parsing happens in the browser (assets/js/email-header-analyzer.js); the
// script has no network calls. Gmail and Outlook steps were read from their
// help pages on 1 Dec 2026. Do not add steps for other clients unverified.
const headerQuestions = [
  ['How do I check if an email is spoofed?', 'Paste the full headers into the analyzer and read the DMARC result your own provider wrote in the Authentication-Results header. A DMARC pass means the From domain was authenticated by SPF or DKIM for that same domain. A DMARC fail means the message claims a domain it could not prove.'],
  ['Is it safe to paste email headers into this tool?', 'The headers are read by JavaScript in your browser tab and are not sent to MyRecon or anyone else. Headers do contain your own address and your provider\'s server names, so be careful pasting them into tools that upload what you paste.'],
  ['Can email headers show the sender\'s IP address?', 'Sometimes. The Received line written when the sending server connected usually records that server\'s IP address. Large webmail services often record only their own servers, so the IP you see may belong to the provider, not to the person.'],
  ['Why does SPF pass but DMARC fail?', 'SPF checks the bounce address (Return-Path), not the From address you see. A scammer can pass SPF for their own sending domain while the From line shows someone else. DMARC fails because the passing domain does not match the From domain.'],
  ['Which Received line can I trust?', 'Read from the top down. The top lines were added by your own provider and cannot be forged by the sender. Once you reach a server you do not recognise, treat that line and everything below it as unverified, because a sender can write fake Received lines before sending.'],
];

const headerBody = `<main id="main" class="container prose discovery-page">
  <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <span aria-current="page">Email header analyzer</span></nav>
  <h1>Email header analyzer: check SPF, DKIM, DMARC and the delivery path</h1>
  <p class="sub">Paste the full headers of a suspicious email. You get the authentication results your provider recorded, whether the domains line up, the path the message took with the delay at each hop, and the signs of spoofing worth acting on. Everything is read in your browser; nothing you paste is sent anywhere.</p>
  <form id="header-analyzer-form" class="tool-form" autocomplete="off">
    <label for="header-analyzer-input">Email headers or full message source</label>
    <textarea id="header-analyzer-input" rows="10" spellcheck="false" placeholder="Delivered-To: you@example.org&#10;Received: from ...&#10;Authentication-Results: ..."></textarea>
    <div class="tool-form__actions">
      <button type="submit" class="btn btn-primary">Analyze headers</button>
      <button type="button" class="btn btn-ghost" id="header-analyzer-sample">Load a spoofed example</button>
      <button type="button" class="btn btn-ghost" id="header-analyzer-clear">Clear</button>
    </div>
  </form>
  <div id="header-analyzer-result" aria-live="polite"></div>
  <p class="discovery-note">The example is made up, with reserved example domains and documentation IP addresses. It shows a common pattern: SPF and DKIM pass for a bulk-mail domain while DMARC fails for the bank named in From.</p>

  <section>
    <h2>How to copy the full headers</h2>
    <p>Your mail app shows a short summary. The analyzer needs the full header block, which every provider keeps.</p>
    <ul>
      <li><strong>Gmail on a computer.</strong> Open the message, then next to Reply click More and Show original. Use Copy to clipboard on the page that opens.</li>
      <li><strong>Outlook on the web, Outlook.com and new Outlook.</strong> Open the message, select More actions at the top, then View and View message details.</li>
      <li><strong>Classic Outlook for Windows.</strong> Double-click the message so it opens in its own window, then File and Properties. The headers are in the Internet headers box.</li>
    </ul>
    <p>Copy from the original message in your own inbox. A forwarded copy carries the forwarder's headers, not the original sender's.</p>
  </section>

  <section>
    <h2>What the analyzer checks</h2>
    <ul>
      <li><strong>SPF, DKIM and DMARC results.</strong> Read from the top Authentication-Results header, the one your own provider added when it accepted the message. Lower copies can come from relays or from the sender, so they are listed but not trusted.</li>
      <li><strong>Domain alignment.</strong> The From domain compared with the Return-Path domain (what SPF checked) and with each DKIM signature's d= domain. DMARC passes only when one of them matches the From domain.</li>
      <li><strong>Display-name tricks.</strong> A display name that contains a different email address, such as "support@yourbank.example" shown in front of an unrelated real address.</li>
      <li><strong>Reply-To redirection.</strong> Replies that go to a different domain from the one in From. Normal for mailing lists and help desks, and also how invoice and payroll scams catch your answer.</li>
      <li><strong>Delivery path.</strong> Every Received line put in order, oldest first, with the connecting host, its IP addresses marked as public, private or reserved, and the time spent at each hop.</li>
    </ul>
  </section>

  <section>
    <h2>Reading the result</h2>
    <h3>DMARC is the line that answers "is this really from them?"</h3>
    <p>SPF checks the bounce address and DKIM checks whoever signed the message. Either can pass for a domain that has nothing to do with the name in From. DMARC ties them back to the From domain: a pass means that domain authorised the message. A fail on mail claiming to be from a bank, a delivery company or your employer is the strongest single warning a header can give.</p>
    <h3>A pass does not mean the message is honest</h3>
    <p>Authentication proves which domain sent the mail, not that the sender is trustworthy. Scammers register lookalike domains and set up SPF, DKIM and DMARC for them properly. Check the From domain letter by letter, and never use a link in the message to sign in. Open the site yourself.</p>
    <h3>Delays and odd timestamps</h3>
    <p>Gaps of several minutes between hops are usually queues or greylisting, not tampering. Timestamps that go backwards point to server clocks that disagree, or to lower Received lines that the sender wrote and that cannot be trusted.</p>
  </section>

  <section>
    <h2>What headers cannot tell you</h2>
    <p>Headers do not reveal who is behind an address, the person's location, or whether an attachment is safe. An IP address in a Received line is often a mail provider's server, not the sender's home connection, and even a real sender IP gives a network, not a person. If an email asks for money, a password or a code, verify through a channel you already trust before doing anything.</p>
    <p>For a step-by-step walk through the fields, read <a href="/guides/read-an-email-header.html">how to read an email header</a>. If the message was a password reset you did not ask for, see <a href="/guides/password-reset-email-you-didnt-request.html">what an unrequested reset email means</a>, and for wider warning signs, <a href="/guides/how-to-spot-phishing.html">how to spot phishing</a>.</p>
  </section>

  <section>
    <h2>Email header questions</h2>
    <div class="faq">${headerQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>

  <section>
    <h2>Sources</h2>
    <ul>
      <li><a href="https://www.rfc-editor.org/rfc/rfc5322" target="_blank" rel="noopener noreferrer">RFC 5322, Internet Message Format</a> (header fields and line folding).</li>
      <li><a href="https://www.rfc-editor.org/rfc/rfc5321#section-4.4" target="_blank" rel="noopener noreferrer">RFC 5321 section 4.4, Trace Information</a> (each server adds its Received line at the top).</li>
      <li><a href="https://www.rfc-editor.org/rfc/rfc8601" target="_blank" rel="noopener noreferrer">RFC 8601, Authentication-Results header</a>.</li>
      <li><a href="https://www.rfc-editor.org/rfc/rfc7489#section-3.1" target="_blank" rel="noopener noreferrer">RFC 7489 section 3.1, DMARC identifier alignment</a>. The analyzer compares domains as written (exact match or subdomain) and does not consult the Public Suffix List, so treat its alignment line as a guide and the provider's dmarc= result as the verdict.</li>
      <li><a href="https://support.google.com/mail/answer/29436" target="_blank" rel="noopener noreferrer">Gmail Help: Trace an email with its full header</a> and <a href="https://support.microsoft.com/en-us/office/view-internet-message-headers-in-outlook-cd039382-dc6e-4264-ac74-c048563d212c" target="_blank" rel="noopener noreferrer">Microsoft Support: View internet message headers in Outlook</a> (both read <time datetime="2026-12-01">1 December 2026</time>).</li>
    </ul>
    <p>Updated <time datetime="2026-12-01">1 December 2026</time>. Read our <a href="/about.html#editorial-method">editorial method</a>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'Email Header Analyzer: Check SPF, DKIM & DMARC | MyRecon',
  description: 'Free email header analyzer. Paste headers to see SPF, DKIM and DMARC results, the delivery path and spoofing signs. It all runs in your browser.',
  url: `${site}/email-header-analyzer.html`,
  outFileName: 'email-header-analyzer.html',
  modifiedAt: '2026-12-01',
  crumbLabel: 'Email header analyzer',
  questions: headerQuestions,
  bodyHtml: headerBody,
  webApplication: {
    '@type': 'WebApplication',
    name: 'MyRecon email header analyzer',
    url: `${site}/email-header-analyzer.html`,
    applicationCategory: 'SecurityApplication',
    operatingSystem: 'Any',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  },
});

// 11. EXIF viewer and remover (added 2026-12-01). Keyword Planner, all
// locations, 1 Dec 2026: "exif viewer" and "exif data viewer" 10K-100K a month,
// "remove exif data" and "photo metadata viewer" 1K-10K, low competition.
// The file is read by assets/js/exif-viewer.js with FileReader and never
// uploaded. Tag numbers follow CIPA DC-008 (Exif 2.32). The Google Photos
// sentence is quoted from support.google.com/photos/answer/6153599, read
// 1 Dec 2026.
const exifQuestions = [
  ['How do I see the EXIF data of a photo?', 'Choose a JPEG, PNG or WebP photo. The viewer reports supported EXIF and GPS fields, XMP data, the presence of IPTC data, and supported file comments and PNG text. It reads the file in your browser.'],
  ['Does a photo show where it was taken?', 'A photo can contain GPS coordinates if the camera recorded them. When the viewer finds coordinates, it shows them with optional map links. Opening a map link sends those coordinates to the map provider.'],
  ['How do I remove metadata from a photo?', 'Choose the photo and select Remove photo metadata. Your browser draws a new image from the decoded photo, then checks that copy for supported private metadata, such as EXIF, GPS, XMP and IPTC, before it is ready to download.'],
  ['Is my photo uploaded?', 'The selected photo file is read and processed on your device. Opening an optional map link shares the displayed coordinates with that map provider.'],
  ['Can I use an iPhone HEIC photo?', 'Export your HEIC or HEIF photo as a JPEG first and open that copy here. The metadata check applies to the exported file.'],
  ['Does removing EXIF data reduce quality?', 'JPEG and WebP are compressed again, so the new file can change size or lose fine detail. PNG exports use lossless compression. Very large photos can be scaled down, and the browser may save WebP as PNG when WebP encoding is unavailable.'],
];

const exifBody = `<main id="main" class="container prose discovery-page">
  <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <span aria-current="page">EXIF viewer</span></nav>
  <h1>EXIF viewer and remover: see what your photo gives away</h1>
  <p class="sub">Check your photo for GPS location, camera details and other hidden information. Then remove photo metadata and download a new copy. The photo file stays on your device.</p>
  <form id="exif-form" class="tool-form" autocomplete="off">
    <label for="exif-file" id="exif-drop" class="tool-drop">
      <span>Choose a photo or drop it here</span>
      <input id="exif-file" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif" aria-describedby="exif-formats">
    </label>
  </form>
  <p class="discovery-note" id="exif-formats">JPEG, PNG and WebP up to 40 MB. For HEIC or HEIF, export a JPEG copy first.</p>
  <div id="exif-result" aria-live="polite"></div>

  <section>
    <h2>What photo metadata can reveal</h2>
    <ul>
      <li><strong>Where you were.</strong> GPS latitude, longitude and altitude, sometimes the direction the camera faced. A photo taken at home and shared as an original file can point to the house.</li>
      <li><strong>When.</strong> The date and time the photo was taken, often with the UTC offset, which narrows down the time zone.</li>
      <li><strong>Which device.</strong> Camera or phone make and model, lens, and software version.</li>
      <li><strong>Who.</strong> Owner, artist and copyright fields can contain names. A matching camera or lens serial number can link photos that include the same value.</li>
      <li><strong>What you cropped out.</strong> Many JPEGs carry a small embedded preview. Some editors crop or blur the main picture without updating the preview, so the viewer shows it to you.</li>
    </ul>
  </section>

  <section>
    <h2>How the remover works</h2>
    <p>Your browser redraws the decoded picture on a canvas and exports a new file. The tool checks that copy for the private metadata it supports, including EXIF and GPS fields, XMP, IPTC data, embedded EXIF previews, file comments and PNG text. Read <a href="/blog/reading-photo-export-results.html">what “metadata-checked” and “exported” photo filenames mean</a> before sharing your download.</p>
    <p>The browser can write its own color profile or resolution information when it saves a file. Re-encoding can affect colors or fine detail. Check the exported picture itself for visible names, faces or landmarks before sharing.</p>
  </section>

  <section>
    <h2>When metadata survives sharing</h2>
    <p>Whether metadata survives depends on how a photo is shared, not just where. Sending the original file, as an email attachment, a document in a messaging app, a cloud-storage link or a download from a forum, usually keeps everything. Google says of location in Google Photos sharing settings that they do not affect photos you share outside Google Photos, "such as when you download and email them".</p>
    <p>If you are not sure what a service does, check a copy: save the photo back from where you shared it and open it here.</p>
  </section>

  <section>
    <h2>How to read the dates and GPS fields</h2>
    <p>The viewer shows raw field names because the differences between them matter.</p>
    <ul>
      <li><strong>Three dates, three meanings.</strong> <code>DateTimeOriginal</code> is when the shutter fired. <code>DateTimeDigitized</code> is when the image was stored digitally, usually the same moment for a phone photo. <code>DateTime</code> is when software last changed the file, so an editor or export app moves it. The date your computer shows for the file is not EXIF at all: it changes when the file is copied or downloaded.</li>
      <li><strong>Time zones are often missing.</strong> EXIF dates are written as local clock time. The offset fields (<code>OffsetTimeOriginal</code> and related tags) arrived in EXIF 2.31 in 2016, so older cameras and some apps record a time with no zone. Without an offset, do not convert the time to another zone.</li>
      <li><strong>GPS needs its reference letters.</strong> Latitude and longitude are stored as degrees, minutes and seconds plus a reference: N or S, and E or W. A tool that ignores the reference puts the point in the wrong hemisphere, so check both. Altitude has its own reference for above or below sea level.</li>
      <li><strong>Software and orientation tell a story.</strong> A <code>Software</code> value naming an editor shows the file passed through it. An <code>Orientation</code> value means the pixels are stored sideways and viewers rotate them on screen, which is normal for phone photos and not a sign of editing.</li>
      <li><strong>No metadata is not proof of tampering.</strong> Screenshots, messaging apps and many upload pipelines create files with little or no EXIF. An empty result usually says how the file was shared, not that someone hid something.</li>
    </ul>
    <p class="discovery-note">Field names and meanings follow the <a href="https://www.cipa.jp/std/documents/download_e.html?DC-008-Translation-2023-E" target="_blank" rel="noopener noreferrer">CIPA EXIF standard (DC-008)</a>, checked 10 December 2026.</p>
  </section>

  <section>
    <h2>Using metadata in an investigation</h2>
    <p>Metadata fields can be edited, and many services rewrite images when they are uploaded. Treat a GPS position or a date as a lead and look for independent evidence. Read the <a href="/guides/photo-metadata-exif.html">photo metadata guide</a> for examples, or use the <a href="/digital-footprint-checker.html">digital footprint checker</a> for a wider review of what is public about you.</p>
  </section>

  <section>
    <h2>Photo metadata questions</h2>
    <div class="faq">${exifQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>

  <section>
    <h2>Sources</h2>
    <ul>
      <li><a href="https://www.cipa.jp/std/documents/download_e.html?DC-008-Translation-2019-E" target="_blank" rel="noopener noreferrer">CIPA DC-008, Exif 2.32</a> (tag numbers, GPS fields, serial number and owner tags).</li>
      <li><a href="https://support.google.com/photos/answer/6153599" target="_blank" rel="noopener noreferrer">Google Photos Help: Understand, find and edit your photos' locations</a> (read <time datetime="2026-12-01">1 December 2026</time>).</li>
      <li><a href="https://support.apple.com/en-us/116944#converting" target="_blank" rel="noopener noreferrer">Apple Support: Using HEIF or HEVC media on Apple devices</a> (HEIF conversion).</li>
      <li><a href="https://html.spec.whatwg.org/multipage/canvas.html#serialising-bitmaps-to-a-file" target="_blank" rel="noopener noreferrer">HTML Standard: Serializing bitmaps to a file</a> (color profiles, resolution and PNG export behavior).</li>
    </ul>
    <p>Updated <time datetime="2026-12-02">2 December 2026</time>. Read our <a href="/about.html#editorial-method">editorial method</a>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'Free EXIF Data Viewer & Photo Metadata Reader | MyRecon',
  description: 'Free EXIF data viewer and photo metadata reader. Inspect hidden GPS coordinates, camera model, and timestamps locally in your browser and strip metadata.',
  url: `${site}/exif-viewer.html`,
  outFileName: 'exif-viewer.html',
  modifiedAt: '2026-12-02',
  crumbLabel: 'EXIF viewer',
  questions: exifQuestions,
  bodyHtml: exifBody,
  webApplication: {
    '@type': 'WebApplication',
    name: 'MyRecon EXIF viewer and remover',
    url: `${site}/exif-viewer.html`,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  },
});

// 11b. Suspicious link checker (added 2026-12-10). Owner asked to target the
// "VirusTotal" and "is this link safe" searches. assets/js/link-checker.js
// reads the address in the browser and sends only the domain to our own
// /api/whois for the registration date. It never claims to scan a site for
// malware: reputation is left to VirusTotal, Google Safe Browsing and URLhaus,
// which the visitor opens by choice. The registrable domain is approximated,
// not computed from the Public Suffix List, and the page says so.
const linkQuestions = [
  ['How can I tell if a link is safe before clicking it?', 'Look at the domain just before the ending, such as the example in example.com/login. Paste the link here to see whether that domain imitates a brand, hides behind a shortener or an @ sign, or was registered in the last few weeks, then check its reputation on VirusTotal or Google Safe Browsing.'],
  ['Is this a VirusTotal alternative?', 'It does a different job. VirusTotal asks about 70 security vendors whether they already know a link is bad. This checker reads the address itself for tricks that work even before any vendor has seen the link, and it links to VirusTotal so you can do both.'],
  ['Does the link checker open the website?', 'No. The page never visits the link. It reads the text of the address in your browser and asks our WHOIS service only for the domain name, so the full link with any personal tokens stays on your device.'],
  ['What should I do if I already clicked a phishing link?', 'If you typed a password, change it on the real site and turn on two-factor authentication. If you entered card or bank details, call your bank. If a file downloaded, do not open it and run a security scan. Then report the message to the service it imitated.'],
  ['Why does a new domain count as a warning sign?', 'Criminals register fresh domains for each campaign and abandon them once they are blocked, so many phishing links point to domains only days old. An established company usually has an address that is years old.'],
];

const linkBody = `<main id="main" class="container prose discovery-page">
  <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <span aria-current="page">Link checker</span></nav>
  <h1>Is this link safe? Free suspicious link checker</h1>
  <p class="sub">Paste a link from a text, email or DM. The checker shows where it really goes, whether the domain imitates a brand or was registered days ago, and where to check its reputation. It never opens the link.</p>
  <form id="link-form" class="tool-form" autocomplete="off">
    <label for="link-input">Link to check</label>
    <input id="link-input" name="link" type="text" inputmode="url" spellcheck="false" placeholder="https://example.com/login">
    <div class="tool-form__actions"><button class="btn" type="submit">Check link</button> <button class="btn btn-ghost" type="button" id="link-sample" data-sample="https://paypal.com.account-verify.example/login?next=https://paypa1.example/">Try a phishing example</button></div>
  </form>
  <p class="discovery-note">The full link stays in your browser. Only the domain name is sent to MyRecon's WHOIS service to read its registration date.</p>
  <div id="link-result" aria-live="polite"></div>

  <section>
    <h2>What the link checker looks for</h2>
    <ul>
      <li><strong>The real destination.</strong> Only the part just before the ending decides who runs a site. In <code>paypal.com.account-verify.example</code> the site is <code>account-verify.example</code>, not PayPal.</li>
      <li><strong>Text before an @ sign.</strong> In <code>https://google.com@other.example</code> the browser ignores everything before the @ and opens other.example. The address standard marks this user-information form as deprecated for exactly this reason.</li>
      <li><strong>Lookalike names.</strong> Swapped characters such as paypa1 for paypal or rn for m, and letters from other alphabets that look Latin but are not.</li>
      <li><strong>Hidden destinations.</strong> Link shorteners and redirect parameters such as <code>?next=</code> or <code>?url=</code> that bounce you from a trusted site to another one.</li>
      <li><strong>Domain age.</strong> A domain registered in the last 30 days that asks you to sign in or pay is a strong warning sign.</li>
      <li><strong>Risky downloads and raw IP addresses.</strong> Links that end in .exe, .apk or .zip, and addresses made only of numbers.</li>
    </ul>
  </section>

  <section>
    <h2>Link checker or VirusTotal: which do you need?</h2>
    <p>Use both. <a href="https://www.virustotal.com/" target="_blank" rel="noopener noreferrer">VirusTotal</a> and <a href="https://transparencyreport.google.com/safe-browsing/search" target="_blank" rel="noopener noreferrer">Google Safe Browsing</a> tell you whether security vendors already know a link is bad. A phishing link sent an hour ago often has no reputation yet, while its tricks are visible in the address itself. This page reads the address first, then gives you one-click reputation checks for the same link.</p>
    <p>Neither approach can promise a site is safe. A clean result means no known problem and no visible trick, so still type the address of your bank or account provider yourself instead of following a link that asks you to sign in.</p>
  </section>

  <section>
    <h2>How to see a link without opening it</h2>
    <ul>
      <li><strong>On a computer:</strong> hover over the link and read the address your browser shows at the bottom of the window, or right-click and copy it.</li>
      <li><strong>On a phone:</strong> press and hold the link, then choose to copy it. Do not tap it.</li>
      <li><strong>In an email:</strong> the display name and the visible text can say anything. Our <a href="/email-header-analyzer.html">email header analyzer</a> shows whether the message really came from the domain it claims.</li>
    </ul>
  </section>

  <section>
    <h2>If you already clicked</h2>
    <p>Opening a page is usually less dangerous than what you do on it. If you typed a password, change it on the real site and turn on <a href="/guides/two-factor-authentication.html">two-factor authentication</a>. If you entered payment details, contact your bank. Read <a href="/guides/how-to-spot-phishing.html">how to spot phishing</a> for the signs in the message itself, and <a href="/guides/account-hacked-what-to-do.html">what to do after an account is hacked</a> if someone has already signed in.</p>
  </section>

  <section>
    <h2>Link safety questions</h2>
    <div class="faq">${linkQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>

  <section>
    <h2>How the checks work and their limits</h2>
    <p>The domain owner is estimated from the last two parts of the address, or the last three under common country endings such as co.uk. It does not use the full Public Suffix List, so a few hosting services can be reported by their parent domain. The brand list covers widely imitated services, not every company. Registration dates come from the domain's public WHOIS or RDAP record, and some registries do not publish one.</p>
    <h3>Sources</h3>
    <ul>
      <li><a href="https://www.rfc-editor.org/rfc/rfc3986#section-3.2.1" target="_blank" rel="noopener noreferrer">RFC 3986 section 3.2.1, User Information</a> (the user:password@ form is deprecated).</li>
      <li><a href="https://www.unicode.org/reports/tr39/" target="_blank" rel="noopener noreferrer">Unicode Technical Standard 39, Security Mechanisms</a> (confusable characters in domain names).</li>
      <li><a href="https://consumer.ftc.gov/articles/how-recognize-and-avoid-phishing-scams" target="_blank" rel="noopener noreferrer">FTC: How to recognize and avoid phishing scams</a>.</li>
    </ul>
    <p>Updated <time datetime="2026-12-10">10 December 2026</time>. Read our <a href="/about.html#editorial-method">editorial method</a>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'Is This Link Safe? Free Phishing Link Checker | MyRecon',
  description: 'Free link checker. Paste a suspicious link to see where it really goes, lookalike brand tricks and domain age, plus VirusTotal and Safe Browsing checks.',
  url: `${site}/link-checker.html`,
  outFileName: 'link-checker.html',
  modifiedAt: '2026-12-10',
  crumbLabel: 'Link checker',
  questions: linkQuestions,
  bodyHtml: linkBody,
  webApplication: {
    '@type': 'WebApplication',
    name: 'MyRecon suspicious link checker',
    url: `${site}/link-checker.html`,
    applicationCategory: 'SecurityApplication',
    operatingSystem: 'Any',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  },
});

// 12. /spotify-audio-twin-finder.html was retired on 2026-12-11: one visitor
// used it in its first nine days (GA4 audio_twin_action, 3-11 Dec). It and its
// four blog posts redirect to the homepage (vercel.json), and Colab worker 3
// went back to general scans. Do not rebuild it.

// 5-7. /boost.html, /browser.html and /goal.html were retired on 2026-11-17
// after the fifth AdSense "low value content" notice: three keyword landing
// pages ("boost osint", "browser osint tool", "digital footprint goal") that
// all funnelled to the same scanner are doorway pages under Google's spam
// policies. They 308 to /free-osint-tool.html and /digital-footprint-checker.html
// (vercel.json + content/editorial-redirects.json). Do not rebuild them.

// 8. Product Walkthrough Watch Page (Primary VideoObject)
const watchQuestions = [
  ['How long is the MyRecon product video?', 'The MyRecon product video runs for 60 seconds. Use the current product pages and guides for detailed workflows, supported checks and plan limits.'],
  ['Does a username match prove who owns an account?', 'No. A matching handle is a public-profile lead. Open the original source and compare independent evidence before attributing the profile to someone. Blocks, timeouts and ambiguous responses can leave a check unknown.'],
  ['Can I try the search features shown in the video for free?', 'Yes. Guests can run free Quick sweeps without creating an account or providing payment information. Standard scans across 560+ platforms are available with a free account.'],
  ['Where is the video hosted?', 'This page embeds YouTube\'s privacy-enhanced player at youtube-nocookie.com. YouTube provides playback; review the relevant privacy policies before watching.'],
  ['How can I audit or remove accounts found during a search?', 'First confirm which accounts are yours. Review their public details and use the official service settings to secure, change or delete them. MyRecon\'s privacy guides explain the process and its limits; a search result does not automatically remove an account.'],
];

const watchBody = `<main id="main" class="container prose discovery-page watch-page">
  <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <span aria-current="page">Product Walkthrough</span></nav>
  <h1>MyRecon Product Walkthrough &amp; Video Tour</h1>
  <p class="lead">Watch the 60-second MyRecon product video, then explore the current username-search and digital-footprint workflows.</p>
  
  <section class="watch-player-section" style="margin: 28px 0;">
    <div style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden;border-radius:12px;border:1px solid var(--border);background:#151515;">
      <iframe src="https://www.youtube-nocookie.com/embed/JysZLBTrdc4" title="MyRecon Product Walkthrough" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen style="position:absolute;top:0;left:0;width:100%;height:100%;border:0;"></iframe>
    </div>
  </section>

  <section>
    <h2>Continue with a step-by-step workflow</h2>
    <p>Start with a handle you use or have permission to research. Open candidate profiles at their original service and keep uncertain results separate. For your own accounts, compare saved logins and signup records before choosing a privacy or account-security action.</p>
    <p>For email breach exposure, follow the <a href="/guides/check-email-data-breach.html">email breach-check guide</a>. A breach result describes reported exposure in supported sources; it does not list every account registered to an address.</p>
  </section>

  <section>
    <h2 id="seven-tools">The seven tools in the web app</h2>
    <p>Beyond the walkthrough, the homepage tool has seven tabs, and each one answers a different kind of question:</p>
    <ul>
      <li><strong>Username:</strong> checks a handle, or a pasted profile link, across a large list of platforms and adds the avatar and bio to each match so you can compare them. See the <a href="/username-checker.html">username checker</a> for what the results mean.</li>
      <li><strong>Email:</strong> free and without sign-in. It shows reported breaches for an address and, unless you untick the option, which of more than 60 tested services have an account linked to it. The <a href="/reverse-email-lookup.html">reverse email lookup</a> page explains the limits.</li>
      <li><strong>Deep Search:</strong> takes a name, handle or exact email and looks across public profiles, indexed mentions and Google reviews. Guests can start a search; viewing the findings needs a signed-in account on an eligible plan.</li>
      <li><strong>Domain:</strong> registration details from WHOIS and RDAP, DNS records, SPF and DMARC protection, subdomains and the location of the server. The <a href="/whois-lookup.html">WHOIS lookup</a> page covers how to read the dates.</li>
      <li><strong>DNS:</strong> A, AAAA, MX, NS, TXT, CNAME, SOA and CAA records fetched over DNS-over-HTTPS, plus an email spoofing check. See the <a href="/dns-lookup.html">DNS lookup</a> page for how to read each answer.</li>
      <li><strong>IP:</strong> approximate location, the network and ASN that own the address, hosting flags and reverse DNS.</li>
      <li><strong>Password:</strong> checks a password against credentials recovered from breach dumps. The password is hashed in your browser and only the first five characters of the hash are sent, so the password itself never leaves your device.</li>
    </ul>
    <p>Most people start with the Username or Email tab on their own details. The domain, DNS and IP tabs are mainly for checking a suspicious link or website, and the <a href="/link-checker.html">link checker</a> combines several of those checks for a single address.</p>
  </section>

  <section>
    <h2>Try MyRecon after watching</h2>
    <p>Jump directly into the free OSINT investigation workspace:</p>
    <ul>
      <li><a href="/">Launch MyRecon username search console</a></li>
      <li><a href="/username-checker.html">Use the web username checker</a></li>
      <li><a href="/free-osint-tool.html">Free OSINT tool overview</a></li>
      <li><a href="/digital-footprint-checker.html">Check your own digital footprint</a></li>
      <li><a href="/guides/">Browse OSINT and privacy guides</a></li>
    </ul>
  </section>

  <section>
    <h2>Frequently asked questions about the video walkthrough</h2>
    <div class="faq">${watchQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>

  <section>
    <h2>Consent-based self-audits and privacy ethics</h2>
    <p>MyRecon is designed to help you understand and reduce your own public exposure or conduct authorized security reviews. A matching handle is a lead to verify, not proof of identity. Review our <a href="/terms.html">terms of use</a> and <a href="/privacy.html">privacy policy</a>.</p>
    <p>Updated December 10, 2026. <a href="/pricing">Current plans and limits</a>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'MyRecon Product Walkthrough & Video Tour | OSINT Tools',
  description: 'Watch the 60-second MyRecon product video and explore guides for public username search, email breach exposure and your own digital-footprint audit.',
  keywords: 'myrecon product video, myrecon walkthrough, osint tool demo, username search video, reverse username lookup tutorial, digital footprint video guide, free osint tool walkthrough, myrecon tutorial, online privacy video tour',
  url: `${site}/watch.html`,
  outFileName: 'watch.html',
  crumbLabel: 'Product walkthrough',
  questions: watchQuestions,
  bodyHtml: watchBody,
  modifiedAt: '2026-12-10',
  videoObject: {
    '@type': 'VideoObject',
    '@id': `${site}/watch.html#video`,
    name: 'MyRecon Product Walkthrough: OSINT & Digital Footprint Research',
    description: 'A 60-second introduction to MyRecon, accompanied by links to current public-source research and digital-footprint guides.',
    thumbnailUrl: ['https://i.ytimg.com/vi/JysZLBTrdc4/hqdefault.jpg'],
    uploadDate: '2026-10-13T11:44:41+05:30',
    duration: 'PT1M',
    embedUrl: 'https://www.youtube-nocookie.com/embed/JysZLBTrdc4',
    publisher: {
      '@type': 'Organization',
      '@id': `${site}/#organization`,
      name: 'MyRecon',
      url: `${site}/`,
      logo: {
        '@type': 'ImageObject',
        url: `${site}/assets/img/og-image-2026-12.png`,
        width: 1200,
        height: 630,
      },
    },
  },
});
