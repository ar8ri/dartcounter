import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { keyFromFilename, allPhrases, scoreWords } from '../js/soundpack.js';
import { Caller, englishNumber, voiceScore } from '../js/caller.js';

describe('Sound-Pack Dateinamen', () => {
  test('Zuordnung', () => {
    assert.equal(keyFromFilename('180.mp3'), 's180');
    assert.equal(keyFromFilename('0.m4a'), 's0');
    assert.equal(keyFromFilename('No Score.mp3'), 's0');
    assert.equal(keyFromFilename('Game Shot.wav'), 'game_shot');
    assert.equal(keyFromFilename('game-shot-match.mp3'), 'game_shot_match');
    assert.equal(keyFromFilename('you_require.mp3'), 'you_require');
    assert.equal(keyFromFilename('179.mp3'), null, 'unmöglicher Score');
    assert.equal(keyFromFilename('urlaub.mp3'), null);
  });
  test('Phrasenliste vollständig und ohne Doppelte', () => {
    const p = allPhrases();
    assert.equal(new Set(p.map((x) => x.key)).size, p.length);
    assert.ok(p.some((x) => x.key === 's180'));
    assert.equal(p.filter((x) => x.key.startsWith('s')).length, 172);
    assert.equal(p[0].key, 'game_on');
    assert.equal(p[1].key, 's180');
  });
  test('Score-Texte', () => {
    assert.equal(scoreWords(180), 'One hundred and eighty!');
    assert.equal(scoreWords(140), 'One hundred and forty');
    assert.equal(scoreWords(0), 'No score');
    assert.equal(englishNumber(121), 'one hundred and twenty-one');
  });
});

describe('Caller-Ablauf', () => {
  const make = (clips = []) => {
    const played = [], spoken = [];
    const pack = { count: clips.length, has: (k) => clips.includes(k), play: async (k) => { played.push(k); return true; }, unlock() {}, stop() {} };
    const c = new Caller({ callerOn: true, callerStyle: 'en', useSoundPack: true, volume: 1 }, {}, pack);
    c.supported = true;
    c._tts = async (t) => { spoken.push(t); };
    return { c, played, spoken };
  };
  test('Ohne Aufnahmen: gedehnte 180 per Sprachausgabe', async () => {
    const { c, spoken } = make();
    await c.callScore(180, false);
    assert.deepEqual(spoken, ['One hundred and', 'eighty!']);
  });
  test('Mit Aufnahme: Clip statt Sprachausgabe', async () => {
    const { c, played, spoken } = make(['s180', 'you_require', 's32']);
    await c.callScore(180, false);
    await c.callRequire('Anna', 32, '');
    assert.deepEqual(played, ['s180', 'you_require', 's32']);
    assert.deepEqual(spoken, ['Anna,']);
  });
  test('Gemischt: fehlende Teile per Sprachausgabe', async () => {
    const { c, played, spoken } = make(['game_shot_match']);
    await c.callLeg({ name: 'Ben', legNo: 3, matchWon: true });
    assert.deepEqual(played, ['game_shot_match']);
    assert.deepEqual(spoken, ['Ben!']);
  });
  test('Erkennung bleibt während der ganzen Ansage pausiert', async () => {
    const { c } = make();
    let pauses = 0, resumes = 0;
    c.hooks.onStart = () => { pauses++; return () => resumes++; };
    await c.callRequire('Anna', 40, 'double 20');
    assert.equal(pauses, 1);
    assert.equal(resumes, 1);
  });
  test('Bevorzugt hochwertige britische Stimme', () => {
    const vs = [{ name: 'Samantha', lang: 'en-US', voiceURI: 'com.apple.voice.compact.en-US.Samantha' }, { name: 'Daniel', lang: 'en-GB', voiceURI: 'com.apple.voice.enhanced.en-GB.Daniel' }, { name: 'Bubbles', lang: 'en-US', voiceURI: 'x' }];
    assert.equal(vs.sort((a, b) => voiceScore(b) - voiceScore(a))[0].name, 'Daniel');
  });
});
