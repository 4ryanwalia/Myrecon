(() => {
  const cleanup = document.getElementById('cleanup-list');
  const response = document.getElementById('response-list');
  if (cleanup) {
    document.querySelectorAll('li code').forEach(code => {
      if (!/^(subject:|older_than:|from:)/.test(code.textContent)) return;
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'kit-copy';
      copy.textContent = 'Copy';
      copy.setAttribute('aria-label', 'Copy ' + code.textContent);
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(code.textContent);
          copy.textContent = 'Copied';
        } catch {
          const range = document.createRange();
          range.selectNodeContents(code);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          copy.textContent = 'Select Copy in your browser';
        }
        setTimeout(() => { copy.textContent = 'Copy'; }, 3000);
      };
      code.after(copy);
    });
    cleanup.hidden = false;
    const rows = cleanup.querySelector('[data-services]');
    const update = () => {
      const active = Array.from(rows.children).filter(row => row.querySelector('input').value.trim());
      const done = active.filter(row => ['Secured', 'Closed'].includes(row.querySelector('select').value));
      cleanup.querySelector('[data-summary]').textContent = done.length + ' of ' + active.length + ' secured or closed';
    };
    function addService(focus) {
      const row = document.createElement('div');
      row.className = 'kit-row';
      row.innerHTML = '<input aria-label="Service name" autocomplete="off" maxlength="48" placeholder="Service name"><select aria-label="Account status"><option>Unresolved</option><option>Confirmed</option><option>Secured</option><option>Closed</option></select><button type="button">Remove</button>';
      row.querySelector('button').onclick = () => {
        row.remove();
        cleanup.querySelector('[data-add]').focus();
        update();
      };
      rows.append(row);
      if (focus) row.querySelector('input').focus();
      update();
    }
    rows.addEventListener('input', update);
    cleanup.querySelector('[data-add]').onclick = () => addService(true);
    addService(false);
  }
  if (response) {
    const filters = response.querySelector('fieldset');
    filters.hidden = false;
    function refresh() {
      const selected = Array.from(filters.querySelectorAll(':checked'), input => input.value);
      const tasks = Array.from(response.querySelectorAll('.kit-tasks label'));
      for (const label of tasks) {
        label.hidden = !!(selected.length && label.dataset.for && !selected.includes(label.dataset.for));
      }
      const shown = tasks.filter(label => !label.hidden);
      const done = shown.filter(label => label.querySelector('input').checked);
      response.querySelector('output').value = done.length + ' of ' + shown.length + ' complete';
    }
    response.addEventListener('change', refresh);
    refresh();
  }
  document.querySelectorAll('.fieldkit [data-print]').forEach(button => {
    button.hidden = false;
    button.onclick = () => {
      const sheet = button.closest('.fieldkit').cloneNode(true);
      sheet.id = 'guide-print';
      sheet.querySelectorAll('button,fieldset,[hidden],nav,figure').forEach(el => el.remove());
      sheet.querySelectorAll('.kit-row').forEach((row, i) => {
        const original = cleanup.querySelectorAll('.kit-row')[i];
        row.textContent = (original.querySelector('input').value || '________________') + ' — ' + original.querySelector('select').value;
      });
      document.body.append(sheet);
      try { window.print(); } finally { sheet.remove(); }
    };
  });
})();
