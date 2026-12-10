const fs = require('node:fs');
const path = require('node:path');
let writeIfChangedSafe;
try { ({ writeIfChangedSafe } = require('./safe-fs')); } catch {
  writeIfChangedSafe = (filePath, content, encoding = 'utf8') => {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        if (fs.existsSync(filePath) && fs.readFileSync(filePath, encoding) === content) return false;
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, content, encoding);
        return true;
      } catch (err) {
        if ((!['UNKNOWN', 'EBUSY', 'EPERM', 'EACCES'].includes(err.code) && err.errno !== -4094) || attempt === 5) throw err;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 75 * (attempt + 1));
      }
    }
    return false;
  };
}
const root = path.resolve(__dirname, '..');
const site = 'https://www.myrecon.xyz';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const media = JSON.parse(fs.readFileSync(path.join(root, 'content/blog-media.json'), 'utf8'));
const out = path.join(root, 'videos');
fs.mkdirSync(out, { recursive: true });
const template = fs.readFileSync(path.join(root, 'about.html'), 'utf8');
function page(title, description, route, body, video, faqItems) {
  const url = site + route;
  const pageTitle = `${title} | MyRecon`.length < 40 ? `${title}: Video Guide | MyRecon` : `${title} | MyRecon`;
  const crumbs = [{ '@type': 'ListItem', position: 1, name: 'MyRecon', item: site + '/' }, { '@type': 'ListItem', position: 2, name: 'Videos', item: site + '/videos/' }];
  if (route !== '/videos/') crumbs.push({ '@type': 'ListItem', position: 3, name: title, item: url });
  let html = template.replace(/<script\b[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(pageTitle)}</title>`)
    .replace(/(<meta\b[^>]*(?:name="(?:description|twitter:description)"|property="og:description")[^>]*content=")[^"]*/g, (_, before) => before + esc(description))
    .replace(/(<meta\b[^>]*(?:name="twitter:title"|property="og:title")[^>]*content=")[^"]*/g, (_, before) => before + esc(title))
    .replace(/https:\/\/www\.myrecon\.xyz\/about\.html/g, url)
    .replace(/<main\b[^>]*>[\s\S]*?<\/main>/, `<main id="main" class="container"><article class="article"><h1>${esc(title)}</h1>${body}</article></main>`)
    .replace(/(<meta\b[^>]*name="robots"[^>]*content=")[^"]*/i, (_, before) => before + 'index, follow, max-video-preview:-1, max-image-preview:large');
  const graph = [{ '@type': 'BreadcrumbList', itemListElement: crumbs }];
  if (video) {
    graph.push(video);
    html = html.replace(/^[ \t]*<meta (?:property="og:(?:type|image(?::[^"]+)?)"|name="twitter:image(?::alt)?")[^>]*>\r?\n/gm, '');
    const preview = [
      ['property', 'og:type', 'video.other'],
      ['property', 'og:video', video.contentUrl],
      ['property', 'og:video:type', 'video/mp4'],
      ['property', 'og:video:image', video.thumbnailUrl],
      ['property', 'og:image', video.thumbnailUrl],
      ['property', 'og:image:type', 'image/jpeg'],
      ['property', 'og:image:alt', title],
      ['name', 'twitter:image', video.thumbnailUrl],
      ['name', 'twitter:image:alt', title],
    ].map(([attribute, key, value]) => `  <meta ${attribute}="${key}" content="${esc(value)}">`).join('\n');
    html = html.replace('  <meta property="og:site_name"', marker => preview + '\n' + marker);
  }
  if (Array.isArray(faqItems) && faqItems.length) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: faqItems.map(({ q, a }) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    });
  }
  const schema = { '@context': 'https://schema.org', '@graph': graph };
  const searchCss = /\/assets\/(?:optimized\/)?css\/search-discovery(?:\.[a-f0-9]{12})?\.css/.test(html) ? '' : '<link rel="stylesheet" href="/assets/css/search-discovery.css">';
  return html.replace(/[ \t]+$/gm, '').replace('</head>', `${searchCss}<script type="application/ld+json">${json(schema)}</script></head>`);
}
const mediaEntries = Object.entries(media);
for (let idx = 0; idx < mediaEntries.length; idx++) {
  const [slug, m] = mediaEntries[idx];
  for (const suffix of ['.mp4', '-poster.jpg', '.vtt']) if (!fs.existsSync(path.join(root, 'assets/media/blog', slug + suffix))) throw Error('Missing video asset: ' + slug + suffix);
  const route = `/videos/${slug}.html`;
  const video = { '@type': 'VideoObject', '@id': site + route + '#video', name: m.title, description: m.description, uploadDate: m.uploadDate, thumbnailUrl: site + `/assets/media/blog/${slug}-poster.jpg`, contentUrl: site + `/assets/media/blog/${slug}.mp4`, duration: 'PT32S', inLanguage: 'en', transcript: m.steps.map(([h,t]) => `${h}. ${t}`).join(' '), mainEntityOfPage: site + route };
  const nextStep = m.nextStep;
  const nextStepLink = nextStep ? `<p><a class="btn btn-primary" href="${esc(nextStep.href)}">${esc(nextStep.label)}</a></p>` : '';
  const guideHref = nextStep?.guideHref || `/blog/${slug}.html`;
  const toolLink = nextStep ? '' : ', <a href="/#tool">try the MyRecon OSINT scanner</a>';
  const overviewHtml = Array.isArray(m.overview) && m.overview.length
    ? `<h2>Why this workflow matters</h2>${m.overview.map(p => `<p>${esc(p)}</p>`).join('')}`
    : '';
  const pitfallsHtml = Array.isArray(m.pitfalls) && m.pitfalls.length
    ? `<h2>Common verification pitfalls to avoid</h2><ul>${m.pitfalls.map(item => `<li>${esc(item)}</li>`).join('')}</ul>`
    : '';
  // Written per video: what each on-screen step means in practice.
  const stepDetailsHtml = Array.isArray(m.stepDetails) && m.stepDetails.length === m.steps.length
    ? `<h2>How to do each step</h2>${m.steps.map(([h], i) => `<h3>${i + 1}. ${esc(h)}</h3><p>${esc(m.stepDetails[i])}</p>`).join('')}`
    : '';
  const faqHtml = Array.isArray(m.faq) && m.faq.length
    ? `<h2>Frequently asked questions</h2>${m.faq.map(({ q, a }) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}`
    : '';
  const relatedVideos = [1, 2, 3].map(offset => mediaEntries[(idx + offset) % mediaEntries.length]);
  const relatedHtml = `<h2>Related video guides</h2><ul>${relatedVideos.map(([rSlug, rMedia]) => `<li><a href="/videos/${esc(rSlug)}.html">${esc(rMedia.title)}</a>: ${esc(rMedia.description)}</li>`).join('')}</ul>`;
  const body = `<video class="watch-video" controls playsinline preload="metadata" width="1280" height="720" poster="/assets/media/blog/${slug}-poster.jpg" aria-label="${esc(m.title)}"><source src="/assets/media/blog/${slug}.mp4" type="video/mp4"><track kind="captions" src="/assets/media/blog/${slug}.vtt" srclang="en" label="English" default></video><p>${esc(m.description)}</p><p>32 seconds. Silent explainer with on-screen text and English captions.</p>${nextStepLink}${overviewHtml}<h2>Video transcript</h2><ol>${m.steps.map(([h,t]) => `<li><strong>${esc(h)}.</strong> ${esc(t)}</li>`).join('')}</ol>${stepDetailsHtml}${pitfallsHtml}${faqHtml}<h2>Put the workflow into practice</h2><p><a href="${esc(guideHref)}">Read the full guide, sources and limitations</a>${toolLink}, or <a href="/videos/">browse all explainers</a>.</p>${relatedHtml}`;
  writeIfChangedSafe(path.join(out, slug + '.html'), page(m.title, m.description, route, body, video, m.faq));
  const articlePath = path.join(root, 'blog', slug + '.html');
  // A merged article keeps its video; the link to it resolves through editorial-redirects.json.
  if (!fs.existsSync(articlePath)) continue;
  let article = fs.readFileSync(articlePath, 'utf8');
  if (!article.includes(`href="${route}"`)) article = article.replace('</video>', `</video><p><a href="${route}">Watch this explainer on its dedicated video page</a>.</p>`);
  writeIfChangedSafe(articlePath, article);
}
const hubBody = `<p>Watch short, 32-second captioned OSINT explainers built for fast visual review. Every video covers a single public-source workflow, from username verification and tool benchmarking to Instagram privacy checks and digital footprint cleanup, without background audio so you can follow along silently with English captions.</p>`
  + `<p>Each video page includes a full step-by-step transcript, common verification pitfalls, frequently asked questions, and a direct link to the full sourced article. Use these walkthroughs alongside the <a href="/#tool">MyRecon OSINT scanner</a>, <a href="/username-checker.html">username checker</a>, <a href="/digital-footprint-checker.html">digital footprint checker</a>, and <a href="/guides/">OSINT guides</a>.</p>`
  + `<h2>All captioned OSINT video guides</h2><ul>${mediaEntries.map(([slug,m]) => `<li><a href="/videos/${slug}.html">${esc(m.title)}</a><p>${esc(m.description)}</p></li>`).join('')}</ul>`
  + `<h2>Which video to watch first</h2>`
  + `<p><strong>If you are choosing a tool,</strong> start with <a href="/videos/top-10-osint-tools.html">choosing an OSINT tool for the question</a>, then <a href="/videos/best-username-search-tools.html">evaluating a username search tool</a>, which shows how to test any checker on a handle you own before trusting it. <a href="/videos/sherlock-vs-maigret-vs-myrecon.html">Comparing three username research workflows</a> covers what a fair side-by-side test needs, and <a href="/videos/free-osint-tools-for-beginners.html">a small OSINT practice exercise</a> is the gentlest starting point if you have never used these tools.</p>`
  + `<p><strong>If you are checking a username or profile,</strong> watch <a href="/videos/social-media-username-search.html">reviewing a handle across social platforms</a> for the general method, and <a href="/videos/instagram-username-search.html">checking an Instagram username</a> or <a href="/videos/instagram-osint-public-profile-guide.html">keeping an Instagram evidence record</a> for that platform. <a href="/videos/social-media-osint-tools.html">Building a social media research workflow</a> explains which tool suits which task, and <a href="/videos/osint-tools-for-journalists.html">verifying a public claim before publishing</a> applies the same habits to reporting.</p>`
  + `<p><strong>If you are protecting your own accounts,</strong> <a href="/videos/digital-footprint-checker.html">turning a footprint check into a cleanup plan</a> walks through deciding what to secure, edit or close, and <a href="/videos/instagram-stalking-and-privacy.html">responding to unwanted Instagram contact</a> covers blocking, reporting and reducing what strangers can see.</p>`
  + `<h2>Format, captions and reuse</h2><p>Each video is a 1280 by 720 MP4 file, 32 seconds long, with no soundtrack. The words appear on screen and in an English WebVTT caption track, so the videos work on mute, on slow connections and with screen readers, which can read the transcript printed on every video page. Each page also explains every step in more detail than the video has room for, lists common mistakes and answers frequent questions.</p><p>To share a video, link its page rather than the MP4 file, so readers also get the full explanation and the limits that go with each step.</p>`
  + `<h2>How to use these walkthroughs in a real audit</h2><p>Start with the workflow closest to your current question, note what public evidence the method can and cannot establish, and verify every returned URL directly at the source platform. If you want a full product tour of MyRecon itself, see the <a href="/watch.html">60-second MyRecon product walkthrough</a> or explore the <a href="/guides/">step-by-step OSINT guides</a>.</p>`;
writeIfChangedSafe(path.join(out, 'index.html'), page('Public-source research video guides', 'Watch short captioned OSINT video guides for public username checks, social media profile verification, and personal digital footprint cleanup.', '/videos/', hubBody));
console.log(`[videos] Built ${mediaEntries.length} watch pages and video hub`);
