/*
 * Adds one link to our sister site's free website check to the shared footer.
 *
 * Runs only inside `npm run build`, so it reaches both deployed sites. The daily
 * Breach Files job runs build-site.js alone and commits what it renders. Keeping
 * the link out of build-site.js means it lives here, not in 340 tracked pages.
 *
 * nofollow: the link is for visitors who own a website, not a sitewide search
 * signal for another brand. The address is fixed and names the place clicked.
 * site-variant.js then puts MyOSINT's own name in it.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['.git', '.vercel', 'assets', 'content', 'data', 'node_modules', 'scripts', 'tests', 'ar', 'de', 'es', 'fr', 'nl', 'ru']);
const LINK = '<li><a href="https://bugsnaps.in/free-website-security-check?utm_source=myrecon&amp;utm_medium=referral&amp;utm_campaign=footer"'
  + ' target="_blank" rel="noopener nofollow">Website security check (BugSnaps)</a></li>';
const AFTER = '<li><a href="/contact.html">Contact</a></li>';

function addSisterLink(html) {
  return html.replace(/<footer class="site-footer">[\s\S]*?<\/footer>/, footer =>
    footer.includes('/free-website-security-check?') ? footer : footer.replace(AFTER, AFTER + LINK));
}

function run(dir = ROOT) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (!SKIP.has(entry.name)) count += run(full); continue; }
    if (!entry.name.endsWith('.html')) continue;
    const html = fs.readFileSync(full, 'utf8');
    const next = addSisterLink(html);
    if (next !== html) { fs.writeFileSync(full, next, 'utf8'); count++; }
  }
  return count;
}

if (require.main === module) console.log(`[sister-link] added to ${run()} footers`);
module.exports = { addSisterLink };
