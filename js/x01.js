// =====================================================================
// X01-Spiellogik (301/501/701), event-basiert:
// Der Zustand wird immer komplett aus der Event-Liste berechnet.
// "Rückgängig" = letztes Event entfernen. Dadurch ist Undo immer korrekt.
// =====================================================================
import { checkout, isFinishable, minDartsToFinish, isFinishDart } from './checkout.js';
import { isPossibleVisitScore } from './parser.js';

/**
 * config = {
 *   start: 501, outMode: 'double'|'single'|'master', inMode: 'straight'|'double',
 *   legs: 3 (first to), sets: 1 (first to; 1 = keine Sätze),
 *   players: [{id, name}]
 * }
 * Events: {t:'dart', dart} | {t:'visit', score, darts?} | {t:'end'} | {t:'bust'}
 */
export function newX01(config) {
  return { type: 'x01', config: { start: 501, outMode: 'double', inMode: 'straight', legs: 1, sets: 1, ...config }, events: [] };
}

function bustCheck(rem, newRem, lastDart, outMode) {
  if (newRem < 0) return true;
  if (outMode !== 'single' && newRem === 1) return true;
  if (newRem === 0 && lastDart && !isFinishDart(lastDart, outMode)) return true;
  return false;
}

export function reduceX01(game) {
  const { config, events } = game;
  const n = config.players.length;
  const st = {
    config,
    players: config.players.map((p) => ({ ...p, remaining: config.start, legs: 0, sets: 0, isIn: config.inMode !== 'double' })),
    legs: [],
    current: 0,
    visit: null,
    finished: false,
    winner: null,
    totalLegs: 0,
    last: null, // Ergebnis des letzten Events (für Caller/Animationen)
  };

  const newLeg = () => {
    const starter = st.totalLegs % n;
    st.legs.push({ no: st.totalLegs + 1, set: currentSetNo(), starter, visits: [], winner: null });
    st.players.forEach((p) => { p.remaining = config.start; p.isIn = config.inMode !== 'double'; });
    st.current = starter;
    st.visit = null;
  };
  const currentSetNo = () => st.players.reduce((a, p) => a + p.sets, 0) + 1;
  const leg = () => st.legs[st.legs.length - 1];

  const startVisit = () => {
    const p = st.players[st.current];
    st.visit = { darts: [], startRem: p.remaining, wasIn: p.isIn };
  };

  const closeVisit = (rec) => {
    const p = st.players[st.current];
    const visitRec = {
      p: st.current, score: rec.bust ? 0 : rec.score, rawScore: rec.score, darts: rec.darts || null,
      dartsThrown: rec.dartsThrown, bust: !!rec.bust, before: rec.before, after: rec.bust ? rec.before : rec.before - rec.score,
      checkout: !!rec.checkout, chance: isFinishable(rec.before, config.outMode) && (p.isIn || config.inMode !== 'double'),
    };
    if (rec.bust) p.remaining = rec.before;
    leg().visits.push(visitRec);
    st.visit = null;
    const result = { kind: 'visit', player: st.current, visit: visitRec };
    if (visitRec.checkout) {
      leg().winner = st.current;
      p.legs++;
      result.legWon = true;
      if (p.legs >= config.legs) {
        if (config.sets > 1) {
          p.sets++;
          result.setWon = true;
          st.players.forEach((q) => { q.legs = 0; });
          if (p.sets >= config.sets) { st.finished = true; st.winner = st.current; result.matchWon = true; }
        } else { st.finished = true; st.winner = st.current; result.matchWon = true; }
      }
      st.totalLegs++;
      if (!st.finished) newLeg();
    } else {
      st.current = (st.current + 1) % n;
    }
    st.last = result;
  };

  newLeg();

  for (const ev of events) {
    if (st.finished) break;
    const p = st.players[st.current];
    if (ev.t === 'visit') {
      const before = p.remaining;
      let score = ev.score;
      if (!p.isIn) { if (score > 0) p.isIn = true; }
      const newRem = before - score;
      let bust = newRem < 0 || (config.outMode !== 'single' && newRem === 1);
      let co = newRem === 0;
      if (co && !isFinishable(score, config.outMode)) { bust = true; co = false; }
      if (bust) {
        closeVisit({ score, before, bust: true, dartsThrown: 3 });
      } else {
        p.remaining = newRem;
        closeVisit({ score, before, checkout: co, dartsThrown: co ? (ev.darts || 3) : 3 });
      }
    } else if (ev.t === 'dart') {
      if (!st.visit) startVisit();
      const d = ev.dart;
      let val = d.value;
      if (!p.isIn) {
        if (d.mult === 2) p.isIn = true; else val = 0;
      }
      const before = p.remaining;
      const newRem = before - val;
      st.visit.darts.push({ ...d, counted: val, remBefore: before });
      const vs = st.visit;
      const visitScore = vs.startRem - newRem;
      if (bustCheck(before, newRem, val > 0 ? d : null, config.outMode) && !(newRem === before && val === 0)) {
        if (!vs.wasIn) p.isIn = false;
        closeVisit({ score: visitScore, before: vs.startRem, bust: true, dartsThrown: vs.darts.length, darts: vs.darts });
      } else if (newRem === 0) {
        p.remaining = 0;
        closeVisit({ score: visitScore, before: vs.startRem, checkout: true, dartsThrown: vs.darts.length, darts: vs.darts });
      } else {
        p.remaining = newRem;
        if (vs.darts.length >= 3) closeVisit({ score: visitScore, before: vs.startRem, dartsThrown: 3, darts: vs.darts });
        else st.last = { kind: 'dart', player: st.current, dart: d };
      }
    } else if (ev.t === 'end') {
      const vs = st.visit;
      if (vs) closeVisit({ score: vs.startRem - p.remaining, before: vs.startRem, dartsThrown: 3, darts: [...vs.darts] });
      else closeVisit({ score: 0, before: p.remaining, dartsThrown: 3 });
    } else if (ev.t === 'bust') {
      const vs = st.visit;
      const before = vs ? vs.startRem : p.remaining;
      if (vs && !vs.wasIn) p.isIn = false;
      closeVisit({ score: 0, before, bust: true, dartsThrown: 3, darts: vs ? vs.darts : null });
    }
  }
  return st;
}

