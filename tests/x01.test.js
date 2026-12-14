import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { checkout, routeLabel, isFinishable, minDartsToFinish } from '../js/checkout.js';
import { newX01, reduceX01, addEvent, undo, validateX01, needsDartCount, x01PlayerStats, currentCheckout } from '../js/x01.js';
import { makeDart } from '../js/parser.js';

const co = (n, mode = 'double', d = 3) => routeLabel(checkout(n, mode, d));
const sumRoute = (r) => r.reduce((a, s) => a + s.value, 0);

describe('Checkout-Rechner', () => {
  test('Klassiker Double-Out', () => {
    assert.equal(co(170), 'T20 T20 Bull');
    assert.equal(co(167), 'T20 T19 Bull');
    assert.equal(co(160), 'T20 T20 D20');
    assert.equal(co(100), 'T20 D20');
    assert.equal(co(40), 'D20');
    assert.equal(co(32), 'D16');
    assert.equal(co(50), 'Bull');
    assert.equal(co(2), 'D1');
  });
  test('Bogey-Zahlen haben keinen Weg', () => {
    for (const n of [169, 168, 166, 165, 163, 162, 159]) assert.equal(checkout(n, 'double'), null, String(n));
    assert.equal(checkout(171, 'double'), null);
    assert.equal(checkout(1, 'double'), null);
  });
  test('Alle Wege summieren korrekt und enden auf Doppel', () => {
    for (let n = 2; n <= 170; n++) {
      const r = checkout(n, 'double');
      if (!r) continue;
      assert.equal(sumRoute(r), n);
      assert.equal(r[r.length - 1].mult, 2, `${n} endet nicht auf Doppel`);
    }
  });
  test('Begrenzte Dart-Anzahl', () => {
    assert.equal(checkout(100, 'double', 1), null);
    assert.equal(co(100, 'double', 2), 'T20 D20');
    assert.equal(checkout(120, 'double', 2), null);
  });
  test('Master-Out und Single-Out', () => {
    assert.equal(co(180, 'master'), 'T20 T20 T20');
    assert.equal(co(180, 'single'), 'T20 T20 T20');
    assert.equal(co(60, 'master'), 'T20');
    assert.equal(co(1, 'single'), '1');
    assert.equal(checkout(1, 'master'), null);
    assert.ok(isFinishable(177, 'master'));
    assert.equal(co(41), '9 D16');
  });
  test('minDartsToFinish', () => {
    assert.equal(minDartsToFinish(40), 1);
    assert.equal(minDartsToFinish(100), 2);
    assert.equal(minDartsToFinish(170), 3);
    assert.equal(minDartsToFinish(169), null);
  });
});

const P2 = [{ id: 'a', name: 'Anna' }, { id: 'b', name: 'Ben' }];

describe('X01 – Aufnahmen', () => {
  test('Score wird abgezogen, Spieler wechselt', () => {
    const g = newX01({ start: 501, players: P2 });
    let st = addEvent(g, { t: 'visit', score: 100 });
    assert.equal(st.players[0].remaining, 401);
    assert.equal(st.current, 1);
    st = addEvent(g, { t: 'visit', score: 180 });
    assert.equal(st.players[1].remaining, 321);
    assert.equal(st.current, 0);
  });
  test('Bust bei Überwerfen und Rest 1', () => {
    const g = newX01({ start: 101, players: [P2[0]] });
    addEvent(g, { t: 'visit', score: 60 }); // 41
    let st = addEvent(g, { t: 'visit', score: 45 }); // bust
    assert.equal(st.players[0].remaining, 41);
    assert.equal(st.last.visit.bust, true);
    st = addEvent(g, { t: 'visit', score: 40 }); // Rest 1 -> bust
    assert.equal(st.players[0].remaining, 41);
  });
  test('Checkout mit Dart-Anzahl, Leg und Match gewonnen', () => {
    const g = newX01({ start: 101, players: P2, legs: 2 });
    addEvent(g, { t: 'visit', score: 61 }); // A 40
    addEvent(g, { t: 'visit', score: 60 }); // B 41
    let st = reduceX01(g);
    assert.equal(needsDartCount(st, 40), true);
    st = addEvent(g, { t: 'visit', score: 40, darts: 1 });
    assert.equal(st.last.legWon, true);
    assert.equal(st.players[0].legs, 1);
    assert.equal(st.current, 1, 'Leg 2 beginnt mit Spieler B');
    assert.equal(st.players[0].remaining, 101);
    const stats = x01PlayerStats(st, 0);
    assert.equal(stats.bestLeg, 4);
    assert.equal(stats.highFinish, 40);
  });
  test('Ungültiges Finish wird abgelehnt', () => {
    const g = newX01({ start: 169, players: [P2[0]] });
    const st = reduceX01(g);
    assert.match(validateX01(st, { t: 'visit', score: 169 }), /nicht möglich/);
    const g2 = newX01({ start: 170, players: [P2[0]] });
    assert.equal(validateX01(reduceX01(g2), { t: 'visit', score: 170 }), null);
    assert.match(validateX01(reduceX01(g2), { t: 'visit', score: 170, darts: 2 }), /mindestens 3/);
  });
  test('Undo stellt alten Stand wieder her', () => {
    const g = newX01({ start: 501, players: P2 });
    addEvent(g, { t: 'visit', score: 100 });
    addEvent(g, { t: 'visit', score: 60 });
    const st = undo(g);
    assert.equal(st.players[1].remaining, 501);
    assert.equal(st.current, 1);
  });
  test('Sätze', () => {
    const g = newX01({ start: 101, players: P2, legs: 1, sets: 2 });
    addEvent(g, { t: 'visit', score: 61 });
    addEvent(g, { t: 'visit', score: 0 });
    let st = addEvent(g, { t: 'visit', score: 40, darts: 3 });
    assert.equal(st.last.setWon, true);
    assert.equal(st.players[0].sets, 1);
    assert.equal(st.finished, false);
  });
});

