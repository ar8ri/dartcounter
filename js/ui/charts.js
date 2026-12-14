// =====================================================================
// Kleine SVG-Charts (ohne Bibliothek): Linien mit Crosshair-Tooltip, Balken
// Farben: Dark-Mode-Kategoriepalette (validiert), Text in Text-Tönen.
// =====================================================================
export const SERIES = ['#338ced', '#e76624', '#00a888'];

const fmtDate = (t, unit) => {
  const d = new Date(t);
  if (unit === 'month') return d.toLocaleDateString('de-DE', { month: 'short', year: '2-digit' });
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
};

/**
 * series: [{name, color, values:[number|null]}], labels: [timestamps]
 */
export function lineChart({ id, labels, series, unit = 'week', suffix = '', height = 200, digits = 1 }) {
  const W = 420, H = height, L = 36, Rr = 84, T = 12, B = 24;
  const all = series.flatMap((s) => s.values).filter((v) => v !== null && v !== undefined);
  if (!all.length || labels.length < 1) return `<div class="empty">Noch keine Daten im Zeitraum</div>`;
  let min = Math.min(...all), max = Math.max(...all);
  if (min === max) { min -= 5; max += 5; }
  const pad = (max - min) * 0.12;
  min = Math.max(0, Math.floor((min - pad) / 5) * 5); max = Math.ceil((max + pad) / 5) * 5;
  const x = (i) => L + (labels.length === 1 ? (W - L - Rr) / 2 : (i / (labels.length - 1)) * (W - L - Rr));
  const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const ticks = 4;
  let g = '';
  for (let i = 0; i <= ticks; i++) {
    const v = min + ((max - min) * i) / ticks;
    g += `<line x1="${L}" x2="${W - Rr}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 8}" y="${y(v) + 4}" class="axis" text-anchor="end">${Math.round(v)}</text>`;
  }
  const step = Math.max(1, Math.ceil(labels.length / 6));
  labels.forEach((t, i) => { const last = labels.length - 1; if (i === last || (i % step === 0 && last - i >= step * 0.75)) g += `<text x="${x(i)}" y="${H - 8}" class="axis" text-anchor="middle">${fmtDate(t, unit)}</text>`; });
  let paths = '';
  const used = [];
  series.forEach((s) => {
    const pts = s.values.map((v, i) => (v === null || v === undefined ? null : [x(i), y(v)]));
    let d = '';
    pts.forEach((p, i) => { if (p) d += (d && pts[i - 1] ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); });
    paths += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (labels.length <= 24) pts.forEach((p) => { if (p) paths += `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${s.color}" stroke="#121620" stroke-width="2"/>`; });
    // Direkt-Label am Ende (Abstand prüfen)
    const lastIdx = s.values.map((v, i) => (v !== null && v !== undefined ? i : -1)).filter((i) => i >= 0).pop();
    if (lastIdx !== undefined) {
      let ly = y(s.values[lastIdx]) + 4;
      for (const u of used) if (Math.abs(u - ly) < 14) ly = u + (ly >= u ? 14 : -14);
      used.push(ly);
      paths += `<text x="${x(lastIdx) + 10}" y="${ly}" class="dlabel">${s.name} ${s.values[lastIdx].toFixed(digits)}${suffix}</text>`;
    }
  });
  const data = encodeURIComponent(JSON.stringify({ labels: labels.map((t) => fmtDate(t, unit === 'month' ? 'month' : 'day')), series: series.map((s) => ({ n: s.name, c: s.color, v: s.values })), suffix, digits }));
  const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>` : '';
  return `${legend}<div class="chart" id="${id}" data-chart="${data}" data-geo="${L},${W - Rr},${labels.length},${W}">
    <svg viewBox="0 0 ${W} ${H}">${g}${paths}<line class="xhair" x1="0" x2="0" y1="${T}" y2="${H - B}"/></svg>
    <div class="tip" hidden></div></div>`;
}

/** Crosshair + Tooltip für alle Linien-Charts in `root` aktivieren */
export function bindCharts(root) {
  root.querySelectorAll('.chart[data-chart]').forEach((el) => {
    const data = JSON.parse(decodeURIComponent(el.dataset.chart));
    const [L, Rx, n, VW] = el.dataset.geo.split(',').map(Number);
    const svg = el.querySelector('svg'), tip = el.querySelector('.tip'), xh = el.querySelector('.xhair');
    const move = (e) => {
      const r = svg.getBoundingClientRect();
      const vx = ((e.clientX - r.left) / r.width) * VW;
      const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((vx - L) / (Rx - L)) * (n - 1))));
      const px = n === 1 ? (L + Rx) / 2 : L + (i / (n - 1)) * (Rx - L);
      xh.setAttribute('x1', px); xh.setAttribute('x2', px); xh.style.opacity = 1;
      tip.hidden = false;
      tip.innerHTML = `<b>${data.labels[i]}</b>` + data.series.map((s) => `<div><i style="background:${s.c}"></i>${s.n}: <b>${s.v[i] === null || s.v[i] === undefined ? '–' : s.v[i].toFixed(data.digits) + data.suffix}</b></div>`).join('');
      const left = (px / VW) * r.width;
      tip.style.left = Math.min(r.width - 150, Math.max(0, left + 12)) + 'px';
    };
    const leave = () => { tip.hidden = true; xh.style.opacity = 0; };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerdown', move);
    el.addEventListener('pointerleave', leave);
  });
}

/** Horizontale Balken: items [{label, value (0..1), text, sub}] */
export function barList(items, color = SERIES[0]) {
  if (!items.length) return `<div class="empty">Noch keine Daten</div>`;
  return `<div class="bars">${items.map((it) => `
    <div class="bar-row" title="${it.sub || ''}">
      <span class="bar-l">${it.label}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${Math.max(1.5, it.value * 100)}%;background:${color}"></span></span>
      <span class="bar-v">${it.text}</span>
      <span class="bar-s">${it.sub || ''}</span>
    </div>`).join('')}</div>`;
}

/** Mini-Sparkline */
export function sparkline(values, color = SERIES[0]) {
  if (values.length < 2) return '';
  const W = 120, H = 32;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * (W - 6) + 3).toFixed(1)} ${(H - 4 - ((v - min) / span) * (H - 8)).toFixed(1)}`).join('');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}"><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
