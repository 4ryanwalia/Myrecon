/* Our own breach records: content/breach-records/<Name>.json.
 *
 * A record replaces the Have I Been Pwned (HIBP) entry for that breach on the
 * page, in the Android feed and in the public API. Every fact names one of the
 * record's own sources, so nothing can be stated without a page behind it.
 * Rules and an example: content/breach-records/README.md.
 *
 * One HIBP value is still read when it exists: its "sensitive" flag. It can
 * only switch the email check OFF, never on, so a mistake in our record cannot
 * reveal that somebody used, say, an adult site.
 */
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'content', 'breach-records');
const OWN_SOURCE = 'MyRecon';
const day = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const isHibp = url => /^https?:\/\/(?:[^/]+\.)?haveibeenpwned\.com\//i.test(url);

function validate(record, name) {
  const fail = why => { throw new Error(`breach record ${name}: ${why}`); };
  const text = (value, field) => { if (typeof value !== 'string' || !value.trim()) fail(`${field} is missing`); };
  if (record.name !== name) fail('name must match the file name');
  for (const field of ['title', 'domain', 'lead', 'how']) text(record[field], field);
  if (!Array.isArray(record.summary) || !record.summary.length) fail('summary needs at least one paragraph');
  if (typeof record.sensitive !== 'boolean') fail('sensitive must be true or false');
  if (!day(record.checked)) fail('checked must be a date');
  const sources = record.sources || {};
  const ids = Object.keys(sources);
  for (const id of ids) {
    text(sources[id].publisher, `sources.${id}.publisher`);
    text(sources[id].title, `sources.${id}.title`);
    if (!/^https:\/\/\S+$/.test(sources[id].url || '')) fail(`sources.${id}.url must be an https address`);
    if (isHibp(sources[id].url)) fail(`sources.${id} is Have I Been Pwned; a record must stand on other sources`);
  }
  if (new Set(ids.map(id => new URL(sources[id].url).hostname.replace(/^www\./, ''))).size < 2) fail('needs sources from at least two publishers');
  const used = new Set();
  const cite = (fact, field) => {
    if (!fact || typeof fact !== 'object') fail(`${field} is missing`);
    if (!sources[fact.source]) fail(`${field} names no listed source`);
    used.add(fact.source);
  };
  for (const field of ['incident', 'public']) {
    cite(record[field], field);
    if (!day(record[field].date)) fail(`${field}.date must be a date`);
    text(record[field].label, `${field}.label`);
  }
  cite(record.status, 'status');
  text(record.status.text, 'status.text');
  if (typeof record.status.confirmed !== 'boolean') fail('status.confirmed must be true or false');
  if (record.count !== null) {
    cite(record.count, 'count');
    if (!Number.isInteger(record.count.value) || record.count.value < 1) fail('count.value must be a whole number, or count must be null');
    for (const field of ['unit', 'by']) text(record.count[field], `count.${field}`);
    if (typeof record.count.approximate !== 'boolean') fail('count.approximate must be true or false');
  }
  if (!Array.isArray(record.exposed) || !record.exposed.length) fail('exposed is empty');
  record.exposed.forEach((item, i) => { text(item.data, `exposed[${i}].data`); cite(item, `exposed[${i}]`); });
  for (const [i, item] of (record.disputed || []).entries()) { text(item.text, `disputed[${i}].text`); cite(item, `disputed[${i}]`); }
  const unused = ids.filter(id => !used.has(id));
  if (unused.length) fail(`source never used: ${unused.join(', ')}`);
  if (/[\u2013\u2014]/.test(JSON.stringify(record))) fail('contains an en or em dash');
  return record;
}

function loadRecords(dir = DIR) {
  const records = new Map();
  if (!fs.existsSync(dir)) return records;
  for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.json')).sort()) {
    const name = file.slice(0, -5);
    records.set(name, validate(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')), name));
  }
  return records;
}

/** The record in the shape the page templates already use. */
function toEntry(record, upstream) {
  return {
    Name: record.name, Title: record.title, Domain: record.domain,
    BreachDate: record.incident.date,
    AddedDate: `${record.public.date}T00:00:00Z`,
    PwnCount: record.count ? record.count.value : 0,
    DataClasses: record.exposed.map(item => item.data),
    IsVerified: record.status.confirmed,
    IsSensitive: record.sensitive || !!upstream?.IsSensitive,
    Description: record.summary.join(' '),
    Own: record,
  };
}

/** Our records replace HIBP entries of the same name and can also stand alone. */
function applyRecords(all, records) {
  const upstream = new Map(all.map(b => [b.Name, b]));
  return [...all.filter(b => !records.has(b.Name)), ...[...records.values()].map(r => toEntry(r, upstream.get(r.name)))];
}

const number = value => Number(value || 0).toLocaleString('en-GB');
/** "About 4,000,000 customer accounts", or HIBP's exact address count. */
function countText(b) {
  if (!b.Own) return `${number(b.PwnCount)} email addresses`;
  return b.Own.count ? `${b.Own.count.approximate ? 'about ' : ''}${number(b.PwnCount)} ${b.Own.count.unit}` : 'number not known';
}

function attribution(record, site) {
  const url = `${site}/breaches/`;
  return {
    required: true, source: OWN_SOURCE, source_url: url, distributor: OWN_SOURCE, distributor_url: site,
    licence: 'https://creativecommons.org/licenses/by/4.0/',
    notice: `This record was compiled by MyRecon from the sources it lists. If you publish it you must credit MyRecon with a link to ${url}.` +
      (record.count ? ` The number affected was counted by ${record.count.by}.` : ''),
  };
}

module.exports = { OWN_SOURCE, applyRecords, attribution, countText, loadRecords, toEntry, validate };
