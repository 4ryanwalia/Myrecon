'use strict';
/* The Android app builds its own article from these pages. This is its parser (PublicationReader.parse),
 * line for line, so a layout change that would alter or empty the article in an installed app is caught
 * in the build. Only div and section are opened; details, aside, header, footer and tables are skipped. */
const { createDocument } = require('@mixmark-io/domino');

const ORIGIN = 'https://www.myosintapp.com';
const BLOCKS = new Set(('html,head,body,frameset,script,noscript,style,meta,link,title,frame,noframes,section,nav,aside,hgroup,header,footer,p,h1,h2,h3,h4,h5,h6,button,' +
  'ul,ol,pre,div,blockquote,hr,address,figure,figcaption,form,fieldset,ins,del,dl,dt,dd,li,table,caption,thead,tfoot,tbody,colgroup,col,tr,th,td,video,audio,canvas,details,menu,plaintext,template,article,main,svg,math,center').split(','));
const name = el => el.localName;
const elements = node => Array.from(node.childNodes).filter(child => child.nodeType === 1);
const first = (root, selector) => root.querySelector(selector);

/** jsoup's Element.text(): collapsed spaces, and a space where a block or <br> meets text. */
function text(root) {
  let out = '';
  const space = () => { if (out && !out.endsWith(' ')) out += ' '; };
  (function walk(node) {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        const value = child.data.replace(/[ \t\n\f\r\u00a0]+/g, ' ');
        out += out.endsWith(' ') || !out ? value.replace(/^ /, '') : value;
      } else if (child.nodeType === 1) {
        const block = BLOCKS.has(name(child));
        if (block || name(child) === 'br') space();
        if (!['script', 'style'].includes(name(child))) walk(child);
        if (block && child.nextSibling && child.nextSibling.nodeType === 3) space();
      }
    }
  })(root);
  return out.trim();
}

function parse(html, url, caseFile, container = caseFile ? '.bx-full-story' : '.bx-tale') {
  const doc = createDocument(html);
  const need = (value, what) => { if (!value) throw new Error(`app parser: ${what}`); return value; };
  need(first(doc, 'link[rel=canonical]')?.getAttribute('href') === url, 'canonical differs');
  const article = need(first(doc, 'article.breach-article'), 'no article.breach-article');
  const body = need(first(article, container), `no ${container}`);
  const chapters = [], sources = [];
  let title = 'The story behind the breach', blocks = [];
  const finish = () => { if (blocks.length) chapters.push({ title, blocks }); blocks = []; };
  const add = (kind, value, prefix = '') => blocks.push({ kind, text: value, prefix });
  const source = row => {
    const anchor = first(row, 'a'), label = (anchor && text(anchor)) || text(row);
    if (!label) return;
    const whole = text(row);
    sources.push({ text: label, link: anchor?.getAttribute('href') || null,
      note: (whole.startsWith(label) ? whole.slice(label.length) : whole).replace(/^[ .,–—-]+/, '') });
  };
  function read(el) {
    const value = text(el);
    if (!value) return;
    switch (name(el)) {
      case 'h2': finish(); title = el.id === 'story' && /^what happened$/i.test(value) ? 'The story behind the breach' : value; break;
      case 'h3': case 'h4': add('Subheading', value); break;
      case 'p': add('Paragraph', value); break;
      case 'blockquote': add('Quote', value); break;
      case 'ol': case 'ul':
        elements(el).filter(li => name(li) === 'li').forEach((li, i) => add('ListItem', text(li), name(el) === 'ol' ? String(i + 1) : '•')); break;
      case 'figure':
        for (const item of Array.from(el.querySelectorAll('.bx-tl-list li'))) {
          const date = text(first(item, 'b') || item.ownerDocument.createElement('b')), whole = text(item);
          add('Milestone', (whole.startsWith(date) ? whole.slice(date.length) : whole).trim(), date);
        } break;
      case 'div': case 'section': elements(el).forEach(read);
    }
  }
  let citations = false;
  for (const node of elements(body)) {
    if (node.id === 'story-sources') citations = true;
    else if (citations) Array.from(node.querySelectorAll('li')).forEach(source);
    else read(node);
  }
  finish();
  need(chapters.some(c => c.blocks.some(b => b.kind === 'Paragraph')), 'no paragraphs');
  if (caseFile) Array.from(article.querySelectorAll('.cf-sources > li')).forEach(source);
  const faq = first(article, '.bx-faq');
  if (faq) { title = 'Questions people ask'; read(faq); finish(); }
  const photo = first(article, '.story-photo img'), src = photo?.getAttribute('src') || '';
  const seen = new Set();
  return { chapters, image: src.startsWith(`${ORIGIN}/assets/img/photos/`) ? src : null, imageDescription: photo?.getAttribute('alt') || '',
    sources: sources.filter(s => { const key = `${s.link}\n${s.text}`; return !seen.has(key) && seen.add(key); }) };
}

module.exports = { parse };
