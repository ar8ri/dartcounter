import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { sPlayer, sGame, sTraining, sSettings, sEvent } from '../js/sanitize.js';

const XSS = '"><img src=x onerror=alert(1)>';

describe('Import-Prüfung (manipulierte Backups)', () => {
  test('Spieler: Farbe und Name werden entschärft', () => {
    const p = sPlayer({ id: 'abc', name: XSS.repeat(5), color: XSS, order: '1;drop' });
    assert.equal(p.color, '#ffd200');
    assert.ok(p.name.length <= 40);
    assert.equal(p.order, 0);
    assert.equal(sPlayer({ id: '"><x' }).id, 'x');
    assert.equal(sPlayer({ name: 'ohne id' }), null);
    assert.equal(sPlayer(null), null);
  });
  test('Match: Zahlenfelder bleiben Zahlen', () => {
    const g = sGame({ id: 'g1', date: 5, config: { start: XSS, outMode: 'evil', legs: 1e9 }, winner: XSS,
      players: [{ id: 'p', name: 'A', points: XSS, c180: '<b>', doubles: { 20: { att: 5, hit: 99 }, '<x>': { att: 1 } }, heat: { '3-20': 4, 'x-1': 2, '3-99': 1 } }],
      events: [{ t: 'visit', score: 999 }, { t: 'eval', code: 'x' }, { t: 'dart', dart: { mult: 3, num: 25 } }] });
    assert.equal(g.config.start, 501);
    assert.equal(g.config.outMode, 'double');
    assert.equal(g.config.legs, 21);
    assert.equal(g.players[0].points, 0);
    assert.equal(g.players[0].c180, 0);
    assert.deepEqual(g.players[0].doubles, { 20: { att: 5, hit: 5 } });
    assert.deepEqual(g.players[0].heat, { '3-20': 4 });
    assert.deepEqual(g.events, [{ t: 'visit', score: 180, ts: 0 }]);
    assert.equal(g.winner, 'imgsrcxonerroralert1');
  });
  test('Match ohne Spieler wird verworfen', () => {
    assert.equal(sGame({ id: 'g', config: {}, players: [] }), null);
  });
  test('Training: unbekannter Modus wird verworfen, Texte gekürzt', () => {
    assert.equal(sTraining({ id: 't', mode: 'hack' }), null);
    const t = sTraining({ id: 't', mode: 'bobs27', label: XSS.repeat(10), result: { score: '1e9', text: 5 }, config: { favs: [16, 99, '<x>'], evil: { nested: 1 }, players: [{ id: 'p', name: 'A' }] } });
    assert.ok(t.label.length <= 120);
    assert.equal(t.result.score, 0);
    assert.equal(t.result.text, '5');
    assert.deepEqual(t.config.favs, [16]);
    assert.equal(t.config.evil, undefined);
  });
  test('Einstellungen: nur bekannte Schlüssel mit gültigen Werten', () => {
    const s = sSettings({ callerOn: 'yes', callerStyle: 'fr', volume: 5, confirmMs: 1500, __proto__x: 1, voiceEn: 'Daniel', evil: XSS });
    assert.deepEqual(s, { volume: 1, confirmMs: 1500, voiceEn: 'Daniel' });
  });
  test('Events', () => {
    assert.equal(sEvent({ t: 'darts', darts: [] }), null);
    assert.deepEqual(sEvent({ t: 'hits', n: 77 }), { t: 'hits', n: 9, ts: 0 });
  });
});
