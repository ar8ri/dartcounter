// =====================================================================
// Sound-Pack: eigene Caller-Aufnahmen (aufnehmen, importieren, abspielen)
// Clips liegen als Blobs in IndexedDB (Store "audio"), Wiedergabe per
// Web Audio mit automatischem Abschneiden der Stille.
// =====================================================================
import { db } from './db.js';
import { isPossibleVisitScore } from './parser.js';

/** Alle Ansagen, die aufgenommen werden können */
export const SPECIAL_PHRASES = [
  { key: 'game_on', text: 'Game on!', hint: 'Spielbeginn' },
  { key: 'to_throw_first', text: '… to throw first', hint: 'nach dem Namen des Startspielers' },
  { key: 'you_require', text: 'You require …', hint: 'vor dem Rest, z. B. „You require“ + „32“' },
  { key: 'game_shot', text: 'Game shot, and the leg!', hint: 'Leg gewonnen' },
  { key: 'game_shot_set', text: 'Game shot, and the set!', hint: 'Satz gewonnen' },
  { key: 'game_shot_match', text: 'Game shot, and the match!', hint: 'Match gewonnen' },
  { key: 'bust', text: 'No score! (Bust)', hint: 'überworfen' },
];

const EN = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export function scoreWords(n) {
  if (n === 0) return 'No score';
  if (n === 180) return 'One hundred and eighty!';
  const w = (x) => (x < 20 ? EN[x] : TENS[Math.floor(x / 10)] + (x % 10 ? '-' + EN[x % 10] : ''));
  if (n < 100) return w(n);
  return 'One hundred' + (n % 100 ? ' and ' + w(n % 100) : '');
}

// Häufigste Scores zuerst aufnehmen
const PRIORITY = [180, 0, 100, 140, 60, 45, 26, 41, 81, 85, 95, 121, 135, 125, 100, 57, 55, 83, 80, 60, 40, 32, 36, 24, 16, 20, 50, 170, 167, 164, 161, 160];
export const SCORE_KEYS = [...Array(181)].map((_, i) => i).filter(isPossibleVisitScore);

/** Liste aller Phrasen in Aufnahme-Reihenfolge */
export function allPhrases() {
  const scores = [...new Set([...PRIORITY, ...SCORE_KEYS])].filter(isPossibleVisitScore)
    .map((n) => ({ key: 's' + n, text: scoreWords(n), hint: n === 0 ? 'Aufnahme mit 0 Punkten' : (n <= 170 ? `Score ${n} (auch für „You require ${n}“)` : `Score ${n}`), score: n }));
  return [...SPECIAL_PHRASES.slice(0, 1), scores[0], ...SPECIAL_PHRASES.slice(1), ...scores.slice(1)];
}

/** Dateiname -> Schlüssel ("180.mp3" -> s180, "game_shot.m4a" -> game_shot) */
export function keyFromFilename(name) {
  const base = name.toLowerCase().replace(/\.[a-z0-9]+$/, '').trim().replace(/[\s-]+/g, '_');
  if (/^\d{1,3}$/.test(base)) { const n = +base; return isPossibleVisitScore(n) ? 's' + n : null; }
  if (/^s\d{1,3}$/.test(base)) return isPossibleVisitScore(+base.slice(1)) ? base : null;
  const alias = { no_score: 's0', noscore: 's0', gameshot: 'game_shot', game_shot_leg: 'game_shot', gameon: 'game_on', require: 'you_require', you_require: 'you_require', requires: 'you_require', match: 'game_shot_match', set: 'game_shot_set', throw_first: 'to_throw_first' };
  if (alias[base]) return alias[base];
  return SPECIAL_PHRASES.some((p) => p.key === base) ? base : null;
}

// ---------------------------------------------------------------------

export class SoundPack {
  constructor() {
    this.ctx = null;
    this.keys = new Set();   // vorhandene Clips
    this.buffers = new Map(); // dekodiert + getrimmt
    this.volume = 1;
    this.current = null;
  }

  async load() {
    try { this.keys = new Set(await db.keys('audio')); } catch { this.keys = new Set(); }
    return this.keys;
  }

  has(key) { return this.keys.has(key); }
  get count() { return this.keys.size; }

