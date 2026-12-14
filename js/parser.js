// =====================================================================
// Sprach-Parser für Steeldart-Eingaben (Deutsch, mit englischen Varianten)
// Reines ES-Modul ohne DOM-Abhängigkeiten -> in Node testbar.
// =====================================================================

/**
 * Ein Dart: { mult: 0|1|2|3, num: 0..20|25|null, value }
 *  - mult 0 = Miss (num 0, value 0)
 *  - num 25 = Bull (mult 1 = 25, mult 2 = 50)
 *  - num null = Multiplikator ohne Zahl ("Triple") -> Ziel wird vom Spielmodus ergänzt
 */

// ---------- Normalisierung ----------

export function normalize(text) {
  let s = String(text || '').toLowerCase();
  s = s.replace(/ß/g, 'ss')
    .replace(/[äÄ]/g, 'a').replace(/[öÖ]/g, 'o').replace(/[üÜ]/g, 'u')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
  // ae/oe/ue-Umschreibungen ("fuenf", "zurueck")
  s = s.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u');
  // "3x20" / "3 x 20" / "3×20"
  s = s.replace(/\b([123])\s*[x×]\s*(\d{1,2})\b/g, (m, a, b) =>
    `${a === '3' ? 'triple' : a === '2' ? 'double' : 'single'} ${b}`);
  s = s.replace(/[’'`´]/g, '');                  // "bull's eye" -> "bulls eye"
  s = s.replace(/[.,;:!?\/\\()\[\]"+&_–—-]/g, ' ');  // Satzzeichen, Bindestriche
  s = s.replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2'); // "t20" -> "t 20"
  return s.replace(/\s+/g, ' ').trim();
}

// ---------- Zahlwörter ----------

const DE_UNITS = {
  null: 0, ein: 1, eins: 1, eine: 1, einen: 1, einer: 1, einem: 1, zwei: 2, zwo: 2, drei: 3, vier: 4,
  funf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwolf: 12,
  dreizehn: 13, vierzehn: 14, funfzehn: 15, sechzehn: 16, siebzehn: 17,
  achtzehn: 18, neunzehn: 19,
};
const DE_TENS = {
  zwanzig: 20, dreissig: 30, dreizig: 30, vierzig: 40, funfzig: 50, sechzig: 60,
  siebzig: 70, achtzig: 80, neunzig: 90,
};
// Einerstellen in Komposita ("einundzwanzig", "siebenundsiebzig")
const DE_UNIT_PREFIX = {
  ein: 1, eins: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, funf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9,
};

function parseDeBelow100(w) {
  if (w === '') return null;
  if (w in DE_UNITS) return DE_UNITS[w];
  if (w in DE_TENS) return DE_TENS[w];
  const i = w.indexOf('und');
  if (i > 0) {
    const u = DE_UNIT_PREFIX[w.slice(0, i)];
    const t = DE_TENS[w.slice(i + 3)];
    if (u !== undefined && t !== undefined) return t + u;
  }
  return null;
}

/** Ein einzelnes deutsches Zahlwort (auch Kompositum) -> Zahl oder null. */
export function parseGermanNumberWord(w) {
  if (!w) return null;
  const h = w.indexOf('hundert');
  if (h >= 0) {
    const left = w.slice(0, h);
    let rest = w.slice(h + 7);
    let mult;
    if (left === '' || left === 'ein' || left === 'eins') mult = 1;
    else mult = DE_UNIT_PREFIX[left];
    if (mult === undefined) return null;
    if (rest === '') return mult * 100;
    if (rest.startsWith('und')) rest = rest.slice(3);
    const r = parseDeBelow100(rest);
    return r === null ? null : mult * 100 + r;
  }
  return parseDeBelow100(w);
}

const EN_NUM = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fourty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

// ---------- Vokabular ----------

const MULT_WORDS = {
  // Triple
  triple: 3, tripple: 3, tripel: 3, trippel: 3, treble: 3, trebble: 3, tripl: 3, triplet: 3,
  dreifach: 3, dreifache: 3, dreifachen: 3, dreifacher: 3, dreifaches: 3, t: 3, tee: 3, te: 3,
  // Double
  double: 2, dobble: 2, dabbel: 2, dabel: 2, dubble: 2, doppel: 2, dopple: 2, doppelt: 2, doppelte: 2,
  doppelten: 2, doppelter: 2, doppeltes: 2, d: 2, de: 2, dee: 2,
  // Single
  single: 1, singel: 1, singl: 1, einfach: 1, einfache: 1, einfachen: 1, einfacher: 1, einzel: 1,
  einzelne: 1, s: 1,
};
// Präfixe für zusammengeschriebene Wörter ("doppelzwanzig", "triplebull")
const MULT_PREFIXES = Object.keys(MULT_WORDS).filter((w) => w.length >= 5).sort((a, b) => b.length - a.length);

const BULL_WORDS = { bull: 'bull', bully: 'bull', bul: 'bull', bulle: 'bull', bullseye: 'bullseye', bulleye: 'bullseye', bullsey: 'bullseye', bullsai: 'bullseye' };
const MISS_WORDS = new Set(['daneben', 'miss', 'mis', 'vorbei', 'fehlwurf', 'fehl', 'ausserhalb', 'missed']);
const ZERO_WORDS = new Set(['nix', 'zero']); // als Zahl 0
const SPECIAL_DARTS = { tops: { mult: 2, num: 20 }, top: { mult: 2, num: 20 }, madhouse: { mult: 2, num: 1 } };
const HIT_WORDS = new Set(['treffer', 'getroffen', 'hits', 'hit', 'drin']);
const DART_WORDS = new Set(['darts', 'dart', 'pfeile', 'pfeil', 'pfeilen', 'darten']);
const NEG_WORDS = new Set(['kein', 'keine', 'keinen', 'keiner', 'no', 'nicht', 'nichts']);
const SCORE_WORDS = new Set(['score', 'punkte', 'punkt', 'scores']);
const ORDINALS = { erste: 1, ersten: 1, erster: 1, zweite: 2, zweiten: 2, zweiter: 2, dritte: 3, dritten: 3, dritter: 3, first: 1, second: 2, third: 3 };
const FILLERS = new Set(['und', 'dann', 'noch', 'bitte', 'mit', 'dem', 'den', 'der', 'die', 'das', 'im', 'and', 'with', 'also', 'so', 'mal', 'hier', 'jetzt', 'geworfen', 'gesamt', 'insgesamt', 'ah', 'ahm', 'ahh', 'hm', 'hmm', 'ok', 'okay', 'ach']);

const COMMAND_WORDS = {
  undo: ['zuruck', 'ruckgangig', 'undo', 'zurucknehmen', 'zurucksetzen', 'korrektur', 'back', 'retour', 'ruckgang'],
  wrong: ['falsch', 'nein', 'stopp', 'stop', 'abbrechen', 'verwerfen', 'wrong', 'quatsch', 'no'],
  confirm: ['ja', 'passt', 'richtig', 'korrekt', 'stimmt', 'bestatigt', 'bestatigen', 'yes', 'genau'],
  bust: ['bust', 'bast', 'busst', 'bus', 'basst', 'uberworfen', 'uberwurf', 'uberworfn', 'uberworfen'],
  next: ['nachster', 'nachste', 'nachsten', 'weiter', 'next', 'wechsel', 'wechseln', 'fertig'],
  pause: ['pause', 'pausieren', 'pausiere', 'anhalten', 'unterbrechen'],
  resume: ['fortsetzen', 'fortfahren', 'resume', 'los', 'weitermachen', 'weiterspielen'],
};
const COMMAND_LOOKUP = {};
for (const [cmd, words] of Object.entries(COMMAND_WORDS)) for (const w of words) COMMAND_LOOKUP[w] ??= cmd;
// Zusatzwörter, die nur in Befehlen erlaubt sind
const COMMAND_FILLERS = new Set(['mach', 'machen', 'spieler', 'spielerin', 'player', 'gehts', 'geht', 'es', 'spiel', 'game', 'letzte', 'letzten', 'letzter', 'eingabe', 'wurf', 'aufnahme', 'das', 'war', 'ist', 'player']);

// ---------- Tokenizer ----------

function splitCompound(word) {
  // "doppelzwanzig" -> ["doppel","zwanzig"], "triplebull" -> ["triple","bull"]
  for (const p of MULT_PREFIXES) {
    if (word.length > p.length && word.startsWith(p)) {
      const rest = word.slice(p.length);
      if (parseGermanNumberWord(rest) !== null || rest in BULL_WORDS || rest in EN_NUM
        || rest === 'bulls' || /^\d+$/.test(rest)) return [p, rest];
    }
  }
  return null;
}

/**
 * Wandelt normalisierten Text in Tokens um.
 * Token-Typen: NUM, MULT, BULL, MISS, HITS, DARTS, NEG, SCORE, ORD, CMD, FILLER, HUNDRED, UNKNOWN
 */
export function tokenize(text) {
  const words = normalize(text).split(' ').filter(Boolean);
  const queue = [...words];
  const out = [];
  while (queue.length) {
    const w = queue.shift();
    if (/^\d+$/.test(w)) { out.push({ t: 'NUM', v: parseInt(w, 10), src: 'digit', raw: w }); continue; }
    if (w in SPECIAL_DARTS) { out.push({ t: 'SPECIAL', v: SPECIAL_DARTS[w], raw: w }); continue; }
    if (w in MULT_WORDS) { out.push({ t: 'MULT', v: MULT_WORDS[w], raw: w }); continue; }
    if (w in BULL_WORDS) { out.push({ t: 'BULL', v: BULL_WORDS[w], raw: w }); continue; }
    if (w === 'bulls') {
      if (queue[0] === 'eye' || queue[0] === 'ei' || queue[0] === 'ey' || queue[0] === 'i') { queue.shift(); out.push({ t: 'BULL', v: 'bullseye', raw: 'bulls eye' }); }
      else out.push({ t: 'BULL', v: 'bull', raw: w });
      continue;
    }
    if (w === 'bull' && (queue[0] === 'eye' || queue[0] === 'ei')) { queue.shift(); out.push({ t: 'BULL', v: 'bullseye', raw: 'bull eye' }); continue; }
    if (MISS_WORDS.has(w)) { out.push({ t: 'MISS', raw: w }); continue; }
    if (ZERO_WORDS.has(w)) { out.push({ t: 'NUM', v: 0, src: 'word', raw: w }); continue; }
    if (HIT_WORDS.has(w)) { out.push({ t: 'HITS', raw: w }); continue; }
    if (DART_WORDS.has(w)) { out.push({ t: 'DARTS', raw: w }); continue; }
    if (SCORE_WORDS.has(w)) { out.push({ t: 'SCORE', raw: w }); continue; }
    if (w in ORDINALS) { out.push({ t: 'ORD', v: ORDINALS[w], raw: w }); continue; }
    if (w === 'hundert' || w === 'hundred') { out.push({ t: 'HUNDRED', raw: w }); continue; }
    if (w in EN_NUM) { out.push({ t: 'NUM', v: EN_NUM[w], src: 'en', raw: w }); continue; }
    const n = parseGermanNumberWord(w);
    if (n !== null) {
      // "null" kann Miss oder 0 bedeuten -> als Zahl 0
      out.push({ t: 'NUM', v: n, src: 'word', raw: w });
      continue;
    }
    if (NEG_WORDS.has(w)) { out.push({ t: 'NEG', raw: w }); continue; }
    if (w in COMMAND_LOOKUP) { out.push({ t: 'CMD', v: COMMAND_LOOKUP[w], raw: w }); continue; }
    if (FILLERS.has(w)) { out.push({ t: 'FILLER', raw: w }); continue; }
    if (COMMAND_FILLERS.has(w)) { out.push({ t: 'CFILLER', raw: w }); continue; }
    const parts = splitCompound(w);
    if (parts) { queue.unshift(...parts); continue; }
    out.push({ t: 'UNKNOWN', raw: w });
  }
  return mergeNumbers(out);
}

// "hundert achtzig", "ein hundert und vierzig", "one hundred and eighty", "twenty five"
function mergeNumbers(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.t === 'HUNDRED') {
      let base = 100;
      const prev = out[out.length - 1];
      if (prev && prev.t === 'NUM' && prev.v >= 1 && prev.v <= 9 && prev.src !== 'digit') { base = prev.v * 100; out.pop(); }
      let j = i + 1;
      if (tokens[j] && tokens[j].t === 'FILLER' && (tokens[j].raw === 'und' || tokens[j].raw === 'and')) j++;
      let val = base;
      if (tokens[j] && tokens[j].t === 'NUM' && tokens[j].v < 100) {
        val += tokens[j].v; i = j;
        // englisch: "one hundred and twenty five"
        if (tokens[j].src === 'en' && tokens[j].v >= 20 && tokens[j].v % 10 === 0 && tokens[j + 1]?.t === 'NUM' && tokens[j + 1].src === 'en' && tokens[j + 1].v < 10) { val += tokens[j + 1].v; i = j + 1; }
      }
      out.push({ t: 'NUM', v: val, src: 'word', raw: 'hundert' });
      continue;
    }
    // "100 80" / "hundert 80" (Safari trennt manchmal) -> 180
    const prev = out[out.length - 1];
    if (tk.t === 'NUM' && prev && prev.t === 'NUM' && prev.v === 100 && tk.v > 0 && tk.v < 100 && prev.raw === 'hundert') {
      prev.v += tk.v; continue;
    }
    // Englisch: "twenty five"
    if (tk.t === 'NUM' && tk.src === 'en' && prev && prev.t === 'NUM' && prev.src === 'en' && prev.v >= 20 && prev.v < 100 && prev.v % 10 === 0 && tk.v < 10 && tk.v > 0) {
      prev.v += tk.v; continue;
    }
    out.push({ ...tk });
  }
  return out;
}

// ---------- Dart-Helfer ----------

export function makeDart(mult, num) {
  if (mult === 0 || num === 0) return { mult: 0, num: 0, value: 0 };
  if (num === null) return { mult, num: null, value: null };
  return { mult, num, value: mult * num };
}

export function isValidDart(d) {
  if (d.mult === 0) return true;
  if (d.num === null) return d.mult >= 1 && d.mult <= 3;
  if (d.num === 25) return d.mult === 1 || d.mult === 2;
  return d.num >= 1 && d.num <= 20 && d.mult >= 1 && d.mult <= 3;
}

export function dartLabel(d) {
  if (!d) return '';
  if (d.mult === 0) return 'Miss';
  if (d.num === null) return d.mult === 3 ? 'Triple' : d.mult === 2 ? 'Doppel' : 'Single';
  if (d.num === 25) return d.mult === 2 ? 'Bull' : '25';
  return (d.mult === 3 ? 'T' : d.mult === 2 ? 'D' : '') + d.num;
}

// Mit 3 Darts unmögliche Aufnahmen
const IMPOSSIBLE_VISITS = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
export function isPossibleVisitScore(n) {
  return Number.isInteger(n) && n >= 0 && n <= 180 && !IMPOSSIBLE_VISITS.has(n);
}

// "2019" -> [20, 19]  (Safari klebt Zahlen manchmal zusammen)
function splitGluedNumber(n) {
  const s = String(n);
  // nur bei eindeutig "verklebten" Zahlen: ab 4 Stellen oder 3 Stellen > 200
  if (s.length < 3 || (s.length === 3 && n <= 200)) return null;
  const ok = (x) => x === 25 || (x >= 1 && x <= 20);
  const res = [];
  let i = 0;
  while (i < s.length) {
    const two = parseInt(s.slice(i, i + 2), 10);
    const one = parseInt(s.slice(i, i + 1), 10);
    if (i + 2 <= s.length && s[i] !== '0' && ok(two)) { res.push(two); i += 2; }
    else if (ok(one)) { res.push(one); i += 1; }
    else return null;
  }
  return res.length >= 2 && res.length <= 3 ? res : null;
}

// ---------- Hauptfunktion ----------

/**
 * parse(text, ctx)
 * ctx.expect:
 *   'visit' (Standard, X01): einzelne Zahl = Aufnahme-Summe
 *   'dart'  : einzelne Zahl = ein Dart (laufende Aufnahme)
 *   'hits'  : einzelne Zahl = Anzahl Treffer (Training)
 *   'count' : einzelne Zahl 1-3 = Anzahl Darts (Checkout-Frage)
 * ctx.maxDarts: max. Darts in dieser Eingabe (Standard 3)
 * ctx.allowBareMult: "Triple" ohne Zahl erlaubt (Trainings mit festem Ziel)
 * ctx.maxHits: max. Treffer (Standard 3)
 *
 * Rückgabe: { ok:true, kind:'command'|'visit'|'darts'|'hits'|'count', ... }
 *        oder { ok:false, reason }
 */
export function parse(text, ctx = {}) {
  const expect = ctx.expect || 'visit';
  const maxDarts = ctx.maxDarts ?? 3;
  const maxHits = ctx.maxHits ?? 3;
  const raw = String(text || '').trim();
  if (!raw) return fail('leer');
  const tokens = tokenize(raw);
  if (!tokens.length) return fail('leer');

  if (tokens.some((t) => t.t === 'UNKNOWN')) {
    return fail('unbekannte Wörter: ' + tokens.filter((t) => t.t === 'UNKNOWN').map((t) => t.raw).join(' '));
  }

  const core = tokens.filter((t) => t.t !== 'FILLER');
  if (!core.length) {
    if (tokens.some((t) => t.raw === 'ok' || t.raw === 'okay')) return { ok: true, kind: 'command', command: 'confirm', text: raw };
    return fail('nur Füllwörter');
  }

  // --- Befehle ---
  const cmds = core.filter((t) => t.t === 'CMD');
  if (cmds.length) {
    const others = core.filter((t) => t.t !== 'CMD' && t.t !== 'CFILLER');
    const distinct = [...new Set(cmds.map((t) => t.v))];
    // "kein Score" ist kein Befehl; "nein"/"no" sind NEG+CMD-Doppeldeutig -> unten
    if (!others.length) {
      if (distinct.length === 1) return { ok: true, kind: 'command', command: distinct[0], text: raw };
      // "nein, zurück" -> zurück gewinnt; "stopp pause" -> pause
      const prio = ['undo', 'pause', 'resume', 'bust', 'next', 'wrong', 'confirm'];
      const best = prio.find((p) => distinct.includes(p));
      if (distinct.length === 2 && distinct.includes('wrong')) return { ok: true, kind: 'command', command: best, text: raw };
      return fail('mehrdeutiger Befehl');
    }
    // "bust" zusammen mit Darts? -> nicht erlaubt
    return fail('Befehl mit zusätzlichen Wörtern');
  }
  if (core.some((t) => t.t === 'CFILLER')) return fail('unbekannte Wortfolge');

  // --- "nichts" allein -> 0 ---
  if (core.length === 1 && core[0].t === 'NEG' && core[0].raw === 'nichts') {
    if (expect === 'hits') return hitsResult(0, raw);
    if (expect === 'dart') return dartsResult([makeDart(0, 0)], raw);
    return { ok: true, kind: 'visit', score: 0, text: raw };
  }
  // --- "kein Score" / "no score" / "keine Punkte" -> Aufnahme 0 ---
  if (core.length === 2 && core[0].t === 'NEG' && core[1].t === 'SCORE') {
    return expect === 'hits' ? hitsResult(0, raw) : { ok: true, kind: 'visit', score: 0, text: raw };
  }

  // --- Treffer: "2 Treffer", "kein Treffer", "einen Treffer" ---
  if (core.some((t) => t.t === 'HITS')) {
    if (core.length === 2 && core[1].t === 'HITS') {
      if (core[0].t === 'NUM' && core[0].v >= 0 && core[0].v <= maxHits) return hitsResult(core[0].v, raw);
      if (core[0].t === 'NEG') return hitsResult(0, raw);
    }
    if (core.length === 1) return hitsResult(1, raw); // "Treffer"
    return fail('ungültige Treffer-Angabe');
  }

  // --- Dart-Anzahl: "mit 2 Darts", "zwei Darts", "mit dem dritten (Dart)" ---
  if (core.some((t) => t.t === 'DARTS') || core.some((t) => t.t === 'ORD')) {
    const num = core.find((t) => t.t === 'NUM' || t.t === 'ORD');
    const rest = core.filter((t) => t !== num && t.t !== 'DARTS');
    if (num && !rest.length && num.v >= 1 && num.v <= 3) return { ok: true, kind: 'count', count: num.v, text: raw };
    return fail('ungültige Dart-Anzahl');
  }

  // --- "Punkte"/"Score" nur nach einer einzelnen Zahl erlaubt: "85 Punkte" ---
  let c = core;
  if (c.length === 2 && c[0].t === 'NUM' && c[1].t === 'SCORE') c = [c[0]];
  if (c.some((t) => t.t === 'SCORE' || t.t === 'NEG')) return fail('ungültige Wortfolge');

  // --- Einzelne Zahl: Bedeutung hängt vom Kontext ab ---
  if (c.length === 1 && c[0].t === 'NUM') {
    const n = c[0].v;
    switch (expect) {
      case 'count':
        if (n >= 1 && n <= 3) return { ok: true, kind: 'count', count: n, text: raw };
        return fail('Dart-Anzahl muss 1–3 sein');
      case 'hits':
        if (n >= 0 && n <= maxHits) return hitsResult(n, raw);
        return fail('Treffer außerhalb 0–' + maxHits);
      case 'dart': {
        if (n === 50) return dartsResult([makeDart(2, 25)], raw);
        if (n === 0 || n === 25 || (n >= 1 && n <= 20)) return dartsResult([makeDart(1, n)], raw);
        // Zusammengeklebte Zahlen "2019"
        const split = splitGluedNumber(n);
        if (split && split.length <= maxDarts) return dartsResult(split.map((x) => makeDart(1, x)), raw);
        return fail('kein gültiger Einzeldart');
      }
      case 'visit':
      default:
        if (isPossibleVisitScore(n)) return { ok: true, kind: 'visit', score: n, text: raw };
        if (n > 180) {
          const split = splitGluedNumber(n);
          if (split) return dartsResult(split.map((x) => makeDart(1, x)), raw);
        }
        return fail(n > 180 ? 'mehr als 180' : `${n} ist mit 3 Darts nicht möglich`);
    }
  }

  // --- Dart-Liste ---
  const darts = [];
  for (let i = 0; i < c.length; i++) {
    const tk = c[i];
    const next = c[i + 1];
    if (tk.t === 'MULT') {
      if (next && next.t === 'NUM') {
        // "Triple 2019" -> T20, 19
        let nums = [next.v];
        if (!(next.v === 25 || (next.v >= 0 && next.v <= 20))) {
          const split = splitGluedNumber(next.v);
          if (!split) return fail(`ungültiges Feld ${next.v}`);
          nums = split;
        }
        if (nums[0] === 0) return fail('ungültiges Feld 0');
        darts.push(makeDart(tk.v, nums[0]));
        for (const x of nums.slice(1)) darts.push(makeDart(1, x));
        i++;
        continue;
      }
      if (next && next.t === 'BULL') {
        // "Single Bull" = 25, "Doppel Bull" = 50, "Triple Bull" ungültig
        if (tk.v === 3) return fail('Triple Bull gibt es nicht');
        darts.push(makeDart(tk.v, 25));
        i++;
        continue;
      }
      if (next && next.t === 'SPECIAL' && next.v.mult === tk.v) continue; // "Double Tops"
      if (next && next.t === 'MULT' && tk.v === next.v && !ctx.allowBareMult) continue; // Doppelung "Doppel doppel 16" (Erkennungsfehler)
      // Multiplikator ohne Zahl
      if (!ctx.allowBareMult) return fail('Multiplikator ohne Zahl');
      darts.push(makeDart(tk.v, null));
      continue;
    }
    if (tk.t === 'SPECIAL') { darts.push(makeDart(tk.v.mult, tk.v.num)); continue; }
    if (tk.t === 'BULL') { darts.push(tk.v === 'bullseye' ? makeDart(2, 25) : makeDart(1, 25)); continue; }
    if (tk.t === 'MISS') { darts.push(makeDart(0, 0)); continue; }
    if (tk.t === 'NUM') {
      const n = tk.v;
      if (n === 0 || n === 25 || (n >= 1 && n <= 20)) { darts.push(makeDart(1, n)); continue; }
      if (n === 50) { darts.push(makeDart(2, 25)); continue; }
      const split = splitGluedNumber(n);
      if (split) { for (const x of split) darts.push(makeDart(1, x)); continue; }
      return fail(`ungültiges Feld ${n}`);
    }
    return fail('unerwartetes Wort ' + tk.raw);
  }
  if (!darts.length) return fail('keine Darts');
  if (darts.length > maxDarts) return fail(`zu viele Darts (${darts.length})`);
  if (!darts.every(isValidDart)) return fail('ungültiger Dart');

  // Im Treffer-Kontext: "daneben" allein -> 0 Treffer
  if (expect === 'hits' && darts.length === 1 && darts[0].mult === 0) return hitsResult(0, raw);

  return dartsResult(darts, raw);
}

function fail(reason) { return { ok: false, reason }; }
function hitsResult(n, text) { return { ok: true, kind: 'hits', hits: n, text }; }
function dartsResult(darts, text) {
  const total = darts.every((d) => d.value !== null) ? darts.reduce((a, d) => a + d.value, 0) : null;
  return { ok: true, kind: 'darts', darts, total, text };
}

/** Anzeige-Text für ein Parse-Ergebnis */
export function describe(res) {
  if (!res || !res.ok) return '';
  switch (res.kind) {
    case 'command': return ({ undo: 'Zurück', wrong: 'Falsch', confirm: 'OK', bust: 'Bust', next: 'Nächster', pause: 'Pause', resume: 'Weiter' })[res.command];
    case 'visit': return String(res.score);
    case 'hits': return `${res.hits} Treffer`;
    case 'count': return `${res.count} Dart${res.count > 1 ? 's' : ''}`;
    case 'darts': return res.darts.map(dartLabel).join(' · ') + (res.darts.length > 1 && res.total !== null ? ` = ${res.total}` : '');
    default: return '';
  }
}
