const publisherId = 'https://www.myrecon.xyz/#organization';
// Link-preview banners, never a publisher logo. Both the July banner and its
// December replacement are swapped for the square brand logo.
const legacyLogos = ['https://www.myrecon.xyz/assets/img/og-image.png', 'https://www.myrecon.xyz/assets/img/og-image-2026-12.png'];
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
      legacyLogos.includes(node.logo?.url ?? node.logo)) {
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
    if (!value.includes(publisherId) || !legacyLogos.some((logo) => value.includes(logo))) return script;
    const schema = JSON.parse(value);
    if (!updateLogo(schema)) return script;
    return open + JSON.stringify(schema).replace(/</g, '\\u003c') + close;
  });
}

module.exports = { normalizePublisherLogo };
