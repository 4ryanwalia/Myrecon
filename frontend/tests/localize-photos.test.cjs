'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { localize, available } = require('../scripts/localize-photos.js');

const widths = new Map([['photo-abc', [400, 720, 960, 1200]]]);

test('story photos are served from this site at the nearest width', () => {
  const html = '<img src="https://images.unsplash.com/photo-abc?auto=format&amp;fit=crop&amp;w=1200&amp;q=80" srcset="https://images.unsplash.com/photo-abc?auto=format&amp;fit=crop&amp;w=400&amp;q=80 400w, https://images.unsplash.com/photo-abc?w=800&amp;q=80 800w">';
  const out = localize(html, widths, 'https://www.example.test');
  assert.ok(!out.includes('images.unsplash.com'));
  assert.ok(out.includes('src="https://www.example.test/assets/img/photos/photo-abc-1200.jpg"'));
  assert.ok(out.includes('photo-abc-400.jpg 400w'));
  assert.ok(out.includes('photo-abc-960.jpg 800w'));
});

test('photos without a local copy and Unsplash credit links are left alone', () => {
  const html = '<img src="https://images.unsplash.com/photo-missing?w=1200"><a href="https://unsplash.com/photos/desk-abc">Unsplash</a>';
  assert.strictEqual(localize(html, widths, 'https://www.example.test'), html);
});

test('every photo the site references has a local copy at all four widths', () => {
  const local = available();
  const root = path.resolve(__dirname, '..');
  const ids = new Set();
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!['node_modules', '.git', 'tests', '.vercel'].includes(e.name)) walk(path.join(dir, e.name)); }
      else if (/\.(html|md|json|js)$/.test(e.name)) for (const m of fs.readFileSync(path.join(dir, e.name), 'utf8').matchAll(/images\.unsplash\.com\/(photo-[A-Za-z0-9_-]+)/g)) ids.add(m[1]);
    }
  };
  walk(root);
  ids.delete('photo-123');
  const missing = [...ids].filter((id) => String(local.get(id)) !== '400,720,960,1200');
  assert.deepStrictEqual(missing, []);
});
