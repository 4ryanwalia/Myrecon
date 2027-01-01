/* Pip, ported 1:1 from the Android app (Companions.kt). 36-unit drawing space, edge at y=24.6.
   pipSvg({face:'curious|happy|asleep|puzzled|offline', hands:true}) returns an SVG string.
   Groups to animate: .pip-body (rise/hop), .pip-eyes (blink: scaleY), .pip-pupils (look: translate up to 1.05u).
   The Shady hat and glasses are always in the markup; CSS shows them only in the Shady look (see pip.css).
   Decoration only: aria-hidden. Never on sensitive pages, never beside an ad. */
(function (root) {
  const I = '#191919', G = '#F2B632', L = '#FFF9E8', C = '#F39A7E', T = { asleep: -10, offline: -5, puzzled: 9 };
  const ln = (a, b, c, d, s, w) => `<path d="M${a} ${b}L${c} ${d}" stroke="${s}" stroke-width="${w}"/>`;
  const cv = (d, w) => `<path d="${d}" stroke="${I}" stroke-width="${w}"/>`;
  function pipSvg({ face = 'curious', hands = true, id = 'p' + Math.random().toString(36).slice(2, 7) } = {}) {
    let f = '', eyes = '', pupils = '';
    if (face !== 'puzzled' && face !== 'offline') for (const x of [12.9, 23.1]) f += `<ellipse cx="${x}" cy="20.2" rx="1.1" ry=".65" fill="${C}"/>`;
    for (const x of [14.5, 21.5]) {
      if (face === 'asleep') f += cv(`M${x - 1.7} 16.9Q${x} 18.6 ${x + 1.7} 16.9`, .9);
      else if (face === 'happy') f += cv(`M${x - 1.9} 17.7Q${x} 14.7 ${x + 1.9} 17.7`, 1);
      else if (face === 'offline') f += ln(x - 1.2, 15.7, x + 1.2, 18.1, I, .9) + ln(x + 1.2, 15.7, x - 1.2, 18.1, I, .9);
      else { eyes += `<ellipse cx="${x}" cy="16.9" rx="2.35" ry="2.75" fill="#fff" stroke="${I}" stroke-width=".55"/>`;
        pupils += `<ellipse cx="${x}" cy="16.9" rx="1.45" ry="1.7" fill="${I}"/><circle cx="${x + .5}" cy="16.3" r=".45" fill="#fff"/>`; }
    }
    if (eyes) f += `<g class="pip-eyes">${eyes}<g class="pip-pupils">${pupils}</g></g>`;
    if (face === 'puzzled') f += cv('M12.4 13Q14 11.8 15.6 12.6', .7) + cv('M20.4 12Q22.1 11.4 23.4 12.7', .7);
    f += `<circle cx="18" cy="19.7" r="1.05" fill="${I}"/>` + ({ asleep: cv('M17.2 21.8Q18 22.4 18.8 21.8', .7), puzzled: ln(16.9, 22.3, 19.1, 21.9, I, .75),
      offline: cv('M16.1 22.2Q17.05 21.2 18 22.2Q18.95 23.2 19.9 22.2', .7) }[face] || cv('M16.3 21.6Q18 23.5 19.7 21.6', .8));
    const hat = `<g class="pip-shady"><g fill="#101410"><rect x="11.2" y="14.3" width="6.1" height="4.7" rx="1.7"/><rect x="18.7" y="14.3" width="6.1" height="4.7" rx="1.7"/></g>` +
      ln(13.1, 17.6, 14.6, 15.6, '#BDFF5E', .7) + ln(20.6, 17.6, 22.1, 15.6, '#BDFF5E', .7) + ln(16.8, 15.4, 19.2, 15.4, '#101410', 1.1) + ln(11.4, 15.2, 9.6, 14.4, '#101410', .9) + ln(24.6, 15.2, 26.4, 14.4, '#101410', .9) +
      `<g class="pip-hat"><path d="M11.2 9.6C11.4 5 11.8 1.6 13.9 1C15.6 .6 16.6 2.3 18 2.3C19.4 2.3 20.4 .6 22.1 1C24.2 1.6 24.6 5 24.8 9.6Z" fill="#486B57" stroke="#101410" stroke-width=".75"/><rect x="11.35" y="6.6" width="13.3" height="1.9" fill="#BDFF5E"/><ellipse cx="18" cy="9.9" rx="11.9" ry="2" fill="#486B57" stroke="#101410" stroke-width=".7"/></g></g>`;
    const hand = hands ? [10.8, 25.2].map(x => `<rect x="${x - 2.1}" y="22" width="4.2" height="4.7" rx="2.1" fill="${G}" stroke="${I}" stroke-width=".75"/>`).join('') : '';
    return `<svg class="pip" data-face="${face}" viewBox="0 -2 36 ${hands ? 29.2 : 36}" aria-hidden="true" focusable="false" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
      (hands ? `<clipPath id="${id}"><rect x="-4" y="-8" width="44" height="32.6"/></clipPath><g clip-path="url(#${id})">` : '<g>') +
      `<g class="pip-body" transform="translate(0 .9)"><g transform="rotate(${T[face] || 0} 18 18)">` +
      ln(24.4, 24.4, 31, 31, I, 5) + ln(24.4, 24.4, 31, 31, G, 3.4) + `<g class="pip-tuft">${ln(18, 9, 18, 6, I, 3.2)}${ln(18, 9, 18, 6, G, 1.8)}</g>` +
      `<circle cx="18" cy="18" r="10.6" fill="${I}"/><circle cx="18" cy="18" r="9.8" fill="${G}"/><circle cx="18" cy="18" r="7.9" fill="${I}"/><circle cx="18" cy="18" r="7.4" fill="${L}"/>${f}${hat}</g></g></g>${hand}</svg>`;
  }
  if (typeof module !== 'undefined') module.exports = { pipSvg }; else root.pipSvg = pipSvg;
})(typeof window === 'undefined' ? globalThis : window);
