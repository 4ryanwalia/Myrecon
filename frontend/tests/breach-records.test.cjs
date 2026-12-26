const test = require('node:test');
const assert = require('node:assert/strict');
const { applyRecords, countText, loadRecords, toEntry, validate } = require('../scripts/breach-records');
const { article, index, select } = require('../scripts/build-breaches');
const { designArticle } = require('../scripts/article-story-design');
const records = loadRecords();
const copy = name => structuredClone(records.get(name));

test('every record passes the rules and has a story', () => {
  assert.ok(records.size >= 3);
  for (const record of records.values()) {
    const html = article(toEntry(record), '', [toEntry(record)]);
    assert.match(html, /<h2 id="record">What we checked, and where<\/h2>/);
    for (const source of Object.values(record.sources)) assert.ok(html.includes(source.url.replace(/&/g, '&amp;')), source.url);
    // The page takes nothing from the HIBP entry: no logo, record text, dates or credit.
    assert.doesNotMatch(html, /logos\.haveibeenpwned|Description quoted from|in HIBP|By HIBP|The record in Have I Been Pwned/);
    assert.match(html, /<meta name="robots" content="index, follow">/);
  }
});

test('a record without a real source for a fact is refused', () => {
  const broken = [
    r => { r.count.source = 'nobody'; }, r => { r.exposed[0].source = undefined; },
    r => { r.sources.bleeping.url = 'https://haveibeenpwned.com/Breach/QuestionPro'; },
    r => { delete r.sources.umbc; r.exposed.pop(); }, r => { r.incident.date = '2022-02-31'; },
    r => { r.sensitive = undefined; }, r => { r.lead = 'A \u2014 B'; }, r => { r.count = undefined; },
  ];
  for (const change of broken) {
    const record = copy('QuestionPro'); change(record);
    assert.throws(() => validate(record, 'QuestionPro'), /breach record QuestionPro/);
  }
});

test('our record replaces the HIBP entry and can stand without one', () => {
  const hibp = { Name: 'Hathway', Title: 'Hathway', BreachDate: '2023-12-17', AddedDate: '2024-01-12', PwnCount: 4670080, DataClasses: ['Email addresses'], Description: 'HIBP text' };
  const merged = select(applyRecords([hibp], records));
  assert.equal(merged.filter(b => b.Name === 'Hathway').length, 1);
  assert.equal(merged.find(b => b.Name === 'Hathway').PwnCount, 4000000);
  assert.ok(merged.some(b => b.Name === 'QuestionPro'), 'not in the HIBP list, still published');
});

test('HIBP can switch the email check off but never on', () => {
  const record = copy('Hathway');
  assert.equal(toEntry(record, { IsSensitive: true }).IsSensitive, true);
  assert.equal(toEntry({ ...record, sensitive: true }, { IsSensitive: false }).IsSensitive, true);
  assert.equal(toEntry(record).IsSensitive, false);
});

test('an unknown number is shown as unknown, not as zero', () => {
  const record = copy('Hathway'); record.count = null;
  const entry = toEntry(record);
  assert.equal(countText(entry), 'number not known');
  assert.match(article(entry, '', [entry]), /<b>Not known<\/b><span>Number affected<\/span>/);
  assert.match(index([entry], []), /Number not known/);
});

test('a dollar amount in the opening sentence does not duplicate the page header', () => {
  const entry = toEntry(records.get('Hathway'));
  const html = designArticle(article(entry, '', [entry]), 'breaches/hathway.html');
  assert.equal(html.split('<h1>').length - 1, 1);
  assert.match(html.match(/<div class="story-opening">[\s\S]*?<\/div>/)[0], /for sale at \$10,000\./);
});

test('every lead fits a search result without being cut', () => {
  for (const record of records.values()) assert.ok(record.lead.length <= 160, `${record.name}: ${record.lead.length}`);
});
