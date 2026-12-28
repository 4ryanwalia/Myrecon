#!/usr/bin/env node
/* Generate all localized international SEO & interactive tool pages
 * (de/, fr/, ru/, nl/, ar/, es/) from frontend/content/i18n/locales.json.
 *
 * Usage: node scripts/build-i18n.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { buildHreflangTags } = require('./inject-hreflang');

const ROOT = path.resolve(__dirname, '..');
const LOCALES_PATH = path.join(ROOT, 'content', 'i18n', 'locales.json');
const SITE = 'https://www.myrecon.xyz';
const MODIFIED_AT = '2026-12-27';

const OG_LOCALE_MAP = {
  en: 'en_US',
  de: 'de_DE',
  fr: 'fr_FR',
  ru: 'ru_RU',
  nl: 'nl_NL',
  ar: 'ar_AR',
  es: 'es_ES',
};

const LANG_LABELS = {
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  ru: 'Русский',
  nl: 'Nederlands',
  ar: 'العربية',
  es: 'Español',
};

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeEntities(str) {
  return String(str)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function stripTags(html) {
  return decodeEntities(
    String(html)
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function countWords(text) {
  return text ? text.split(/\s+/).filter(Boolean).length : 0;
}

const I18N_INLINE_STYLE = `<style>
.lang-switcher{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:14px 0 22px;padding:10px 14px;border:1px solid var(--border);border-radius:10px;background:var(--surface);font-size:.88rem}
.lang-switcher__label{font-weight:700;color:var(--text-dim);margin-inline-end:4px}
.lang-switcher a{padding:4px 10px;border-radius:999px;border:1px solid var(--border);text-decoration:none;color:var(--text);transition:border-color .15s ease}
.lang-switcher a:hover,.lang-switcher a[aria-current="page"]{border-color:var(--accent-2);background:var(--accent-2);color:var(--on-accent);font-weight:600}
.i18n-tool-panel{margin:24px 0 28px;padding:20px;border:1px solid var(--border);border-radius:12px;background:var(--surface)}
.i18n-tabs{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px;border-bottom:1px solid var(--border);padding-bottom:12px}
.i18n-tab{padding:8px 14px;border:1px solid var(--border);border-radius:8px;background:transparent;color:var(--text);font-weight:600;cursor:pointer}
.i18n-tab.is-active,.i18n-tab[aria-selected="true"]{background:var(--accent-2);border-color:var(--accent-2);color:var(--on-accent)}
.i18n-form{display:grid;gap:12px}
.i18n-form label{font-weight:600}
.i18n-form-row{display:flex;gap:10px;flex-wrap:wrap}
.i18n-form input[type="text"],.i18n-form input[type="url"],.i18n-form input[type="email"],.i18n-form textarea{flex:1 1 260px;min-width:0;width:100%;padding:12px 14px;border:1px solid var(--border-control,var(--border));border-radius:8px;background:var(--bg-soft,var(--surface-2));color:var(--text);font:inherit}
.i18n-form textarea{min-height:130px;font-family:var(--mono);font-size:.88rem;resize:vertical}
.i18n-form button[type="submit"]{padding:12px 18px;border:0;border-radius:8px;background:var(--accent-2);color:var(--on-accent);font-weight:700;cursor:pointer}
.i18n-form button[type="submit"]:hover{background:var(--burgundy-hover,#850022)}
.i18n-samples{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.i18n-sample-btn{padding:6px 11px;border:1px solid var(--border);border-radius:999px;background:transparent;color:var(--text-dim);font-size:.84rem;cursor:pointer}
.i18n-sample-btn:hover{border-color:var(--text);color:var(--text)}
.i18n-opt{display:flex;gap:8px;align-items:flex-start;font-weight:400 !important;font-size:.92rem;line-height:1.5;color:var(--text-dim)}
.i18n-opt input{margin-top:4px;flex:none}
.i18n-status{min-height:1.4em;margin-top:10px;font-size:.92rem;color:var(--text-dim)}
.i18n-status[data-state="error"]{color:var(--danger);font-weight:600}
.i18n-verdict{margin:16px 0;padding:14px 16px;border-radius:10px;border:1px solid var(--border);border-inline-start:4px solid var(--border)}
.i18n-verdict--ok{border-inline-start-color:var(--ok)}
.i18n-verdict--warn{border-inline-start-color:var(--warn)}
.i18n-verdict--danger{border-inline-start-color:var(--danger)}
.i18n-verdict p{margin:6px 0 0;font-size:.9rem;color:var(--text-dim)}
.i18n-card{margin:14px 0;padding:16px;border:1px solid var(--border);border-radius:10px;background:var(--bg-soft,var(--surface-2))}
.i18n-card h3{margin:0 0 10px;font-size:1.02rem}
.i18n-kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px 18px;margin:0}
.i18n-kv dt{font-size:.82rem;color:var(--text-dim);font-weight:600}
.i18n-kv dd{margin:2px 0 0;font-size:.92rem;color:var(--text);overflow-wrap:anywhere}
.i18n-signal-list{list-style:none;padding:0 !important;margin:0;display:grid;gap:8px}
.i18n-sig{padding:9px 12px;border-radius:8px;border:1px solid var(--border);border-inline-start:3px solid var(--border);font-size:.92rem}
.i18n-sig--ok{border-inline-start-color:var(--ok)}
.i18n-sig--warn{border-inline-start-color:var(--warn)}
.i18n-sig--danger{border-inline-start-color:var(--danger)}
.i18n-sig--info{border-inline-start-color:var(--info)}
.i18n-actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:14px 0}
.i18n-copy-note{font-size:.86rem;color:var(--text-dim)}
.i18n-muted{color:var(--text-dim);font-size:.92rem}
.i18n-badge{display:inline-block;padding:2px 9px;border-radius:999px;font-size:.82rem;font-weight:700;border:1px solid var(--border)}
.i18n-badge--ok{border-color:var(--ok);color:var(--ok)}
.i18n-badge--warn{border-color:var(--warn);color:var(--warn)}
.i18n-badge--danger{border-color:var(--danger);color:var(--danger)}
.i18n-next-links{margin:0;padding-inline-start:20px}
.i18n-hub-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;margin:22px 0 28px}
.i18n-hub-card{display:flex;flex-direction:column;gap:8px;padding:18px;border:1px solid var(--border);border-radius:12px;background:var(--surface)}
.i18n-hub-card h3{margin:0;font-size:1.08rem}
.i18n-hub-card p{margin:0;font-size:.92rem;color:var(--text-dim);flex:1}
.i18n-hub-card a.i18n-card-cta{align-self:flex-start;margin-top:6px;padding:8px 14px;border-radius:8px;background:var(--accent-2);color:var(--on-accent);font-weight:600;font-size:.9rem;text-decoration:none}
.i18n-hub-card a.i18n-card-cta:hover{background:var(--burgundy-hover,#850022)}
[dir="rtl"] body{text-align:right}
[dir="rtl"] .discovery-page ul,[dir="rtl"] .discovery-page ol{padding-left:0;padding-right:24px}
[dir="rtl"] .discovery-table-wrap th,[dir="rtl"] .discovery-table-wrap td,[dir="rtl"] .discovery-table-wrap caption{text-align:right}
[dir="rtl"] .nav-inner,[dir="rtl"] .site-footer__top,[dir="rtl"] .site-footer__bottom{direction:rtl}
[dir="rtl"] .i18n-form input[type="url"],[dir="rtl"] .i18n-form input[type="email"],[dir="rtl"] .i18n-form textarea,[dir="rtl"] code{direction:ltr;unicode-bidi:embed;text-align:left}
@media(max-width:540px){.i18n-form-row{display:grid}.i18n-form button[type="submit"]{width:100%}}
</style>`;

function renderLanguageSwitcher(clusterEntries, currentLang, switcherLabel) {
  const links = clusterEntries
    .map((entry) => {
      const label = LANG_LABELS[entry.lang] || entry.lang.toUpperCase();
      const current = entry.lang === currentLang ? ' aria-current="page"' : '';
      return `<a href="${entry.urlPath}" hreflang="${entry.lang}"${current}>${escHtml(label)}</a>`;
    })
    .join('');
  return `<nav class="lang-switcher" aria-label="${escHtml(switcherLabel)}"><span class="lang-switcher__label">${escHtml(switcherLabel)}:</span>${links}</nav>`;
}

function renderLinkCheckerWidget(locale, ui) {
  return `<section class="i18n-tool-panel" data-i18n-link-checker data-locale="${escHtml(locale)}" aria-label="${escHtml(ui.toolRegionLabel)}">
    <div class="i18n-tabs" role="tablist" aria-label="${escHtml(ui.modeLabel)}">
      <button type="button" class="i18n-tab is-active" role="tab" aria-selected="true" data-lc-tab="single">${escHtml(ui.singleTab)}</button>
      <button type="button" class="i18n-tab" role="tab" aria-selected="false" data-lc-tab="bulk">${escHtml(ui.bulkTab)}</button>
    </div>
    <div data-lc-panel="single">
      <form class="i18n-form" data-lc-single-form novalidate>
        <label for="i18n-url-input">${escHtml(ui.urlLabel)}</label>
        <div class="i18n-form-row">
          <input id="i18n-url-input" name="url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="${escHtml(ui.urlPlaceholder)}" required>
          <button type="submit">${escHtml(ui.checkButton)}</button>
        </div>
        <div class="i18n-samples">
          <span class="i18n-muted">${escHtml(ui.samplesLabel)}</span>
          <button type="button" class="i18n-sample-btn" data-lc-sample="https://example.com">${escHtml(ui.sampleClean)}</button>
          <button type="button" class="i18n-sample-btn" data-lc-sample="http://paypal.com.verify-login.top/account?redirect=https://example.org">${escHtml(ui.samplePhishing)}</button>
          <button type="button" class="i18n-sample-btn" data-lc-sample="https://bit.ly/3example?utm_source=email&amp;fbclid=test123">${escHtml(ui.sampleShortener)}</button>
        </div>
        <p class="discovery-note">${escHtml(ui.privacyNote)}</p>
      </form>
      <p class="i18n-status" data-lc-single-status role="status" aria-live="polite"></p>
      <div data-lc-single-output hidden></div>
    </div>
    <div data-lc-panel="bulk" hidden>
      <form class="i18n-form" data-lc-bulk-form novalidate>
        <label for="i18n-bulk-input">${escHtml(ui.bulkLabel)}</label>
        <textarea id="i18n-bulk-input" name="urls" spellcheck="false" placeholder="https://example.com&#10;https://bit.ly/example&#10;http://login.bank-alert.top/verify"></textarea>
        <div class="i18n-samples">
          <button type="submit">${escHtml(ui.bulkButton)}</button>
          <button type="button" class="i18n-sample-btn" data-lc-bulk-sample>${escHtml(ui.bulkSampleButton)}</button>
        </div>
        <p class="discovery-note">${escHtml(ui.bulkNote)}</p>
      </form>
      <p class="i18n-status" data-lc-bulk-status role="status" aria-live="polite"></p>
      <div data-lc-bulk-output hidden></div>
    </div>
  </section>`;
}

function renderScannerWidget(toolType, ui) {
  const isEmail = toolType === 'email';
  return `<section class="i18n-tool-panel" aria-label="${escHtml(ui.toolRegionLabel)}">
    <form class="i18n-form" data-i18n-scanner-form data-tool="${isEmail ? 'email' : 'username'}">
      <label for="i18n-scanner-input">${escHtml(ui.inputLabel)}</label>
      <div class="i18n-form-row">
        <input id="i18n-scanner-input" name="${isEmail ? 'email' : 'username'}" type="${isEmail ? 'email' : 'text'}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="${isEmail ? '320' : '2048'}" placeholder="${escHtml(ui.inputPlaceholder)}" required>
        <button type="submit">${escHtml(ui.submitLabel)}</button>
      </div>
      ${isEmail ? `<label class="i18n-opt"><input type="checkbox" name="linked" checked><span>${escHtml(ui.linkedCheckboxLabel)}</span></label>` : ''}
      ${ui.sampleValue ? `<div class="i18n-samples"><button type="button" class="i18n-sample-btn" data-scanner-sample="${escHtml(ui.sampleValue)}">${escHtml(ui.sampleLabel)}</button></div>` : ''}
      <p class="discovery-note">${escHtml(ui.disclaimer)}</p>
    </form>
  </section>`;
}

function renderHubCards(cards, heading) {
  return `<section id="tools-overview">
    <h2 id="tools-overview-heading">${escHtml(heading)}</h2>
    <div class="i18n-hub-grid">
      ${cards
        .map(
          (card) => `<article class="i18n-hub-card">
        <h3>${escHtml(card.title)}</h3>
        <p>${escHtml(card.description)}</p>
        <a class="i18n-card-cta" href="${card.href}">${escHtml(card.cta)}</a>
      </article>`
        )
        .join('\n      ')}
    </div>
  </section>`;
}

function renderSection(sec) {
  const parts = [`<section id="${escHtml(sec.id)}">`];
  parts.push(`<h2 id="${escHtml(sec.id)}-heading">${escHtml(sec.heading)}</h2>`);
  for (const p of sec.paragraphs || []) {
    parts.push(`<p>${p}</p>`);
  }
  if (sec.list && sec.list.length) {
    const tag = sec.ordered ? 'ol' : 'ul';
    parts.push(`<${tag}>${sec.list.map((item) => `<li>${item}</li>`).join('')}</${tag}>`);
  }
  if (sec.table) {
    parts.push(`<div class="discovery-table-wrap" tabindex="0" role="region" aria-label="${escHtml(sec.table.caption)}">
      <table>
        <caption>${escHtml(sec.table.caption)}</caption>
        <thead><tr>${sec.table.headers.map((h) => `<th scope="col">${escHtml(h)}</th>`).join('')}</tr></thead>
        <tbody>${sec.table.rows
          .map((row) => `<tr><th scope="row">${escHtml(row[0])}</th>${row.slice(1).map((cell) => `<td>${escHtml(cell)}</td>`).join('')}</tr>`)
          .join('')}</tbody>
      </table>
    </div>`);
  }
  for (const sub of sec.subsections || []) {
    parts.push(`<h3>${escHtml(sub.heading)}</h3>`);
    for (const p of sub.paragraphs || []) {
      parts.push(`<p>${p}</p>`);
    }
  }
  parts.push('</section>');
  return parts.join('\n  ');
}

function renderPage(page, localeConfig, globalData) {
  const lang = localeConfig.lang;
  const dir = localeConfig.dir || 'ltr';
  const dirAttr = dir === 'rtl' ? ' dir="rtl"' : '';
  const url = `${SITE}${page.urlPath}`;
  const clusterEntries = globalData.hreflangClusters[page.cluster];
  if (!clusterEntries) {
    throw new Error(`Missing hreflang cluster "${page.cluster}" for ${page.file}`);
  }
  const hreflangTags = buildHreflangTags(clusterEntries, SITE);
  const ogLocale = OG_LOCALE_MAP[lang] || 'en_US';
  const ogAlternates = clusterEntries
    .filter((entry) => entry.lang !== lang)
    .map((entry) => `  <meta property="og:locale:alternate" content="${OG_LOCALE_MAP[entry.lang] || 'en_US'}">`)
    .join('\n');

  const isHub = page.toolType === 'hub';
  const breadcrumbItems = isHub
    ? [
        { '@type': 'ListItem', position: 1, name: 'MyRecon', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: page.crumbLabel, item: url },
      ]
    : [
        { '@type': 'ListItem', position: 1, name: 'MyRecon', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: localeConfig.hubCrumbLabel, item: `${SITE}/${lang}/` },
        { '@type': 'ListItem', position: 3, name: page.crumbLabel, item: url },
      ];

  const breadcrumbHtml = isHub
    ? `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <span aria-current="page">${escHtml(page.crumbLabel)}</span></nav>`
    : `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">MyRecon</a> / <a href="/${lang}/">${escHtml(localeConfig.hubCrumbLabel)}</a> / <span aria-current="page">${escHtml(page.crumbLabel)}</span></nav>`;

  const graphNodes = [
    {
      '@type': isHub ? 'CollectionPage' : 'WebPage',
      '@id': `${url}#page`,
      url,
      name: page.title,
      description: page.description,
      inLanguage: lang,
      dateModified: MODIFIED_AT,
      isPartOf: { '@id': `${SITE}/#website` },
      author: {
        '@type': 'Person',
        '@id': `${SITE}/founder.html#person`,
        name: 'Aryan Walia',
        url: `${SITE}/founder.html`,
      },
      publisher: { '@id': `${SITE}/#organization` },
    },
    {
      '@type': 'Organization',
      '@id': `${SITE}/#organization`,
      name: 'MyRecon',
      alternateName: ['My Recon', 'MyRecon OSINT'],
      url: `${SITE}/`,
      logo: {
        '@type': 'ImageObject',
        url: `${SITE}/assets/img/brand-logo-192.png`,
        width: 192,
        height: 192,
      },
    },
    {
      '@type': 'WebApplication',
      '@id': `${url}#app`,
      name: page.appName || page.title,
      url,
      inLanguage: lang,
      applicationCategory: 'SecurityApplication',
      operatingSystem: 'Web',
      isAccessibleForFree: true,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
      publisher: { '@id': `${SITE}/#organization` },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumbItems,
    },
    {
      '@type': 'FAQPage',
      inLanguage: lang,
      mainEntity: page.faqs.map(([q, a]) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    },
  ];

  const jsonLd = JSON.stringify({ '@context': 'https://schema.org', '@graph': graphNodes }).replace(/</g, '\\u003c');

  let interactiveHtml = '';
  if (page.toolType === 'link-checker') {
    interactiveHtml = renderLinkCheckerWidget(lang, localeConfig.linkCheckerUi);
  } else if (page.toolType === 'username') {
    interactiveHtml = renderScannerWidget('username', localeConfig.usernameUi);
  } else if (page.toolType === 'email') {
    interactiveHtml = renderScannerWidget('email', localeConfig.emailUi);
  } else if (page.toolType === 'hub') {
    interactiveHtml = renderHubCards(page.hubCards, page.hubCardsHeading);
  }

  const navLinksHtml = localeConfig.navLinks
    .map((item) => `<a href="${item.href}">${escHtml(item.label)}</a>`)
    .join('');

  const sectionsHtml = page.sections.map(renderSection).join('\n  ');
  const faqHtml = `<section id="faq">
    <h2 id="faq-heading">${escHtml(page.faqHeading)}</h2>
    <div class="faq">${page.faqs
      .map(([q, a]) => `<details><summary>${escHtml(q)}</summary><p>${escHtml(a)}</p></details>`)
      .join('')}</div>
  </section>`;

  const relatedHubsHtml = `<section id="international-hubs">
    <h2 id="international-hubs-heading">${escHtml(localeConfig.otherRegionsHeading)}</h2>
    <p>${escHtml(localeConfig.otherRegionsIntro)}</p>
    <ul>
      ${globalData.hreflangClusters.hub
        .map((entry) => `<li><a href="${entry.urlPath}" hreflang="${entry.lang}">${escHtml(LANG_LABELS[entry.lang] || entry.lang)}</a></li>`)
        .join('')}
    </ul>
  </section>`;

  const scripts = [];
  if (page.toolType === 'link-checker') {
    scripts.push('  <script src="/assets/js/env.js"></script>');
    scripts.push('  <script src="/assets/js/config.js"></script>');
    scripts.push('  <script src="/assets/js/editorial-shell.js" defer></script>');
    scripts.push('  <script src="/assets/js/i18n-link-checker.js" defer></script>');
    scripts.push('  <script src="/assets/js/consent.js" defer></script>');
  } else if (page.toolType === 'username' || page.toolType === 'email') {
    scripts.push('  <script src="/assets/js/editorial-shell.js" defer></script>');
    scripts.push('  <script src="/assets/js/i18n-link-checker.js" defer></script>');
    scripts.push('  <script src="/assets/js/consent.js" defer></script>');
  } else {
    scripts.push('  <script src="/assets/js/editorial-shell.js" defer></script>');
    scripts.push('  <script src="/assets/js/consent.js" defer></script>');
  }

  const footer = localeConfig.footer;
  const html = `<!DOCTYPE html>
<html lang="${escHtml(lang)}"${dirAttr} data-theme="light">
<head>
  <script src="/assets/js/recommendation-analytics.js" defer></script>
  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=G-3L8YYC6NKF"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    var analyticsPage = new URL(window.location.href);
    var analyticsReferrer = document.referrer ? new URL(document.referrer).origin : '';
    gtag('config', 'G-3L8YYC6NKF', {
      page_location: analyticsPage.origin + analyticsPage.pathname + (function (kept) { analyticsPage.searchParams.forEach(function (value, key) { if (/^(utm_(source|medium|campaign|content|term)|gclid)$/.test(key) && /^[A-Za-z0-9_.-]{1,100}$/.test(value) && !kept.has(key)) kept.set(key, value); }); kept = kept.toString(); return kept ? '?' + kept : ''; })(new URLSearchParams()),
      page_referrer: analyticsReferrer,
      send_page_view: !(
        analyticsPage.searchParams.get('mr_benchmark') === '1' ||
        (() => {
          try {
            return Number(sessionStorage.getItem('mr_benchmark_until')) > Date.now();
          } catch {
            return false;
          }
        })()
      )
    });
  </script>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escHtml(page.title)}</title>
  <meta name="description" content="${escHtml(page.description)}">
  <meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">
  <meta name="theme-color" content="#f7f7f4">
  <link rel="canonical" href="${url}">
${hreflangTags}
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="MyRecon">
  <meta property="og:locale" content="${ogLocale}">
${ogAlternates}
  <meta property="og:title" content="${escHtml(page.title)}">
  <meta property="og:description" content="${escHtml(page.description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${SITE}/assets/img/og-image-2026-12.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:alt" content="${escHtml(page.ogImageAlt || page.title)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escHtml(page.title)}">
  <meta name="twitter:description" content="${escHtml(page.description)}">
  <meta name="twitter:image" content="${SITE}/assets/img/og-image-2026-12.png">
  <meta name="twitter:image:alt" content="${escHtml(page.ogImageAlt || page.title)}">
  <link rel="icon" type="image/svg+xml" href="/assets/img/favicon.svg">
  <link rel="apple-touch-icon" href="/assets/img/favicon.svg">
  <link rel="manifest" href="/site.webmanifest">
  <style>*{box-sizing:border-box;margin:0;padding:0}</style>
  <link rel="preload" href="/assets/fonts/inter-UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/assets/css/fonts.css">
  <link rel="stylesheet" href="/assets/css/styles.css">
  <link rel="stylesheet" href="/assets/css/fx.css">
  <link rel="stylesheet" href="/assets/css/discovery.css">
  <link rel="stylesheet" href="/assets/css/site-footer.css">
  ${I18N_INLINE_STYLE}
  <meta name="google-adsense-account" content="ca-pub-6109270472398539">
  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6109270472398539" crossorigin="anonymous"></script>
  <script type="application/ld+json">${jsonLd}</script>
</head>
<body>
  <a class="skip-link" href="#main">${escHtml(localeConfig.skipToContent)}</a>
  <header class="nav">
    <div class="container nav-inner">
      <a class="brand" href="/${lang}/" aria-label="MyRecon ${escHtml(LANG_LABELS[lang])}"><img class="logo" src="/assets/img/logo.svg" alt="" width="32" height="32"> MyRecon <small>OSINT</small></a>
      <nav class="nav-links" id="navLinks" aria-label="${escHtml(localeConfig.primaryNavLabel)}">${navLinksHtml}</nav>
      <button class="icon-btn" id="themeToggle" type="button" aria-label="${escHtml(localeConfig.themeToggleLabel)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" stroke-linejoin="round"/></svg></button>
      <button class="icon-btn nav-toggle" id="navToggle" type="button" aria-label="${escHtml(localeConfig.menuToggleLabel)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16" stroke-linecap="round"/></svg></button>
    </div>
  </header>

  <main id="main" class="container prose discovery-page">
    ${breadcrumbHtml}
    ${renderLanguageSwitcher(clusterEntries, lang, localeConfig.languageSwitcherLabel)}
    <h1>${escHtml(page.h1)}</h1>
    <p class="sub">${escHtml(page.lead)}</p>
    ${interactiveHtml}
    ${sectionsHtml}
    ${faqHtml}
    ${relatedHubsHtml}
  </main>

  <footer class="site-footer">
    <div class="site-footer__panel">
      <div class="site-footer__top">
        <div class="site-footer__identity">
          <a class="site-footer__brand" href="/${lang}/" aria-label="MyRecon"><img src="/assets/img/logo.svg" width="36" height="36" alt=""> <span>MyRecon</span></a>
          <p>${escHtml(footer.tagline)}</p>
          <a class="site-footer__email" href="/contact.html">${escHtml(footer.contactLabel)}</a>
        </div>
        <nav class="site-footer__group" aria-label="${escHtml(footer.localToolsHeading)}">
          <p class="site-footer__heading">${escHtml(footer.localToolsHeading)}</p>
          <ul>${footer.localTools.map((l) => `<li><a href="${l.href}">${escHtml(l.label)}</a></li>`).join('')}</ul>
        </nav>
        <nav class="site-footer__group" aria-label="${escHtml(footer.globalToolsHeading)}">
          <p class="site-footer__heading">${escHtml(footer.globalToolsHeading)}</p>
          <ul><li><a href="/username-checker.html">Username checker</a></li><li><a href="/reverse-email-lookup.html">Reverse email lookup</a></li><li><a href="/digital-footprint-checker.html">Digital footprint checker</a></li><li><a href="/whois-lookup.html">WHOIS lookup</a></li><li><a href="/dns-lookup.html">DNS lookup</a></li><li><a href="/exif-viewer.html">EXIF viewer</a></li></ul>
        </nav>
        <nav class="site-footer__group" aria-label="${escHtml(footer.languagesHeading)}">
          <p class="site-footer__heading">${escHtml(footer.languagesHeading)}</p>
          <ul><li><a href="/">English</a></li><li><a href="/de/">Deutsch</a></li><li><a href="/fr/">Français</a></li><li><a href="/ru/">Русский</a></li><li><a href="/nl/">Nederlands</a></li><li><a href="/ar/">العربية</a></li><li><a href="/es/">Español</a></li></ul>
        </nav>
        <nav class="site-footer__group" aria-label="${escHtml(footer.legalHeading)}">
          <p class="site-footer__heading">${escHtml(footer.legalHeading)}</p>
          <ul><li><a href="/about.html">${escHtml(footer.aboutLabel)}</a></li><li><a href="/privacy.html">${escHtml(footer.privacyLabel)}</a></li><li><a href="/terms.html">${escHtml(footer.termsLabel)}</a></li><li><a href="/pricing">${escHtml(footer.pricingLabel)}</a></li><li><a href="/cookies.html#manage" data-cookie-settings>${escHtml(footer.cookiesLabel)}</a></li></ul>
        </nav>
      </div>
      <div class="site-footer__bottom">
        <span>© 2026 MyRecon. ${escHtml(footer.builtBy)}</span>
        <span class="site-footer__note">${escHtml(footer.note)}</span>
        <div class="site-footer__social"><a href="https://github.com/4ryanwalia/Myrecon" target="_blank" rel="noopener noreferrer" aria-label="MyRecon on GitHub">GitHub <span aria-hidden="true">↗</span></a><a href="/contact.html">${escHtml(footer.contactLabel)}</a></div>
      </div>
    </div>
  </footer>
${scripts.join('\n')}
</body>
</html>
`;

  return html.replace(/\r\n/g, '\n');
}

function validateGeneratedPage(page, html) {
  if (/[\u2013\u2014]/.test(html)) {
    throw new Error(`${page.file}: contains forbidden em/en-dash character`);
  }
  const titleLen = page.title.length;
  if (titleLen < 40 || titleLen > 60) {
    throw new Error(`${page.file}: title length ${titleLen} outside [40, 60]: "${page.title}"`);
  }
  const descLen = page.description.length;
  if (descLen < 110 || descLen > 158) {
    throw new Error(`${page.file}: description length ${descLen} outside [110, 158]: "${page.description}"`);
  }
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const words = countWords(stripTags(mainMatch ? mainMatch[1] : ''));
  if (words < 650) {
    throw new Error(`${page.file}: main word count ${words} is below minimum 650`);
  }
  if ((html.match(/<h1\b/gi) || []).length !== 1) {
    throw new Error(`${page.file}: must contain exactly one <h1>`);
  }
  const headings = [...html.matchAll(/<(h[1-6])\b/gi)].map((m) => parseInt(m[1][1], 10));
  let prev = 0;
  for (const lvl of headings) {
    if (prev === 0 && lvl !== 1) throw new Error(`${page.file}: first heading is H${lvl} instead of H1`);
    if (prev !== 0 && lvl > prev + 1) throw new Error(`${page.file}: heading jump H${prev} -> H${lvl}`);
    prev = lvl;
  }
  if (html.includes('aggregateRating')) {
    throw new Error(`${page.file}: must not contain aggregateRating`);
  }
  return words;
}

function buildAll(options = {}) {
  const root = options.root || ROOT;
  const localesPath = options.localesPath || LOCALES_PATH;
  const data = JSON.parse(fs.readFileSync(localesPath, 'utf8'));

  const seenTitles = new Set();
  const seenDescs = new Set();
  const built = [];

  for (const localeConfig of data.locales) {
    for (const page of localeConfig.pages) {
      if (seenTitles.has(page.title)) {
        throw new Error(`Duplicate title across i18n pages: ${page.title}`);
      }
      if (seenDescs.has(page.description)) {
        throw new Error(`Duplicate description across i18n pages: ${page.description}`);
      }
      seenTitles.add(page.title);
      seenDescs.add(page.description);

      const html = renderPage(page, localeConfig, data);
      const words = validateGeneratedPage(page, html);

      const outPath = path.join(root, page.file);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, html, 'utf8');
      built.push({ file: page.file, lang: localeConfig.lang, words });
    }
  }

  return built;
}

if (require.main === module) {
  const built = buildAll();
  for (const item of built) {
    console.log(`[i18n] Built ${item.file} (${item.lang}, ${item.words} words)`);
  }
  console.log(`[i18n] Total localized pages built: ${built.length}`);
}

module.exports = { buildAll, renderPage, validateGeneratedPage };
