// Enhance the static evidence tables. Keep the source rows available without JS.
for (const table of document.querySelectorAll('.sortable')) {
  const headers = [...table.tHead.rows[0].cells];
  const body = table.tBodies[0];
  const rows = [...body.rows];
  const collate = new Intl.Collator('en-US');
  headers.forEach((header, col) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = header.textContent;
    btn.addEventListener('click', () => {
      const asc = header.getAttribute('aria-sort') === 'descending' || (!col && !header.hasAttribute('aria-sort'));
      const direction = asc ? 1 : -1;
      const value = r => r.cells[col].textContent.trim();
      const number = s => Number(s.replace(/[,$%]/g,''));
      rows.sort((a,b) => {
        const x = value(a), y = value(b);
        if (!col) return direction * collate.compare(x,y);
        if (x === 'n/a' || y === 'n/a') return Number(x === 'n/a') - Number(y === 'n/a');
        return direction * (number(x)-number(y)) || collate.compare(a.cells[0].textContent,b.cells[0].textContent);
      });
      body.append(...rows);
      headers.forEach(h=>h.removeAttribute('aria-sort'));
      header.setAttribute('aria-sort',asc?'ascending':'descending');
    });
    header.replaceChildren(btn);
  });
}

const audit = document.querySelector('[data-score]');
if (audit) {
  const fields = [...audit.querySelectorAll('input')];
  const result = audit.querySelector('output');
  function score() {
    const [claims, supported, citations, relevant] = fields.map(f=>f.valueAsNumber);
    const ratio = (n,d) => d ? (100*n/d).toFixed(1)+'%' : 'no citations';
    if (!fields.every(f=>f.validity.valid) || !claims) {
      result.value = 'Use whole numbers from 0 to 1,000,000 and at least one factual claim.';
    } else if (supported > claims || relevant > citations || (supported > 0 && relevant === 0)) {
      result.value = 'Check your counts. Each part must fit its total and supported claims need a relevant citation.';
    } else {
      result.value = 'Claim coverage '+ratio(supported, claims)+' · Citation relevance '+ratio(relevant, citations);
    }
  }
  audit.hidden = false;
  audit.addEventListener('input', score);
  score();
}
