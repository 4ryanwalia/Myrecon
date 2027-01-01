/* Generic drawings: one small icon per kind of leaked data, four kinds of luggage, trains for counts. */
const I = {
  mail: '<path d="M3 6h18v12H3zM3 7l9 7 9-7"/>', phone: '<path d="M7 2.5h10v19H7zM10.5 18.5h3"/>', home: '<path d="M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-5.5h4V20"/>',
  cake: '<path d="M4 20v-7h16v7zM4 16.5q2 1.8 4 0t4 0 4 0 4 0M12 13V8.5M12 4.5v1.5"/>', key: '<circle cx="8" cy="12" r="4.5"/><path d="M12.5 12H22M18 12v4M21.5 12v3"/>',
  card: '<path d="M2.5 5.5h19v13h-19zM2.5 10h19M6 15h4"/>', id: '<path d="M4.5 2.5h15v19h-15zM8.5 18h7"/><circle cx="12" cy="10" r="3.6"/>',
  chat: '<path d="M3 4.5h18v11.5h-9l-5 4v-4H3zM7.5 9h9M7.5 12h5"/>', name: '<path d="M3 6.5h18v13H3zM9 6.5v-3h6v3M12.5 12H18M12.5 15.5H16"/><circle cx="8" cy="13" r="2.2"/>',
  pin: '<path d="M12 21.5S5 14.5 5 9.5a7 7 0 0 1 14 0c0 5-7 12-7 12z"/><circle cx="12" cy="9.5" r="2.4"/>', net: '<path d="M12 7v5M12 12l-6.5 4.5M12 12l6.5 4.5"/><circle cx="12" cy="5" r="2.3"/><circle cx="4.8" cy="18" r="2.3"/><circle cx="19.2" cy="18" r="2.3"/>',
  bag: '<path d="M5 2.5h14v19l-2.4-1.8-2.3 1.8-2.3-1.8-2.3 1.8-2.3-1.8L5 21.5zM8.5 8h7M8.5 12h7"/>', job: '<path d="M2.5 7.5h19v12h-19zM8.5 7.5v-3h7v3M2.5 13h19"/>',
  coin: '<path d="M2.5 6h19v12h-19zM6 9v6M18 9v6"/><circle cx="12" cy="12" r="2.7"/>', family: '<circle cx="8" cy="7.5" r="3.2"/><circle cx="17" cy="10.5" r="2.4"/><path d="M2.5 20v-2.5q0-4 5.5-4t5.5 4V20M14.5 15.3q7-1.3 7 3V20"/>',
  form: '<path d="M5 4.5h14v17H5zM9 2.5h6v4H9zM8.5 11l1.3 1.3 2.2-2.6M14 11.5h2M8.5 16.500l1.300 1.300 2.200-2.600M14 17h2"/>', heart: '<path d="M12 20.500S3 15 3 9a4.600 4.600 0 0 1 9-1.500A4.600 4.600 0 0 1 21 9c0 6-9 11.500-9 11.500z"/>',
  car: '<path d="M2.500 17v-4.500l3-1.500 2-4.500h8l3 4.500 3 1.500V17zM8 11h9"/><circle cx="7" cy="17.500" r="2"/><circle cx="17" cy="17.500" r="2"/>', cap: '<path d="M1.500 9.500 12 5l10.500 4.500L12 14zM6 11.500V17q6 3.500 12 0v-5.500"/>',
  at: '<circle cx="12" cy="12" r="3.700"/><path d="M15.700 8.300v5.200q.300 2.500 2.500 2.500 2.800-.500 2.800-4a9 9 0 1 0-3.600 7.200"/>', screen: '<path d="M2.500 4.500h19v12.500h-19zM8 21h8M12 17v4M2.500 8h19"/>',
  tag: '<path d="M3 3h9l9.500 9.500-9 9L3 12z"/><circle cx="7.800" cy="7.800" r="1.600"/>'
};
const MAP = [[/family|marital|relative/i, 'family'], [/e-?mail message|private message|support ticket|feedback|forum|chat|content/i, 'chat'], [/e-?mail/i, 'mail'], [/passport|licen[cs]e|government|social security|citizenship|national id|aadhaar|identity/i, 'id'],
  [/password|auth|token|cvv|security question/i, 'key'], [/vehicle|plate|car /i, 'car'], [/phone|device|cell site|calls?\b/i, 'phone'], [/birth|age group/i, 'cake'], [/user ?name|display name|social media|profile|website|bio/i, 'at'], [/ip address/i, 'net'],
  [/browser|user agent/i, 'screen'], [/geograph|latitude|location/i, 'pin'], [/address/i, 'home'], [/credit card|card number|bank card|partial card|payment card/i, 'card'], [/purchase|payment|transaction|order|booking|warranty|loyalty|appointment/i, 'bag'],
  [/job|employ|occupation|work/i, 'job'], [/income|bank|credit|financ|investment|socioeconomic|donation|pay\b/i, 'coin'], [/survey|interest|consumer/i, 'form'], [/health|medical|insurance/i, 'heart'], [/education|academic/i, 'cap'], [/name|gender|salutation|photo|avatar|ethnic|caste/i, 'name']];
