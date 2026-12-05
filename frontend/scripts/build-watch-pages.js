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
function page(title, description, route, body, video) {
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
  const schema = { '@context': 'https://schema.org', '@graph': graph };
  const searchCss = /\/assets\/(?:optimized\/)?css\/search-discovery(?:\.[a-f0-9]{12})?\.css/.test(html) ? '' : '<link rel="stylesheet" href="/assets/css/search-discovery.css">';
  return html.replace(/[ \t]+$/gm, '').replace('</head>', `${searchCss}<script type="application/ld+json">${json(schema)}</script></head>`);
}
for (const [slug, m] of Object.entries(media)) {
  for (const suffix of ['.mp4', '-poster.jpg', '.vtt']) if (!fs.existsSync(path.join(root, 'assets/media/blog', slug + suffix))) throw Error('Missing video asset: ' + slug + suffix);
  const route = `/videos/${slug}.html`;
  const video = { '@type': 'VideoObject', '@id': site + route + '#video', name: m.title, description: m.description, uploadDate: m.uploadDate, thumbnailUrl: site + `/assets/media/blog/${slug}-poster.jpg`, contentUrl: site + `/assets/media/blog/${slug}.mp4`, duration: 'PT32S', inLanguage: 'en', transcript: m.steps.map(([h,t]) => `${h}. ${t}`).join(' '), mainEntityOfPage: site + route };
  const nextStep = m.nextStep;
  const nextStepLink = nextStep ? `<p><a class="btn btn-primary" href="${esc(nextStep.href)}">${esc(nextStep.label)}</a></p>` : '';
  const guideHref = nextStep?.guideHref || `/blog/${slug}.html`;
  const toolLink = nextStep ? '' : ', <a href="/#tool">try the MyRecon OSINT scanner</a>';
  const body = `<video class="watch-video" controls playsinline preload="metadata" width="1280" height="720" poster="/assets/media/blog/${slug}-poster.jpg" aria-label="${esc(m.title)}"><source src="/assets/media/blog/${slug}.mp4" type="video/mp4"><track kind="captions" src="/assets/media/blog/${slug}.vtt" srclang="en" label="English" default></video><p>${esc(m.description)}</p><p>32 seconds. Silent explainer with on-screen text and English captions.</p>${nextStepLink}<h2>Video transcript</h2><ol>${m.steps.map(([h,t]) => `<li><strong>${esc(h)}.</strong> ${esc(t)}</li>`).join('')}</ol><h2>Put the workflow into practice</h2><p><a href="${esc(guideHref)}">Read the full guide, sources and limitations</a>${toolLink}, or <a href="/videos/">browse all explainers</a>.</p>`;
  writeIfChangedSafe(path.join(out, slug + '.html'), page(m.title, m.description, route, body, video));
  const articlePath = path.join(root, 'blog', slug + '.html');
  // A merged article keeps its video; the link to it resolves through editorial-redirects.json.
  if (!fs.existsSync(articlePath)) continue;
  let article = fs.readFileSync(articlePath, 'utf8');
  if (!article.includes(`href="${route}"`)) article = article.replace('</video>', `</video><p><a href="${route}">Watch this explainer on its dedicated video page</a>.</p>`);
  writeIfChangedSafe(articlePath, article);
}
writeIfChangedSafe(path.join(out, 'index.html'), page('Public-source research video guides', 'Watch short captioned OSINT video guides for public username checks, social media profile verification, and personal digital footprint cleanup.', '/videos/', `<p>Choose a short workflow, watch the captioned explainer, then follow the full sourced guide or <a href="/#tool">open the MyRecon OSINT tool</a>.</p><ul>${Object.entries(media).map(([slug,m]) => `<li><a href="/videos/${slug}.html">${esc(m.title)}</a><p>${esc(m.description)}</p></li>`).join('')}</ul>`));
console.log(`[videos] Built ${Object.keys(media).length} watch pages and video hub`);
