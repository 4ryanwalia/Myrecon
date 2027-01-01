'use strict';
/* Which story pages get the new design. One setting per kind of page:
 * a Set of page slugs, or the word 'all'. Everything not listed is left byte for byte as it was. */
module.exports = {
  breaches: new Set(['vail']), // "The Line"
  cases: new Set(['att-2024']), // "Case Folder"
};
