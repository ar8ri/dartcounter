// =====================================================================
// SVG-Dartscheibe: Tipp-Eingabe + Heatmap
// =====================================================================
export const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const R = { bullIn: 6.35, bullOut: 15.9, inSingleOut: 99, tripleOut: 107, outSingleOut: 162, doubleOut: 170 };

function polar(r, deg) {
  const a = ((deg - 90) * Math.PI) / 180;
  return [+(r * Math.cos(a)).toFixed(2), +(r * Math.sin(a)).toFixed(2)];
}
function sector(r1, r2, a1, a2) {
  const [x1, y1] = polar(r2, a1), [x2, y2] = polar(r2, a2), [x3, y3] = polar(r1, a2), [x4, y4] = polar(r1, a1);
  return `M${x1} ${y1}A${r2} ${r2} 0 0 1 ${x2} ${y2}L${x3} ${y3}A${r1} ${r1} 0 0 0 ${x4} ${y4}Z`;
}

function heatColor(t) {
  // Einfarbig-sequenziell (Blau): selten = dunkel, häufig = hell
  if (t <= 0) return '#1a2030';
  const a = [24, 52, 96], b = [150, 205, 255];
  const f = Math.sqrt(Math.min(1, t));
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(',')})`;
}

/**
 * opts.counts: { "3-20": 12, "0-0": 4, ... } für Heatmap
 * opts.highlight: [{mult,num}] zu markierende Felder (z. B. Checkout-Weg)
 */
export function boardSVG(opts = {}) {
  const heat = !!opts.counts;
  const max = heat ? Math.max(1, ...Object.values(opts.counts)) : 1;
  const hl = new Set((opts.highlight || []).map((d) => `${d.mult}-${d.num}`));
  const parts = [];
  const fillFor = (mult, num, idx) => {
    const key = `${mult}-${num}`;
    if (heat) return heatColor((opts.counts[key] || 0) / max);
    const even = idx % 2 === 0;
    if (mult === 1) return even ? '#1b1b1d' : '#efe3c2';
    return even ? '#d92b2b' : '#109a4a';
  };
  const cls = (mult, num) => `seg${hl.has(`${mult}-${num}`) ? ' hl' : ''}`;
  // Miss-Ring
  parts.push(`<circle class="seg miss" data-mult="0" data-num="0" r="198" fill="${heat ? heatColor((opts.counts['0-0'] || 0) / max) : '#0c0f16'}"/>`);
  parts.push(`<circle r="${R.doubleOut + 1}" fill="#222"/>`);
  BOARD_ORDER.forEach((num, i) => {
    const a1 = i * 18 - 9, a2 = i * 18 + 9;
    const rings = [
      [2, R.outSingleOut, R.doubleOut],
      [1, R.tripleOut, R.outSingleOut],
      [3, R.inSingleOut, R.tripleOut],
      [1, R.bullOut, R.inSingleOut],
    ];
    for (const [mult, r1, r2] of rings) {
      parts.push(`<path class="${cls(mult, num)}" data-mult="${mult}" data-num="${num}" d="${sector(r1, r2, a1, a2)}" fill="${fillFor(mult, num, i)}"/>`);
    }
    const [tx, ty] = polar(184, i * 18);
    parts.push(`<text x="${tx}" y="${ty}" class="bnum">${num}</text>`);
  });
  parts.push(`<circle class="${cls(1, 25)}" data-mult="1" data-num="25" r="${R.bullOut}" fill="${heat ? heatColor((opts.counts['1-25'] || 0) / max) : '#109a4a'}"/>`);
  parts.push(`<circle class="${cls(2, 25)}" data-mult="2" data-num="25" r="${R.bullIn}" fill="${heat ? heatColor((opts.counts['2-25'] || 0) / max) : '#d92b2b'}"/>`);
  // Drahtgitter
  if (!heat) {
    for (const r of [R.bullIn, R.bullOut, R.inSingleOut, R.tripleOut, R.outSingleOut, R.doubleOut]) parts.push(`<circle r="${r}" fill="none" stroke="#9aa0a6" stroke-width=".6" pointer-events="none"/>`);
    BOARD_ORDER.forEach((_, i) => { const [x1, y1] = polar(R.bullOut, i * 18 - 9), [x2, y2] = polar(R.doubleOut, i * 18 - 9); parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#9aa0a6" stroke-width=".6" pointer-events="none"/>`); });
  }
  return `<svg class="board${heat ? ' heat' : ''}" viewBox="-200 -200 400 400" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}

/** Klick-Handler für eine Scheibe in `el` */
export function bindBoard(el, onDart) {
  el.addEventListener('pointerdown', (e) => {
    const t = e.target.closest('[data-mult]');
    if (!t) return;
    e.preventDefault();
    const mult = +t.dataset.mult, num = +t.dataset.num;
    t.classList.add('tap');
    setTimeout(() => t.classList.remove('tap'), 250);
    onDart(mult === 0 ? { mult: 0, num: 0, value: 0 } : { mult, num, value: mult * num });
  });
}
