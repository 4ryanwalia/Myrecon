// This publication uses opt-in measurement on pages that handle user input.
// Plain editorial pages continue to use the existing site analytics setup.
const tag = /<script\s+async\s+src="https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-3L8YYC6NKF"><\/script>/;
const settings = `<details class="ms-measure" hidden>
  <summary>Tool analytics settings</summary>
  <label><input type="checkbox" id="ms-measure-choice" autocomplete="off" aria-describedby="ms-measure-help"> Allow Google Analytics and MyOSINT checkout measurement</label>
  <p id="ms-measure-help">Optional cookies help measure tool use and sign-ups. For signed-in users, MyOSINT also links trial button views, clicks and checkout steps to the account. We report plan conversions to Google Ads with ad storage denied. Search text, findings and payment credentials are excluded. Signing in or opening a checkout always creates a basic record, as our <a href="/privacy.html">privacy policy</a> explains. This choice stays in this browser. <a href="/cookies.html#consent">Cookie policy</a></p>
  <p role="status"></p>
</details>`;
const style = `<style>
  .ms-measure {font-size:14px;line-height:1.55;color:var(--ms-muted,inherit);margin:8px 0}
  .ms-measure summary {cursor:pointer;line-height:44px;width:fit-content}
  .ms-measure label {display:flex;align-items:center;gap:10px;cursor:pointer;min-height:44px;color:var(--ms-text,inherit)}
  .ms-measure input {accent-color:var(--ms-accent,#524b3b);width:18px;height:18px;flex:none;margin:0}
  .ms-measure p {max-width:70ch;margin:4px 0 8px}
  .ms-measure a {text-decoration:underline}
  .ms-measure :focus-visible {outline:2px solid currentColor;outline-offset:3px}
  footer:not(.site-footer) .ms-measure {width:min(100% - 2.5rem,65rem);margin:1rem auto}
</style>`;

function measurePage(html, page) {
  if (html.includes('myosint-measurement') || !tag.test(html)) return html;
  if (page === '/cookies.html') {
    html = html
      .replace('Google Analytics runs on site pages, including policy, contact and Deep Search pages.',
        'The tool analytics setting applies to interactive tools, pricing and this page. Other pages, including articles and contact, use separate site analytics.')
      .replace('Analytics is currently loaded on site pages; use your browser controls below to block or delete its cookies.',
        'On pages with Tool analytics settings in the footer, Google Analytics is off by default. You can allow or withdraw measurement of page views, tool choices, search status and checkout steps there. We store just this preference for tool analytics in local storage until you change it or clear site data. This choice is separate from site analytics on other pages. Use your browser controls below to block or delete existing cookies.');
  }
  if (!['/cookies.html', '/pricing.html', '/deep-search.html', '/index.html'].includes(page)
      && !/<(?:input|textarea|username-search-input)\b/i.test(html)) return html;

  // The original inline configuration still owns the bounded campaign list.
  // Block event collection until the optional preference is applied. No Google
  // Analytics script runs in the document containing inputs or result links.
  const anchor = html.includes('<div class="site-footer__bottom">') ? '<div class="site-footer__bottom">' : '</footer>';
  return html.replace(tag, '<script src="/assets/js/myosint-measurement.js" defer></script>')
    .replace("gtag('js', new Date());", "gtag('consent', 'default', {analytics_storage:'denied'});\n    gtag('js', new Date());")
    .replace('</head>', style + '\n</head>')
    .replace(anchor, settings + '\n$&');
}

module.exports = { measurePage };
