const follow = `<p class="bx-check-note" data-breach-follow>Browse the <a href="/breaches/">breach archive</a> or add <a href="/breaches/feed.xml" type="application/rss+xml">our feed</a> to your RSS reader to follow new reports.</p>`;

// Run after measurePage so removing the email input keeps the original opt-in.
function breachEntry(html, page) {
  if (!page.startsWith('/breaches/') || html.includes(follow)) return html;

  // Keep working forms and the separate ownership guidance on sensitive incidents intact.
  return html.replace(/<form\b[^>]*\bdata-breach-check\b[^>]*>[\s\S]*?<\/form>|<aside\b[^>]*\bid="bxSensitive"[^>]*>[\s\S]*?<\/aside>/,
    block => {
      if (!/\bdata-targets="\[\s*\]"/.test(block)) return block + '\n      ' + follow;
      const heading = block.match(/<h2\b[^>]*>[\s\S]*?<\/h2>/)?.[0];
      const field = block.match(/<input\b[^>]*\bid="([\w-]+)"/)?.[1];
      const note = block.match(/<p class="bx-check-note" id="([\w-]+)"/)?.[1];
      if (!heading || !field || !note) throw new Error(`Missing incident check anchors on ${page}`);
      return `<section class="bx-check" id="${field}" tabindex="-1">
        ${heading}
        <p id="${note}">MyOSINT has no email lookup for this incident. We can’t tell whether your address was included.</p>
        <p><a href="/#tool=email">Check your email against other reported breaches</a></p>
      </section>
      ${follow}`;
    });
}

module.exports = { breachEntry };
