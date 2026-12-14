// =====================================================================
// Trainings + Around the Clock
// Jeder Modus ist event-basiert: state = reduce(game). Undo = Event entfernen.
// =====================================================================
import { newX01, reduceX01, validateX01, needsDartCount, currentCheckout } from '../x01.js';
import { isFinishable } from '../checkout.js';
import { dartLabel } from '../parser.js';

// ---------- Hilfen ----------
export function seededRandom(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const fill = (d, num) => (d.num === null ? { ...d, num, value: d.mult * (num === 25 && d.mult === 3 ? 0 : num) } : d);
const tgtLabel = (n, mult = 2) => (n === 25 ? (mult === 2 ? 'Bull' : 'Bull') : `${mult === 3 ? 'T' : mult === 2 ? 'D' : ''}${n}`);
const tgtSpeech = (n, mult, lang) => {
  if (n === 25) return lang === 'en' ? 'the bull' : 'Bull';
  const m = lang === 'en' ? { 1: '', 2: 'double ', 3: 'treble ' }[mult] : { 1: '', 2: 'Doppel ', 3: 'Triple ' }[mult];
  return m + n;
};
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

/** Puffert Einzeldarts zu vollständigen Aufnahmen */
function feedVisitBuffer(st, ev, completeVisit) {
  if (ev.t === 'darts') {
    st.partial.push(...ev.darts);
    while (st.partial.length >= 3 && !st.done) completeVisit(st.partial.splice(0, 3));
    return true;
  }
  if (ev.t === 'end') {
    const darts = [...st.partial];
    while (darts.length < 3) darts.push({ mult: 0, num: 0, value: 0 });
    st.partial = [];
    completeVisit(darts);
    return true;
  }
  return false;
}

function baseState(game) {
  return {
    done: false, partial: [], log: [], last: null, current: 0,
    players: (game.config.players || [{ name: 'Spieler' }]).map((p) => ({ ...p })),
  };
}

// =====================================================================
// Bob's 27
// =====================================================================
const bobs27 = {
  id: 'bobs27', name: "Bob's 27", icon: '27', group: 'training',
  desc: 'Start mit 27 Punkten. Pro Runde 3 Darts auf ein Doppel (D1 … D20, Bull). Treffer: +2×Wert je Treffer, kein Treffer: −2×Wert. Unter 0 = vorbei.',
  options: [{ key: 'stopAtZero', label: 'Ende bei Minus', choices: [['yes', 'Ja (Original)'], ['no', 'Weiterspielen']], def: 'yes' }],
  better: 'high',
  ctx: () => ({ expect: 'hits', allowBareMult: true, maxHits: 3 }),
  reduce(game) {
    const st = baseState(game);
    const targets = [...Array(20)].map((_, i) => i + 1).concat(25);
    st.score = 27; st.round = 0; st.hits = 0; st.darts = 0;
    const per = {};
    const visit = (hits, darts) => {
      const t = targets[st.round];
      const val = t === 25 ? 50 : t * 2;
      const delta = hits ? hits * val : -val;
      st.score += delta; st.hits += hits; st.darts += 3;
      per[t] = { att: 3, hit: hits };
      st.log.unshift({ text: `${tgtLabel(t)}: ${darts ? darts.map(dartLabel).join(' ') : hits + '×'} → ${delta > 0 ? '+' : ''}${delta}`, good: hits > 0 });
      st.last = { fx: hits ? (hits === 3 ? 'big' : 'hit') : 'miss', say: { en: hits ? `${hits} for ${hits * val}. ${st.score}` : `No score. ${st.score}`, de: hits ? `${hits} Treffer, ${st.score}` : `Kein Treffer, ${st.score}` } };
      st.round++;
      if (st.round >= targets.length || (game.config.stopAtZero !== 'no' && st.score < 0)) st.done = true;
    };
    for (const ev of game.events) {
      if (st.done) break;
      const t = targets[st.round];
      if (ev.t === 'hits') visit(Math.min(3, ev.n));
      else feedVisitBuffer(st, ev, (darts) => {
        const filled = darts.map((d) => fill(d, t));
        visit(filled.filter((d) => d.mult === 2 && d.num === t).length, filled);
      });
    }
    const t = targets[Math.min(st.round, targets.length - 1)];
    st.view = {
      big: tgtLabel(t), bigLabel: 'Ziel', sub: `Runde ${Math.min(st.round + 1, 21)} / 21`,
      score: st.score, scoreLabel: 'Punkte',
      stats: [{ l: 'Treffer', v: `${st.hits}/${st.darts}` }, { l: 'Quote', v: pct(st.hits, st.darts) + '%' }],
      pad: 'hits', partial: st.partial,
    };
    st.doubles = per;
    st.announce = (lang) => tgtSpeech(t, 2, lang);
    st.result = { score: st.score, text: `${st.score} Punkte`, detail: `${st.hits} Treffer / ${st.darts} Darts (${pct(st.hits, st.darts)} %)`, doubles: per };
    return st;
  },
};

// =====================================================================
// Around the Clock (auch Mehrspieler)
// =====================================================================
const atc = {
  id: 'atc', name: 'Around the Clock', icon: '⟳', group: 'game', multi: true,
  desc: '1 bis 20, dann Bull. Jeder Treffer bringt dich zur nächsten Zahl. Wer zuerst durch ist, gewinnt.',
  options: [{ key: 'variant', label: 'Variante', choices: [['single', 'Single (jedes Segment)'], ['double', 'Nur Doppel'], ['triple', 'Nur Triple']], def: 'single' }],
  better: 'low',
  ctx: () => ({ expect: 'hits', allowBareMult: true, maxHits: 3 }),
  reduce(game) {
    const st = baseState(game);
    const v = game.config.variant || 'single';
    const targets = [...Array(20)].map((_, i) => i + 1).concat(25);
    const reqMult = v === 'double' ? 2 : v === 'triple' ? 3 : 1;
    st.players.forEach((p) => { p.pos = 0; p.darts = 0; p.hits = 0; });
    st.visitDarts = 0;
    const accept = (d, t) => {
      if (d.mult === 0 || d.num !== t) return false;
      if (v === 'single') return true;
      if (t === 25) return v === 'double' ? d.mult === 2 : true;
      return d.mult === reqMult;
    };
    const nextPlayer = () => { st.visitDarts = 0; st.current = (st.current + 1) % st.players.length; };
    const checkWin = (p) => {
      if (p.pos >= targets.length) {
        st.done = true; st.winner = st.current;
        st.last = { fx: 'win', say: { en: `Game shot! ${p.name} wins in ${p.darts} darts`, de: `${p.name} gewinnt mit ${p.darts} Darts` } };
        return true;
      }
      return false;
    };
    for (const ev of game.events) {
      if (st.done) break;
      const p = st.players[st.current];
      if (ev.t === 'hits') {
        const before = p.pos;
        const dartsLeft = 3 - st.visitDarts;
        p.pos = Math.min(targets.length, p.pos + Math.min(ev.n, dartsLeft));
        p.darts += p.pos >= targets.length ? Math.max(1, Math.min(dartsLeft, ev.n)) : dartsLeft;
        p.hits += p.pos - before;
        st.log.unshift({ text: `${p.name}: ${ev.n} Treffer`, good: ev.n > 0 });
        st.last = { fx: ev.n ? 'hit' : 'miss', say: null };
        if (!checkWin(p)) nextPlayer();
      } else if (ev.t === 'darts') {
        for (const d0 of ev.darts) {
          const t = targets[p.pos];
          const d = fill(d0, t);
          p.darts++; st.visitDarts++;
          if (accept(d, t)) { p.pos++; p.hits++; }
          if (checkWin(p)) break;
          if (st.visitDarts >= 3) { nextPlayer(); break; }
        }
        st.log.unshift({ text: `${p.name}: ${ev.darts.map(dartLabel).join(' ')}`, good: true });
        st.last = { fx: 'hit', say: null };
      } else if (ev.t === 'end') {
        p.darts += 3 - st.visitDarts;
        nextPlayer();
      }
    }
    const p = st.players[st.current];
    const t = targets[Math.min(p.pos, targets.length - 1)];
    const lbl = t === 25 ? 'Bull' : (v === 'double' ? 'D' : v === 'triple' ? 'T' : '') + t;
    if (!st.done && st.last && !st.last.say) st.last.say = { en: `${p.name}, ${tgtSpeech(t, reqMult, 'en')}`, de: `${p.name}, ${tgtSpeech(t, reqMult, 'de')}` };
    st.view = {
      big: lbl, bigLabel: st.players.length > 1 ? p.name : 'Ziel', sub: `${Math.min(p.pos + 1, 21)} / 21 · Dart ${st.visitDarts + 1}`,
      score: p.darts, scoreLabel: 'Darts',
      stats: [{ l: 'Trefferquote', v: pct(p.hits, p.darts) + '%' }],
      board: st.players.length > 1 ? st.players.map((q, i) => ({ name: q.name, value: q.pos >= 21 ? '✓' : (q.pos === 20 ? 'Bull' : q.pos + 1), active: i === st.current })) : null,
      pad: 'hits', partial: [],
    };
    st.announce = (lang) => `${st.players.length > 1 ? p.name + ', ' : ''}${tgtSpeech(t, reqMult, lang)}`;
    const w = st.players[st.winner ?? 0];
    st.result = { score: w.darts, text: `${w.darts} Darts`, detail: `${st.players.length > 1 ? 'Sieger: ' + w.name + ' · ' : ''}Quote ${pct(w.hits, w.darts)} %`, winner: st.winner };
    return st;
  },
};

// =====================================================================
// Doppel-Training
// =====================================================================
const doubles = {
  id: 'doubles', name: 'Doppel-Training', icon: 'D', group: 'training',
  desc: 'Rundgang: alle Doppel D1–D20 + Bull, jeder Treffer = nächstes Doppel (wenig Darts = gut). Lieblingsdoppel: feste Anzahl Darts pro Doppel, Trefferquote zählt.',
  options: [
    { key: 'mode', label: 'Modus', choices: [['round', 'Rundgang (alle Doppel)'], ['fav', 'Lieblingsdoppel']], def: 'round' },
    { key: 'favs', label: 'Lieblingsdoppel', type: 'doubles', def: [20, 16, 8], showIf: { mode: 'fav' } },
    { key: 'visits', label: 'Aufnahmen pro Doppel', choices: [['3', '3 (9 Darts)'], ['5', '5 (15 Darts)'], ['10', '10 (30 Darts)']], def: '3', showIf: { mode: 'fav' } },
  ],
  better: (cfg) => (cfg.mode === 'fav' ? 'high' : 'low'),
  ctx: () => ({ expect: 'hits', allowBareMult: true, maxHits: 3 }),
  reduce(game) {
    const st = baseState(game);
    const cfg = game.config;
    const fav = cfg.mode === 'fav';
    const targets = fav ? (cfg.favs?.length ? cfg.favs : [20, 16, 8]) : [...Array(20)].map((_, i) => i + 1).concat(25);
    const visitsPer = parseInt(cfg.visits || '3', 10);
    st.idx = 0; st.vis = 0; st.darts = 0; st.hits = 0; st.dartInVisit = 0;
    const per = {};
    const rec = (t, att, hit) => { per[t] ??= { att: 0, hit: 0 }; per[t].att += att; per[t].hit += hit; };
    const advanceFav = () => { st.vis++; if (st.vis >= visitsPer) { st.vis = 0; st.idx++; } if (st.idx >= targets.length) st.done = true; };
    for (const ev of game.events) {
      if (st.done) break;
      const t = targets[st.idx];
      if (fav) {
        const doVisit = (hits, darts) => {
          rec(t, 3, hits); st.darts += 3; st.hits += hits;
          st.log.unshift({ text: `${tgtLabel(t)}: ${darts ? darts.map(dartLabel).join(' ') : hits + ' Treffer'}`, good: hits > 0 });
          st.last = { fx: hits ? 'hit' : 'miss', say: { en: hits ? `${hits}` : 'No', de: hits ? `${hits} Treffer` : 'Nichts' } };
          advanceFav();
        };
        if (ev.t === 'hits') doVisit(Math.min(3, ev.n));
        else feedVisitBuffer(st, ev, (darts) => {
          const f = darts.map((d) => fill(d, t));
          doVisit(f.filter((d) => d.mult === 2 && d.num === t).length, f);
        });
      } else {
        if (ev.t === 'hits') {
          const n = Math.min(3, ev.n);
          rec(t, 3, Math.min(1, n));
          for (let k = 1; k < n; k++) if (targets[st.idx + k] !== undefined) rec(targets[st.idx + k], 1, 1);
          st.darts += 3; st.hits += n; st.idx += n;
          st.log.unshift({ text: `${tgtLabel(t)}: ${n} Treffer`, good: n > 0 });
          st.last = { fx: n ? 'hit' : 'miss', say: null };
        } else if (ev.t === 'darts') {
          for (const d0 of ev.darts) {
            const tt = targets[st.idx];
            const d = fill(d0, tt);
            const hit = d.mult === 2 && d.num === tt;
            rec(tt, 1, hit ? 1 : 0); st.darts++; st.dartInVisit = (st.dartInVisit + 1) % 3;
            if (hit) { st.hits++; st.idx++; }
            if (st.idx >= targets.length) break;
          }
          st.log.unshift({ text: ev.darts.map(dartLabel).join(' '), good: true });
          st.last = { fx: 'hit', say: null };
        } else if (ev.t === 'end') {
          if (st.dartInVisit) { st.darts += 3 - st.dartInVisit; st.dartInVisit = 0; }
        }
        if (st.idx >= targets.length) st.done = true;
      }
    }
    const t = targets[Math.min(st.idx, targets.length - 1)];
    if (st.last && !st.last.say && !st.done) st.last.say = { en: tgtSpeech(t, 2, 'en'), de: tgtSpeech(t, 2, 'de') };
    st.doubles = per;
    st.view = fav
      ? { big: tgtLabel(t), bigLabel: 'Ziel', sub: `Doppel ${Math.min(st.idx + 1, targets.length)}/${targets.length} · Aufnahme ${st.vis + 1}/${visitsPer}`, score: pct(st.hits, st.darts) + '%', scoreLabel: 'Quote', stats: [{ l: 'Treffer', v: `${st.hits}/${st.darts}` }], pad: 'hits', partial: st.partial }
      : { big: tgtLabel(t), bigLabel: 'Ziel', sub: `${Math.min(st.idx + 1, 21)} / 21`, score: st.darts, scoreLabel: 'Darts', stats: [{ l: 'Quote', v: pct(st.hits, st.darts) + '%' }], pad: 'hits', partial: [] };
    st.announce = (lang) => tgtSpeech(t, 2, lang);
    st.result = fav
      ? { score: pct(st.hits, st.darts), text: `${pct(st.hits, st.darts)} %`, detail: `${st.hits}/${st.darts} auf ${targets.map((x) => tgtLabel(x)).join(', ')}`, doubles: per }
      : { score: st.darts, text: `${st.darts} Darts`, detail: `Quote ${pct(st.hits, st.darts)} %`, doubles: per };
    return st;
  },
};

// =====================================================================
// Scoring: 99 Darts auf T20 / T19
// =====================================================================
const scoring99 = {
  id: 'scoring99', name: '99 Darts Scoring', icon: '99', group: 'training',
  desc: '33 Aufnahmen auf T20 oder T19. Summe aller Punkte zählt. Score pro Aufnahme ansagen ("85") oder einzelne Darts.',
  options: [{ key: 'target', label: 'Ziel', choices: [['20', 'T20'], ['19', 'T19']], def: '20' }],
  better: 'high',
  ctx: () => ({ expect: 'visit' }),
  reduce(game) {
    const st = baseState(game);
    const tgt = parseInt(game.config.target || '20', 10);
    st.total = 0; st.visits = 0; st.triples = 0; st.dartsKnown = 0; st.best = 0; st.scores = [];
    const add = (score, darts) => {
      st.total += score; st.visits++; st.scores.push(score); st.best = Math.max(st.best, score);
      if (darts) { st.dartsKnown += 3; st.triples += darts.filter((d) => d.mult === 3 && d.num === tgt).length; }
      st.log.unshift({ text: darts ? `${darts.map(dartLabel).join(' ')} = ${score}` : String(score), good: score >= 100 });
      st.last = { fx: score === 180 ? '180' : score >= 100 ? 'big' : 'hit', score, say: { en: null, de: null }, callScore: score };
      if (st.visits >= 33) st.done = true;
    };
    for (const ev of game.events) {
      if (st.done) break;
      if (ev.t === 'score') add(ev.score);
      else feedVisitBuffer(st, ev, (darts) => add(darts.reduce((a, d) => a + d.value, 0), darts));
    }
    const avg = st.visits ? st.total / st.visits : 0;
    st.view = {
      big: String(st.total), bigLabel: 'Punkte', sub: `Aufnahme ${Math.min(st.visits + 1, 33)} / 33 · Dart ${st.visits * 3 + st.partial.length + 1}`,
      score: avg.toFixed(1), scoreLabel: 'Ø Aufnahme',
      stats: [{ l: 'Beste', v: st.best }, { l: `T${tgt}-Quote`, v: st.dartsKnown ? pct(st.triples, st.dartsKnown) + '%' : '–' }, { l: 'Hochrechnung', v: st.visits ? Math.round(avg * 33) : '–' }],
      pad: 'score', partial: st.partial,
    };
    st.announce = (lang) => (lang === 'en' ? `Treble ${tgt}` : `Triple ${tgt}`);
    st.result = { score: st.total, text: `${st.total} Punkte`, detail: `Ø ${avg.toFixed(1)} pro Aufnahme${st.dartsKnown ? ` · T${tgt} ${pct(st.triples, st.dartsKnown)} %` : ''}` };
    return st;
  },
};

// =====================================================================
// Halve-It
// =====================================================================
const HALVE_TARGETS = [
  { k: 'n', n: 15 }, { k: 'n', n: 16 }, { k: 'd' }, { k: 'n', n: 17 }, { k: 'n', n: 18 },
  { k: 't' }, { k: 'n', n: 19 }, { k: 'n', n: 20 }, { k: 'b' },
];
const halveLabel = (t) => (t.k === 'n' ? String(t.n) : t.k === 'd' ? 'Doppel' : t.k === 't' ? 'Triple' : 'Bull');
const halveIt = {
  id: 'halveit', name: 'Halve-It', icon: '½', group: 'training',
  desc: 'Start mit 40. Runden: 15, 16, Doppel, 17, 18, Triple, 19, 20, Bull. Nur Treffer auf das Ziel zählen. Kein Treffer = Punktestand halbiert.',
  options: [],
  better: 'high',
  ctx: () => ({ expect: 'visit' }),
  reduce(game) {
    const st = baseState(game);
    st.score = 40; st.round = 0; st.halved = 0;
    const visit = (pts, darts) => {
      const t = HALVE_TARGETS[st.round];
      if (pts > 0) st.score += pts; else { st.score = Math.ceil(st.score / 2); st.halved++; }
      st.log.unshift({ text: `${halveLabel(t)}: ${darts ? darts.map(dartLabel).join(' ') + ' → ' : ''}${pts > 0 ? '+' + pts : 'halbiert!'}`, good: pts > 0 });
      st.last = { fx: pts > 0 ? 'hit' : 'halve', say: { en: pts > 0 ? `${pts}. ${st.score}` : `Halved! ${st.score}`, de: pts > 0 ? `${pts}, ${st.score}` : `Halbiert! ${st.score}` } };
      st.round++;
      if (st.round >= HALVE_TARGETS.length) st.done = true;
    };
    const matches = (d, t) => {
      if (d.mult === 0) return false;
      if (t.k === 'n') return d.num === t.n;
      if (t.k === 'd') return d.mult === 2;
      if (t.k === 't') return d.mult === 3;
      return d.num === 25;
    };
    for (const ev of game.events) {
      if (st.done) break;
      const t = HALVE_TARGETS[st.round];
      if (ev.t === 'score') visit(ev.score);
      else feedVisitBuffer(st, ev, (darts) => {
        const f = darts.map((d) => (t.k === 'n' ? fill(d, t.n) : t.k === 'b' ? fill(d, 25) : d));
        visit(f.filter((d) => d.num !== null && matches(d, t)).reduce((a, d) => a + d.value, 0), f);
      });
    }
    const t = HALVE_TARGETS[Math.min(st.round, HALVE_TARGETS.length - 1)];
    st.view = {
      big: halveLabel(t), bigLabel: 'Ziel', sub: `Runde ${Math.min(st.round + 1, 9)} / 9`,
      score: st.score, scoreLabel: 'Punkte', stats: [{ l: 'Halbiert', v: st.halved + '×' }],
      pad: 'score', partial: st.partial, hint: 'Nur Punkte auf das Ziel ansagen, z. B. "40" oder "Triple 17, 17, daneben".',
    };
    st.announce = (lang) => (lang === 'en' ? ({ n: String(t.n), d: 'any double', t: 'any treble', b: 'the bull' })[t.k] : ({ n: String(t.n), d: 'beliebiges Doppel', t: 'beliebiges Triple', b: 'Bull' })[t.k]);
    st.result = { score: st.score, text: `${st.score} Punkte`, detail: `${st.halved}× halbiert` };
    return st;
  },
};

// =====================================================================
// Shanghai
// =====================================================================
const shanghai = {
  id: 'shanghai', name: 'Shanghai', icon: '上', group: 'training',
  desc: 'Runde n: nur Zahl n zählt (Single/Doppel/Triple). Single + Doppel + Triple in einer Aufnahme = Shanghai, sofortiger Sieg. Ansage z. B. "Triple, Doppel, daneben".',
  options: [{ key: 'rounds', label: 'Runden', choices: [['7', '1–7 (klassisch)'], ['20', '1–20']], def: '7' }],
  better: 'high',
  ctx: () => ({ expect: 'visit', allowBareMult: true }),
  reduce(game) {
    const st = baseState(game);
    const rounds = parseInt(game.config.rounds || '7', 10);
    st.score = 0; st.round = 1; st.shanghai = false;
    const visit = (pts, darts) => {
      const n = st.round;
      let sh = false;
      if (darts) {
        const hit = darts.filter((d) => d.num === n);
        sh = [1, 2, 3].every((m) => hit.some((d) => d.mult === m));
      }
      st.score += pts;
      st.log.unshift({ text: `${n}: ${darts ? darts.map(dartLabel).join(' ') + ' → ' : ''}${pts}${sh ? ' SHANGHAI!' : ''}`, good: pts > 0 });
      st.last = { fx: sh ? 'win' : pts ? 'hit' : 'miss', say: { en: sh ? 'Shanghai!' : `${pts}`, de: sh ? 'Shanghai!' : `${pts}` } };
      if (sh) { st.shanghai = true; st.done = true; return; }
      st.round++;
      if (st.round > rounds) st.done = true;
    };
    for (const ev of game.events) {
      if (st.done) break;
      if (ev.t === 'score') visit(ev.score);
      else feedVisitBuffer(st, ev, (darts) => {
        const f = darts.map((d) => fill(d, st.round));
        visit(f.filter((d) => d.num === st.round).reduce((a, d) => a + d.value, 0), f);
      });
    }
    const n = Math.min(st.round, rounds);
    st.view = {
      big: String(n), bigLabel: 'Ziel', sub: `Runde ${n} / ${rounds}`, score: st.score, scoreLabel: 'Punkte',
      stats: [], pad: 'score', partial: st.partial, hint: 'Ansage pro Dart, z. B. "Triple, Single, daneben".',
    };
    st.announce = (lang) => (lang === 'en' ? `Number ${n}` : `Zahl ${n}`);
    st.result = { score: st.score + (st.shanghai ? 1000 : 0), text: st.shanghai ? `SHANGHAI (${st.score})` : `${st.score} Punkte`, detail: st.shanghai ? `Shanghai in Runde ${st.round}` : '' };
    return st;
  },
};

// =====================================================================
// Checkout-Trainings (nutzen die X01-Engine pro Versuch)
// =====================================================================
function checkoutTraining({ id, name, icon, desc, options, better, targetsFor, maxVisitsFor, scoring }) {
  return {
    id, name, icon, desc, options, better, group: 'training', x01like: true,
    ctx(st) {
      if (st.askDarts) return { expect: 'count' };
      return { expect: st.x && st.x.visit && st.x.visit.darts.length ? 'dart' : 'visit' };
    },
    reduce(game) {
      const st = baseState(game);
      const cfg = game.config;
      const maxVisits = maxVisitsFor(cfg);
      st.attempts = []; // {target, success, darts}
      let target = targetsFor(cfg, 0, null);
      let sub = newX01({ start: target, outMode: 'double', players: [{ id: 'p', name: 'P' }] });
      let x = reduceX01(sub);
      const finishAttempt = (success, darts) => {
        const prev = { target, success, darts };
        st.attempts.push(prev);
        const pts = scoring ? scoring(prev) : (success ? 1 : 0);
        prev.points = pts;
        st.log.unshift({ text: `${target}: ${success ? `✓ in ${darts} Darts` : '✗'}${scoring ? ` (+${pts})` : ''}`, good: success });
        st.last = { fx: success ? 'checkout' : 'miss', say: { en: success ? `Game shot! ${target}` : 'Unlucky', de: success ? `Gecheckt! ${target}` : 'Leider nicht' } };
        const next = targetsFor(cfg, st.attempts.length, st.attempts);
        if (next === null) { st.done = true; return; }
        target = next;
        sub = newX01({ start: target, outMode: 'double', players: [{ id: 'p', name: 'P' }] });
        x = reduceX01(sub);
      };
      for (const ev of game.events) {
        if (st.done) break;
        sub.events.push(ev);
        x = reduceX01(sub);
        if (x.finished) {
          const v = x.legs[0].visits;
          const darts = v.reduce((a, q) => a + q.dartsThrown, 0);
          finishAttempt(true, darts);
        } else if (x.legs[0].visits.length >= maxVisits) {
          finishAttempt(false, maxVisits * 3);
        } else if (x.last && x.last.kind === 'visit') {
          const vv = x.last.visit;
          st.last = { fx: vv.bust ? 'bust' : 'hit', callScore: vv.bust ? null : vv.score, bust: vv.bust, say: null };
        } else st.last = { fx: 'dart', say: null };
      }
      st.x = x; st.sub = sub;
      const p = x.players[0];
      const visitsUsed = x.legs[0].visits.length;
      const route = currentCheckout(x);
      const succ = st.attempts.filter((a) => a.success).length;
      st.view = {
        big: String(p.remaining), bigLabel: `Ziel ${target}`, sub: `Versuch ${st.attempts.length + 1}${cfg.count ? ' / ' + cfg.count : ''} · Aufnahme ${Math.min(visitsUsed + 1, maxVisits)} / ${maxVisits}`,
        score: scoring ? st.attempts.reduce((a, q) => a + q.points, 0) : `${succ}/${st.attempts.length}`, scoreLabel: scoring ? 'Punkte' : 'Gecheckt',
        stats: [{ l: 'Quote', v: pct(succ, st.attempts.length) + '%' }],
        route, pad: 'x01', partial: x.visit ? x.visit.darts : [],
      };
      st.remaining = p.remaining;
      st.announce = (lang) => (lang === 'en' ? `You require ${p.remaining}` : `Noch ${p.remaining}`);
      st.result = this.resultOf(st, cfg);
      return st;
    },
    validate(st, ev) { return validateX01(st.x, ev); },
    needsCount(st, score) { return needsDartCount(st.x, score); },
    resultOf(st, cfg) {
      const succ = st.attempts.filter((a) => a.success);
      if (id === 'c121') {
        const high = succ.reduce((a, q) => Math.max(a, q.target), 0);
        return { score: high, text: high ? `Höchstes: ${high}` : 'Kein Checkout', detail: `${succ.length}/${st.attempts.length} gecheckt` };
      }
      if (scoring) {
        const pts = st.attempts.reduce((a, q) => a + q.points, 0);
        return { score: pts, text: `${pts} Punkte`, detail: `${succ.length}/${st.attempts.length} gecheckt` };
      }
      return { score: pct(succ.length, st.attempts.length), text: `${succ.length}/${st.attempts.length} (${pct(succ.length, st.attempts.length)} %)`, detail: succ.length ? `Ø ${(succ.reduce((a, q) => a + q.darts, 0) / succ.length).toFixed(1)} Darts pro Checkout` : '' };
    },
  };
}

const c121 = checkoutTraining({
  id: 'c121', name: '121 Checkout', icon: '121',
  desc: 'Starte bei 121 mit 9 Darts (3 Aufnahmen). Geschafft: nächstes Ziel +1. Nicht geschafft: zurück zum letzten geschafften Ziel (min. 121).',
  options: [{ key: 'count', label: 'Versuche', choices: [['10', '10'], ['20', '20'], ['30', '30']], def: '10' }],
  better: 'high',
  maxVisitsFor: () => 3,
  targetsFor(cfg, i, attempts) {
    if (i >= parseInt(cfg.count || '10', 10)) return null;
    if (!attempts || !attempts.length) return 121;
    const last = attempts[attempts.length - 1];
    if (last.success) return Math.min(170, last.target + 1);
    const lastOk = [...attempts].reverse().find((a) => a.success);
    let t = lastOk ? lastOk.target : 121;
    while (!isFinishable(t, 'double') && t > 121) t--;
    return t;
  },
});

const RANGES = { '2-40': [2, 40], '2-60': [2, 60], '61-100': [61, 100], '61-170': [61, 170], '101-170': [101, 170], '2-170': [2, 170] };
const randomCheckout = checkoutTraining({
  id: 'randomco', name: 'Zufalls-Checkout', icon: '?',
  desc: 'Zufällige Checkouts aus dem gewählten Bereich. Pro Ziel 1–3 Aufnahmen. Bogey-Zahlen werden übersprungen.',
  options: [
    { key: 'range', label: 'Bereich', choices: Object.keys(RANGES).map((k) => [k, k.replace('-', '–')]), def: '61-170' },
    { key: 'visits', label: 'Aufnahmen pro Ziel', choices: [['1', '1 (3 Darts)'], ['2', '2 (6 Darts)'], ['3', '3 (9 Darts)']], def: '1' },
    { key: 'count', label: 'Anzahl Ziele', choices: [['10', '10'], ['20', '20'], ['50', '50']], def: '10' },
  ],
  better: 'high',
  maxVisitsFor: (cfg) => parseInt(cfg.visits || '1', 10),
  targetsFor(cfg, i) {
    if (i >= parseInt(cfg.count || '10', 10)) return null;
    const [lo, hi] = RANGES[cfg.range || '61-170'];
    const rnd = seededRandom((cfg.seed || 1) + i * 7919);
    for (let k = 0; k < 200; k++) {
      const t = lo + Math.floor(rnd() * (hi - lo + 1));
      if (isFinishable(t, 'double')) return t;
    }
    return 40;
  },
});

const catch40 = checkoutTraining({
  id: 'catch40', name: 'Catch 40', icon: '40',
  desc: '40 Ziele von 61 bis 100, je 6 Darts. Punkte: Checkout mit 2 Darts = 3, mit 3 Darts = 2, mit 4–6 Darts = 1. Maximal 120.',
  options: [],
  better: 'high',
  maxVisitsFor: () => 2,
  targetsFor(cfg, i) { return i >= 40 ? null : 61 + i; },
  scoring: (a) => (!a.success ? 0 : a.darts <= 2 ? 3 : a.darts === 3 ? 2 : 1),
});

export const MODES = { atc, bobs27, c121, randomco: randomCheckout, doubles, scoring99, halveit: halveIt, shanghai, catch40 };
export const TRAININGS = [bobs27, c121, randomCheckout, doubles, scoring99, halveIt, shanghai, catch40];

export function betterOf(mode, cfg) {
  return typeof mode.better === 'function' ? mode.better(cfg) : mode.better;
}

/** Schlüssel für Highscores: Modus + relevante Optionen */
export function recordKey(mode, cfg) {
  const opts = (mode.options || []).filter((o) => o.key !== 'favs' && (!o.showIf || Object.entries(o.showIf).every(([k, v]) => cfg[k] === v)))
    .map((o) => `${o.key}=${cfg[o.key] ?? o.def}`);
  if (mode.id === 'doubles' && cfg.mode === 'fav') opts.push('favs=' + (cfg.favs || []).join('.'));
  return [mode.id, ...opts].join('|');
}

export function optionsLabel(mode, cfg) {
  return (mode.options || []).filter((o) => o.choices && (!o.showIf || Object.entries(o.showIf).every(([k, v]) => cfg[k] === v)))
    .map((o) => (o.choices.find((c) => c[0] === String(cfg[o.key] ?? o.def)) || [0, ''])[1]).join(' · ');
}
