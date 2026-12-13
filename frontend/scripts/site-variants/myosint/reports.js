/* MyOSINT's fictional walkthrough and local report explanations.
 * Format only visible findings. Never read search inputs, invoke a lookup,
 * persist choices or alter export payloads. */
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

  // The web app already includes its platform marks in a local SVG sprite.
  // Only exact symbol IDs are allowed. Unknown sources keep their monogram.
  const marks = new Set('discord facebook github instagram medium pinterest reddit snapchat spotify steam telegram threads tiktok twitch x youtube'.split(' '));
  function applyMark(fallback, name) {
    const key = name.trim().toLowerCase();
    if (!marks.has(key)) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', '/assets/img/platforms.svg#' + key);
    svg.append(use);
    fallback.replaceChildren(svg);
  }

  function formatHead(card) {
    const title = card.querySelector('.card-title');
    if (!title) return;
    title.setAttribute('role', 'heading');
    title.setAttribute('aria-level', '3');
    const fallback = card.querySelector('.avatar-fallback');
    if (fallback) applyMark(fallback, title.textContent);
  }

  function sourceTile(name) {
    const tile = node('span', [...name.trim()][0]?.toUpperCase() || '?', 'ms-source-tile');
    tile.setAttribute('aria-hidden', 'true');
    applyMark(tile, name);
    return tile;
  }

  function fallbackLogo(img) {
    const fallback = () => {
      const name = img.closest('.ds-brand-card')?.querySelector('h3')?.textContent;
      if (name) img.replaceWith(sourceTile(name));
    };
    if (img.complete && !img.naturalWidth) fallback();
    else if (!img.complete) img.addEventListener('error', fallback, { once: true });
  }

  // Retain the original destination, including any validation or restrictions.
  // The preview omits parameters, fragments and credentials.
  function shortAddress(link) {
    if (!link || !/^https?:$/.test(link.protocol)) return '';
    return link.host + link.pathname.replace(/\/$/, '');
  }

  function formatProfile(card) {
    const head = card.querySelector('.card-head');
    const title = head?.querySelector('.card-title');
    const address = head?.querySelector('.card-url');
    const meta = card.querySelector('.card-meta');
    if (!title || !address || !meta || card.classList.contains('ms-profile')) return;
    const link = card.matches('a') ? card : address.querySelector('a');
    const body = node('div', '', 'ms-profile-body');
    const footer = node('div', '', 'ms-profile-actions');
    const heading = node('div', '', 'ms-profile-title');
    const confidence = meta.querySelector('.conf-high, .conf-medium, .conf-low');
    const connection = meta.firstElementChild;
    const category = head.querySelector('.tag');
    const name = card.querySelector(':scope > .card-bio[style]');
    const ownership = card.querySelector('.match-choice');
    const uncertain = confidence?.classList.contains('conf-low') || card.classList.contains('instagram-link-card');
    const platform = title.textContent.trim();
    card.classList.add('ms-profile');
    formatHead(card);
    title.before(heading);
    heading.append(title);
    if (confidence) {
      if (confidence.classList.contains('conf-high')) {
        confidence.title = confidence.textContent;
        confidence.textContent = 'Account found';
      }
      heading.append(confidence);
    } else if (uncertain) {
      heading.append(node('span', 'Unconfirmed', 'meta-tag conf-low'));
    }
    if (name) address.before(name);
    if (link) {
      const action = link === card ? node('span', '') : link;
      action.classList.add('ms-open-source');
      action.textContent = uncertain ? 'Check source page' : 'Open on ' + platform;
      if (link !== card && link.target === '_blank') {
        action.setAttribute('aria-label', action.textContent + ' (opens in a new tab)');
      }
      const arrow = node('span', '↗');
      arrow.setAttribute('aria-hidden', 'true');
      action.append(arrow);
      footer.append(action);
      const preview = shortAddress(link);
      if (preview) address.textContent = preview;
    }
    body.append(head);
    const evidence = [...card.querySelectorAll(':scope > .hint, :scope > .card-bio:has(a), [data-wayback]')];
    for (const bio of card.querySelectorAll(':scope > .card-bio:not(:has(a))')) body.append(bio);
    if (connection && connection !== confidence) {
      connection.className = 'ms-connection';
      body.append(connection);
    }
    if (category) meta.prepend(category);
    body.append(meta);
    // Guest cards without child controls are a single anchor. Never nest
    // interactive disclosures or a second action inside that anchor.
    if (link === card) {
      body.append(...evidence);
    } else if (evidence.length) {
      const details = node('details', '', 'ms-source-details');
      const summary = node('summary', 'Source evidence');
      summary.setAttribute('aria-label', 'Source evidence for ' + platform);
      details.append(summary, ...evidence);
      body.append(details);
    }
    if (ownership) footer.append(ownership);
    card.append(body);
    if (footer.childElementCount) card.append(footer);
  }

  // The original select stays authoritative. The same change handler applies
  // page-only ownership, cleanup, account changes and duplicate URL updates.
  function syncChoices(group) {
    const select = group.parentElement.querySelector('[data-match-choice]');
    for (const button of group.children) {
      // A brief busy state in the legacy handler must not steal keyboard focus.
      button.setAttribute('aria-disabled', String(select.disabled));
      button.tabIndex = select.disabled ? -1 : 0;
      button.setAttribute('aria-pressed', String(select.selectedIndex === Number(button.dataset.option)));
    }
    const status = group.parentElement.querySelector('[data-match-status]');
    if (status?.textContent.includes('Choices last for this page only.')) {
      status.textContent = 'Your choice stays on this page.';
    }
  }
  function formatChoices(select) {
    const label = select.closest('label');
    if (!label || label.hidden || select.options.length !== 4 || select.options[0].value) return;
    const group = node('div', '', 'ms-ownership');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Is this yours?');
    for (const option of [...select.options].slice(1)) {
      const button = node('button', option.textContent);
      button.type = 'button';
      button.dataset.option = option.index;
      button.addEventListener('click', () => {
        if (select.disabled) return;
        select.selectedIndex = select.selectedIndex === option.index ? 0 : option.index;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      group.append(button);
    }
    label.hidden = true;
    label.after(node('span', 'Is this yours?', 'ms-ownership-label'), group);
    syncChoices(group);
  }
  document.addEventListener('myrecon-choices-changed', () => {
    document.querySelectorAll('.ms-ownership').forEach(syncChoices);
  });

  function formatCards(root) {
    root.querySelectorAll('.card-grid > .card:not(.card-locked), .guest-visible-card > .card').forEach(formatProfile);
    root.querySelectorAll('.email-profile-card').forEach(formatHead);
    for (const name of root.querySelectorAll('.email-breaches .bc-name')) {
      name.before(sourceTile(name.textContent));
    }
    root.querySelectorAll('.ds-brand-avatar > img').forEach(fallbackLogo);
    for (const card of root.querySelectorAll('.email-profile-card, .ds-brand-card, .ds-google-card')) {
      const choice = card.querySelector(':scope > .match-choice');
      if (choice) card.append(choice);
    }
    root.querySelectorAll('.match-choice [data-match-choice]').forEach(formatChoices);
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
    formatCards(root);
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
      const note = usernameNote(root);
      const partial = root.querySelector(':scope > aside.partial-notice');
      if (partial) {
        const overview = node('div', '', 'ms-report-overview');
        overview.append(note, partial);
        bar.after(overview);
      } else {
        bar.after(note);
      }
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
