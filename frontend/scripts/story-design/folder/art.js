'use strict';
/* ---------- drawings: one per kind of data, 32 x 32, ink outline on flat colour ---------- */
const P = (d, c = 'w') => `<path class="${c}" d="${d}"/>`;
const ICON = {
  mail: P('M3 8h26v17H3z') + P('M3 8l13 10L29 8', 'n'),
  phone: P('M10 3h12q2 0 2 2v22q0 2-2 2H10q-2 0-2-2V5q0-2 2-2z', 'g') + P('M11 7h10v15H11z') + P('M15 25.5h2', 'n'),
  house: P('M6 15v13h20V15') + P('M2.5 16.5L16 4l13.5 12.5z', 'g') + P('M13 28v-8h6v8', 'n'),
  cake: P('M5 17h22v11H5z') + P('M5 20q2.7 4 5.5 0t5.5 0 5.5 0 5.5 0v-3H5z', 'g') + P('M16 17v-7M16 7.5q-2-2 0-4.5 2 2.5 0 4.5', 'n'),
  badge: P('M5 9h22v19H5z') + P('M13 5h6v6h-6z', 'g') + P('M11 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0M8.5 25q5.5-5 11 0M21 17h3M21 21h3', 'n'),
  card: P('M3 7h26v18H3z', 'g') + P('M3 11.5h26v4H3z', 'k') + P('M7 20.5h6M22 20.5h3', 'n'),
  key: P('M3 16a6.5 6.5 0 1 0 13 0 6.5 6.5 0 1 0-13 0', 'g') + P('M16 14.5h13V21h-3.5v-3H22v3h-3v-3h-3.2') + P('M8 16h1', 'n'),
  passport: P('M7 3h18v26H7z', 'g') + P('M11 13a5 5 0 1 0 10 0 5 5 0 1 0-10 0M11 13h10M16 8q-3 5 0 10 3-5 0-10M12 23.5h8', 'n'),
  chat: P('M3 5h19v13H11l-4 4v-4H3z') + P('M25 11h4v12h-3v4l-4-4h-9v-5h9q3 0 3-3z', 'g') + P('M7 10h11M7 13.5h7', 'n'),
  receipt: P('M7 3h18v25l-3-2.5-3 2.5-3-2.5-3 2.5-3-2.5L7 28z') + P('M11 9h10M11 13.5h10M17 18.5h4', 'n'),
  work: P('M12 9V5h8v4', 'n') + P('M3 9h26v18H3z', 'g') + P('M3 17h26M14 15h4v4h-4z'),
  family: P('M6 9a4 4 0 1 0 8 0 4 4 0 1 0-8 0M3 28v-7q0-5 7-5t7 5v7z') + P('M19.5 14.5a3.2 3.2 0 1 0 6.4 0 3.2 3.2 0 1 0-6.4 0M17.5 28v-4q0-4 5.2-4t5.8 4v4z', 'g'),
  pin: P('M4 22l8-3 8 3 8-3v8l-8 2-8-2-8 2z') + P('M16 24Q7 14 9.5 8.5 12 3 16 3t6.5 5.5Q25 14 16 24z', 'g') + P('M13.5 11a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0'),
  net: P('M3 5h26v17H3z') + P('M3 5h26v4.5H3z', 'g') + P('M16 22v4M9 28h14M8 15h5M16 15h8', 'n'),
  bank: P('M3 12L16 4l13 8z', 'g') + P('M5 12h22v3H5zM7 15v9M13 15v9M19 15v9M25 15v9M4 24h24v4H4z'),
  heart: P('M16 28Q3 18 3 11q0-6 6-6 5 0 7 5 2-5 7-5 6 0 6 6 0 7-13 17z', 'g') + P('M5 16h6l2-4 4 8 2.5-4H27', 'n'),
  form: P('M5 5h22v24H5z') + P('M12 3h8v5h-8z', 'g') + P('M9 14l1.5 1.5L13 12.5M9 21.5L10.5 23l2.5-3M16 14.5h7M16 22h7', 'n'),
  coins: P('M4 22v5q7 4 14 0v-5') + P('M4 17v5q7 4 14 0v-5') + P('M4 17q7-4 14 0-7 4-14 0z', 'g') + P('M17 10a6 6 0 1 0 12 0 6 6 0 1 0-12 0', 'g') + P('M23 7.5v5', 'n'),
  camera: P('M3 9h7l2-4h8l2 4h7v17H3z', 'g') + P('M10.5 17a5.5 5.5 0 1 0 11 0 5.5 5.5 0 1 0-11 0') + P('M25 13h1', 'n'),
  car: P('M2 11h28v12H2z') + P('M2 11h5v12H2z', 'g') + P('M11 17h3M17 17h3M23 17h3', 'n'),
  school: P('M8 15v8q8 5 16 0v-8') + P('M1.5 12L16 5l14.5 7L16 19z', 'g') + P('M28 13v9', 'n'),
  speech: P('M4 5h24v16H15l-6 6v-6H4z') + P('M9 11h14M9 15.5h9', 'n'),
  sheet: P('M7 3h13l6 6v20H7z') + P('M20 3v6h6', 'n') + P('M11 14h11M11 19h11M11 24h6', 'n')
};
const KIND = [[/message|chat|ticket|feedback|post|salutation/i, 'chat'], [/famil|marital|gender|ethnic|caste|age group/i, 'family'], [/birth/i, 'cake'], [/passport|nationalit|citizen|visa/i, 'passport'], [/e-?mail/i, 'mail'], [/bank|invest|financ|transaction/i, 'bank'],
  [/card|cvv/i, 'card'], [/phone|device/i, 'phone'], [/ip addr|browser|user agent|website/i, 'net'], [/physical|home addr|address/i, 'house'], [/password|token|auth/i, 'key'], [/income|credit|payment|socio|donat|loyal/i, 'coins'], [/purchase|booking|appoint|warrant/i, 'receipt'],
  [/job|employ|occupation/i, 'work'], [/location|latitude|geograph/i, 'pin'], [/health|medical/i, 'heart'], [/survey|interest/i, 'form'], [/photo|avatar|image/i, 'camera'], [/vehicle|plate/i, 'car'], [/educat|academic/i, 'school'], [/politic|bio|social media/i, 'speech'], [/licen|issued|name|identit|social security/i, 'badge']];
const draw = label => { const k = (KIND.find(([r]) => r.test(label)) || [0, 'sheet'])[1];
  return `<svg class="tf-ic" viewBox="0 0 32 32" aria-hidden="true" focusable="false">${ICON[k]}</svg>`; };
module.exports = { ICON, draw };
