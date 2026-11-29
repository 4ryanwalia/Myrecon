const publisherId = 'https://www.myrecon.xyz/#organization';
const legacyLogo = 'https://www.myrecon.xyz/assets/img/og-image.png';
const brandLogo = {
  '@type': 'ImageObject',
  url: 'https://www.myrecon.xyz/assets/img/brand-logo-192.png',
  width: 192,
  height: 192,
};

function updateLogo(node) {
  if (!node || typeof node !== 'object') return false;
  let changed = false;
  if (node['@id'] === publisherId && node['@type'] === 'Organization' &&
      (node.logo?.url ?? node.logo) === legacyLogo) {
    node.logo = brandLogo;
    changed = true;
  }
  for (const child of Object.values(node)) {
    if (updateLogo(child)) changed = true;
  }
  return changed;
}

function normalizePublisherLogo(html) {
  return html?.replace(/(<script\b[^>]*\btype="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/gi, (script, open, value, close) => {
    if (!value.includes(publisherId) || !value.includes(legacyLogo)) return script;
    const schema = JSON.parse(value);
    if (!updateLogo(schema)) return script;
    return open + JSON.stringify(schema).replace(/</g, '\\u003c') + close;
  });
}

module.exports = { normalizePublisherLogo };
