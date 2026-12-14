// =====================================================================
// Langzeit-Statistik aus gespeicherten Spielen und Trainings
// =====================================================================
import { reduceX01, x01PlayerStats } from './x01.js';

/** Erstellt den kompakten Datensatz eines fertigen (oder abgebrochenen) X01-Matches */
export function x01Record(game, st, { id, aborted = false } = {}) {
  const players = st.config.players.map((p, i) => {
    const s = x01PlayerStats(st, i);
    const heat = {};
    for (const d of s.segs) { const k = `${d.mult}-${d.num}`; heat[k] = (heat[k] || 0) + 1; }
    return {
      id: p.id, name: p.name,
      points: s.points, darts: s.darts, f9points: s.f9points, f9darts: s.f9darts,
      c180: s.c180, c140: s.c140, c100: s.c100, c60: s.c60, highest: s.highest, highFinish: s.highFinish,
      checkouts: s.checkouts, chances: s.chances, legsWon: s.legsWon, bestLeg: s.bestLeg, legDarts: s.legDarts,
      doubles: s.doubles, heat, sets: st.players[i].sets, legs: st.players[i].legs,
    };
  });
  return {
    id, type: 'x01', date: Date.now(), aborted,
    config: { start: st.config.start, outMode: st.config.outMode, inMode: st.config.inMode, legs: st.config.legs, sets: st.config.sets },
    winner: st.winner !== null ? st.config.players[st.winner].id : null,
    players,
    events: game.events, // Rohdaten für spätere Auswertungen
  };
}

export const PERIODS = [
  ['7', '7 Tage'], ['30', '30 Tage'], ['90', '3 Monate'], ['365', '1 Jahr'], ['all', 'Gesamt'],
];

function inPeriod(date, period) {
  if (period === 'all') return true;
  return date >= Date.now() - parseInt(period, 10) * 86400000;
}

/** Wochen- bzw. Monatsschlüssel */
function bucketKey(date, unit) {
  const d = new Date(date);
  if (unit === 'month') return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  if (unit === 'day') return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // ISO-Woche (Montag)
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day);
  return t.toISOString().slice(0, 10);
}

/**
 * filter = { playerId, period: '30'|'all', mode: 'all'|'501'|'301'|'701'|'training' }
 */
export function dashboard(games, trainings, filter) {
  const { playerId, period = 'all', mode = 'all' } = filter;
  const g = games
    .filter((r) => r.type === 'x01' && inPeriod(r.date, period) && (mode === 'all' || String(r.config.start) === mode))
    .map((r) => ({ r, p: r.players.find((p) => p.id === playerId) }))
    .filter((x) => x.p)
    .sort((a, b) => a.r.date - b.r.date);

  const k = {
    games: g.length, wins: 0, points: 0, darts: 0, f9points: 0, f9darts: 0, c180: 0, c140: 0, c100: 0, c60: 0,
    highest: 0, highFinish: 0, checkouts: 0, chances: 0, legsWon: 0, legDarts: [], bestLeg: null, bestAvg: 0,
  };
  const doubles = {};
  const heat = {};
  const series = [];
  for (const { r, p } of g) {
    if (r.winner === playerId) k.wins++;
    for (const f of ['points', 'darts', 'f9points', 'f9darts', 'c180', 'c140', 'c100', 'c60', 'checkouts', 'chances', 'legsWon']) k[f] += p[f] || 0;
    k.highest = Math.max(k.highest, p.highest || 0);
    k.highFinish = Math.max(k.highFinish, p.highFinish || 0);
    k.legDarts.push(...(p.legDarts || []));
    if (p.bestLeg && (k.bestLeg === null || p.bestLeg < k.bestLeg)) k.bestLeg = p.bestLeg;
    for (const [num, v] of Object.entries(p.doubles || {})) { doubles[num] ??= { att: 0, hit: 0 }; doubles[num].att += v.att; doubles[num].hit += v.hit; }
    for (const [key, v] of Object.entries(p.heat || {})) heat[key] = (heat[key] || 0) + v;
    const avg = p.darts ? (p.points / p.darts) * 3 : 0;
    k.bestAvg = Math.max(k.bestAvg, avg);
    series.push({ date: r.date, avg, f9: p.f9darts ? (p.f9points / p.f9darts) * 3 : 0, co: p.chances ? p.checkouts / p.chances : null });
  }
  // Doppel aus Trainings einrechnen
  const tr = trainings.filter((t) => t.playerId === playerId && inPeriod(t.date, period));
  for (const t of tr) {
    for (const [num, v] of Object.entries(t.doubles || {})) { doubles[num] ??= { att: 0, hit: 0 }; doubles[num].att += v.att; doubles[num].hit += v.hit; }
  }

  // Verlauf pro Woche/Monat
  const spanDays = g.length ? (g[g.length - 1].r.date - g[0].r.date) / 86400000 : 0;
  const unit = spanDays > 180 ? 'month' : spanDays > 21 ? 'week' : 'day';
  const buckets = new Map();
  for (const { r, p } of g) {
    const key = bucketKey(r.date, unit);
    const b = buckets.get(key) || { key, date: r.date, points: 0, darts: 0, f9points: 0, f9darts: 0, co: 0, ch: 0 };
    b.points += p.points; b.darts += p.darts; b.f9points += p.f9points; b.f9darts += p.f9darts; b.co += p.checkouts; b.ch += p.chances;
    buckets.set(key, b);
  }
  const trend = [...buckets.values()].map((b) => ({
    key: b.key, date: b.date,
    avg: b.darts ? (b.points / b.darts) * 3 : 0,
    f9: b.f9darts ? (b.f9points / b.f9darts) * 3 : 0,
    co: b.ch ? (b.co / b.ch) * 100 : 0,
  }));

  return {
    kpi: {
      ...k,
      avg: k.darts ? (k.points / k.darts) * 3 : 0,
      f9avg: k.f9darts ? (k.f9points / k.f9darts) * 3 : 0,
      coRate: k.chances ? k.checkouts / k.chances : 0,
      dartsPerLeg: k.legDarts.length ? k.legDarts.reduce((a, b) => a + b, 0) / k.legDarts.length : 0,
    },
    doubles, heat, series, trend, unit,
  };
}

/** Bestwerte und Verlauf pro Training (Schlüssel = Modus+Optionen) */
export function trainingRecords(trainings, playerId, period = 'all') {
  const map = new Map();
  for (const t of trainings.filter((x) => (!playerId || x.playerId === playerId) && inPeriod(x.date, period)).sort((a, b) => a.date - b.date)) {
    const e = map.get(t.key) || { key: t.key, mode: t.mode, label: t.label, better: t.better, runs: [], best: null };
    e.runs.push({ date: t.date, score: t.result.score, text: t.result.text });
    if (!e.best || (t.better === 'low' ? t.result.score < e.best.score : t.result.score > e.best.score)) e.best = { score: t.result.score, text: t.result.text, date: t.date };
    map.set(t.key, e);
  }
  return [...map.values()];
}

export { reduceX01 };