  /** Muss aus einem Tap heraus aufgerufen werden (iOS) */
  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) this.ctx = new AC();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    // Stilles Signal, damit iOS die Ausgabe freigibt
    const b = this.ctx.createBuffer(1, 1, 22050);
    const s = this.ctx.createBufferSource();
    s.buffer = b; s.connect(this.ctx.destination); s.start(0);
  }

  async save(key, blob) {
    await db.put('audio', { blob, type: blob.type, saved: Date.now() }, key);
    this.keys.add(key);
    this.buffers.delete(key);
  }

  async remove(key) {
    await db.del('audio', key);
    this.keys.delete(key);
    this.buffers.delete(key);
  }

  async clearAll() {
    await db.clear('audio');
    this.keys.clear();
    this.buffers.clear();
  }

  async _buffer(key) {
    if (this.buffers.has(key)) return this.buffers.get(key);
    const rec = await db.get('audio', key);
    if (!rec) return null;
    if (!this.ctx) this.unlock();
    const data = await rec.blob.arrayBuffer();
    const buf = await new Promise((res, rej) => this.ctx.decodeAudioData(data, res, rej));
    const trimmed = trimInfo(buf);
    const entry = { buf, ...trimmed };
    this.buffers.set(key, entry);
    return entry;
  }

  /** Clip abspielen; Promise endet nach der Wiedergabe */
  async play(key, { rate = 1 } = {}) {
    const e = await this._buffer(key).catch(() => null);
    if (!e || !this.ctx) return false;
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    return new Promise((resolve) => {
      const src = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      gain.gain.value = this.volume;
      src.buffer = e.buf;
      src.playbackRate.value = rate;
      src.connect(gain).connect(this.ctx.destination);
      let done = false;
      const fin = () => { if (!done) { done = true; this.current = null; resolve(true); } };
      src.onended = fin;
      setTimeout(fin, (e.dur / rate) * 1000 + 800);
      this.current = src;
      src.start(0, e.start, e.dur);
    });
  }

  stop() { try { this.current?.stop(); } catch { /* ignore */ } this.current = null; }

  // ---------- Export / Import als eine JSON-Datei ----------
  async exportPack() {
    const out = { app: 'dartcaller-soundpack', version: 1, clips: {} };
    for (const key of this.keys) {
      const rec = await db.get('audio', key);
      if (rec) out.clips[key] = { type: rec.type, data: await blobToBase64(rec.blob) };
    }
    return out;
  }

  async importPack(json) {
    if (!json || json.app !== 'dartcaller-soundpack') throw new Error('Kein Dartcaller-Sound-Pack');
    let n = 0;
    const valid = new Set(allPhrases().map((p) => p.key));
    for (const [key, c] of Object.entries(json.clips || {})) {
      // nur bekannte Ansagen, nur Audio, max. 2 MB pro Clip
      if (!valid.has(key) || !c || typeof c.data !== 'string' || c.data.length > 2.8e6) continue;
      const type = typeof c.type === 'string' && /^audio\/[a-z0-9.+-]+(;.*)?$/i.test(c.type) ? c.type : 'audio/mp4';
      try { await this.save(key, base64ToBlob(c.data, type)); n++; } catch { /* kaputter Clip */ }
    }
    return n;
  }

  /** Einzelne Audiodateien importieren (Dateiname = Ansage) */
  async importFiles(files) {
    const ok = [], skipped = [];
    for (const f of files) {
      const key = keyFromFilename(f.name);
      if (!key || f.size > 5e6) { skipped.push(f.name); continue; }
      await this.save(key, f);
      ok.push(key);
    }
    return { ok, skipped };
  }
}

/** Stille am Anfang/Ende finden */
function trimInfo(buf) {
  const ch = buf.getChannelData(0);
  const sr = buf.sampleRate;
  let peak = 0;
  for (let i = 0; i < ch.length; i += 16) peak = Math.max(peak, Math.abs(ch[i]));
  const thr = Math.max(0.02, peak * 0.08);
  let a = 0, b = ch.length - 1;
  while (a < ch.length && Math.abs(ch[a]) < thr) a++;
  while (b > a && Math.abs(ch[b]) < thr) b--;
  const pad = Math.floor(sr * 0.04);
  a = Math.max(0, a - pad); b = Math.min(ch.length - 1, b + pad * 2);
  if (b <= a) return { start: 0, dur: buf.duration };
  return { start: a / sr, dur: (b - a) / sr };
}

function blobToBase64(blob) {
  return new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
}
function base64ToBlob(b64, type) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: type || 'audio/mp4' });
}

// ---------- Aufnahme ----------
export class Recorder {
  constructor() { this.stream = null; this.rec = null; this.chunks = []; }
  static supported() { return !!(navigator.mediaDevices && window.MediaRecorder); }

  async open() {
    if (!this.stream) this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  }

  async start() {
    await this.open();
    const types = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported?.(t));
    this.chunks = [];
    this.rec = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.rec.start();
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.rec || this.rec.state === 'inactive') return resolve(null);
      this.rec.onstop = () => resolve(new Blob(this.chunks, { type: this.rec.mimeType || 'audio/mp4' }));
      this.rec.stop();
    });
  }

  close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
