"""Validate an isolated SITE_VARIANT=myosint build. Python 3.9+, no dependencies."""
import collections
import datetime
import hashlib
import struct
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit
from xml.etree import ElementTree

ORIGIN = 'https://www.myosintapp.com'
PRIVATE = re.compile(r'^/(?:api|account|results?|checkout|worker-console|content|scripts|tests|node_modules)(?:[/.]|$)')


class Page(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.ids = set()
        self.links = []
        self.meta = {}
        self.canonical = []
        self.schema = []
        self.h1 = 0
        self.language = self.title = self.block = ''
        self.feed(source)
        self.close()

    def handle_starttag(self, tag, pairs):
        attrs = dict(pairs)
        if 'id' in attrs:
            self.ids.add(attrs['id'])
        if tag == 'html':
            self.language = attrs.get('lang')
        if tag == 'h1':
            self.h1 += 1
        if tag == 'title' and not self.title:
            self.block = 'title'
        if tag == 'script' and attrs.get('type') == 'application/ld+json':
            self.block = 'schema'
        if tag == 'meta':
            self.meta[attrs.get('name') or attrs.get('property')] = attrs.get('content', '')
        if tag == 'link' and attrs.get('rel') == 'canonical':
            self.canonical.append(attrs['href'])
        if tag == 'a' and attrs.get('href'):
            self.links.append(attrs['href'])

    def handle_endtag(self, tag):
        if tag in ('title', 'script'):
            self.block = ''

    def handle_data(self, data):
        if self.block == 'title':
            self.title += data
        if self.block == 'schema':
            parsed = json.loads(data)
            for item in parsed if isinstance(parsed, list) else [parsed]:
                self.schema.extend(item.get('@graph', [item]))


def audit(root):
    issues = collections.defaultdict(list)
    config = json.loads((root / 'vercel.json').read_text(encoding='utf8'))
    rewrites = {r['source']: r['destination'] for r in config['rewrites']}
    redirects = {r['source']: r['destination'] for r in config['redirects'] if not r.get('has') and not r.get('missing')}
    today = datetime.date.today().isoformat()

    def file(path):
        path = rewrites.get(path, path)
        target = (root / unquote(path).lstrip('/')).resolve()
        if root not in target.parents and target != root:
            raise ValueError(path)
        if target.is_dir():
            return target / 'index.html'
        if not target.suffix and not target.is_file():
            return target.with_suffix('.html')
        return target

    def sitemap(name):
        urls = {}
        for entry in ElementTree.parse(root / name).getroot():
            loc = entry.findtext('{*}loc')
            if not loc.startswith(ORIGIN + '/') or '?' in loc or '#' in loc or PRIVATE.match(urlsplit(loc).path):
                issues['invalid URL'].append(loc)
            modified = entry.findtext('{*}lastmod', '')
            if modified and datetime.date.fromisoformat(modified).isoformat() > today:
                issues['future date'].append(loc)
            if loc in urls:
                issues['duplicate'].append(loc)
            urls[loc] = modified
        return urls

    robots = (root / 'robots.txt').read_text('utf8')
    for line in ['Sitemap: ' + ORIGIN + '/sitemap-index.xml', 'Disallow: /api/', 'Allow: /', 'Disallow: /worker-console/']:
        if line not in robots:
            issues['crawler policy'].append(line)
    urls = sitemap('sitemap.xml')
    index = sitemap('sitemap-index.xml')
    children = {}
    for location, modified in index.items():
        entries = sitemap(urlsplit(location).path.lstrip('/'))
        if not entries or max(entries.values()) != modified:
            issues['child date or empty'].append(location)
        for loc, date in entries.items():
            if loc in children or urls.get(loc) != date:
                issues['child mismatch'].append(loc)
        children.update(entries)
    if children != urls:
        issues['missing from children'].extend(sorted(set(urls) - set(children)))

    pages = {}
    fields = collections.defaultdict(dict)
    types = collections.Counter()
    for url in urls:
        path = urlsplit(url).path
        source = file(path)
        if path in redirects or not source.is_file():
            issues['missing or redirected page'].append(path)
            continue
        page = Page(source.read_text('utf8'))
        pages[path] = page
        for name, value in [('language', page.language), ('title', page.title), ('description', page.meta.get('description')),
                            ('canonical', page.canonical == [url]), ('h1', page.h1 == 1), ('schema', page.schema),
                            ('indexable', 'noindex' not in page.meta.get('robots', '').lower())]:
            if not value:
                issues[name].append(path)
        for name in ['og:title', 'og:description', 'og:url', 'og:image', 'twitter:card']:
            if not page.meta.get(name) or (name == 'og:url' and page.meta[name] != url):
                issues[name].append(path)
        for name, value in [('title', page.title), ('description', page.meta.get('description'))]:
            if value in fields[name]:
                issues['duplicate ' + name].append([fields[name][value], path])
            fields[name][value] = path
        for node in page.schema:
            for kind in node['@type'] if isinstance(node['@type'], list) else [node['@type']]:
                types[kind] += 1
                required = {'Article':['headline','datePublished','author'], 'BlogPosting':['headline','datePublished','author'],
                            'FAQPage':['mainEntity'], 'BreadcrumbList':['itemListElement'], 'Dataset':['name','description'],
                            'WebApplication':['name'], 'WebSite':['name','url'], 'Organization':['name']}
                for prop in required.get(kind, []):
                    if not node.get(prop):
                        issues[kind + ' missing ' + prop].append(path)
    # Product-specific release gates. A syntactically valid schema can
    # still carry incorrect pricing or a pre-migration identity.
    home = pages.get('/')
    if home:
        if home.title != 'Free OSINT Tools & Username Search | MyOSINT':
            issues['homepage title'].append(home.title)
        description = home.meta['description']
        if not all(term in description for term in ['100', '560+', 'free account']):
            issues['coverage'].append(description)
        for prefix in ['og:', 'twitter:']:
            if home.meta.get(prefix + 'title') != home.title or home.meta.get(prefix + 'description') != description:
                issues['social preview'].append(prefix)
        image = home.meta['og:image']
        if home.meta.get('twitter:image') != image or not image.startswith(ORIGIN + '/'):
            issues['social image'].append(image)
        size = struct.unpack('>II', file(urlsplit(image).path).read_bytes()[16:24])
        if size != (1200, 630) or size != tuple(int(home.meta['og:image:' + d]) for d in ['width','height']):
            issues['image dimensions'].append(size)
        nodes = {node['@type']: node for node in home.schema if isinstance(node['@type'], str)}
        for kind in ['WebSite', 'Organization', 'WebApplication', 'WebPage', 'FAQPage']:
            if kind not in nodes:
                issues['missing homepage schema'].append(kind)
        publisher = nodes['Organization'].get('@id')
        if publisher != ORIGIN + '/#organization' or any(
                nodes[kind]['publisher'].get('@id') != publisher for kind in ['WebSite','WebApplication']):
            issues['publisher'].append(publisher)
        if nodes['WebPage']['name'] != home.title or nodes['WebApplication']['description'] != description:
            issues['homepage schema text'].append(home.title)
    else:
        issues['missing homepage'].append('/')
    service = next(n for n in pages['/pricing'].schema if n['@type'] == 'WebPage')['mainEntity']
    prices = sorted((o['priceCurrency'], o['priceSpecification']['billingDuration'], float(o['price']))
                    for o in service['offers'])
    if prices != [('INR','P1M',299), ('INR','P1Y',1999), ('USD','P1M',3.99), ('USD','P1Y',19.99)]:
        issues['unexpected renewal offers'].append(prices)
    archive = root / 'assets/downloads/username-controls-2026-11-01'
    for line in (archive / 'SHA256SUMS.txt').read_text('utf8').splitlines():
        digest, name = line.split()
        if hashlib.sha256((archive / name).read_bytes()).hexdigest() != digest:
            issues['changed research bytes'].append(name)
    llms = (root / 'llms.txt').read_text('utf8')
    if llms != (root / 'llm.txt').read_text('utf8'):
        issues['discovery mismatch'].append('llm.txt')
    for link in re.findall(r'\]\((https://www\.myosintapp\.com/[^)\s]*)\)', llms):
        key = urlsplit(link).path
        if key not in pages and not file(key).is_file():
            issues['broken discovery link'].append(link)
    inbound = {p: set() for p in pages}
    count = 0
    for path, page in pages.items():
        for link in page.links:
            target = urlsplit(urljoin(ORIGIN + path, link))
            if target.netloc != urlsplit(ORIGIN).netloc:
                continue
            count += 1
            key = target.path
            if key in redirects:
                issues['redirect links'].append([path, key])
            elif key not in pages:
                if not file(key).is_file():
                    issues['missing links'].append([path, key])
            else:
                if path != key:
                    inbound[key].add(path)
                fragment = unquote(target.fragment)
                # The app handles these public mode links in switchTool, not by ID.
                if key == '/' and re.fullmatch(r'tool=(?:username|email(?:&linked=[01])?|domain|dns|ip|deepsearch)', fragment):
                    mode = fragment.split('&')[0][5:]
                    if 'tab-' + mode in pages[key].ids:
                        continue
                if fragment and fragment not in pages[key].ids and not fragment.startswith(':~:'):
                    issues['missing anchors'].append([path, key + '#' + fragment])
    issues['orphans'].extend(p for p in inbound if not inbound[p])
    depth = {'/': 0}
    while True:
        layer = {page: 1 + min(depth[source] for source in sources if source in depth)
                 for page, sources in inbound.items() if page not in depth and sources.intersection(depth)}
        if not layer:
            break
        depth.update(layer)
    issues['unreachable'].extend(sorted(set(inbound) - set(depth)))
    return {'pages': len(pages), 'children': len(index), 'links': count, 'schemas': dict(types), 'depth': dict(collections.Counter(depth.values())),
            'singleSource': [p for p in inbound if len(inbound[p]) == 1],
            'issues': {name: rows for name, rows in issues.items() if rows}}


if __name__ == '__main__':
    result = audit(Path(sys.argv[1]).resolve())
    print(json.dumps(result, indent=2))
    sys.exit(bool(result['issues']))
