const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { publicUrl, renderedChangedUrls } = require('./indexnow');
const { normalizePublisherLogo } = require('./publisher-logo');

test('MyOSINT detects only public changes and verifies the deployed key before notifying', () => {
  const { spawnSync } = require('node:child_process');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'myosint-indexnow-'));
  const before = path.join(root, 'before');
  const after = path.join(root, 'after');
  const host = 'https://www.myosintapp.com';
  // Exercise the CLI with a mock transport. No test sends real URLs.
  function run(rejectKey = false) {
    return spawnSync(process.execPath, ['-e', `
      global.fetch = async (url, options) => {
        if (options.method === 'POST') {
          const body = JSON.parse(options.body);
          console.log(JSON.stringify([body.host, body.urlList]));
          return new Response('', {status:200});
        }
        console.log('proof',url);
        const key = new URL(url).pathname.slice(1,-4);
        return new Response(process.env.INVALID_KEY === '1' ? 'invalid' : key);
      };
      require('node:module').runMain();
    `, require.resolve('./indexnow'), '--rendered-changes', before, after], {
      encoding: 'utf8',
      env: { ...process.env, INDEXNOW_SITE: 'myosintapp', INVALID_KEY: rejectKey ? '1' : '0' },
    });
  }
  try {
    for (const dir of [before, after]) {
      fs.mkdirSync(dir);
      const publish = dir === after ? 'new' : 'removed';
      fs.writeFileSync(path.join(dir,'sitemap.xml'), ['same','changed',publish].map(name=>'<url><loc>'+host+'/'+name+'</loc></url>').join(''));
      for (const name of ['same','changed',publish,'unlisted']) {
        const body = name === 'same' ? 'same' : publish;
        fs.writeFileSync(path.join(dir, name+'.html'), '<title>Page</title><link rel="canonical" href="'+host+'/'+name+'">'+body);
      }
    }
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    const lines = result.stdout.trim().split(/\r?\n/);
    assert.ok(lines[0].startsWith('proof '+host+'/'));
    assert.deepEqual(JSON.parse(lines[1]), ['www.myosintapp.com', ['changed','new','removed'].map(slug=>host+'/'+slug)]);
    const mismatch = run(true);
    assert.equal(mismatch.status, 1);
    assert.match(mismatch.stderr, /key mismatch/);
    assert.doesNotMatch(mismatch.stdout, /submitted/);
    fs.writeFileSync(path.join(before,'sitemap.xml'), '<url><loc>https://www.myrecon.xyz/</loc></url>');
    const wrongSite = run();
    assert.equal(wrongSite.status, 1);
    assert.match(wrongSite.stderr, /Expected a www.myosintapp.com sitemap/);
    assert.equal(wrongSite.stdout, '');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('uses clean canonical URLs and directory roots', () => {
  assert.equal(publicUrl('frontend/find/github-profile.html', '<title>GitHub</title><link href="https://www.myrecon.xyz/find/github-profile" rel="canonical">'), 'https://www.myrecon.xyz/find/github-profile');
  assert.equal(publicUrl('frontend/guides/index.html', '<title>Guides</title>'), 'https://www.myrecon.xyz/guides/');
  assert.equal(publicUrl('frontend/index.html', '<title>Home</title>'), 'https://www.myrecon.xyz/');
});

test('does not submit private, excluded, or external pages', () => {
  for (const file of ['frontend/404.html', 'frontend/content/article.html', 'frontend/tests/example.html']) {
    assert.equal(publicUrl(file, '<title>Page</title>'), null);
  }
  assert.equal(publicUrl('frontend/account.html', '<title>Account</title><meta content="noindex, follow" name="robots">'), null);
  assert.equal(publicUrl('frontend/other.html', '<title>Other</title><link rel="canonical" href="https://example.com/">'), null);
  assert.equal(publicUrl('frontend/fragment.html', '<p>Fragment</p>'), null);
});

test('publisher logo normalization retains the article image', () => {
  const legacy = 'https://www.myrecon.xyz/assets/img/og-image.png';
  const schema = {
    '@type': 'Article', image: legacy,
    publisher: { '@type': 'Organization', '@id': 'https://www.myrecon.xyz/#organization', logo: { '@type': 'ImageObject', url: legacy } },
  };
  const source = `<script type="application/ld+json">${JSON.stringify(schema)}</script>`;
  const result = JSON.parse(normalizePublisherLogo(source).match(/>(.*)<\/script>/)[1]);
  assert.equal(result.image, legacy);
  assert.equal(result.publisher.logo.url, 'https://www.myrecon.xyz/assets/img/brand-logo-192.png');
  assert.equal(result.publisher.logo.width, 192);
});

test('submits only URLs whose public HTML or redirect changed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'myrecon-indexnow-'));
  const before = path.join(root, 'before');
  const after = path.join(root, 'after');
  try {
    fs.mkdirSync(path.join(before, 'guides'), { recursive: true });
    fs.mkdirSync(path.join(after, 'guides'), { recursive: true });
    fs.mkdirSync(path.join(after, 'content'), { recursive: true });
    const unchanged = '<title>Guide</title><link rel="canonical" href="https://www.myrecon.xyz/guides/">';
    const attribution = '<script src="/assets/js/recommendation-analytics.js"></script>';
    fs.writeFileSync(path.join(before, 'guides', 'index.html'), unchanged + attribution);
    fs.writeFileSync(path.join(after, 'guides', 'index.html'), unchanged + attribution.replace('.js">', '.js" defer>'));
    fs.writeFileSync(path.join(before, 'guides', 'privacy.html'), '<title>Privacy</title><link rel="canonical" href="https://www.myrecon.xyz/guides/privacy">old');
    fs.writeFileSync(path.join(after, 'guides', 'privacy.html'), '<title>Privacy</title><link rel="canonical" href="https://www.myrecon.xyz/guides/privacy">new');
    fs.writeFileSync(path.join(before, 'shared-shell.html'), '<title>Shared shell</title><script src="/assets/js/app.js?v=33aabbccdd" defer></script><link rel="stylesheet" href="/assets/css/styles.css?v=1">');
    fs.writeFileSync(path.join(after, 'shared-shell.html'), '<title>Shared shell</title><script src="/assets/js/app.js?v=4a5a5a5a5a" defer></script><link rel="stylesheet" href="/assets/optimized/css/styles.aabbccddee00.css">');
    fs.writeFileSync(path.join(before, 'another-script.html'), '<title>Script changed</title><script src="/assets/js/first.js?v=33aabbccdd"></script>');
    fs.writeFileSync(path.join(after, 'another-script.html'), '<title>Script changed</title><script src="/assets/js/second.js?v=4a5a5a5a5a"></script>');
    fs.writeFileSync(path.join(before, 'parameter.html'), '<title>Parameter changed</title><script src="/assets/js/app.js?mode=old"></script>');
    fs.writeFileSync(path.join(after, 'parameter.html'), '<title>Parameter changed</title><script src="/assets/js/app.js?mode=new"></script>');
    fs.writeFileSync(path.join(before, 'metadata.html'), '<title>Old title</title><script src="/assets/js/app.js?v=33aabbccdd"></script>');
    fs.writeFileSync(path.join(after, 'metadata.html'), '<title>New title</title><script src="/assets/js/app.js?v=4a5a5a5a5a"></script>');
    const article = '<head><title>Article</title></head><main>Original report</main>';
    const discovery = '  <link rel="alternate" type="text/markdown" href="/blog/guide.md">\n  <link rel="describedby" href="/llms.txt">\n';
    fs.writeFileSync(path.join(before, 'article.html'), article);
    fs.writeFileSync(path.join(after, 'article.html'), article.replace('</head>', discovery + '</head>'));
    fs.writeFileSync(path.join(after, 'guides', 'new.html'), '<title>New</title><link rel="canonical" href="https://www.myrecon.xyz/guides/new">');
    fs.writeFileSync(path.join(after, 'content', 'fragment.html'), '<title>Fragment</title>');
    const stableRedirect = { source: '/same', destination: '/guides/' };
    const conditional = { source: '/', has: [{ type: 'host', value: 'myrecon.xyz' }] };
    const writeRoutes = (folder, redirects) => fs.writeFileSync(path.join(folder, 'vercel.json'), JSON.stringify({ redirects }));
    writeRoutes(before, [
      { ...stableRedirect, permanent: true },
      { ...conditional, destination: 'https://www.myrecon.xyz/' },
      { source: '/old-guide', destination: '/guides/' },
      { source: '/removed-rule', destination: '/guides/' },
      { source: '/status-change', destination: '/guides/', permanent: false },
    ]);
    writeRoutes(after, [
      { source: '/status-change', destination: '/guides/', statusCode: 308 },
      { source: '/old-guide', destination: '/guides/privacy' },
      { ...conditional, destination: 'https://www.myrecon.xyz/guides/' },
      { ...stableRedirect, statusCode: 308 },
      { source: '/new-rule', destination: '/guides/new' },
      { source: '/api/old', destination: '/api/new' },
      { source: '/old/:slug*', destination: '/guides/:slug*' },
    ]);
    assert.deepEqual(renderedChangedUrls(before, after), [
      'https://www.myrecon.xyz/another-script.html',
      'https://www.myrecon.xyz/guides/new',
      'https://www.myrecon.xyz/guides/privacy',
      'https://www.myrecon.xyz/metadata.html',
      'https://www.myrecon.xyz/new-rule',
      'https://www.myrecon.xyz/old-guide',
      'https://www.myrecon.xyz/parameter.html',
      'https://www.myrecon.xyz/removed-rule',
      'https://www.myrecon.xyz/status-change',
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
