'use strict';

// Keep the sample readable before script execution and entirely separate from
// personal report renderers, exports, account choices and saved comparisons.
const steps = ['Results', 'Evidence', 'Ownership', 'Cleanup'];
const symbols = [
  'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  'M4 4h16v13h-9l-7 4ZM8 9h8m-8 4h5',
  'M9 17V6l11-2v11m-11 2a3 3 0 1 1-6 0 3 3 0 1 1 6 0m11-2a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6Zm10-3h2',
];
const rows = [
  ['Photo journal', 'Profile found', 'found', 'A public profile uses the handle. Sam still needs to confirm ownership.'],
  ['Camera forum', 'Possible match', 'possible', 'The page repeats the handle without enough information to verify a profile.'],
  ['Music club', 'No match', 'absent', 'The service returned no public profile for this handle at the time of the check.'],
  ['Print studio', 'Unavailable', 'unknown', 'The request timed out. Whether a profile exists here is unknown.'],
];

const sample = (coverage) => `<!-- investigation-demo:start -->
<section class="section investigation-demo" id="example-investigation" data-investigation-demo aria-labelledby="demoHeading" tabindex="-1">
  <div class="container">
    <div class="ms-example-head">
      <div><span class="ms-caption">Interactive sample</span><h2 id="demoHeading">Inside a footprint report</h2></div>
      <p>Sam is reviewing an old photography username. All details are fictional. No sign-in or live search required.</p>
    </div>
    <div class="ms-example">
      <nav class="ms-steps" aria-label="Sample report steps" hidden>
        ${steps.map((name, i) => `<button type="button" data-demo-step="${i}" aria-controls="ms-sample-${i}" aria-pressed="${i === 0}"><span>0${i + 1}</span>${name}</button>`).join('')}
      </nav>
      <div data-demo-content>
        <div id="ms-sample-0" class="ms-chapter">
          <div>
            <h3><span class="ms-handle">@sam_lens</span> <small>Fictional sample</small></h3>
            <p>Four example checks. Open a row to review its evidence.</p>
            <div class="ms-records">
              ${rows.map(([platform, label, status, reason], i) => `<details><summary>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${symbols[i]}"/></svg>
                <strong>${platform}</strong><span data-outcome="${status}">${label}</span>
              </summary><p>${reason}</p></details>`).join('')}
            </div>
          </div>
          <div class="ms-insight">
            <h4>MyOSINT Insights</h4>
            <p>One profile was found. The forum is uncertain and the print studio didn’t respond. A shared username alone can’t establish identity.</p>
            <details><summary>Compare coverage</summary>
              <dl class="ms-coverage">
                <div><dt>Quick · Guest</dt><dd>${coverage.Quick || 'Guest preview'}</dd></div>
                <div><dt>Standard · Free</dt><dd>${coverage.Standard || 'Sign in for more'}</dd></div>
                <div><dt>Extended · Pro</dt><dd>${coverage.Extended || 'Wider coverage'}</dd></div>
              </dl>
              <p>Extended adds smaller communities. Wider coverage can still leave gaps.</p>
            </details>
          </div>
        </div>
        <div id="ms-sample-1" class="ms-chapter" hidden>
          <div>
            <h3>What does the source say?</h3>
            <p>Sam recognizes a photo journal linked to a portfolio. The forum offers only a matching handle.</p>
            <blockquote><span>Fictional source · Camera club newsletter</span>“Sam shared the new night photography collection under @sam_lens.”</blockquote>
          </div>
          <div class="ms-insight">
            <h4>Deep Search</h4>
            <p>With Pro, Deep Search adds context from public mentions like this newsletter. A mention can be outdated, copied or about a different person.</p>
            <a href="/guides/verify-osint-account-matches">How to verify a match</a>
          </div>
        </div>
        <div id="ms-sample-2" class="ms-chapter" hidden>
          <div>
            <h3>Which profile belongs to Sam?</h3>
            <p>Sam recognizes the photo journal and can sign in to it. The forum account is still uncertain.</p>
            <fieldset class="ms-choice" hidden>
              <legend>Label the photo journal as Sam</legend>
              <button type="button" data-demo-choice="mine" aria-pressed="false">Mine</button>
              <button type="button" data-demo-choice="unsure" aria-pressed="false">Unsure</button>
              <button type="button" data-demo-choice="not_mine" aria-pressed="false">Not mine</button>
            </fieldset>
            <p data-demo-feedback role="status"></p>
          </div>
          <div class="ms-insight">
            <h4>Ownership is your decision</h4>
            <p>Only confirm accounts you control. Leave uncertain profiles out of your personal cleanup list. This choice stays inside the example.</p>
          </div>
        </div>
        <div id="ms-sample-3" class="ms-chapter" hidden>
          <div>
            <h3>Choose a next step</h3>
            <p data-demo-plan>For an account you control, start with the details anyone can see.</p>
            <ul class="ms-plan">
              <li>Review public photos and contact details.</li>
              <li>Check sign-in options and recovery details.</li>
              <li>Keep the profile, make it private or review removal options.</li>
            </ul>
          </div>
          <div class="ms-insight">
            <h4>Review your own footprint</h4>
            <p>Start with a free Quick search. For a broader review, compare Extended coverage and Deep Search with Pro.</p>
            <a href="#tool">Return to search</a>
            <a href="/pricing#plans">Compare plans</a>
          </div>
        </div>
      </div>
      <noscript><a href="/guides/verify-osint-account-matches">Read the account verification guide</a></noscript>
      <div class="ms-controls" data-demo-controls hidden>
        <button type="button" data-demo-prev disabled>← Back</button>
        <span role="status" aria-atomic="true" data-demo-position>1 of 4</span>
        <button type="button" data-demo-next>Next step →</button>
      </div>
    </div>
  </div>
</section>
<!-- investigation-demo:end -->`;

function reportsPage(html) {
  // Use the published scope labels instead of maintaining a second set of limits.
  const labels = html.matchAll(/<strong>(Quick|Standard|Extended)<\/strong><span class="hint">([\d,+]+ platforms)<\/span>/g);
  const coverage = Object.fromEntries(Array.from(labels, ([, name, display]) => [name, display]));
  return html.replace(/<!-- investigation-demo:start -->[\s\S]*?<!-- investigation-demo:end -->/, sample(coverage))
    .replace(/<script src="\/assets\/js\/investigation-demo\.js" defer><\/script>/, '');
}

module.exports = { reportsPage };
