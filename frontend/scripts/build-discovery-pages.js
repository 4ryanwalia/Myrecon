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

  // Content-hashed URLs: Vercel's stale-while-revalidate lets a browser run the
  // previous unversioned script once after a deploy, and an old twin script
  // does not mark its searches as free.
  const twinVersion = (rel) => require('node:crypto').createHash('sha256')
    .update(fs.readFileSync(path.join(root, rel))).digest('hex').slice(0, 10);
  if (/id="audio-twin-form"/.test(bodyHtml) && !/audio-twin\.js/i.test(html)) {
    // env.js carries the production API base (Render); /api is not proxied on Vercel.
    html = html.replace(/<\/body>/i, `  <script src="/assets/js/env.js"></script>\n  <script src="/assets/js/audio-twin.js?v=${twinVersion('assets/js/audio-twin.js')}" defer></script>\n</body>`);
  }

  // The Audio Twin page themes the whole page, chrome included, from its own
  // stylesheet so nothing leaks into the other tool pages.
  if (/id="audio-twin-form"/.test(bodyHtml) && !/\/assets\/css\/audio-twin\.css/.test(html)) {
    html = html.replace('</head>', `<link rel="stylesheet" href="/assets/css/audio-twin.css?v=${twinVersion('assets/css/audio-twin.css')}">\n</head>`);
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
  ['Is the username checker free?', 'MyRecon offers free guest Quick scans across 100 platforms with no sign-up required. Guests get 5 Quick scans daily with up to two full result cards, plus Instagram when available. Signed-in free accounts get 5 Standard scans daily across 560+ platforms; Quick and Standard share that account allowance. Paid plans add features such as Deep Search and Extended scans; check the current pricing page for limits.'],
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
    <p>On ${when}, ${m.scored} of ${m.total} MyRecon checks had both a definitive tool result and a definitive API result. Of those scored checks, ${m.FP} were false positives and ${m.FN} were misses. The sample covers ${run.username_count} fixed usernames, 5 longstanding public handles and 5 synthetic controls, on ${run.platforms.join(', ').replace(/, ([^,]*)$/, ' and $1')}. Coverage and error rates for the full platform catalogue can differ.</p>
    <div class="discovery-table-wrap"><table><caption>Public-controls benchmark, run ${when} (${run.network_environment}); real and made-up handles checked against official API answers</caption><thead><tr><th scope="col">Engine</th><th scope="col">Real found</th><th scope="col">Made-up rejected</th><th scope="col">False positives</th><th scope="col">Misses</th><th scope="col">Tool unknown</th><th scope="col">API unknown</th><th scope="col">Scored coverage</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p>The benchmark is scheduled daily. When the API reference is unknown, the row counts under API unknown and cannot be scored. Tool unknown counts undecided checks with a usable API reference. The reference shares some API evidence with MyRecon’s engine. Use the table to check how these controls behaved in this run. <a href="/data/benchmarks.json">Raw results for every run</a> · <a href="/blog/username-search-benchmark-research.html">method and history</a></p>
  </section>`;
}

const usernameBody = fs.readFileSync(path.join(root, 'content/discovery/username-checker.html'), 'utf8')
  .replace('<!-- daily-benchmark -->', dailyBenchmarkSection())
  .replace('<!-- faq -->', usernameQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join(''));

buildDiscoveryPage({
  title: 'Free Social Media Username Checker | MyRecon',
  description: 'Check a username across 100 public sites for free without signing in. Open matching profiles at their source. A free account unlocks searches across 560+ sites.',
  keywords: 'username checker, free username checker, username lookup tool, social media username search, check username across platforms, find accounts by username, public profile search, osint username search',
  url: `${site}/username-checker.html`,
  outFileName: 'username-checker.html',
  crumbLabel: 'Username checker',
  questions: usernameQuestions,
  bodyHtml: usernameBody,
  modifiedAt: '2026-12-03',
});

// 2. Free OSINT tool discovery page
const osintQuestions = [
  ['What is a free OSINT tool?', 'An open-source intelligence tool helps you collect and review publicly accessible information. MyRecon combines browser tools for checking your own public usernames, email breach exposure and domain records.'],
  ['Can I use MyRecon without signing in?', 'Yes. Run a guest Quick username check across 100 supported platforms with up to two full result cards plus Instagram when available. Email breach results are available to guests. Sign in for five free Standard username searches per day across 560+ supported platforms, with complete result cards.'],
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
  <p class="discovery-note">Guest username checks cover 100 supported platforms and show up to two full result cards plus Instagram when available. A free account includes five Standard username searches a day across 560+ supported platforms. <a href="/pricing">See current plans and limits.</a></p>
  <section>
    <h2 id="core-osint-investigation-modules">Choose a free OSINT tool</h2>
    <h3 id="email-only">I have only my email address. What can I check for free?</h3>
    <p>Run the <a href="/#tool=email">free email breach check</a> without signing in. Results can list the breach, when it occurred, and the types of data reported by the source. If your goal is to find your old accounts, look through your saved logins and signup messages alongside the results. The <a href="/blog/find-your-own-old-accounts.html">old-account recovery guide</a> explains how to confirm ownership before you remove an account.</p>
    <h3 id="username-only">I remember the username. How can I check where I used it?</h3>
    <p>Enter the exact handle in the <a href="#username-check">username check above</a>. Open each matching public profile at its source and compare it with records you control. A matching handle can belong to someone else. If you saved a profile link, use the <a href="/reverse-username-lookup.html">reverse username lookup</a> to start from that address.</p>
    <h3 id="password-check">How can I check a password without sharing the full password?</h3>
    <p><a href="/#tool">Open the toolbox</a> and select Password. Your browser hashes your entry and sends a short prefix of the hash to request possible matches. A match can describe older exposure. If you've already changed the password, read <a href="/blog/password-still-breached-after-change.html">why a breach warning can remain after a reset</a>.</p>
    <h3 id="domain-records">I manage a domain. Where should I start?</h3>
    <p>Use the <a href="/whois-lookup.html">WHOIS and RDAP lookup</a> for public registration records. If you need to check mail settings such as MX, SPF or DMARC, start with the <a href="/dns-lookup.html">DNS lookup</a>. For an IP you manage, the <a href="/#tool=ip">IP lookup</a> shows the reported network owner, approximate location and reverse DNS.</p>
    <h3 id="suspicious-email">I got a suspicious email. How can I tell who really sent it?</h3>
    <p>Copy the full headers from your mail app and paste them into the <a href="/email-header-analyzer.html">email header analyzer</a>. It reads the SPF, DKIM and DMARC results your provider recorded and lays out the delivery path, all in your browser.</p>
    <h3 id="photo-metadata">Does a photo I shared reveal where I live?</h3>
    <p>Use the <a href="/exif-viewer.html">photo metadata viewer and remover</a> to check a JPEG, PNG or WebP for details such as GPS coordinates, dates and device information. Create a new copy in your browser and check it for supported private metadata before sharing it. The photo file stays on your device.</p>
    <h3 id="suspicious-link">Someone sent me a link. Is it safe to open?</h3>
    <p>Paste it into the <a href="/link-checker.html">suspicious link checker</a> before you tap it. It shows which domain really opens, flags lookalike brand names, shorteners and hidden redirects, and reads how recently the domain was registered. It never opens the link, and it gives you one-click reputation checks on VirusTotal and Google Safe Browsing.</p>
  </section>
  <section>
    <h2>What is an OSINT tool and how does it work?</h2>
    <p>Open-source intelligence (OSINT) uses publicly available information. A browser OSINT tool can help you check profile links, search reported breaches or read public domain records. Check what each source actually reported before relying on the result.</p>
    <p>Username checks can return evidence for a profile, report that a checked source did not find it, or stay unresolved. The verdict describes the response observed at that source.</p>
    <dl>
      <dt><strong>Found</strong></dt>
      <dd>The source provided evidence for a public profile. Check the exact handle and confirm any ownership claim independently.</dd>
      <dt><strong>Not found</strong></dt>
      <dd>The check reported absence at the address it tested. Availability for registration is a separate question.</dd>
      <dt><strong>Unknown</strong></dt>
      <dd>The response was unavailable or inconclusive. Treat it as unresolved when reviewing your results.</dd>
    </dl>
  </section>
  <section>
    <h2>How to conduct a free OSINT investigation</h2>
    <ol>
      <li>Choose the tool that matches your question, then enter an account or asset you own or are authorized to review.</li>
      <li>For a username check, choose Quick as a guest or Standard with a free account. Email, domain, DNS and IP checks have their own inputs.</li>
      <li>Record what the result actually shows. Check important claims at the linked source and note inaccessible sources separately. <a href="/guides/what-is-osint.html">Read the OSINT workflow guide.</a></li>
    </ol>
  </section>
  <section>
    <h2>Comparing free OSINT tools: Web scanner vs CLI scripts</h2>
    <p>Choose a browser tool for a quick check or a terminal tool if you want to inspect its settings and run it locally. Both can return inconclusive results. In <a href="/blog/username-search-benchmark-research.html#http-200-username-evidence">MyRecon's recorded study</a>, one GitLab fixture returned HTTP 200 on 20 attempts even though the official API found no account for it.</p>
    <p>Compare <a href="/vs/sherlock">MyRecon and Sherlock</a> or read the <a href="/blog/best-free-osint-tools-for-investigators.html">free OSINT tools guide</a> for options by task.</p>
  </section>
  <section>
    <h2>A beginner-friendly list of free OSINT websites</h2>
    <p>Start with a tool that answers your question, then open the original source when a result needs verification. These websites run in a browser.</p>
    <ul>
      <li><strong>Username and OSINT platform search:</strong> <a href="/username-checker.html">MyRecon</a> (browser sweeps across 100 guest or 560+ signed-in platforms with explicit unknown verdicts) and <a href="/whatsmyname-alternatives.html">WhatsMyName migration alternatives</a>.</li>
      <li><strong>Email breach and password checks:</strong> <a href="/reverse-email-lookup.html">MyRecon reverse email lookup</a> and <a href="/vs/have-i-been-pwned.html">Have I Been Pwned</a> for historical breach datasets and <a href="https://haveibeenpwned.com/Passwords" target="_blank" rel="noopener noreferrer">Pwned Passwords k-anonymity checks</a>.</li>
      <li><strong>Domain, DNS and IP context:</strong> MyRecon's <a href="/#tool=domain">RDAP domain lookup</a> (see <a href="https://www.rfc-editor.org/info/rfc7480/" target="_blank" rel="noopener noreferrer">RFC 7480</a>), <a href="/#tool=dns">DNS records</a>, and <a href="/#tool=ip">IP lookup</a>, alongside <a href="https://lookup.icann.org/" target="_blank" rel="noopener noreferrer">ICANN Lookup</a> and <a href="https://crt.sh/" target="_blank" rel="noopener noreferrer">crt.sh</a> for certificate transparency logs.</li>
      <li><strong>Directory and beginner workflows:</strong> Read our <a href="/blog/free-osint-tools-for-beginners.html">beginner OSINT workflow</a> or <a href="/blog/best-free-osint-tools-for-investigators.html">compare free tools by task</a>.</li>
    </ul>
    <p>Primary standards and tools above checked <time datetime="2026-11-28">28 November 2026</time>. Read our <a href="/about.html#editorial-method">editorial method</a>.</p>
  </section>
  <section>
    <h2>Featured OSINT resources and tools</h2>
    <p>Explore our research library, cheat sheets, and specialized investigation workflows:</p>
    <ul>
      <li><a href="/digital-footprint-checker.html">Digital footprint checker &amp; exposure audit</a></li>
      <li><a href="/reverse-username-lookup.html">Reverse username search &amp; lookup across 560+ platforms</a></li>
      <li><a href="/username-checker.html">Username checker and public profile search</a></li>
      <li><a href="/osint-cheat-sheet.html">OSINT cheat sheet &amp; Google dork generator</a></li>
      <li><a href="/deep-search.html">Deep Search: public activity &amp; mentions</a></li>
      <li><a href="/blog/best-free-osint-tools-for-investigators.html">Best free OSINT tools for investigators</a></li>
      <li><a href="/guides/questions-answered.html">OSINT and privacy questions answered</a></li>
      <li><a href="/osint-glossary.html">OSINT glossary</a></li>
      <li><a href="/blog/best-username-search-tools.html">Best OSINT username search tools compared</a></li>
      <li><a href="/find/github-profile">GitHub user search and profile lookup guide</a></li>
      <li><a href="/blog/instagram-username-search.html">Instagram username search guide</a></li>
      <li><a href="/guides/build-a-breach-monitor.html">How to build a personal data breach monitor</a></li>
      <li><a href="/guides/photo-metadata-exif.html">EXIF and photo metadata investigation guide</a></li>
      <li><a href="/guides/read-an-email-header.html">How to read and analyze email headers for spoofing</a></li>
      <li><a href="/services.html">Personal digital footprint removal service</a></li>
      <li><a href="/pricing.html">Plans and scan limits</a></li>
    </ul>
  </section>
  <section>
    <h2>Frequently asked questions about free OSINT tools</h2>
    <div class="faq">${osintQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>
  <section>
    <h2>Ethical OSINT research and guidelines</h2>
    <p>Open-source intelligence is a defensive discipline for security auditing, brand protection, and personal privacy. MyRecon only inspects publicly available web endpoints. Never use intelligence tools for harassment, unauthorized stalking, or illegal access. Read our <a href="/terms.html">terms of use</a> and <a href="/privacy.html">privacy policy</a>.</p>
    <p>Access reviewed <time datetime="2026-11-27">27 November 2026</time>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'Free OSINT Tools Online: Browser Suite | MyRecon',
  description: 'Use free OSINT tools in your browser with no install: search usernames across 560+ sites, check email breaches, and inspect DNS, WHOIS and IPs.',
  url: `${site}/free-osint-tool.html`,
  outFileName: 'free-osint-tool.html',
  modifiedAt: '2026-11-29',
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
  title: 'Digital Footprint Checker & Exposure Audit | MyRecon',
    description: 'Check your digital footprint by email or username. Review public contact details, breach records and old accounts, then choose the right cleanup step.',
  keywords: 'digital footprint checker, free digital footprint checker, digital footprint audit, online presence checker, check digital footprint free, personal privacy audit, footprint cleanup checklist',
  url: `${site}/digital-footprint-checker.html`,
  outFileName: 'digital-footprint-checker.html',
  crumbLabel: 'Digital footprint checker',
  questions: footprintQuestions,
  bodyHtml: footprintBody,
    modifiedAt: '2026-11-29',
});

// 4. Reverse username lookup discovery page
const lookupQuestions = [
  ['What is a reverse username lookup?', 'A reverse username lookup checks supported public sources for a handle you already know. It can return candidate links to public profiles for you to review.'],
  ['Is reverse username lookup free on MyRecon?', 'Guest Quick checks cover 100 supported platforms and show up to two full result cards plus Instagram when available, without a login. A free account includes five Standard username searches per day across 560+ supported platforms, with complete result cards.'],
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
    <p>On ${when}, MyRecon checked the public handle <code>octocat</code> on ${checks.length} platforms. ${verdicts.join(' ')}</p>
    <div class="discovery-table-wrap" tabindex="0" role="region" aria-label="Recorded reverse lookup and API results"><table><caption>Reverse lookup for octocat, ${when}, compared with each platform's official API</caption><thead><tr><th scope="col">Platform</th><th scope="col">MyRecon verdict</th><th scope="col">Official API verdict</th><th scope="col">Reference source</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p>The checks measured whether a profile existed at each source. The test did not check who controlled any profile, so the results leave account ownership and links between profiles unresolved. <a href="/data/benchmarks.json">Download the dated checks</a> or see the <a href="/username-checker.html#daily-benchmark">full daily benchmark</a>.</p>
  </section>`;
}

