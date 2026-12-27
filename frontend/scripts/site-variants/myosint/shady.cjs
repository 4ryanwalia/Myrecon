'use strict';
// Shady: a third look beside light and dark, chosen with the theme button. It is
// dark with other colors on top, so scripts that know only light and dark still work.
// The first line runs before anything is drawn, so a saved choice never flashes.
const early = '\n<script>try{const r=document.documentElement;if(localStorage.getItem("myosint-look")==="shady"&&localStorage.getItem("myrecon-theme")==="dark"){r.dataset.theme="dark";r.dataset.look="shady"}}catch(e){}</script>';
const files = '<link rel="stylesheet" href="/assets/css/myosint-shady.css">\n<script src="/assets/js/myosint-shady.js" defer></script>\n';

/** After the delight layer: its script holds the click first, then lets it through. */
function shadyLook(html) {
  if (!html.includes('id="themeToggle"')) return html;
  const page = html.replace(/<meta charset="[^"]*"\s*\/?>/i, tag => tag + early).replace('</head>', files + '</head>');
  if (!page.includes(early) || !page.includes(files)) throw new Error('Shady: the page head changed');
  return page;
}

/** The cookie page lists everything the site keeps in the browser. */
function cookieRow(html) {
  const after = /<tr><td><code>myrecon-theme<\/code>[\s\S]*?<\/tr>/;
  if (!after.test(html)) throw new Error('Shady: the theme row on the cookie page moved');
  return html.replace(after, row => row + '\n            <tr><td><code>myosint-look</code></td><td>Local storage</td><td>Remembers that you chose the Shady look. Removed when you switch back.</td><td>Until you clear it</td></tr>');
}

module.exports = { shadyLook, cookieRow };