const kind = t => (MAP.find(m => m[0].test(t)) || [0, 'tag'])[1];
const icon = k => `<g class="ic">${I[k]}</g>`;
const svgIcon = t => `<svg class="nl-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${icon(kind(t))}</svg>`;
/* luggage stands on y=112 */
const BAGS = [
  '<path class="h" d="M44 30V12h32v18"/><rect class="b" x="18" y="28" width="84" height="80" rx="9"/><path class="s" d="M34 28v80M86 28v80"/><path class="w" d="M30 108v4M90 108v4"/>',
  '<path class="h" d="M46 46V34h28v12"/><rect class="b" x="6" y="44" width="108" height="66" rx="8"/><path class="s" d="M6 60h108"/><path class="l" d="M24 55v11M96 55v11"/>',
  '<rect class="b" x="14" y="34" width="92" height="76" rx="2"/><path class="s" d="M60 34v76M14 52h92"/><path class="h" d="M60 34q-15-16-17-4 3 7 17 4 15-16 17-4-3 7-17 4"/>',
  '<path class="h" d="M50 22v-9h20v9"/><path class="b" d="M10 110V48q0-26 26-26h48q26 0 26 26v62z"/><path class="s" d="M10 54h100M28 24v86M92 24v86"/>',
];
const bag = (t, i) => { const n = (i * 3 + (i >> 2)) % 4, y = [70, 84, 76, 82][n];
  return `<svg class="nl-bag bag${n} k${i % 5}" viewBox="0 0 120 114" aria-hidden="true" focusable="false">${BAGS[n]}<circle class="st" cx="60" cy="${y}" r="21"/><g transform="translate(46.800 ${y - 13.2}) scale(1.100)">${icon(kind(t))}</g></svg>`; };

/* Count as trains: one lit window = a stated number. */
function trains(count) {
  const units = []; for (let p = 1; p < 1e10; p *= 10) units.push(p, 2 * p, 5 * p);
  const unit = units.find(u => count / u <= 180), n = Math.max(1, Math.round(count / unit)), cars = Math.ceil(n / 20), rows = Math.ceil(cars / 3);
  if (n < 8) return null;
  const win = k => { let d = ''; for (let j = 0; j < 20; j++) if (j < k) d += `M${6 + (j % 10) * 9} ${6 + (j / 10 | 0) * 12}h6v8h-6z`; return d; };
  const off = k => { let d = ''; for (let j = k; j < 20; j++) d += `M${6 + (j % 10) * 9} ${6 + (j / 10 | 0) * 12}h6v8h-6z`; return d; };
  const body = '<path class="whl" d="M12 32h18v5H12zM70 32h18v5H70z"/><rect class="car" width="100" height="32" rx="4"/>';
  let g = '', left = cars;
  for (let r = 0; r < rows; r++) { const c = Math.min(3, left); left -= c; let s = '';
    for (let k = 0; k < c; k++) { const last = r === rows - 1 && k === c - 1, x = 2 + k * 102;
      s += `<g transform="translate(${x} 0)">${last && n % 20 ? `${body}<path class="lit" d="${win(n % 20)}"/><path class="off" d="${off(n % 20)}"/>` : body + '<use class="lit" href="#nlw"/>'}</g>`; }
    const nx = 2 + c * 102 - 4;
    s += `<path class="nose" d="M${nx - 2} 0h6q12 4 12 20v12h-18z"/><path class="lit" d="M${nx + 6} 6q5 3 5.500 10h-5.500z"/>`;
    g += `<g class="tr r${r % 3}" transform="translate(0 ${6 + r * 50})"><path class="rail" d="M-60 41.500h440"/><g class="go">${s}</g></g>`; }
  return { unit, n, svg: `<svg class="nl-trains" viewBox="0 0 320 ${rows * 50 + 2}" aria-hidden="true" focusable="false"><defs><path id="nlw" d="${win(20)}"/></defs>${g}</svg>` };
}
module.exports = { kind, icon, svgIcon, bag, trains };