describe('X01 – Einzeldarts', () => {
  test('Drei Darts bilden eine Aufnahme', () => {
    const g = newX01({ start: 501, players: P2 });
    addEvent(g, { t: 'dart', dart: makeDart(3, 20) });
    let st = addEvent(g, { t: 'dart', dart: makeDart(1, 19) });
    assert.equal(st.current, 0);
    assert.equal(st.players[0].remaining, 422);
    assert.equal(routeLabel(currentCheckout(st)), '');
    st = addEvent(g, { t: 'dart', dart: makeDart(2, 5) });
    assert.equal(st.current, 1);
    assert.equal(st.legs[0].visits[0].score, 89);
  });
  test('Double-Out Bust mit Single-Finish', () => {
    const g = newX01({ start: 40, players: [P2[0]] });
    const st = addEvent(g, { t: 'dart', dart: makeDart(1, 20) });
    assert.equal(st.players[0].remaining, 20);
    const st2 = addEvent(g, { t: 'dart', dart: makeDart(1, 20) }); // 0 ohne Doppel -> bust
    assert.equal(st2.players[0].remaining, 40);
    assert.equal(st2.legs[0].visits[0].bust, true);
  });
  test('Checkout mit dem zweiten Dart', () => {
    const g = newX01({ start: 100, players: P2 });
    addEvent(g, { t: 'dart', dart: makeDart(3, 20) });
    const st = addEvent(g, { t: 'dart', dart: makeDart(2, 20) });
    assert.equal(st.finished, true);
    assert.equal(st.legs[0].visits[0].dartsThrown, 2);
    const s = x01PlayerStats(st, 0);
    assert.equal(s.doubles[20].att, 1);
    assert.equal(s.doubles[20].hit, 1);
  });
  test('Nächster beendet unvollständige Aufnahme', () => {
    const g = newX01({ start: 501, players: P2 });
    addEvent(g, { t: 'dart', dart: makeDart(3, 20) });
    const st = addEvent(g, { t: 'end' });
    assert.equal(st.current, 1);
    assert.equal(st.players[0].remaining, 441);
  });
  test('Bust-Befehl setzt Rest zurück', () => {
    const g = newX01({ start: 501, players: P2 });
    addEvent(g, { t: 'dart', dart: makeDart(3, 20) });
    const st = addEvent(g, { t: 'bust' });
    assert.equal(st.players[0].remaining, 501);
    assert.equal(st.current, 1);
  });
  test('Double-In', () => {
    const g = newX01({ start: 501, players: [P2[0]], inMode: 'double' });
    addEvent(g, { t: 'dart', dart: makeDart(3, 20) }); // zählt nicht
    addEvent(g, { t: 'dart', dart: makeDart(2, 10) }); // rein: 20
    const st = addEvent(g, { t: 'dart', dart: makeDart(3, 20) });
    assert.equal(st.players[0].remaining, 421);
  });
  test('Master-Out erlaubt Triple-Finish', () => {
    const g = newX01({ start: 60, players: [P2[0]], outMode: 'master' });
    const st = addEvent(g, { t: 'dart', dart: makeDart(3, 20) });
    assert.equal(st.finished, true);
  });
  test('Undo einzelner Dart', () => {
    const g = newX01({ start: 501, players: P2 });
    addEvent(g, { t: 'dart', dart: makeDart(3, 20) });
    addEvent(g, { t: 'dart', dart: makeDart(3, 20) });
    const st = undo(g);
    assert.equal(st.visit.darts.length, 1);
    assert.equal(st.players[0].remaining, 441);
  });
});

describe('X01 – Statistik', () => {
  test('Average und First 9', () => {
    const g = newX01({ start: 501, players: [P2[0]] });
    for (const s of [100, 140, 180, 60, 21]) addEvent(g, { t: 'visit', score: s });
    const st = reduceX01(g);
    const s = x01PlayerStats(st, 0);
    assert.equal(s.avg, 501 / 15 * 3);
    assert.equal(s.f9avg, 420 / 9 * 3);
    assert.equal(s.c180, 1);
    assert.equal(s.c140, 1);
    assert.equal(s.c100, 1);
  });
});