const lookupBody = `<main id="main" class="container prose discovery-page">
  <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <span aria-current="page">Reverse username lookup</span></nav>
  <h1>MyRecon free reverse username search and lookup for public profiles</h1>
  <p class="sub">Start with a handle you know or paste an Instagram, TikTok or GitHub profile link. MyRecon reads the handle and looks for public profiles using it. Open the original pages to check each match.</p>
  <p>For example, paste <code>github.com/octocat</code> to search for <code>octocat</code>. <a href="#can-you-paste-a-profile-link-instead-of">See accepted profile link formats</a>.</p>
  <username-search-input sample="octocat"></username-search-input>
  <p class="discovery-note">Guest Quick covers 100 supported platforms and shows up to two full result cards plus Instagram when available. A free account includes five Standard searches a day across 560+ supported platforms. <a href="/pricing">See current plans.</a></p>
  <p><a href="/videos/reverse-username-search.html">Watch the 32-second walkthrough</a>.</p>
${octocatSampleSection()}
  <section>
    <h2>What is reverse username lookup and how does it work?</h2>
    <p>A reverse username lookup starts with a handle and returns public profile candidates from supported social networks, developer sites and forums. It can help you find old accounts that still use a name you remember. Check ownership through each platform before you change an account or include it in a report.</p>
    <p>MyRecon marks a blocked source as unknown. If all you have is a numeric Discord user ID, use the <a href="/discord-id-lookup.html">Discord ID lookup</a> to check that identifier.</p>
  </section>
  <section>
    <h2>How to perform an effective reverse username search</h2>
    <ol>
      <li><strong>Enter a known username or profile link.</strong> Use a handle you own or have permission to review in the <a href="/#tool=username">reverse username tool</a>.</li>
      <li><strong>Choose your scan scope:</strong> Start with a Quick scan (100 top platforms) or sign in for a Standard scan covering 560+ platforms.</li>
      <li><strong>Read each result label.</strong> Open candidate links and keep blocked, unavailable or ambiguous sources unresolved.</li>
      <li><strong>Verify leads at the source:</strong> Click the reported profile URLs to confirm account activity, creation dates, and public profile bios. Read our guide on <a href="/guides/verify-osint-account-matches.html">verifying OSINT account matches</a>.</li>
    </ol>
  </section>
  <section>
    <h2 id="can-you-paste-a-profile-link-instead-of">Can you paste a profile link instead of a username?</h2>
    <p>The tool reads the handle from full profile URLs on Instagram, TikTok and GitHub. It removes share parameters from the source preview. For example, <code>instagram.com/example.name/?utm_source=share</code> becomes <code>example.name</code>. Formats like <code>tiktok.com/@example.name</code> and <code>github.com/example-name</code> also work.</p>
    <p>Use the address of the profile itself. Posts, videos, repositories and short links don’t identify a profile for this input. For other sites, type the handle shown on the profile. The preview shows the address you supplied and the handle the tool read from it. Review the result cards and verify candidates at their sources.</p>
  </section>
  <section>
    <h2 id="overcoming-false-positives-the-synthetic-control-advantage">Why a username result can be unconfirmed</h2>
    <p>A page can respond successfully while showing a generic page, a sign-in screen or an account-missing message. Under <a href="https://www.rfc-editor.org/info/rfc9110/" target="_blank" rel="noopener noreferrer">RFC 9110 (HTTP Semantics)</a>, a 200 OK status only confirms that the server returned a representation, not that a profile exists.</p>
    <p>In <a href="/blog/username-search-benchmark-research.html#http-200-username-evidence">MyRecon's recorded checks</a>, one GitLab fixture returned HTTP 200 in 20 repeated observations where the official API found no account. Official APIs such as the <a href="https://docs.github.com/en/rest/users/users" target="_blank" rel="noopener noreferrer">GitHub Users REST API</a> (checked <time datetime="2026-11-28">28 November 2026</time>) provide explicit status semantics, whereas login-walled social platforms frequently return ambiguous shells. Use the exact username and profile evidence at the source when reviewing a candidate.</p>
  </section>
  <section>
    <h2>How do you corroborate a username match?</h2>
    <p>Confirm your own account by signing in through its official site or app. For authorized review, look for links the owner published. Use multiple independent sources before assigning ownership.</p>
    <ul>
      <li><strong>Cross-linked bios:</strong> one profile links to the other, or both link to the same personal site or verified handle.</li>
      <li><strong>Copied images and similar display names:</strong> record these as clues and look for a source that verifies the connection.</li>
    </ul>
    <p>See <a href="/guides/verify-osint-account-matches.html">how to verify OSINT account matches</a> for the full review checklist.</p>
  </section>
  <section>
    <h2 id="old-profile-link-after-rename">What happens to my old profile link after I change my username?</h2>
    <p>An old address can stop working or later show a different account. Open your current profile from account settings and copy its address for the lookup. Check the old address separately to find links you still need to update.</p>
    <ul>
      <li><strong>GitHub.</strong> GitHub says the old profile address can return 404 after a rename, while links to repositories usually redirect. Update links to your profile and check any saved repository redirects. <a href="https://docs.github.com/en/account-and-profile/concepts/username-changes">GitHub's username change rules</a></li>
      <li><strong>X.</strong> Under its standard rename flow, X says someone else can claim the previous handle immediately. Verify the current address from your own account and replace the old link in your bios and listings. <a href="https://help.x.com/en/managing-your-account/change-x-handle">X's username change rules</a></li>
    </ul>
    <p>If the old address now shows another account, leave that profile out of your cleanup list. If it still appears in search under your name, <a href="/blog/account-deletion-vs-deactivation.html#deleted-account-still-in-search">check where the search result gets its information</a>.</p>
  </section>
  <section>
    <h2>Related OSINT investigation tools</h2>
    <ul>
      <li><a href="/free-osint-tool.html">Free OSINT tool and online investigation platform</a></li>
      <li><a href="/digital-footprint-checker.html">Free digital footprint checker and online audit</a></li>
      <li><a href="/username-checker.html">Username checker and public profile search</a></li>
      <li><a href="/deep-search.html">Deep Search: public comments and mentions</a></li>
      <li><a href="/username-sweep-vs-deep-search.html">Username Sweep vs Deep Search workflow comparison</a></li>
      <li><a href="/blog/best-username-search-tools.html">Best username search tools: evidence and workflow</a></li>
      <li><a href="/guides/verify-osint-account-matches.html">How to verify OSINT account matches</a></li>
      <li><a href="/vs/sherlock">MyRecon vs Sherlock comparison</a></li>
      <li><a href="/blog/best-data-breach-checkers.html">Data breach checkers compared</a></li>
      <li><a href="/guides/people-search-apps-what-they-find.html">What people-search apps actually find</a></li>
      <li><a href="/guides/reverse-gamertag-lookup.html">Reverse gamertag lookup for Xbox, PSN and Steam names</a></li>
      <li><a href="/guides/reddit-username-lookup.html">Reddit username lookup and account age</a></li>
      <li><a href="/guides/telegram-username-search.html">Telegram username search and collectible usernames</a></li>
    </ul>
  </section>
  <section>
    <h2>Frequently asked questions</h2>
    <div class="faq">${lookupQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>
  <section>
    <h2>Ethical investigation guidelines</h2>
    <p>Reverse username lookups must be conducted responsibly. MyRecon queries publicly accessible endpoints and does not bypass private account settings or access restricted data. Use this tool for personal privacy audits, self-reconnaissance, and authorized security assessments. See our <a href="/terms.html">terms of use</a> and <a href="/privacy.html">privacy policy</a>.</p>
    <p>Access and source notes reviewed <time datetime="2026-11-29">29 November 2026</time>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'Reverse Username Search & Lookup (Free) | MyRecon',
  description: 'Run a free reverse username search and lookup across 100 sites as a guest or 560+ signed in. Paste a handle or profile URL and verify each lead.',
  url: `${site}/reverse-username-lookup.html`,
  outFileName: 'reverse-username-lookup.html',
  modifiedAt: '2026-11-29',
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
  <section>
    <h2 id="breach-results">What does my email breach check result mean?</h2>
    <div class="discovery-table-wrap" tabindex="0" role="region" aria-label="Email breach result labels and what to do">
      <table>
        <caption>Read the breach verdict and source coverage together</caption>
        <thead><tr><th scope="col">What the result says</th><th scope="col">What to check next</th></tr></thead>
        <tbody>
          <tr><th scope="row">Breach exposure detected</th><td>Review the named incident, reporting source and exposed data categories. If passwords were exposed, change any password you still use from that service and wherever you reused it. Review incomplete sources separately.</td></tr>
          <tr><th scope="row">No match in checked sources</th><td>The responding sources returned no report for this exact address. If you use aliases for sign-ups, check the address you actually gave each service.</td></tr>
          <tr><th scope="row">Breach check incomplete</th><td>Some sources responded and others did not. Read the individual source statuses and retry the unavailable checks later.</td></tr>
          <tr><th scope="row">Breach check unavailable</th><td>None of the attempted sources completed. Retry later or check your address with a breach provider directly.</td></tr>
        </tbody>
      </table>
    </div>
    <p>On <time datetime="2026-11-01">1 November 2026</time>, a guest test with a reserved example address returned zero named breaches with only one of three attempted checks completed. See the <a href="/guides/check-email-data-breach.html#observed-demo">recorded result and source statuses</a>.</p>
  </section>
  <section>
    <h2 id="what-the-lookup-checks">What the email lookup checks</h2>
    <dl>
      <dt><strong>Reported breaches</strong></dt>
      <dd>The address is checked against two free breach sources, <a href="https://leakcheck.io/" target="_blank" rel="noopener noreferrer">LeakCheck</a> and <a href="https://xposedornot.com/" target="_blank" rel="noopener noreferrer">XposedOrNot</a>. You see each named breach, its date where the source gives one, and the types of data it exposed, such as passwords, phone numbers or physical addresses. Large combined lists of old credentials are counted separately, so they do not inflate the number of distinct breaches.</dd>
      <dt><strong>Public profiles for the exact address</strong></dt>
      <dd>With linked-account checks enabled, results can include a public <a href="https://docs.gravatar.com/json/" target="_blank" rel="noopener noreferrer">Gravatar JSON profile</a> and the accounts it lists, public GitHub commits published with the address via the <a href="https://docs.github.com/en/rest/users/users" target="_blank" rel="noopener noreferrer">GitHub REST API</a>, and <a href="https://keys.openpgp.org/about/" target="_blank" rel="noopener noreferrer">keys.openpgp.org</a>, which only lists an address after its owner verifies control of it. These are records the owner of the address chose to publish.</dd>
      <dt><strong>Linked-account checks (on by default, opt-out available)</strong></dt>
      <dd>With "Check linked accounts" enabled (on by default), the lookup checks 60+ tested services, among them Spotify, X, Microsoft, Adobe, Canva, Pinterest, GitHub and Gravatar, for registration and profile signals. This combines a hardened <a href="https://github.com/megadose/holehe" target="_blank" rel="noopener noreferrer">Holehe</a> subprocess with native silent checks MyRecon maintains. It sends the address to every service it tests, so uncheck it if you only want breach results.</dd>
    </dl>
    <p>Sensitive breaches, such as dating or adult sites that <a href="https://haveibeenpwned.com/API/v3" target="_blank" rel="noopener noreferrer">Have I Been Pwned</a> marks as sensitive, are never listed against an address, and every result carries a note explaining that rule.</p>
  </section>
  <section>
    <h2 id="holehe-online">Holehe online, without installing Python</h2>
    <p><a href="https://github.com/megadose/holehe" target="_blank" rel="noopener noreferrer">Holehe</a> is an open-source command-line tool that checks whether an email address is registered on a service by reading how that service's sign-up or password-reset screen answers. Running it yourself means installing Python and the package, then reading raw output in a terminal.</p>
    <p>The linked-account option in this lookup runs a hardened pinned copy of Holehe on MyRecon's server alongside native silent HTTP/API checks MyRecon maintains, and shows the answers as a list: registered, no signal, or could not check. Rate limits and blocks are counted as "could not check", never as "not registered". As with Holehe itself, each service it tests receives the address.</p>
  </section>
  <section>
    <h2 id="holehe-services-skipped">Which Holehe checks does MyRecon skip, and why?</h2>
    <p>Most of them. MyRecon pins Holehe at <a href="https://github.com/megadose/holehe/tree/14da70f" target="_blank" rel="noopener noreferrer">commit 14da70f</a>, which has 123 service modules, and on 8 December 2026 tested every one against addresses registered almost everywhere and against random addresses that cannot exist. A check stays on only if it can answer at all and never says "registered" for a random address. 19 Holehe modules passed and run beside MyRecon's own checks, 60 checks in total. The rest are skipped, and the result page says why for each one.</p>
    <div class="discovery-table-wrap"><table><caption>Holehe modules in MyRecon's pinned catalogue, by outcome (tested 8 December 2026)</caption><thead><tr><th scope="col">Outcome</th><th scope="col">Modules</th></tr></thead><tbody><tr><th scope="row">Run: answered correctly in testing</th><td>19</td></tr><tr><th scope="row">Replaced by a MyRecon check for the same service</th><td>10</td></tr><tr><th scope="row">Skipped for safety: the check starts a password reset or sign-up, or MyRecon's guard stops it on every run</th><td>17</td></tr><tr><th scope="row">Skipped: adult site, never reported (anyone can type an address)</th><td>5</td></tr><tr><th scope="row">Skipped: the service blocks automated checks or no longer answers</th><td>64</td></tr><tr><th scope="row">Skipped: answered "no account" even for widely registered addresses</th><td>8</td></tr><tr><th scope="row">Total</th><td>123</td></tr></tbody></table></div>
    <p>The safety skips include Discord, Mail.ru, Samsung, Tumblr, Xing and Yahoo, because their checks can send the address owner an email or create a pending account. Adobe is still checked, by a MyRecon lookup that only asks which sign-in options an address has. A "no signal" on this page never covers a skipped service. Running Holehe yourself checks them, at the cost of possibly alerting the address owner.</p>
  </section>
  <section>
    <h2 id="email-verification-and-limitations">Verification workflow and known limitations</h2>
    <p>Every reverse email signal should be corroborated against a second independent source before you act on it. Breach entries, public profiles and sign-up responses answer three different questions and fail in different ways.</p>
    <ul>
      <li><strong>Distinguish named breaches from stealer logs and combolists:</strong> Named incidents point to one service that lost records; stealer-log collections come from malware on a user's device and often include active passwords and session cookies. Rotate affected credentials and revoke active sessions when passwords or tokens are listed.</li>
      <li><strong>Check a password separately.</strong> <a href="/#tool">Open the toolbox</a> and select Password. Your browser hashes the password locally and sends five characters from the hash to the <a href="https://haveibeenpwned.com/Passwords" target="_blank" rel="noopener noreferrer">Pwned Passwords</a> range service to check for matches.</li>
      <li><strong>Check domain mail authentication separately:</strong> For a custom domain address you manage, follow up with <a href="/#tool=dns">DNS inspection</a> to review published SPF (<a href="https://www.rfc-editor.org/info/rfc7208/" target="_blank" rel="noopener noreferrer">RFC 7208</a>), DKIM (<a href="https://www.rfc-editor.org/info/rfc6376/" target="_blank" rel="noopener noreferrer">RFC 6376</a>) and DMARC (<a href="https://www.rfc-editor.org/info/rfc7489/" target="_blank" rel="noopener noreferrer">RFC 7489</a>) policies.</li>
      <li><strong>Read unresolved counts carefully:</strong> Third-party breach APIs and Holehe target endpoints experience rate limits and anti-bot challenges. MyRecon reports timed-out or blocked checks as unresolved rather than marking the email clean.</li>
    </ul>
    <p>Primary source URLs and pinned module counts checked <time datetime="2026-11-28">28 November 2026</time>. Read our <a href="/about.html#editorial-method">editorial method</a>.</p>
  </section>
  <section>
    <h2 id="what-this-lookup-does-not-do">What does this email lookup not do?</h2>
    <p>It does not tell you who owns an address, find a phone number or home address, read anyone's mail, or confirm that an account belongs to a particular person. It reports breach records and registration signals for one address you enter, and each signal is a lead to check, not an identity.</p>
    <ul>
      <li><strong>No owner name.</strong> A breach record or a registered account says the address was used somewhere, not by whom.</li>
      <li><strong>Opt-out mode for breach-only checks.</strong> With "Check linked accounts" on, each tested service receives the address. Uncheck it to limit the lookup to breach sources.</li>
      <li><strong>No guarantee of absence.</strong> "No signal" and "could not check" are reported separately, and a clean breach result covers only the sources that answered.</li>
    </ul>
  </section>
  <section>
    <h2 id="google-reviews-by-email">Find Google reviews by email</h2>
    <p>Some people leave public Google Maps reviews under a contributor profile tied to their email address. <a href="/deep-search.html">Deep Search</a> takes an exact email, asks a public Google source for a contributor profile, and then collects the public Maps reviews for it: the place, rating, date, text and any owner reply that comes back.</p>
    <p>Guests can preview one finding; an eligible paid account unlocks the full results. Coverage can be partial or capped, and no profile or reviews does not prove that the address has no Google account or activity.</p>
  </section>
  <section>
    <h2 id="how-to-run-a-reverse-email-lookup">How to run a reverse email lookup</h2>
    <ol>
      <li><strong>Enter the address.</strong> Use one you own or have permission to review. Paste it exactly; the lookup checks that address only, not variations of it.</li>
      <li><strong>Review the linked-accounts toggle.</strong> Linked-account checks are on by default to check public profiles and registration signals across 60+ tested services; uncheck the box for a breach-only lookup. Each tested service receives the address.</li>
      <li><strong>Read the result in three parts.</strong> Breaches tell you what was exposed and when. Public profiles tell you what the owner published. Registration signals tell you where the address appears to have an account.</li>
      <li><strong>Act on it.</strong> Change any password that was reused on a breached service, turn on two-factor sign-in, and close accounts you no longer use. The <a href="/guides/check-email-data-breach.html">email breach guide</a> walks through each step.</li>
    </ol>
  </section>
  <section>
    <h2 id="reading-registration-signals">How to read a registration signal</h2>
    <p>A registration check looks at how a service answers when asked about an address, usually on its sign-up or password-reset screen. If the answer differs for a registered address, that difference is the signal. It is good evidence that an account exists. It is not proof of who controls the account today.</p>
    <p>Services change these screens without notice, and many rate-limit or block automated requests. MyRecon reports those as unresolved and counts them, so a partial run never reads as "no accounts". A service that is missing from the results means the lookup found no evidence there, not that no account exists.</p>
    <p>If this started with a verification email you didn't request, follow the <a href="/blog/someone-used-my-email-to-create-an-account.html">guide to unexpected sign-up emails</a> to check the message and contact the service safely.</p>
  </section>
  <section>
    <h2 id="email-lookup-compared">How this compares with other email lookup tools</h2>
    <p>Holehe is the open-source command-line tool behind the linked-account checks; running it yourself needs Python and gives you the raw answers. Have I Been Pwned is the reference for breach notifications and offers its own alerts. MyRecon puts breach data, public profiles and registration signals in one browser lookup and labels what it could not check. See the <a href="/blog/best-email-osint-tools.html">email OSINT tools comparison</a> and the <a href="/blog/best-data-breach-checkers.html">breach checker comparison</a> for more options.</p>
  </section>
  <section>
    <h2 id="related-tools">Related tools</h2>
    <ul>
      <li><a href="/reverse-username-lookup.html">Reverse username lookup</a> for a handle that appears in your results</li>
      <li><a href="/digital-footprint-checker.html">Digital footprint checker</a> for a combined email and username audit</li>
      <li><a href="/blog/password-still-breached-after-change.html">Why an old password still appears in breach results after a reset</a></li>
      <li><a href="/guides/spf-dkim-dmarc-explained.html">SPF, DKIM and DMARC explained</a> if the address is on a domain you run</li>
    </ul>
  </section>
  <section>
    <h2>Frequently asked questions</h2>
    <div class="faq">${emailQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>
  <section>
    <h2>Using email lookups responsibly</h2>
    <p>Look up your own addresses, or addresses you are authorized to review for security work. Do not use the results to harass, track or impersonate anyone. Read the <a href="/terms.html">terms of use</a> and the <a href="/privacy.html">privacy policy</a>.</p>
    <p>Sources and behaviour reviewed <time datetime="2026-11-27">27 November 2026</time>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'Free Reverse Email Lookup: Accounts & Breaches | MyRecon',
  description: 'Check your email for breaches with no sign-up. See exposed data categories, source coverage and optional public profile and linked-account results.',
  url: `${site}/reverse-email-lookup.html`,
  outFileName: 'reverse-email-lookup.html',
  modifiedAt: '2026-11-29',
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
  title: 'Discord ID Lookup: Profile, Avatar & Account Age | MyRecon',
  description: 'Free Discord ID lookup. Paste a user, server or message ID to see the public profile, avatar and badges, the creation date and the account age.',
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
  title: 'EXIF Viewer & Remover: Check Photo Metadata | MyRecon',
  description: 'Free EXIF viewer. See the GPS location, date, camera and serial numbers hidden in a photo, then download a clean copy. Nothing is uploaded.',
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

// 12. Spotify Audio Twin finder (added 2026-12-03). Wrapped 2026 launched on
// 2 Dec 2026 with "Audio Twin". Google autocomplete on 3 Dec: "spotify twin
// finder", "audio twin finder", "how to find my audio twin in spotify".
// Spotify keeps the twin anonymous ("Identifying information is not shared"),
// so this page never looks anyone up: assets/js/audio-twin.js makes match
// codes from details both twins can see (v2: the two "How you're connected"
// artists; v1: both cities, ages and star signs), sorted, so twins who BOTH
// choose to post find each other. Screenshots are read on the device with the
// self-hosted Tesseract.js in assets/vendor/tesseract (card fields only; the
// card shows no username). Never add username extraction, a server upload or
// any search for a stranger from city/age/star sign: that unmasks someone
// Spotify kept anonymous (same reason as the refused stalking pages). Never
// change either code (salts audiotwin-2026-v1/v2, normCity, normArtist, field
// order, sort): codes people already posted would stop matching.
// Option 1 ("Already have their username?") only takes a handle the visitor
// TYPES, one the twin shared with them, and hands it to the existing username
// sweep (/#tool=username&q=). Never derive or suggest a handle from card
// details. The Wrapped look is our own and themes the whole page, chrome
// included (body.twin-body, assets/css/audio-twin.css): no Spotify logo, green
// or fonts. The footer is themed, not removed: it carries the legal links.
// Facts come from Spotify's newsroom post (2 Dec 2026, including its Audio
// Twin demo animation) and help pages read on 3 Dec 2026.
const twinSigns = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];
const twinSignOptions = `<option value="">Choose</option>${twinSigns.map((s) => `<option>${s}</option>`).join('')}`;
const twinOpeners = [
  'Spotify says we\'re Audio Twins. Be honest: did you also have our song on repeat at 2am?',
  'Okay, twin: what\'s one song in your Wrapped you would never admit to in public?',
  'Spotify matched us across a border. Want to start a Blend and see how close our taste really is?',
  'Swap time: send me the song you think I haven\'t heard, and I\'ll send you mine.',
];
const twinQuestions = [
  ['Can you message your Spotify Audio Twin directly on Spotify?', 'No. Spotify shows your twin\'s city, age, star sign, the time of day they usually listen and when they joined, and says identifying information is not shared. There is no profile, follow button or message option for the twin. The only link between you is a song Spotify picks from your twin\'s top tracks.'],
  ['How do I find my Spotify Twin on Instagram or TikTok?', 'Only if your twin is looking too. A city, an age and a star sign match thousands of people, so nobody can be looked up from the card. Drop your screenshots into this page, get your match codes and post them with #AudioTwin. Matching inputs produce the same code. Searching it can surface a public post from someone who used it, including other listeners with the same artist pair.'],
  ['Can my Audio Twin see who I am?', 'They see the same kind of details about you: your city, age, star sign, usual listening time and when you joined Spotify. Spotify says identifying information is not shared, so they learn nothing more unless you post it yourself.'],
  ['Is Spotify Twin the same thing as Audio Twin?', 'Yes. Audio Twin is Spotify\'s name for the Wrapped 2026 story. Many people search for it as Spotify Twin or music twin.'],
  ['Why don\'t I have an Audio Twin in my Wrapped?', 'Spotify says you need to be 18 or older and must match with a twin in another country. If either is not true for you, the Audio Twin story does not appear.'],
  ['How do I start a Spotify Blend with my twin?', 'You need to reach your twin first, because a Blend works by invite link. On mobile, go to Your Library, tap the plus icon, choose Blend, tap Invite and send the link. You can invite up to 10 friends to a Blend, and anyone can leave it later from the three-dot menu.'],
  ['What should I say when I find my Spotify Twin?', `Keep it light and about the music. For example: "${twinOpeners[0]}" or "${twinOpeners[3]}" The match code tool gives you four openers that use your shared artists.`],
  ['Are my Audio Twin screenshots uploaded?', 'No. The page reads the text in your screenshots on your own device, with a reader that downloads once (about 5 MB) and runs in your browser tab. The images, the card details and your match codes never leave your phone or computer.'],
  ['Can I search my Audio Twin\'s username?', 'Only if your twin gives it to you: Spotify never shows it. Once your twin has shared a handle or their Spotify profile link, for example in a reply to your post or a DM, you can open the shared profile or check where a handle appears publicly. Several people can use the same name. A profile result cannot verify a Wrapped pairing. The handle is sent to MyRecon, which checks public profile pages; the person is not notified, and private details are never shown.'],
  ['Can an Audio Twin finder website reveal who my twin is?', 'No. Spotify has not released any way to see who your twin is, and no outside site can see Spotify\'s matches. A site that claims to pull a username from the card is guessing. Sites where twins post their own details only work if both people join, and they cannot prove the person is really your twin.'],
];

const twinBody = `<main id="main" class="container prose discovery-page twin-page">
  <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <span aria-current="page">Spotify Audio Twin finder</span></nav>
  <div class="twin-stage">
    <div class="twin-stage__glow" aria-hidden="true"><span></span><span></span><span></span></div>
    <p class="twin-sticker" aria-hidden="true">Wrapped 2026 edition</p>
    <h1><span class="twin-h1-top">Spotify Audio Twin finder:</span> <span class="twin-h1-big">find your twin</span> <span class="twin-h1-sub">the opt-in way</span></h1>
    <div class="twin-answer" aria-labelledby="twin-direct-answer">
      <h2 id="twin-direct-answer" class="twin-answer__heading">Can I find my Spotify Audio Twin?</h2>
      <p>To find your card, open Spotify on your phone and go to <strong>Home → Wrapped → Your Stories</strong> (<a href="/blog/spotify-audio-twin-not-showing.html">card missing?</a>). If you mean the person on the card, Spotify keeps their identity private. MyRecon generates an opt-in match code in your browser. Both listeners can choose to share their codes and compare cards. MyRecon stores no cards or codes, and a matching code alone cannot verify a Spotify pairing.</p>
      <div class="twin-quick-actions" role="group" aria-label="Choose your next step">
        <button type="button" id="twin-try-example" class="twin-quick-btn twin-quick-btn--primary">Try an example</button>
        <a href="#twin-step-1" class="twin-quick-btn">Make a code from your cards</a>
        <a href="/blog/spotify-audio-twin-not-showing.html" class="twin-quick-btn">Missing the story?</a>
        <a href="#twin-opt-handle" class="twin-quick-btn">Already have a profile link?</a>
      </div>
    </div>
    <p class="twin-fanmade">Independent opt-in tool by MyRecon. Not affiliated with Spotify.</p>

    <div class="twin-options">
      <section class="twin-option twin-option--handle" aria-labelledby="twin-opt-handle">
        <p class="twin-card__step">Option 1</p>
        <h2 id="twin-opt-handle" class="twin-card__title">Already have their username?</h2>
        <p>The card never shows one, but if someone replies to your post with a profile link or handle, you can open the profile they chose to share. A matching name alone cannot confirm who received the other card. MyRecon checks 100 platforms right here for a public profile with that exact handle and shows every one it confirms, with Instagram first. It also searches Spotify for accounts whose display name matches, since most Spotify usernames are random IDs. Got their Spotify profile link instead? Paste that. Free and unlimited on this page, no account needed.</p>
        <form id="twin-handle-form" class="twin-handle-form" autocomplete="off">
          <label for="twin-handle-q">Their username or Spotify profile link</label>
          <div class="twin-handle-row"><input id="twin-handle-q" name="q" maxlength="100" autocapitalize="none" spellcheck="false" placeholder="their_handle or open.spotify.com/user/..." required><button type="submit" class="twin-go">Search platforms</button></div>
        </form>
        <div id="twin-handle-direct" class="twin-handle-direct" hidden></div>
        <p class="twin-hint">The handle is sent to MyRecon, which checks public profile pages. They are not notified (<a href="/guides/does-a-username-search-notify-them.html">how that works</a>). Searches on this page are free with no daily limit, one at a time. Instagram sometimes blocks automated checks, so use the direct links too.</p>
      </section>
      <a class="twin-option twin-option--codes" href="#twin-step-1">
        <span class="twin-card__step">Option 2</span>
        <span class="twin-card__title">Only have the cards?</span>
        <span>Read your Audio Twin screenshots on your device and make a code. If you both choose to post, the code gives you a common search term.</span>
        <span class="twin-option__cta">Start with your screenshots</span>
      </a>
    </div>
    <section id="twin-scan" class="twin-scan" aria-label="Username search results" hidden></section>

    <form id="audio-twin-form" class="twin-form" autocomplete="off" aria-describedby="twin-privacy">
      <div id="twin-step-1" class="twin-card twin-card--upload">
        <p class="twin-card__step">Option 2, step 1</p>
        <h2 class="twin-card__title">Drop in your Audio Twin screenshots</h2>
        <label class="twin-drop" for="twin-shots">
          <span class="twin-drop__big">Choose screenshots</span>
          <span class="twin-drop__small">The card that says "Your audio twin is close to..." and the "How you're connected" card. Read on your phone, never uploaded.</span>
          <input id="twin-shots" type="file" accept="image/*" multiple>
        </label>
        <p id="twin-read-status" class="twin-read-status" role="status" hidden></p>
        <p class="twin-hint"><strong>No screenshots handy?</strong> You can make a match code without uploading any image — just type the details in below, or <button type="button" class="twin-inline-btn" data-try-example>try a worked example</button> first.</p>
        <p class="twin-hint"><strong>Screenshot privacy:</strong> Your screenshots are read locally in your browser and never uploaded. Nobody can get your Spotify username or Instagram from a Wrapped Audio Twin card (<a href="/blog/spotify-audio-twin-privacy.html">what your card reveals</a>).</p>
      </div>

      <div id="twin-confirm" class="twin-card twin-card--pink">
        <p class="twin-card__step">Step 2</p>
        <h2 class="twin-card__title">Is this your twin?</h2>
        <p class="twin-hint">Fix anything we misread. The two artists matter most: your twin sees the same pair.</p>
        <fieldset>
          <legend>How you're connected</legend>
          <div class="twin-field"><label for="artist-from">You two hop from</label><input id="artist-from" name="artist_from" maxlength="60" placeholder="Trueno"></div>
          <div class="twin-field"><label for="artist-to">to</label><input id="artist-to" name="artist_to" maxlength="60" placeholder="Kacey Musgraves"></div>
          <div class="twin-field"><label for="twin-shared">Shared genre or song</label><input id="twin-shared" name="shared" maxlength="80" placeholder="Latin R&amp;B"></div>
        </fieldset>
        <fieldset>
          <legend>What your card says about them</legend>
          <div class="twin-field"><label for="twin-city">Close to</label><input id="twin-city" name="twin_city" maxlength="60" placeholder="Barcelona, Spain" required></div>
          <div class="twin-field"><label for="twin-age">Age</label><input id="twin-age" name="twin_age" type="number" inputmode="numeric" min="18" max="110" placeholder="33" required></div>
          <div class="twin-field"><label for="twin-sign">Star sign</label><select id="twin-sign" name="twin_sign" required>${twinSignOptions}</select></div>
          <div class="twin-field"><label for="twin-listens">Usually listens</label><input id="twin-listens" name="twin_listens" maxlength="30" placeholder="Late night"></div>
          <div class="twin-field"><label for="twin-joined">Joined Spotify</label><input id="twin-joined" name="twin_joined" maxlength="30" placeholder="June 2020"></div>
        </fieldset>
      </div>

      <div class="twin-card twin-card--violet">
        <p class="twin-card__step">Step 3</p>
        <h2 class="twin-card__title">Now you, as their card shows you</h2>
        <fieldset>
          <legend>About you</legend>
          <div class="twin-field"><label for="my-city">Your city</label><input id="my-city" name="my_city" maxlength="60" placeholder="Pune" required></div>
          <div class="twin-field"><label for="my-age">Your age</label><input id="my-age" name="my_age" type="number" inputmode="numeric" min="18" max="110" placeholder="27" required></div>
          <div class="twin-field"><label for="my-sign">Your star sign</label><select id="my-sign" name="my_sign" required>${twinSignOptions}</select></div>
          <p class="twin-hint twin-field--wide">Use the big city nearest to where you usually listen: Spotify shows twins a city you are "close to".</p>
          <div class="twin-field twin-field--wide"><label for="twin-handle">The handle you will post from (optional)</label><input id="twin-handle" name="handle" maxlength="60" autocapitalize="none" spellcheck="false" placeholder="@yourhandle"><p class="twin-hint">Only used to offer a check of what your own handle already shows. It is not added to the caption.</p></div>
        </fieldset>
        <button type="submit" class="twin-go">Make my match codes</button>
      </div>
    </form>
    <p id="twin-privacy" class="twin-privacy">Option 2 runs entirely on your device: screenshots, card details and match codes are never uploaded or saved. Only Option 1 sends anything, the username you type, to MyRecon to check public profile pages. Nothing here searches for a person from their card: the codes only help two people who both choose to post. MyRecon is not affiliated with Spotify; Spotify and Wrapped are trademarks of Spotify AB.</p>
    <div id="audio-twin-result" aria-live="polite"></div>
  </div>

  <section>
    <h2>How the Audio Twin finder works</h2>
    <ol class="twin-steps">
      <li><strong>Screenshot your Audio Twin story.</strong> Open Wrapped in the Spotify app and screenshot the card with your twin's city, age and star sign, plus the "How you're connected" card.</li>
      <li><strong>Get your match codes.</strong> The artist code comes from the two artists on the connection card, which your twin's card names too. The details code comes from both people's city, age and star sign. Both are sorted before they are made, so switching sides produces identical codes when the inputs match.</li>
      <li><strong>Post them and search them.</strong> Share the caption with #AudioTwin and your codes on TikTok, Instagram, Threads, X or Reddit, then search the codes. People who enter the same details can get the same code. Look for someone who has chosen to compare cards.</li>
    </ol>
    <h3>Worked example with fictional listeners</h3>
    <p>Two sample cards show Trueno and Kacey Musgraves, with a 27-year-old Aries in Pune and a 33-year-old Virgo in Munich. Either listener gets the same artist code <code>#TW35T3Q0</code> and details code <code>#AT7DVK7Z</code> if they enter the same information. Typing München instead keeps the artist code and changes the details code to <code>#ATCSJGN1</code>. <a href="/blog/spotify-audio-twin-match-codes.html">See the full match-code walkthrough</a>.</p>
    <p>The details code only matches if you both type the same cities, ages and star signs, and city spellings are the weak point (Munich or München). That is why the artist code leads, why both codes ignore accents, spaces and capitals, and why the caption repeats the details in words for anyone searching by city.</p>
  </section>

  <section>
    <h2>What is Spotify's Audio Twin?</h2>
    <p>Audio Twin is a new story in Spotify Wrapped 2026, which launched on 2 December 2026 and covers listening from 1 January to 15 November 2026. Spotify pairs you with one listener in another country whose taste is close to yours, matching on an artist at the core of your usual sound and one that stands out from your normal rotation.</p>
    <h3>What the Audio Twin cards show</h3>
    <ul>
      <li>Your twin's city and age.</li>
      <li>Their star sign.</li>
      <li>The time of day they most often listen.</li>
      <li>When they joined Spotify.</li>
      <li>A "How you're connected" card: the two artists you both hop between, how many of your top artists are the same, and sometimes a shared top genre or a song you both had on repeat.</li>
      <li>A song Spotify picked from your twin's top tracks, as a gift.</li>
    </ul>
    <p>It does not show a name, username, profile picture or link. Spotify's announcement says identifying information is not shared.</p>
    <h3>Who gets an Audio Twin</h3>
    <p>Spotify says you need to be 18 or older and must match with a twin in another country. To find your Wrapped, tap Home in the Spotify app and pick the Wrapped filter at the top, or tap the Wrapped banner.</p>
  </section>

  <section>
    <h2>Why no website can look up your Audio Twin</h2>
    <p>Spotify knows who your twin is and chose not to say. Nothing on the card is unique: a 24-year-old Virgo in a large city is one of hundreds or thousands of people, and the listening time and join year narrow it very little. A site that says it can turn your card into a username is guessing, or asking you to upload the card so it can match you with whoever else uploaded theirs.</p>
    <p>Please do not try to identify your twin from these details by searching social media for people of that age and city. Your twin agreed to be matched anonymously, not to be found. The match code here works the other way round: both of you choose to step forward, or nothing happens.</p>
  </section>

  <section>
    <h2>How to start a Spotify Blend with your Audio Twin</h2>
    <p>Once you have found each other, a Blend is the natural next step: a shared playlist that updates every day with both people's listening. It works by invite link, which is why you need to reach your twin first.</p>
    <h3>On your phone</h3>
    <ol>
      <li>Go to Your Library and tap the plus icon.</li>
      <li>Choose Blend, then tap Invite.</li>
      <li>Send the link to your twin in whatever app you found them on.</li>
    </ol>
    <h3>On desktop</h3>
    <ol>
      <li>Go to Search, and under Browse all select Made for You.</li>
      <li>Select Create Blend, then click Invite and send the link.</li>
    </ol>
    <p>You can invite up to 10 friends to a Blend, and anyone can leave it from the three-dot menu with Leave Blend.</p>
  </section>

  <section>
    <h2>What to say to your Spotify Twin</h2>
    <p>You already share a playlist's worth of taste, so open with the music. Four openers you can copy:</p>
    <ul>${twinOpeners.map((line) => `<li>${line}</li>`).join('')}</ul>
    <p>Keep the first few messages in the app where you found each other. If it gets strange, you owe a stranger nothing: block and move on.</p>
  </section>

  <section>
    <h2>Help with your Spotify Wrapped Audio Twin</h2>
    <ul>
      <li><a href="/blog/spotify-audio-twin-not-showing.html">Why is my Audio Twin missing?</a> Find the story on mobile and check Spotify’s eligibility rules.</li>
      <li><a href="/blog/spotify-audio-twin-match-codes.html">Why do my match codes differ?</a> Try a worked example with the same cards entered from opposite sides.</li>
      <li><a href="/blog/spotify-audio-twin-privacy.html">Spotify Audio Twin privacy: what your card and post reveal</a> Check screenshot safety, whether your twin sees your name, and what a caption makes public.</li>
      <li><a href="/blog/spotify-audio-twin-vs-blend.html">Audio Twin, Blend or Wrapped Party?</a> Pick a way to compare music with a friend.</li>
    </ul>
  </section>

  <section>
    <h2>Before you post your Audio Twin card</h2>
    <ul>
      <li>Crop the screenshot to the Audio Twin card. Other Wrapped stories can show more about you than you meant to share.</li>
      <li>Post from an account you are happy for a stranger to message.</li>
      <li>Stay at city level. Never add your street, school or workplace.</li>
      <li>Check what your handle already reveals with a free <a href="/username-checker.html">username check</a> on your own name, and read <a href="/digital-footprint-checker.html">what your digital footprint shows</a>.</li>
    </ul>
  </section>

  <section>
    <h2>Spotify Audio Twin questions</h2>
    <div class="faq">${twinQuestions.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>

  <section>
    <h2>Sources</h2>
    <ul>
      <li><a href="https://newsroom.spotify.com/2026-12-02/-wrapped-audio-twin/" target="_blank" rel="noopener noreferrer">Spotify Newsroom: Meet Your Musical Match With Audio Twin</a> (card details, matching, 18+ and other-country rules, gift song; published 2 December 2026).</li>
      <li><a href="https://support.spotify.com/in-en/article/spotify-wrapped/" target="_blank" rel="noopener noreferrer">Spotify Support: Spotify Wrapped</a> (Wrapped period and where to find it; checked <time datetime="2026-12-03">3 December 2026</time>).</li>
      <li><a href="https://support.spotify.com/us/article/social-recommendations-in-playlists/" target="_blank" rel="noopener noreferrer">Spotify Support: Social recommendations in playlists</a> (Blend steps, invite link, 10-person limit; checked <time datetime="2026-12-03">3 December 2026</time>).</li>
    </ul>
    <p>Updated <time datetime="2026-12-03">3 December 2026</time>. Read our <a href="/about.html#editorial-method">editorial method</a>.</p>
  </section>
</main>`;

buildDiscoveryPage({
  title: 'Spotify Audio Twin Finder by MyRecon | Wrapped Match Codes',
  description: 'Find your Audio Twin card in Spotify Wrapped 2026. MyRecon makes optional match codes on your device and never uploads your screenshots.',
  url: `${site}/spotify-audio-twin-finder.html`,
  outFileName: 'spotify-audio-twin-finder.html',
  modifiedAt: '2026-12-03',
  crumbLabel: 'Spotify Audio Twin finder',
  questions: twinQuestions,
  bodyHtml: twinBody,
  bodyClass: 'twin-body',
  ogImage: {
    src: '/assets/img/og-audio-twin-2026.jpg',
    type: 'image/jpeg',
    alt: 'Spotify Audio Twin finder by MyRecon: find your twin the opt-in way. Free, not affiliated with Spotify.',
  },
  webApplication: {
    '@type': 'WebApplication',
    name: 'MyRecon Spotify Audio Twin finder',
    url: `${site}/spotify-audio-twin-finder.html`,
    image: `${site}/assets/img/og-audio-twin-2026.jpg`,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  },
});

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
