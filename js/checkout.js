// =====================================================================
// Checkout-Rechner für Double-Out, Master-Out und Single-Out
// Ermittelt den "besten" Weg per Aufzählung + Kostenfunktion
// (wenige Darts, Lieblingsdoppel, T20/T19 als Setup).
// =====================================================================

const SEGMENTS = [];
for (let n = 1; n <= 20; n++) {
  SEGMENTS.push({ mult: 1, num: n, value: n });
  SEGMENTS.push({ mult: 2, num: n, value: 2 * n });
  SEGMENTS.push({ mult: 3, num: n, value: 3 * n });
}
SEGMENTS.push({ mult: 1, num: 25, value: 25 });
SEGMENTS.push({ mult: 2, num: 25, value: 50 });

// Bevorzugte Doppel (kleiner = besser)
const DOUBLE_RANK = [20, 16, 8, 10, 12, 18, 4, 6, 14, 2, 25, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1];
const doubleCost = (num) => {
  const i = DOUBLE_RANK.indexOf(num);
  return i < 0 ? 20 : i * 0.9;
};
const TRIPLE_COST = { 20: 0, 19: 1, 18: 2, 17: 3, 16: 4, 15: 5 };

function setupCost(seg) {
  if (seg.num === 25) return seg.mult === 1 ? 4 : 5;
  if (seg.mult === 3) return TRIPLE_COST[seg.num] ?? 6 + (20 - seg.num) * 0.1;
  if (seg.mult === 1) return 1.5 + (seg.num < 5 ? 1.5 : 0);
  return 7 + doubleCost(seg.num) * 0.2; // Doppel als Setup vermeiden
}

function finishCost(seg, outMode) {
  if (seg.mult === 2) return doubleCost(seg.num);
  // Master-Out: Triple-Finish erlaubt, aber schlechter als Doppel
  if (seg.mult === 3) return outMode === 'single' ? setupCost(seg) : 4 + setupCost(seg);
  return setupCost(seg) - 1; // Single-Out: Single-Finish ist am einfachsten
}

export function isFinishDart(seg, outMode) {
  if (outMode === 'single') return seg.mult >= 1;
  if (outMode === 'master') return seg.mult === 2 || seg.mult === 3;
  return seg.mult === 2; // double
}

export function maxCheckout(outMode) { return outMode === 'double' ? 170 : 180; }

const cache = new Map();

/**
 * Bester Checkout-Weg für `rem` mit höchstens `dartsLeft` Darts.
 * Rückgabe: Array von Segmenten oder null.
 */
export function checkout(rem, outMode = 'double', dartsLeft = 3) {
  if (!Number.isInteger(rem) || rem < 1 || dartsLeft < 1) return null;
  if (rem > maxCheckout(outMode)) return null;
  const key = `${outMode}|${rem}|${dartsLeft}`;
  if (cache.has(key)) return cache.get(key);

  let best = null;
  let bestCost = Infinity;
  const consider = (route) => {
    const last = route[route.length - 1];
    let cost = route.length * 100 + finishCost(last, outMode);
    for (let i = 0; i < route.length - 1; i++) cost += setupCost(route[i]);
    // Tie-Break: höherer erster Dart zuerst
    cost -= route[0].value * 0.0001;
    if (cost < bestCost) { bestCost = cost; best = route; }
  };

  for (const a of SEGMENTS) {
    if (a.value === rem && isFinishDart(a, outMode)) consider([a]);
  }
  if (!best && dartsLeft >= 2) {
    for (const a of SEGMENTS) {
      const r1 = rem - a.value;
      if (r1 < 1) continue;
      for (const b of SEGMENTS) if (b.value === r1 && isFinishDart(b, outMode)) consider([a, b]);
    }
  }
  if (!best && dartsLeft >= 3) {
    for (const a of SEGMENTS) {
      const r1 = rem - a.value;
      if (r1 < 2 && outMode !== 'single') continue;
      if (r1 < 1) continue;
      for (const b of SEGMENTS) {
        const r2 = r1 - b.value;
        if (r2 < 1) continue;
        for (const c of SEGMENTS) if (c.value === r2 && isFinishDart(c, outMode)) consider([a, b, c]);
      }
    }
  }
  // Single-Out: Reihenfolge egal -> größte zuerst
  if (best && outMode === 'single') best = [...best].sort((a, b) => b.value - a.value);
  cache.set(key, best);
  return best;
}

/** Minimale Dart-Anzahl für ein Finish von `score` (oder null, wenn unmöglich). */
export function minDartsToFinish(score, outMode = 'double') {
  const r = checkout(score, outMode, 3);
  return r ? r.length : null;
}

export function segLabel(s) {
  if (s.num === 25) return s.mult === 2 ? 'Bull' : '25';
  return (s.mult === 3 ? 'T' : s.mult === 2 ? 'D' : '') + s.num;
}

export function routeLabel(route) {
  return route ? route.map(segLabel).join(' ') : '';
}

/** Gesprochener Checkout-Weg */
export function routeSpeech(route, lang = 'en') {
  if (!route) return '';
  return route.map((s) => {
    if (s.num === 25) return s.mult === 2 ? (lang === 'en' ? 'bull' : 'Bull') : (lang === 'en' ? 'twenty five' : 'Single Bull');
    const m = lang === 'en'
      ? (s.mult === 3 ? 'treble ' : s.mult === 2 ? 'double ' : '')
      : (s.mult === 3 ? 'Triple ' : s.mult === 2 ? 'Doppel ' : '');
    return m + s.num;
  }).join(', ');
}

/** Ist ein Finish mit diesem Rest grundsätzlich möglich (3 Darts)? */
export function isFinishable(rem, outMode = 'double') {
  return checkout(rem, outMode, 3) !== null;
}
