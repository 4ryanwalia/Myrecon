// Presentation-only changes for the MyOSINT publication, after link and brand normalization.
const fs = require('node:fs');
const path = require('node:path');
const tools = [
  ['Username search', '/#tool', 'username'], ['Email exposure', '/#tool=email', 'email'],
  ['Deep Search', '/deep-search.html'], ['Domain lookup', '/#tool=domain', 'domain'],
  ['DNS lookup', '/#tool=dns', 'dns'], ['IP lookup', '/#tool=ip', 'ip'],
  ['Password exposure', '/#tab-password', 'password'], ['Footprint tools', '/footprint'],
  ['Remove photo metadata', '/exif-viewer.html'], ['Check a link', '/link-checker.html'],
];
const resources = [
  ['Sample report', '/#example-investigation'], ['Breach files', '/breaches/'],
  ['Guides', '/guides/'], ['Blog', '/blog/'], ['Benchmarks', '/#benchmarks'],
  ['Research', '/research/'], ['Android app', '/app.html'], ['Services', '/services.html'],
  ['About MyOSINT', '/about.html'],
  ['Privacy guides', '/privacy/'], ['Compare tools', '/vs/'], ['Profile guides', '/find/'],
];
function menu(label, links) {
  return `<details class="ms-menu"><summary>${label}</summary><div class="ms-links">${links.map(([text,url,mode]) =>
    `<a href="${url}"${mode ? ` data-mode="${mode}"` : ''}>${text}</a>`).join('')}</div></details>`;
}
function header(html, page) {
  // Leave specialized headers (e.g. the separate footprint app) alone.
  if (!html.includes('id="navLinks"') || !html.includes('id="navToggle"')) return html;
  // Account-enabled pages already render a session-aware button.
  const accountLink = html.includes('/assets/js/account.js') ? '' :
    '<a class="ms-sign-in" href="/#free-account" aria-label="Sign in with Google or create a free MyOSINT account">Sign in</a>';
  return html.replace(/<header class="nav(?: editorial-nav)?">[\s\S]*?<\/header>/, block => block
    .replace(/<header class="nav( editorial-nav)?">/, '<header class="nav$1 ms-header">')
    .replace(/<nav class="nav-links" id="navLinks"[^>]*>[\s\S]*?<\/nav>/, `<nav class="nav-links" id="navLinks" aria-label="Primary">
        ${menu('Tools', tools)}${menu('Resources', resources)}
        <a href="/pricing"${page === '/pricing.html' ? ' aria-current="page"' : ''}>Pricing</a>
      </nav>`)
    .replace('id="navToggle"', 'id="navToggle" data-nav-bound="1" aria-expanded="false" aria-controls="navLinks"')
    .replace(/(<button[^>]+id="navToggle")/, `${accountLink}<a class="ms-pro" href="/pricing#plans">Try Pro <span aria-hidden="true">↗</span></a>\n      $1`));
}

