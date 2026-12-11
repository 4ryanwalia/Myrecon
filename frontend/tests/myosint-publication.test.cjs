const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('MyOSINT publishes its own articles and curated pages without a Search Console export', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'myosint-publication-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.cpSync(path.resolve(__dirname, '../scripts'), path.join(root, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(root, 'assets/img'), { recursive: true });

  const legacyOrigin = 'https://www.myrecon.xyz';
  const origin = 'https://www.myosintapp.com';
  const retained = '/blog/after-finding-an-old-account.html';
  const excluded = '/blog/unselected-article-1.html';
  const guide = '/blog/what-to-do-after-data-breach.html';
  const emailCheck = '/guides/check-email-data-breach.html';

  const file = route => path.join(root, route);
  const write = (route, content) => {
    fs.mkdirSync(path.dirname(file(route)), { recursive: true });
    fs.writeFileSync(file(route), content);
  };
  const read = route => fs.readFileSync(file(route), 'utf8');
  const writeArticle = (route, headline, metadata = {}) => {
    const meta = {
      title: headline, headline, description: headline, category: 'Research',
      datePublished: '2026-12-11', dateModified: '2026-12-11', ...metadata,
    };
    write('/content' + route, '<!-- ' + JSON.stringify(meta) + ' -->\n<h2>Source evidence</h2><p>Open the original.</p>');
  };

  write('/assets/css/blog.css', '');
  write('/content/blog-media.json', '{}');
  write('/llms.txt', '<!-- BEGIN GENERATED BLOG LINKS -->\n<!-- END GENERATED BLOG LINKS -->\n');
  write(emailCheck, '<!doctype html><html><head><title>Check my email</title>' +
    '<link rel="canonical" href="' + legacyOrigin + emailCheck + '"></head>' +
    '<body><h2 id="security-actions">What to do next</h2></body></html>');
  writeArticle(retained, 'Shared account article');
  for (let i = 1; i <= 7; i++) {
    writeArticle('/blog/unselected-article-' + i + '.html', 'Unselected article ' + i);
  }
  writeArticle(guide, 'What to do after a breach', { siteVariant: 'myosint' });

  const build = variant => {
    for (const script of ['build-blog', 'build-llms', 'build-sitemap', 'site-variant']) {
      execFileSync(process.execPath, ['scripts/' + script + '.js'], {
        cwd: root, env: { ...process.env, SITE_VARIANT: variant },
      });
    }
  };
  const discoveryFiles = ['/sitemap.xml', '/sitemap-blog.xml', '/llms.txt', '/llm.txt'];

  build('');
  assert.ok(fs.existsSync(file(excluded)));
  assert.ok(!fs.existsSync(file(guide)));
  for (const route of [...discoveryFiles, '/blog/index.html', emailCheck]) {
    assert.ok(!read(route).includes(guide), route);
  }

  build('myosint');
  assert.ok(fs.existsSync(file(retained)));
  assert.ok(!fs.existsSync(file(excluded)));
  assert.ok(read(guide).includes('rel="canonical" href="' + origin + guide + '"'));
  for (const route of discoveryFiles) {
    assert.ok(read(route).includes(origin + guide), route);
    assert.ok(!read(route).includes(excluded), route);
  }
  for (const route of ['/sitemap.xml', '/sitemap-guides.xml', '/llms.txt', '/llm.txt']) {
    assert.ok(read(route).includes(origin + emailCheck), route);
  }
  for (const route of ['/blog/index.html', emailCheck]) {
    assert.ok(read(route).includes('href="' + guide + '"'), route);
    assert.ok(!read(route).includes(excluded), route);
  }
});
