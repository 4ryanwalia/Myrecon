'use strict';
/* Dataset JSON-LD for articles that publish original, downloadable data.
 *
 * Why it exists: an AI answer or a search feature citing a measurement needs
 * to know what was measured, when, how, and where the raw files are. Article
 * markup has nowhere to put any of that, so original research reads to a
 * machine like any other blog post. Original data is the site's main source
 * of information gain over pages that already rank.
 *
 * Front matter in content/blog/<slug>.html opts in with a "dataset" object
 * or an array when the article documents distinct downloadable datasets:
 *   name, description, temporalCoverage, measurementTechnique (strings),
 *   datePublished, dateModified (optional calendar dates),
 *   keywords, variableMeasured (string arrays),
 *   distribution: [{ url: "/assets/...", format: "text/csv" }]
 * A license is emitted only when the front matter states one; never assume it.
 */

const { validDate } = require('./build-sitemap');
const SITE = 'https://www.myrecon.xyz';

function datasetSchema(article, d) {
  const id = d.id ?? 'dataset';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error(`${article.slug}: invalid Dataset id`);
  if (d.section !== undefined && (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(d.section) ||
      !new RegExp(`<h[2-6]\\b[^>]*\\bid=["']${d.section}["']`, 'i').test(article.body))) {
    throw new Error(`${article.slug}: Dataset section must match an article heading`);
  }
  for (const field of ['name', 'description', 'temporalCoverage', 'measurementTechnique']) {
    if (typeof d[field] !== 'string' || !d[field].trim()) throw new Error(`${article.slug}: dataset.${field} is required`);
  }
  if (!Array.isArray(d.distribution) || !d.distribution.length) throw new Error(`${article.slug}: dataset.distribution needs at least one file`);
  const datePublished = d.datePublished ?? article.datePublished;
  const dateModified = d.dateModified ?? article.dateModified;
  if (!validDate(datePublished) || !validDate(dateModified) || dateModified < datePublished) {
    throw new Error(`${article.slug}: invalid Dataset publication or modification date`);
  }
  const value = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    '@id': `${article.url}#${id}`,
    name: d.name,
    description: d.description,
    url: d.section ? `${article.url}#${d.section}` : article.url,
    creator: { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'MyRecon', url: `${SITE}/` },
    datePublished,
    dateModified,
    temporalCoverage: d.temporalCoverage,
    isAccessibleForFree: true,
    measurementTechnique: d.measurementTechnique,
  };
  if (d.catalog === true) value.includedInDataCatalog = {
    '@type': 'DataCatalog',
    '@id': `${SITE}/research/#catalog`,
    name: 'MyRecon username search research',
    url: `${SITE}/research/`,
  };
  if (d.license) value.license = d.license;
  if (d.keywords?.length) value.keywords = d.keywords;
  if (d.variableMeasured?.length) value.variableMeasured = d.variableMeasured.map(name => ({ '@type': 'PropertyValue', name }));
  value.distribution = d.distribution.map(file => ({
    '@type': 'DataDownload',
    encodingFormat: file.format,
    contentUrl: file.url.startsWith('http') ? file.url : `${SITE}${file.url}`,
  }));
  return value;
}

function datasetSchemas(article) {
  const records = Array.isArray(article.dataset) ? article.dataset : [article.dataset];
  const values = records.filter(Boolean).map(dataset => datasetSchema(article, dataset));
  if (new Set(values.map(value => value['@id'])).size !== values.length) {
    throw new Error(`${article.slug}: duplicate Dataset ids`);
  }
  return values;
}

module.exports = { datasetSchemas };
