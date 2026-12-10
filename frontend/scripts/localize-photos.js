#!/usr/bin/env node
/*
 * Serve story photos from this site instead of images.unsplash.com.
 *
 * Breach stories, case files and articles use Unsplash photos (credited on the
 * page). Hotlinked, they fail wherever images.unsplash.com is slow or blocked,
 * and visitors see a broken-image icon. Copies live in assets/img/photos as
 * <photo-id>-<width>.jpg at the four widths optimize-assets puts in srcset.
 *
 * Runs last in the build, after optimize-assets has added srcset candidates,
 * and rewrites every images.unsplash.com/photo-... URL that has a local copy
 * to the nearest local width at or above the one asked for. URLs without a
 * local copy are left alone. Links to unsplash.com photo pages (the credits)
 * are not image URLs and are untouched.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PHOTOS = path.join(ROOT, 'assets', 'img', 'photos');
const SKIP_DIRS = new Set(['.git', '.vercel', 'node_modules', 'scripts', 'tests', 'content']);
const TEXT_EXT = new Set(['.html', '.xml', '.txt', '.json', '.js', '.mjs', '.css', '.md', '.webmanifest']);
const HOSTS = { myosint: 'https://www.myosintapp.com' };
const ORIGIN = HOSTS[(process.env.SITE_VARIANT || '').trim().toLowerCase()] || 'https://www.myrecon.xyz';
const UNSPLASH = /https:\/\/images\.unsplash\.com\/(photo-[A-Za-z0-9_-]+)(\?[^"'\s)<>\\]*)?/g;

function available(dir = PHOTOS) {
  const widths = new Map();
  if (!fs.existsSync(dir)) return widths;
  for (const name of fs.readdirSync(dir)) {
    const m = /^(photo-[A-Za-z0-9_-]+)-(\d+)\.jpg$/.exec(name);
    if (!m) continue;
    if (!widths.has(m[1])) widths.set(m[1], []);
    widths.get(m[1]).push(Number(m[2]));
  }
  for (const list of widths.values()) list.sort((a, b) => a - b);
  return widths;
}

function localize(text, widths, origin = ORIGIN) {
  return text.replace(UNSPLASH, (url, id, query = '') => {
    const sizes = widths.get(id);
    if (!sizes) return url;
    const asked = Number(/[?&;]w=(\d+)/.exec(query)?.[1]) || sizes[sizes.length - 1];
    const width = sizes.find((w) => w >= asked) || sizes[sizes.length - 1];
    return `${origin}/assets/img/photos/${id}-${width}.jpg`;
  });
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), out); }
    else if (TEXT_EXT.has(path.extname(entry.name))) out.push(path.join(dir, entry.name));
  }
  return out;
}

function main() {
  const widths = available();
  let files = 0;
  for (const file of walk(ROOT)) {
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes('images.unsplash.com')) continue;
    const next = localize(text, widths);
    if (next !== text) { fs.writeFileSync(file, next, 'utf8'); files++; }
  }
  console.log(`[photos] ${widths.size} local photos; rewrote ${files} files to ${ORIGIN}/assets/img/photos`);
}

if (require.main === module) main();
module.exports = { localize, available };