function homepage(html) {
  const sample = `<a class="ms-sample" href="#example-investigation"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h5"/></svg>See a sample report <span aria-hidden="true">↗</span></a>`;
  let related = '';
  html = html.replace(/<nav class="tool-support"[\s\S]*?<\/nav>/, block => { related = block; return ''; });
  return html
    .replace('<p class="eyebrow">Free OSINT tools</p>', '')
    .replace(/(<p class="lead" data-site-identity>)[\s\S]*?<\/p>/,
      '$1See where your username appears online and check your email for known breaches.</p>')
    .replace('Start free. The Pro plan unlocks unlimited Deep Search, Standard scans and Extended scans.', 'Start free. Try Pro for full Deep Search reports, and unlimited Standard and Extended scans.')
    .replace(/<a class="home-video-link"[\s\S]*?<\/a>/, '')
    // Only this publication uses the sweep-synchronized illustration.
    .replace('</body>', '<script src="/assets/js/myosint-orbit.js" defer></script>\n</body>')
    .replace(/<div class="orbit" id="fxOrbit"[\s\S]*?(?=<!-- The tool lives)/, block => block
      .replace(/role="group" aria-label="Illustration:[^"]*"/, 'data-ms-sweep aria-hidden="true"')
      .replace(/<button [^>]*id="orbitPause"[^>]*>[\s\S]*?<\/button>/, '')
      .replace(/<b class="tag"[^>]*>[^<]*<\/b>/g, '')
      .replace('<use href="/assets/img/platforms.svg#medium"/>', '<ellipse cx="6.5" cy="12" rx="6.5" ry="7"/><ellipse cx="17" cy="12" rx="3" ry="6.6"/><ellipse cx="22.5" cy="12" rx="1.25" ry="5.9"/>')
      .replace(/<div class="orbit-ring /g, '<div aria-hidden="true" class="orbit-ring '))
    .replace('<div class="tool-tabs" id="toolTabs"', '<div class="ms-modes"><div class="tool-tabs" id="toolTabs"')
    .replace(/(?=\s*<div class="panel" role="tabpanel" id="toolPanel")/,
      '<button type="button" class="ms-more" aria-controls="toolTabs" aria-expanded="false">More tools</button></div>')
    .replace('<div class="panel-title">Run a lookup<span class="pt-status" aria-hidden="true"></span></div>', '')
    .replace('id="panelSub"', 'id="panelSub" aria-live="polite"')
    .replace('<div class="email-options"', '<p class="ms-deep-context" id="ms-deep-context">Use your own details or information you have permission to review. Searches may reach external providers. <a href="/privacy.html">Privacy details</a></p><div class="email-options"')
    .replace('aria-describedby="panelSub"', 'aria-describedby="panelSub ms-error" aria-keyshortcuts="/"')
    .replace('id="queryInput"', 'id="queryInput" enterkeyhint="search"')
    .replace('<button class="btn btn-ghost" id="dsStop"', '<a id="ms-deep-upgrade" class="btn" href="/pricing#plans" hidden>Review Pro plans</a><button class="btn btn-ghost" id="dsStop"')
    .replace('<button class="reveal-btn"', '<kbd class="ms-shortcut" aria-hidden="true">/</kbd><button class="reveal-btn"')
    .replace('<div class="detect-hint"', '<div id="ms-error" role="alert" hidden></div><div class="detect-hint"')
    .replace('aria-describedby="linkedAccountsHelp" checked','aria-describedby="linkedAccountsHelp"')
    .replace(/(id="linkedAccountsHelp">).*?<\/span>/, '$1Optional. This sends your email to the additional services checked. Leave off for a breach check only.</span>')
    .replace('id="scopeNote"', 'id="scopeNote" aria-live="polite"')
    .replace('<a class="hint" id="scopeTrial"', `<div id="free-account" tabindex="-1">
                  <div class="ms-free-offer">
                    <span id="ms-free-benefit"><strong>5 free Standard scans a day</strong> across 560+ sites with full results. No card needed.</span>
                    <button type="button" id="ms-free-signin" aria-describedby="ms-free-benefit" disabled>Sign in with Google</button>
                  </div>
                  <a href="/pricing#account" id="ms-account-link" hidden>View your account →</a>
                  <span id="ms-signin-status" role="status"></span>
                  <noscript>Enable JavaScript to sign in.</noscript>
                </div>
                <a class="hint" id="scopeTrial"`)
    .replace('Want to look further? Try Pro free for 3 days →','Compare Pro and review trial terms →')
    .replace(/<p class="hero-trial-invite">[\s\S]*?<\/p>/, `<div class="ms-under">${sample}`)
    .replace(/<span class="privacy-summary">[\s\S]*?<\/span><\/span>/,'<span class="privacy-summary">How we handle data</span>')
    .replace(/<p class="tool-foot">[\s\S]*?<\/p>/,'<a href="/" class="ms-reset" id="toolExit">Back to overview</a></div>')
    .replace('<section class="section home-video"', `<section class="ms-related container" aria-label="More ways to explore"><div id="ms-ideas"></div>${related}<a href="/vs/">Compare tools</a></section>\n    <section class="section home-video"`)
    .replace(/\s*<script data-pointer-effect [^>]*><\/script>/g, '');
}

function workspacePage(html, page) {
  const home = page === '/index.html';
  const deep = page === '/deep-search.html';
  const pricing = page === '/pricing.html';
  if (home || deep || pricing) {
    html = html.replace('</head>', '<script src="/assets/js/myosint-checkout-return.js" defer></script>\n</head>');
  }
  if (page === '/privacy.html') {
    html = html.replace('<li><strong>Automatic recent lookup history is disabled.', '<li><strong>Optional checkout measurement.</strong> If you enable it in Tool analytics settings, we record the latest time your account reached each trial step. This excludes your searches, results and payment details.</li><li><strong>Automatic recent lookup history is disabled.');
    html = html.replace('Results remain in the current page.', 'If you open pricing from a completed report, this tab keeps one encrypted copy for up to 30 minutes so you can return without another scan. The key stays with the original browser history entry. The copy is cleared on return or sign-out. Password checks are excluded.');
  }
  // Keep both the visible FAQ and its JSON-LD consistent with the opt-in form.
  if (page === '/reverse-email-lookup.html') {
    html = html.replaceAll('Uncheck the linked-accounts option for a breach-only lookup.', 'Linked-account checks are optional and off by default.')
      .replaceAll('you can uncheck the option for a breach-only lookup', 'the default check is limited to breach sources')
      .replace('Uncheck linked-account checks for a breach-only lookup.', 'Only breach sources are checked by default.')
      .replace('Linked-account checks are on by default; uncheck the option for a breach-only lookup.', 'Before checking linked accounts, confirm sharing in the search tool.')
      .replace('(on by default, opt-out available)', '(optional)')
      .replace('enabled (on by default)', 'enabled')
      .replace('so uncheck it if you only want breach results', 'so leave it off if you only want breach results')
      .replace('Opt-out mode for breach-only checks.', 'Choose what to share.')
      .replace('Uncheck it to limit the lookup to breach sources.', 'It stays off for a breach-only check.')
      .replace('Linked-account checks are on by default to check public profiles and registration signals across 60+ tested services; uncheck the box for a breach-only lookup.', 'Linked-account checks are off by default. Only confirm additional checks if you agree to share the address.');
  }
  const shared = html.includes('id="navLinks"') && html.includes('id="navToggle"') && /<header class="nav(?: editorial-nav)?">/.test(html);
  if (shared || home || pricing || deep) {
    html = header(html, page)
      .replace('<body', '<body data-ms-site')
      .replace(/<meta name="theme-color" content="[^"]*">/, '<meta name="theme-color" content="#101111">')
      .replace(/<username-search-input (?=[^>]*tool="email")(?![^>]*breach-first)/g, '<username-search-input breach-first ')
      .replace('</head>', '<link rel="stylesheet" href="/assets/css/myosint-shared.css">\n<script src="/assets/js/myosint-workspace.js" defer></script>\n</head>');
  }
  // Keep Android in the navigation and page flow without obscuring the workspace.
  if (home || deep) html = html.replace(/<script src="\/assets\/js\/(?:app-nudge|breaches-cue)\.js[^"]*" defer><\/script>/g,'');
  if (home) html = homepage(html).replace(' aria-label="Play the MyOSINT product video" data-home-video-play', ' data-home-video-play');
  if (home || deep) html = html.replace('<div id="dsOut"', '<div role="region" id="dsOut"')
    .replace('Start with a 3-day free trial; automatic renewal until cancelled.',
      'Eligible accounts can start a 3-day trial with payment authorization. Subscriptions renew automatically until cancelled.')
    .replaceAll('href="/pricing">Try Pro free for 3 days <span', 'href="/pricing">Compare Pro plans <span');
  if (deep) {
    html = html.replace(/(<h2 id="dsHelp">[^<]+<\/h2>)/, '$1<p>For a username you own, choose a <a href="/reverse-username-lookup.html">reverse username search</a> to check profile pages. Choose Deep Search to review indexed mentions such as an old public byline. Guests can preview up to one finding. Full reports require an eligible paid account. A mention alone cannot establish who owns an account.</p>');
    const guide = html.match(/<p>Reviewing an AI answer\? [\s\S]*?<\/p>/)?.[0];
    if (guide && html.includes('id="dsHelp"')) {
      html = html.replace(guide,'').replace(/<h2 id="dsHelp">[^<]+<\/h2>/, '$&' + guide);
    }
  }
  if (deep) html = html.replace('<main class="container" id="ds">','<main class="container ms-deep" id="ds">')
    .replace(/<p class="ds-intro">[\s\S]*?<\/p>/, '<p class="ds-intro">Review public mentions of your name, handle or email. Check each citation before drawing conclusions.</p>')
    .replace('<section class="ds-access"', '<p class="ms-deep-note">Use your own details or information you have permission to review. Searches may reach external providers. <a href="/privacy.html">Privacy details</a> · <a href="/#example-investigation">See a fictional report</a></p>\n<section class="ds-access"');
  return html;
}

// The bundled Inter and JetBrains Mono files are variable fonts. Preserve
// each Unicode range, but let one declaration cover its supported weights.
function variableFaces(css) {
  const seen = new Set();
  return css.replace(/@font-face\s*\{[^}]*\}/g, face => {
    const range = face.includes('/assets/fonts/inter-UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa') ? '400 800'
      : face.includes('/assets/fonts/jetbrainsmono-tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX') ? '500 600' : null;
    if (!range) return face;
    const rule = face.replace(/font-weight:\s*\d+;/, 'font-weight: ' + range + ';');
    if (seen.has(rule)) return '';
    seen.add(rule);
    return rule;
  });
}

function copyAssets(dir, root, assets) {
  const fonts = path.join(root,'assets/css/fonts.css');
  if (fs.existsSync(fonts)) fs.writeFileSync(fonts, variableFaces(fs.readFileSync(fonts,'utf8')));
  for (const file of assets) {
    const type = path.extname(file).slice(1);
    fs.mkdirSync(path.join(root,'assets',type), { recursive: true });
    fs.copyFileSync(path.join(dir,file), path.join(root,'assets',type, 'myosint-' + file));
  }
}
module.exports = { workspacePage, copyAssets, variableFaces };
