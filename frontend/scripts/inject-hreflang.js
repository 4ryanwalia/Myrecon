#!/usr/bin/env node
/* Inject bidirectional <link rel="alternate" hreflang="..."> and hreflang="x-default"
 * into English canonical pages and all localized i18n pages.
 *
 * Idempotent: strips any existing hreflang alternate links before inserting the
 * canonical cluster block right after <link rel="canonical" ...>.
 * Skips missing files gracefully (e.g., if run before a cluster file is generated).
 *
 * Usage: node scripts/inject-hreflang.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_ROOT = path.resolve(__dirname, '..');
const DEFAULT_LOCALES_PATH = path.join(DEFAULT_ROOT, 'content', 'i18n', 'locales.json');
const SITE = 'https://www.myrecon.xyz';
const LANG_ORDER = ['en', 'de', 'fr', 'ru', 'nl', 'ar', 'es'];

function loadHreflangClusters(localesPath = DEFAULT_LOCALES_PATH) {
  const data = JSON.parse(fs.readFileSync(localesPath, 'utf8'));
  return data.hreflangClusters;
}

function buildHreflangTags(clusterEntries, site = SITE) {
  const ordered = [...clusterEntries].sort((a, b) => {
    const ia = LANG_ORDER.indexOf(a.lang);
    const ib = LANG_ORDER.indexOf(b.lang);
    if (ia === -1 && ib === -1) return a.lang.localeCompare(b.lang);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  const enEntry = ordered.find((item) => item.lang === 'en') || ordered[0];
  const tags = ordered.map(
    (item) => `  <link rel="alternate" hreflang="${item.lang}" href="${site}${item.urlPath}">`
  );
  if (enEntry) {
    tags.push(`  <link rel="alternate" hreflang="x-default" href="${site}${enEntry.urlPath}">`);
  }
  return tags.join('\n');
}

function applyHreflangToHtml(html, tagsBlock) {
  // Remove any previously injected hreflang links so repeated runs are idempotent.
  let cleaned = html.replace(/^[ \t]*<link\b(?=[^>]*\brel=["']alternate["'])(?=[^>]*\bhreflang=["'][^"']+["'])[^>]*>[ \t]*\r?\n?/gim, '');

  const canonicalRegex = /(<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>)/i;
  if (canonicalRegex.test(cleaned)) {
    cleaned = cleaned.replace(canonicalRegex, `$1\n${tagsBlock}`);
  } else if (/<\/head>/i.test(cleaned)) {
    cleaned = cleaned.replace(/<\/head>/i, `${tagsBlock}\n</head>`);
  } else {
    throw new Error('Could not find <link rel="canonical"> or </head> to inject hreflang tags.');
  }

  // Never introduce 4+ consecutive blank lines.
  cleaned = cleaned.replace(/\n{4,}/g, '\n\n');
  return cleaned;
}

function injectHreflang(options = {}) {
  const root = options.root || DEFAULT_ROOT;
  const site = options.site || SITE;
  const clusters = options.clusters || loadHreflangClusters(options.localesPath || DEFAULT_LOCALES_PATH);
  const dryRun = Boolean(options.dryRun);

  const updated = [];
  const unchanged = [];
  const skipped = [];

  for (const [clusterName, entries] of Object.entries(clusters)) {
    const tagsBlock = buildHreflangTags(entries, site);
    for (const entry of entries) {
      const targetPath = path.join(root, entry.file);
      if (!fs.existsSync(targetPath)) {
        skipped.push({ cluster: clusterName, file: entry.file, reason: 'missing' });
        continue;
      }
      const before = fs.readFileSync(targetPath, 'utf8');
      const after = applyHreflangToHtml(before, tagsBlock);
      if (after === before) {
        unchanged.push(entry.file);
      } else {
        if (!dryRun) fs.writeFileSync(targetPath, after, 'utf8');
        updated.push(entry.file);
      }
    }
  }

  return { updated, unchanged, skipped };
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  const res = injectHreflang({ dryRun });
  console.log(`[hreflang] updated=${res.updated.length} unchanged=${res.unchanged.length} skipped=${res.skipped.length}`);
  if (res.skipped.length) {
    console.log(`[hreflang] skipped: ${res.skipped.map((s) => s.file).join(', ')}`);
  }
}

module.exports = { loadHreflangClusters, buildHreflangTags, applyHreflangToHtml, injectHreflang };