/** Prüft, ob ein Event im aktuellen Zustand erlaubt ist. Gibt Fehlertext oder null zurück. */
export function validateX01(st, ev) {
  if (st.finished) return 'Spiel ist beendet';
  const p = st.players[st.current];
  const outMode = st.config.outMode;
  if (ev.t === 'visit') {
    if (st.visit && st.visit.darts.length) return 'Aufnahme läuft schon – bitte Einzeldarts nennen';
    if (!isPossibleVisitScore(ev.score)) return `${ev.score} ist nicht möglich`;
    const newRem = p.remaining - ev.score;
    if (newRem === 0 && !isFinishable(ev.score, outMode)) return `${ev.score} ist kein gültiges Finish`;
    if (newRem === 0 && ev.darts) {
      const min = minDartsToFinish(ev.score, outMode);
      if (ev.darts < min) return `${ev.score} braucht mindestens ${min} Darts`;
    }
  }
  if (ev.t === 'dart') {
    if (ev.dart.num === null) return 'Feld fehlt';
  }
  return null;
}

/** Würde eine Aufnahme mit diesem Score checken (=> nach Dart-Anzahl fragen)? */
export function needsDartCount(st, score) {
  const p = st.players[st.current];
  if (p.remaining - score !== 0) return false;
  const min = minDartsToFinish(score, st.config.outMode);
  return min !== null && min < 3;
}

/** Checkout-Vorschlag für den aktuellen Spieler (berücksichtigt laufende Aufnahme). */
export function currentCheckout(st) {
  if (st.finished) return null;
  const p = st.players[st.current];
  if (!p.isIn) return null;
  const left = 3 - (st.visit ? st.visit.darts.length : 0);
  return checkout(p.remaining, st.config.outMode, left);
}

export function addEvent(game, ev) {
  game.events.push({ ...ev, ts: Date.now() });
  return reduceX01(game);
}

export function undo(game) {
  game.events.pop();
  return reduceX01(game);
}

// ---------------------------------------------------------------------
// Statistiken pro Spieler aus einem (auch laufenden) Match
// ---------------------------------------------------------------------
export function x01PlayerStats(st, playerIndex) {
  let points = 0, darts = 0, f9points = 0, f9darts = 0;
  let c180 = 0, c140 = 0, c100 = 0, c60 = 0, highest = 0, highFinish = 0, checkouts = 0, chances = 0;
  let legsWon = 0, bestLeg = null;
  const legDarts = [];
  const doubles = {}; // num -> {att, hit}
  const segs = [];     // Einzeldarts für Heatmap
  for (const leg of st.legs) {
    let legDartsCount = 0, visitNo = 0;
    for (const v of leg.visits) {
      if (v.p !== playerIndex) continue;
      visitNo++;
      points += v.score; darts += v.dartsThrown; legDartsCount += v.dartsThrown;
      if (visitNo <= 3) { f9points += v.score; f9darts += v.dartsThrown; }
      if (!v.bust) {
        if (v.score === 180) c180++;
        else if (v.score >= 140) c140++;
        else if (v.score >= 100) c100++;
        else if (v.score >= 60) c60++;
        highest = Math.max(highest, v.score);
      }
      if (v.chance) chances++;
      if (v.checkout) { checkouts++; highFinish = Math.max(highFinish, v.score); }
      if (v.darts) {
        for (const d of v.darts) {
          segs.push({ mult: d.mult, num: d.num });
          // Dart auf ein Doppel: Rest vor dem Dart ist mit einem Doppel checkbar
          const r = d.remBefore;
          if (st.config.outMode !== 'single' && (r === 50 || (r <= 40 && r % 2 === 0 && r > 0))) {
            const target = r === 50 ? 25 : r / 2;
            doubles[target] ??= { att: 0, hit: 0 };
            doubles[target].att++;
            if (d.mult === 2 && d.num === target) doubles[target].hit++;
          }
        }
      }
    }
    if (leg.winner === playerIndex) {
      legsWon++;
      legDarts.push(legDartsCount);
      if (bestLeg === null || legDartsCount < bestLeg) bestLeg = legDartsCount;
    }
  }
  return {
    points, darts, avg: darts ? (points / darts) * 3 : 0,
    f9points, f9darts, f9avg: f9darts ? (f9points / f9darts) * 3 : 0,
    c180, c140, c100, c60, highest, highFinish, checkouts, chances,
    coRate: chances ? checkouts / chances : 0, legsWon, bestLeg, legDarts, doubles, segs,
  };
}
