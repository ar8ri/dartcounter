// Tests für den Erkennungs-Manager mit einer simulierten webkitSpeechRecognition
import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const instances = [];
class FakeRecognition {
  constructor() { instances.push(this); this.started = false; }
  start() { if (this.started) { const e = new Error('busy'); e.name = 'InvalidStateError'; throw e; } this.started = true; setTimeout(() => this.onstart?.(), 0); }
  abort() { if (!this.started) return; this.started = false; setTimeout(() => this.onend?.(), 0); }
  stop() { this.abort(); }
  // Hilfen für Tests
  emit(list) {
    // list: [[text, isFinal], ...]
    const results = list.map(([t, fin]) => Object.assign([{ transcript: t }], { isFinal: fin }));
    this.onresult?.({ results, resultIndex: 0 });
  }
  end() { this.started = false; this.onend?.(); }
}
globalThis.window = { webkitSpeechRecognition: FakeRecognition };
const { SpeechInput, MIC_STATES } = await import('../js/speech.js');

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

describe('SpeechInput', () => {
  beforeEach(() => { instances.length = 0; });

  test('startet und meldet "listening"', async () => {
    const states = [];
    const s = new SpeechInput({ onState: (x) => states.push(x) });
    s.start();
    await tick();
    assert.equal(s.state, MIC_STATES.LISTENING);
    assert.deepEqual(states, ['starting', 'listening']);
    s.stop();
  });

  test('startet automatisch neu, wenn Safari die Erkennung beendet', async () => {
    const s = new SpeechInput({});
    s.start();
    await tick();
    instances[0].lastStartFake = true;
    s.lastStart = Date.now() - 5000; // lief lange genug
    instances[0].end();
    await tick(200);
    assert.equal(instances.length, 2, 'neue Instanz gestartet');
    assert.equal(s.state, MIC_STATES.LISTENING);
    s.stop();
  });

  test('kein Neustart nach stop()', async () => {
    const s = new SpeechInput({});
    s.start();
    await tick();
    s.stop();
    await tick(300);
    assert.equal(instances.length, 1);
    assert.equal(s.state, MIC_STATES.OFF);
  });

  test('pausiert während der Caller spricht und setzt danach fort', async () => {
    const s = new SpeechInput({});
    s.start();
    await tick();
    const resume = s.pause();
    assert.equal(s.state, MIC_STATES.PAUSED);
    await tick(300);
    assert.equal(instances.length, 1, 'kein Neustart während Pause');
    resume();
    await tick(400);
    assert.equal(instances.length, 2);
    assert.equal(s.state, MIC_STATES.LISTENING);
    s.stop();
  });

  test('finale Ergebnisse werden weitergereicht, gültige leeren den Puffer', async () => {
    const got = [];
    const s = new SpeechInput({ onPhrase: (t) => { got.push(t); return t === '180'; } });
    s.start();
    await tick();
    instances[0].emit([['180', true]]);
    assert.deepEqual(got, ['180']);
    await tick(300);
    assert.equal(instances.length, 2, 'nach gültiger Eingabe neu gestartet (Puffer geleert)');
    s.stop();
  });

  test('iOS: Zwischenergebnis ohne "final" wird nach kurzer Stille übernommen', async () => {
    const got = [];
    const s = new SpeechInput({ onPhrase: (t) => { got.push(t); return true; } });
    s.interimDelay = 50;
    s.start();
    await tick();
    instances[0].emit([['Triple', false]]);
    instances[0].emit([['Triple 20', false]]);
    await tick(20);
    assert.deepEqual(got, [], 'noch nicht übernommen');
    await tick(80);
    assert.deepEqual(got, ['Triple 20']);
    s.stop();
  });

  test('ignoriert Ergebnisse während Pause', async () => {
    const got = [];
    const s = new SpeechInput({ onPhrase: (t) => { got.push(t); return true; } });
    s.start();
    await tick();
    const rec = instances[0];
    const onresult = rec.onresult;
    s.pause();
    onresult?.({ results: [Object.assign([{ transcript: 'one hundred and eighty' }], { isFinal: true })] });
    assert.deepEqual(got, []);
    s.stop();
  });

  test('"not-allowed" beim ersten Start = verweigert', async () => {
    const s = new SpeechInput({});
    s.start();
    s.everStarted = false;
    instances[0].onerror({ error: 'not-allowed' });
    assert.equal(s.state, MIC_STATES.DENIED);
    s.stop();
  });

  test('"not-allowed" bei späterem Neustart = Tippen nötig', async () => {
    const s = new SpeechInput({});
    s.start();
    await tick();
    instances[0].onerror({ error: 'not-allowed' });
    assert.equal(s.state, MIC_STATES.NEEDS_TAP);
    s.stop();
  });
});
