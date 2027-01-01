'use strict';
/* Story design, MyOSINT only: redraws finished breach and case-file pages.
 *
 * Runs on the built site after every generator and before optimize-assets.js, which then hashes, minifies and
 * bundles the two stylesheets and scripts like all others. It changes the <article> only. rollout.js says which
 * pages take part. Each new page is compared with the old one (verify.js); if anything went missing, the old
 * page stays and the build says so, so a surprising page can never stop the daily release. */
const fs = require('node:fs');
const path = require('node:path');
const rollout = require('./rollout');
const sensitiveCases = require('./sensitive-cases');
const { verify } = require('./verify');

const ORIGIN = 'https://www.myosintapp.com';
const KINDS = [
  { dir: 'breaches', name: 'line', pages: 'breaches', caseFile: false },
  { dir: 'breaches/case-files', name: 'folder', pages: 'cases', caseFile: true },
];
const PIP = `.pip{display:block;overflow:visible}.pip-shady{display:none}:root[data-look="shady"] .pip-shady{display:inline}:root[data-look="shady"] .pip-tuft{display:none}
@media (prefers-reduced-motion:no-preference){.pip-eyes{transform-box:fill-box;transform-origin:50% 50%;animation:pip-blink 4.6s infinite}}
@keyframes pip-blink{0%,94%,100%{transform:scaleY(1)}97%{transform:scaleY(.08)}}
`;

// The optimizer renames and merges the stylesheets, so the article's own class says that a page is done.
const REDRAWN = /<article class="[^"]* (?:nl|tf)[ "]/;

function redraw(html, { slug, caseFile }) {
  const kind = KINDS[caseFile ? 1 : 0], sensitive = caseFile && sensitiveCases.has(slug);
  const quiet = sensitive || html.includes('id="bxSensitive"');
  const page = require(`./${kind.name}/transform`)(html, { slug, sensitive })
    .replace('</head>', `<link rel="stylesheet" href="/assets/css/story-${kind.name}.css">\n</head>`)
    .replace(/<\/body>(?![\s\S]*<\/body>)/, `<script src="/assets/js/story-${kind.name}.js" defer></script>\n</body>`);
  const url = `${ORIGIN}/${kind.dir}/${slug}.html`;
  return { page, problems: verify(html, page, { url, caseFile, quiet }) };
}

function copyAssets(root, name) {
  const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8');
  const write = (type, body) => { fs.mkdirSync(path.join(root, 'assets', type), { recursive: true }); fs.writeFileSync(path.join(root, 'assets', type, `story-${name}.${type}`), body, 'utf8'); };
  write('css', PIP + read(`${name}/style.css`));
  write('js', read(`${name}/client.js`).replace('/*YIELD*/', () => read('yield-bar.js').trim()));
}

function run(root, chosen = rollout) {
  const done = [], kept = [];
  for (const { dir, name, pages, caseFile } of KINDS) {
    const folder = path.join(root, dir), wanted = chosen[pages];
    if (!fs.existsSync(folder)) continue;
    const before = done.length;
    for (const file of fs.readdirSync(folder).sort()) {
      const slug = file.replace(/\.html$/, '');
      if (slug === file || slug === 'index' || !(wanted === 'all' || wanted.has(slug))) continue;
      const full = path.join(folder, file), html = fs.readFileSync(full, 'utf8');
      if (!html.includes('class="article breach-article') || REDRAWN.test(html)) continue;
      let result; try { result = redraw(html, { slug, caseFile }); } catch (error) { result = { problems: [error.stack || String(error)] }; }
      if (result.problems.length) { kept.push({ page: `/${dir}/${file}`, problems: result.problems }); continue; }
      fs.writeFileSync(full, result.page, 'utf8'); done.push(`/${dir}/${file}`);
    }
    if (done.length > before) copyAssets(root, name);
  }
  console.log(`[story-design] redrew ${done.length} page(s)`);
  for (const { page, problems } of kept) console.warn(`[story-design] WARNING: ${page} keeps its old design: ${problems.slice(0, 5).join('; ')}`);
  return { done, kept };
}

module.exports = { run, redraw, REDRAWN };
