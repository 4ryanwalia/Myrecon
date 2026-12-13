/* MyOSINT's fictional walkthrough and local report explanations.
 * Read only visible report structure and source status labels. Never read
 * input values, invoke a lookup, persist choices or alter export payloads. */
(() => {
  'use strict';
  const sample = document.querySelector('[data-investigation-demo]');
  if (sample) {
    const steps = [...sample.querySelectorAll('[data-demo-step]')];
    const chapters = [...sample.querySelectorAll('.ms-chapter')];
    const prev = sample.querySelector('[data-demo-prev]');
    const next = sample.querySelector('[data-demo-next]');
    const feedback = sample.querySelector('[data-demo-feedback]');
    const plan = sample.querySelector('[data-demo-plan]');
    const defaultPlan = plan.textContent;
    const choices = [...sample.querySelectorAll('[data-demo-choice]')];
    let current = 0;
    let opened = false;
    let completed = false;
    const open = () => {
      if (opened) return;
      opened = true;
      window.MyOsintMeasure?.sample('opened');
    };
    function show(index) {
      if (!chapters[index]) return;
      current = index;
      steps.forEach((b, i) => b.setAttribute('aria-pressed', String(i === current)));
      chapters.forEach((panel, i) => { panel.hidden = current !== i; });
      prev.disabled = current === 0;
      next.textContent = current === steps.length - 1 ? 'Start again' : 'Next step →';
      sample.querySelector('[data-demo-position]').textContent = `${current + 1} of ${steps.length}`;
      if (current === steps.length - 1 && !completed) {
        completed = true;
        window.MyOsintMeasure?.sample('completed');
      }
    }
    show(0);
    sample.querySelector('.ms-steps').hidden = false;
    sample.querySelector('.ms-choice').hidden = false;
    sample.querySelector('[data-demo-controls]').hidden = false;
    if (location.hash === '#example-investigation') open();
    window.addEventListener('hashchange', () => {
      if (location.hash === '#example-investigation') open();
    });
    sample.addEventListener('click', (event) => {
      const control = event.target.closest('button, summary, a');
      if (!control) return;
      open();
      if (choices.includes(control)) {
        choices.forEach(b => b.setAttribute('aria-pressed', String(b === control)));
        const mine = control.dataset.demoChoice === 'mine';
        feedback.textContent = mine
          ? 'Sam can confirm this account because they can sign in. The forum remains uncertain.'
          : 'Leave this profile out of the cleanup list until Sam confirms ownership.';
        plan.textContent = mine
          ? 'Sam can review the photo journal. Leave the forum account unchanged.'
          : 'Sam hasn’t confirmed the journal. Save these steps for accounts you control.';
        return;
      }
      if (control === next && current === steps.length - 1) {
        choices.forEach(b => b.setAttribute('aria-pressed', 'false'));
        feedback.textContent = '';
        plan.textContent = defaultPlan;
        sample.querySelectorAll('details[open]').forEach(d => { d.open = false; });
      }
      const index = control === next ? (current + 1) % steps.length
        : control === prev ? current - 1 : steps.indexOf(control);
      if (index < 0) return;
      show(index);
      if (control === prev || control === next) {
        steps[index].focus({ preventScroll: true });
        steps[index].scrollIntoView({ block: 'nearest', behavior: 'instant' });
      }
    });
  }

  function node(tag, label, className) {
    const element = document.createElement(tag);
    element.textContent = label;
    if (className) element.className = className;
    return element;
  }

  function insight(message) {
    const box = node('aside', '', 'ms-insight ms-report-note');
    const title = node('h3', 'MyOSINT Insights');
    title.append(node('small', 'Rule-based summary'));
    box.append(title, node('p', message));
    return box;
  }

  // The check log is available only on eligible reports. Do not infer counts
  // from locked cards or subtract matches from a catalogue size.
  function usernameNote(root) {
    const rows = root.querySelectorAll('.platform-checks tbody .rj-code');
    const uncertainMatch = root.querySelector('.conf-low, .conf-medium');
    if (!rows.length) {
      return insight((uncertainMatch ? 'Some displayed matches are uncertain. ' : '') +
        'Matching usernames alone cannot establish identity. Only mark profiles you control as yours. Missing results can reflect limits in coverage.');
    }
    const totals = { 'Profile found': 0, Possible: 0, 'No match': 0, Unavailable: 0, Inconclusive: 0 };
    for (const row of rows) {
      const status = row.textContent.trim();
      totals[Object.hasOwn(totals, status) ? status : 'Inconclusive']++;
    }
    const uncertain = totals.Inconclusive + totals.Unavailable + totals.Possible;
    const note = insight((uncertain
      ? `${uncertain} of ${rows.length} logged checks remain uncertain. `
      : 'These counts reflect the checks in this report. ') +
      'A match cannot confirm ownership. A missing public page doesn’t rule out an account.');
    const counts = node('dl', '', 'ms-counts');
    for (const [label, total] of Object.entries({ 'Logged checks': rows.length, ...totals })) {
      const pair = node('div', '');
      pair.append(node('dt', label), node('dd', String(total)));
      counts.append(pair);
    }
    note.append(counts);
    return note;
  }

  // Keep the original, already-bound buttons intact. A short jump control
  // keeps seven export choices from pushing the findings below the fold.
  function arrangeActions(root, bar) {
    const actions = bar.querySelector('.results-actions');
    if (!actions) return;
    const print = actions.querySelector('[data-action="print"]');
    if (print) print.textContent = 'Print or save PDF';
    const first = actions.querySelector('button:enabled');
    if (!first) return;
    const group = node('section', '', 'ms-action-group');
    group.setAttribute('aria-label', 'Report actions');
    group.append(node('h3', 'Save, share or export'),
      node('p', 'Search links include your input. Copies and downloads may contain personal details. Review before sharing.', 'ms-share-note'),
      actions);
    root.append(group);
    const jump = node('button', 'Report actions ↓', 'ms-action-jump');
    jump.type = 'button';
    jump.addEventListener('click', () => {
      first.focus({ preventScroll: true });
      group.scrollIntoView({ block: 'center' });
    });
    bar.append(jump);
  }

  function review(root) {
    if (root.getAttribute('aria-busy') === 'true') return;
    const bar = root.querySelector(':scope > .results-bar, :scope > .ds-summary');
    if (!bar || bar.hasAttribute('data-ms-reviewed')) return;
    bar.setAttribute('data-ms-reviewed', '');
    const total = bar.querySelector(':scope > .hint');
    if (total?.textContent === '1 findings') total.textContent = '1 finding';
    if (total?.textContent === '1 visible findings') total.textContent = '1 visible finding';
    arrangeActions(root, bar);
    const breach = root.querySelector('.email-summary-pair > .breach');
    if (breach) {
      const message = breach.classList.contains('incomplete')
        ? 'The breach check is incomplete. Review source availability before drawing conclusions.'
        : breach.classList.contains('clean')
          ? 'No breach match was returned by the sources checked. New or unreported incidents may be missing.'
          : 'A historical breach record cannot tell you who has access today. Review your affected accounts and replace reused passwords.';
      bar.after(insight(message));
    } else if (root.querySelector(':scope > .summary-grid, .guest-visible-results .tag.profile')) {
      // The app's profile total can include tentative profile cards.
      const label = root.querySelector('.summary-grid .stat .lbl');
      if (label?.textContent === 'Profiles found') {
        const count = label.parentElement.querySelector('[data-countup]')?.dataset.countup;
        label.textContent = count === '1' ? 'Profile finding' : 'Profile findings';
      }
      bar.after(usernameNote(root));
    } else if (root.querySelector('.guest-visible-results')) {
      bar.after(insight('This preview covers only the results shown. A missing entry may reflect limited coverage or an unavailable source.'));
    } else if (bar.classList.contains('ds-summary')) {
      const unavailable = [...root.querySelectorAll('.ds-source-checks .ds-chip')]
        .some(el => el.textContent.trim() === 'Unavailable');
      bar.after(insight((unavailable ? 'Some sources were unavailable. ' : '') +
        'Public mentions can be outdated or refer to someone else. Read the original source before making a connection.'));
    }
  }

  // Existing renderers replace each report as a unit, including when a user
  // signs out. Limit observation to these two containers and their busy flag.
  for (const root of document.querySelectorAll('#results, #dsOut')) {
    review(root);
    new MutationObserver(() => review(root)).observe(root, {
      childList: true, attributes: true, attributeFilter: ['aria-busy']
    });
  }
})();
