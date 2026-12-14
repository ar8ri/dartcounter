import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { MODES, recordKey } from '../js/modes/trainings.js';
import { makeDart, parse } from '../js/parser.js';

const play = (id, config, events) => MODES[id].reduce({ type: id, config: { players: [{ name: 'A' }], ...config }, events });

describe("Bob's 27", () => {
  test('Treffer und Fehlwürfe', () => {
    let st = play('bobs27', {}, [{ t: 'hits', n: 1 }]); // D1 +2
    assert.equal(st.score, 29);
    st = play('bobs27', {}, [{ t: 'hits', n: 1 }, { t: 'hits', n: 0 }]); // D2 -4
    assert.equal(st.score, 25);
    assert.equal(st.view.big, 'D3');
  });
  test('Darts statt Treffer, auch "Doppel" ohne Zahl', () => {
    const r = parse('Doppel, daneben, Doppel', { expect: 'hits', allowBareMult: true });
    const st = play('bobs27', {}, [{ t: 'darts', darts: r.darts }]);
    assert.equal(st.score, 31);
  });
  test('Ende bei unter 0', () => {
    const ev = Array(6).fill({ t: 'hits', n: 0 });
    const st = play('bobs27', {}, ev);
    assert.equal(st.done, true);
    assert.ok(st.score < 0);
  });
});

describe('Around the Clock', () => {
  test('Mehrspieler, Treffer bewegen weiter', () => {
    const st = play('atc', { players: [{ name: 'A' }, { name: 'B' }] }, [{ t: 'hits', n: 2 }, { t: 'hits', n: 1 }]);
    assert.equal(st.players[0].pos, 2);
    assert.equal(st.players[1].pos, 1);
    assert.equal(st.current, 0);
  });
  test('Doppel-Variante zählt nur Doppel', () => {
    const st = play('atc', { variant: 'double' }, [{ t: 'darts', darts: [makeDart(1, 1), makeDart(2, 1), makeDart(2, 2)] }]);
    assert.equal(st.players[0].pos, 2);
  });
  test('Komplettdurchlauf', () => {
    const st = play('atc', {}, Array(7).fill({ t: 'hits', n: 3 }));
    assert.equal(st.done, true);
    assert.equal(st.result.score, 21);
  });
});

describe('Halve-It', () => {
  test('Halbieren bei 0', () => {
    const st = play('halveit', {}, [{ t: 'score', score: 30 }, { t: 'score', score: 0 }]);
    assert.equal(st.score, 35);
  });
  test('Nur passende Darts zählen', () => {
    const st = play('halveit', {}, [{ t: 'darts', darts: [makeDart(3, 15), makeDart(1, 20), makeDart(1, 15)] }]);
    assert.equal(st.score, 40 + 60);
  });
});

describe('Shanghai', () => {
  test('Shanghai beendet sofort', () => {
    const r = parse('Single, Doppel, Triple', { expect: 'visit', allowBareMult: true });
    const st = play('shanghai', {}, [{ t: 'darts', darts: r.darts }]);
    assert.equal(st.done, true);
    assert.equal(st.shanghai, true);
    assert.equal(st.score, 6);
  });
});

describe('99 Darts', () => {
  test('Summe und Ende nach 33 Aufnahmen', () => {
    const st = play('scoring99', {}, Array(33).fill({ t: 'score', score: 60 }));
    assert.equal(st.done, true);
    assert.equal(st.total, 1980);
  });
  test('Einzeldarts werden zu Aufnahmen gepuffert', () => {
    const st = play('scoring99', {}, [{ t: 'darts', darts: [makeDart(3, 20)] }, { t: 'darts', darts: [makeDart(1, 20), makeDart(1, 5)] }]);
    assert.equal(st.total, 85);
    assert.equal(st.visits, 1);
  });
});

describe('121 Checkout', () => {
  test('Erfolg erhöht das Ziel', () => {
    const st = play('c121', { count: '10' }, [{ t: 'visit', score: 81 }, { t: 'visit', score: 40, darts: 1 }]);
    assert.equal(st.attempts[0].success, true);
    assert.equal(st.attempts[0].darts, 4);
    assert.equal(st.remaining, 122);
  });
  test('Fehlschlag nach 3 Aufnahmen', () => {
    const st = play('c121', {}, [{ t: 'visit', score: 0 }, { t: 'visit', score: 0 }, { t: 'visit', score: 0 }]);
    assert.equal(st.attempts[0].success, false);
    assert.equal(st.remaining, 121);
  });
});

describe('Catch 40', () => {
  test('Punkte nach Dart-Anzahl', () => {
    const st = play('catch40', {}, [{ t: 'dart', dart: makeDart(1, 25) }, { t: 'dart', dart: makeDart(2, 18) }]);
    assert.equal(st.attempts[0].points, 3);
    assert.equal(st.remaining, 62);
  });
});

describe('Zufalls-Checkout', () => {
  test('Ziele im Bereich und reproduzierbar', () => {
    const a = play('randomco', { range: '2-40', seed: 42 }, []);
    const b = play('randomco', { range: '2-40', seed: 42 }, []);
    assert.equal(a.remaining, b.remaining);
    assert.ok(a.remaining >= 2 && a.remaining <= 40);
  });
  test('recordKey', () => {
    assert.equal(recordKey(MODES.randomco, { range: '2-40', visits: '1', count: '10' }), 'randomco|range=2-40|visits=1|count=10');
  });
});

describe('Doppel-Training', () => {
  test('Rundgang per Einzeldart', () => {
    const st = play('doubles', { mode: 'round' }, [{ t: 'darts', darts: [makeDart(2, 1), makeDart(1, 2), makeDart(2, 2)] }]);
    assert.equal(st.idx, 2);
    assert.equal(st.doubles[1].hit, 1);
    assert.equal(st.doubles[2].att, 2);
  });
  test('Lieblingsdoppel Quote', () => {
    const st = play('doubles', { mode: 'fav', favs: [16], visits: '3' }, [{ t: 'hits', n: 1 }, { t: 'hits', n: 2 }, { t: 'hits', n: 0 }]);
    assert.equal(st.done, true);
    assert.equal(st.result.score, 33);
  });
});
