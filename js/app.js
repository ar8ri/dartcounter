// =====================================================================
// Dartcaller – App-Steuerung
// =====================================================================
import { parse, describe as describeParse, dartLabel } from './parser.js';
import { SpeechInput, MIC_STATES } from './speech.js';
import { Caller } from './caller.js';
import { SoundPack, Recorder, allPhrases, keyFromFilename } from './soundpack.js';
import { db, uid } from './db.js';
import { newX01, reduceX01, validateX01, needsDartCount, currentCheckout, x01PlayerStats } from './x01.js';
import { routeSpeech, minDartsToFinish, isFinishable } from './checkout.js';
import { MODES, TRAININGS, recordKey, optionsLabel, betterOf } from './modes/trainings.js';
import { x01Record, dashboard, trainingRecords, PERIODS } from './stats.js';
import { boardSVG, bindBoard } from './ui/board.js';
import { lineChart, bindCharts, barList, sparkline, SERIES } from './ui/charts.js';

// ---------- Hilfen ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const safeColor = (c) => (/^#[0-9a-fA-F]{6}$/.test(c || '') ? c : '#ffd200');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d).replace('.', ',') : '–');
const pctf = (n) => (Number.isFinite(n) ? Math.round(n * 100) + ' %' : '–');
const COLORS = ['#ffd200', '#338ced', '#e76624', '#00a888', '#e24d8b', '#9887ef', '#eb6263', '#0aac23'];

const ICON = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  micOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M9 9v2a3 3 0 0 0 5.1 2.1M15 10V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11.7 5.2M19 11a7 7 0 0 1-.6 2.8M12 18v3"/></svg>',
  pad: '⌨', board: '◎', undo: '↶',
  logo: '<svg class="logo" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#141a28" stroke="#ffd200" stroke-width="3"/><circle cx="32" cy="32" r="21" fill="none" stroke="#d92b2b" stroke-width="5"/><circle cx="32" cy="32" r="11" fill="none" stroke="#109a4a" stroke-width="5"/><circle cx="32" cy="32" r="4" fill="#d92b2b"/></svg>',
};

const DEFAULT_SETTINGS = {
  callerOn: true, callerStyle: 'en', voiceEn: '', voiceDe: '', volume: 1, rate: 1,
  announceRemaining: 'checkout', announceRoute: false, announcePlayer: true, announceTarget: true,
  confirmMs: 2000, wakeLock: true, lastX01: null, useSoundPack: true,
};

// ---------- App-Zustand ----------
const app = {
  settings: { ...DEFAULT_SETTINGS },
  players: [],
  session: null,   // laufendes Spiel
  pending: null,   // Eingabe in 2-s-Bestätigung
  ask: null,       // Frage nach Dart-Anzahl
  screen: 'home',
  wakeLock: null,
  ui: { pad: null, numVal: '' },
  statsFilter: { playerId: null, period: '90', mode: 'all' },
};

const speech = new SpeechInput({
  lang: 'de-DE',
  onPhrase: (text, meta) => onPhrase(text, meta),
  onInterim: (t) => showHeard(t ? `„${t}“` : '', false),
  onState: () => updateMic(),
});
const pack = new SoundPack();
const caller = new Caller(app.settings, {
  onStart: () => speech.pause(),
}, pack);

// =====================================================================
// Start
// =====================================================================
async function init() {
  try {
    const s = await db.getKV('settings', null);
    if (s) Object.assign(app.settings, s);
    app.players = (await db.all('players')).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    if (!app.players.length) {
      const p = { id: uid(), name: 'Spieler 1', color: COLORS[0], order: 0, created: Date.now() };
      await db.put('players', p);
      app.players = [p];
    }
    db.persist();
  } catch (e) {
    console.error(e);
    toast('Speicher nicht verfügbar – privater Modus?');
  }
  caller.settings = app.settings;
  await pack.load();
  go('home');
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && app.session) {
      requestWakeLock();
      if (speech.wanted) speech.retryFromGesture();
    }
  });
}

const saveSettings = () => db.setKV('settings', app.settings);

// =====================================================================
// Navigation
// =====================================================================
function go(screen, params = {}) {
  if (app.screen === 'play' && screen !== 'play') leavePlay();
  if (app.screen === 'studio' && screen !== 'studio' && studio.rec) { studio.rec.close(); studio.rec = null; studio.recording = false; }
  app.screen = screen;
  app.params = params;
  window.scrollTo(0, 0);
  const fn = SCREENS[screen];
  fn(params);
}

function topbar(title, { back = 'home', extra = '' } = {}) {
  return `<div class="topbar">${back ? `<button class="iconbtn" data-go="${back}" aria-label="Zurück">${ICON.back}</button>` : ''}<h1>${title}</h1>${extra}</div>`;
}

function mount(html, bind) {
  const root = $('#app');
  root.innerHTML = html;
  $$('[data-go]', root).forEach((b) => b.addEventListener('click', () => go(b.dataset.go, b.dataset.arg ? { id: b.dataset.arg } : {})));
  bind?.(root);
}

// =====================================================================
// Startseite
// =====================================================================
async function screenHome() {
  const active = await db.getKV('active', null).catch(() => null);
  let resume = '';
  if (active) {
    const name = active.kind === 'x01' ? `${active.game.config.start} · ${active.game.config.players.map((p) => esc(p.name)).join(' vs ')}` : esc(MODES[active.modeId]?.name || '');
    resume = `<div class="resume"><div><b>Laufendes Spiel</b><br><span style="color:var(--muted)">${name}</span></div>
      <button class="btn danger" id="discard">Verwerfen</button><button class="btn green" id="resume">Fortsetzen</button></div>`;
  }
  mount(`
    <div class="brand">${ICON.logo}<div><h1>Dart<span>caller</span></h1><p>Steeldart-Zähler mit Spracheingabe</p></div></div>
    ${resume}
    <div class="tiles">
      <button class="tile hero" data-go="setupX01"><span class="ico">501</span><h3>X01 spielen</h3><p>301 · 501 · 701 · bis 6 Spieler · Legs &amp; Sets</p></button>
      <button class="tile" data-go="setupMode" data-arg="atc"><span class="ico">⟳</span><h3>Around the Clock</h3><p>Single, Doppel oder Triple</p></button>
      <button class="tile" data-go="trainings"><span class="ico">T</span><h3>Training</h3><p>Bob's 27, 121, Checkouts, Doppel …</p></button>
      <button class="tile" data-go="stats"><span class="ico">Ø</span><h3>Statistik</h3><p>Average, Doppel, Heatmap, Verlauf</p></button>
      <button class="tile" data-go="players"><span class="ico">★</span><h3>Spieler</h3><p>${app.players.length} Profil${app.players.length === 1 ? '' : 'e'}</p></button>
      <button class="tile" data-go="settings"><span class="ico">⚙</span><h3>Einstellungen</h3><p>Caller, Stimme, Backup</p></button>
    </div>
    ${!speech.supported ? `<div class="card" style="margin-top:14px"><h2>Hinweis</h2><p class="desc">Dieser Browser unterstützt keine Spracherkennung. Eingabe per Scheibe/Ziffernblock funktioniert trotzdem. Auf iPhone/iPad bitte Safari verwenden und Diktierfunktion aktivieren.</p></div>` : ''}
  `, (root) => {
    $('#resume', root)?.addEventListener('click', () => {
      startSession(active, true);
    });
    $('#discard', root)?.addEventListener('click', async () => {
      if (!confirm('Laufendes Spiel verwerfen?')) return;
      await db.del('kv', 'active');
      go('home');
    });
  });
}

// =====================================================================
// Spieler-Auswahl (Baustein)
// =====================================================================
function playerPicker(selected, max) {
  return `<div class="players-pick" id="ppick">${app.players.map((p) => {
    const i = selected.indexOf(p.id);
    return `<button class="pchip ${i >= 0 ? 'on' : ''}" data-pid="${p.id}">${i >= 0 && max > 1 ? `<span class="ord">${i + 1}</span>` : ''}<span class="dot" style="background:${safeColor(p.color)}"></span>${esc(p.name)}</button>`;
  }).join('')}<button class="pchip" id="addp">＋ Neu</button></div>`;
}
function bindPicker(root, selected, max, rerender) {
  $$('#ppick [data-pid]', root).forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.pid;
    const i = selected.indexOf(id);
    if (i >= 0) selected.splice(i, 1);
    else if (max === 1) { selected.length = 0; selected.push(id); }
    else if (selected.length < max) selected.push(id);
    else toast(`Maximal ${max} Spieler`);
    rerender();
  }));
  $('#addp', root)?.addEventListener('click', async () => {
    const name = prompt('Name des Spielers');
    if (!name || !name.trim()) return;
    const p = await addPlayer(name.trim());
    if (max === 1) selected.length = 0;
    if (selected.length < max) selected.push(p.id);
    rerender();
  });
}
async function addPlayer(name) {
  const p = { id: uid(), name, color: COLORS[app.players.length % COLORS.length], order: app.players.length, created: Date.now() };
  await db.put('players', p);
  app.players.push(p);
  return p;
}

function segField(label, key, choices, cur) {
  return `<div class="field"><label>${label}</label><div class="seg" data-key="${key}">${choices.map(([v, t]) => `<button data-v="${esc(v)}" class="${String(cur) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div></div>`;
}
function bindSegs(root, obj, rerender) {
  $$('.seg[data-key]', root).forEach((s) => s.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    const k = s.dataset.key;
    const v = b.dataset.v;
    obj[k] = typeof obj[k] === 'number' ? Number(v) : v;
    rerender();
  }));
}

// =====================================================================
// X01-Setup
// =====================================================================
function screenSetupX01() {
  const last = app.settings.lastX01 || {};
  const cfg = app.setupX01 ||= {
    start: last.start || 501, outMode: last.outMode || 'double', inMode: last.inMode || 'straight',
    legs: last.legs || 3, sets: last.sets || 1,
    players: (last.players || []).filter((id) => app.players.some((p) => p.id === id)),
  };
  if (!cfg.players.length) cfg.players.push(app.players[0].id);
  const render = () => mount(`
    ${topbar('X01 Spiel')}
    <div class="card"><h2>Spieler (1–6, Reihenfolge = Wurfreihenfolge)</h2>${playerPicker(cfg.players, 6)}</div>
    <div class="card">
      ${segField('Startpunkte', 'start', [[301, '301'], [501, '501'], [701, '701']], cfg.start)}
      ${segField('Check-Out', 'outMode', [['double', 'Double-Out'], ['single', 'Single-Out'], ['master', 'Master-Out']], cfg.outMode)}
      ${segField('Check-In', 'inMode', [['straight', 'Straight-In'], ['double', 'Double-In']], cfg.inMode)}
      ${segField('Legs (First to)', 'legs', [1, 2, 3, 4, 5, 6, 7, 9, 11].map((n) => [n, n]), cfg.legs)}
      ${segField('Sätze (First to)', 'sets', [[1, 'Keine'], [2, 2], [3, 3], [4, 4], [5, 5], [7, 7]], cfg.sets)}
    </div>
    <div class="setup-actions"><button class="btn primary big" id="start">Game on 🎯</button></div>
  `, (root) => {
    bindPicker(root, cfg.players, 6, render);
    bindSegs(root, cfg, render);
    $('#start', root).addEventListener('click', () => {
      if (!cfg.players.length) return toast('Bitte Spieler wählen');
      app.settings.lastX01 = { ...cfg, players: [...cfg.players] };
      saveSettings();
      const players = cfg.players.map((id) => { const p = app.players.find((q) => q.id === id); return { id: p.id, name: p.name, color: p.color }; });
      const game = newX01({ start: cfg.start, outMode: cfg.outMode, inMode: cfg.inMode, legs: cfg.legs, sets: cfg.sets, players });
      startSession({ kind: 'x01', id: uid(), game });
    });
  });
  render();
}

// =====================================================================
// Trainings-Liste
// =====================================================================
async function screenTrainings() {
  const all = await db.all('trainings').catch(() => []);
  const pid = app.settings.lastTrainingPlayer || app.players[0].id;
  const recs = trainingRecords(all, pid);
  mount(`
    ${topbar('Training')}
    <div class="tiles">${TRAININGS.map((m) => {
      const best = recs.filter((r) => r.mode === m.id).sort((a, b) => b.runs.length - a.runs.length)[0];
      return `<button class="tile" data-go="setupMode" data-arg="${m.id}"><span class="ico">${m.icon}</span>${best ? `<span class="badge">Rekord ${esc(best.best.text)}</span>` : ''}<h3>${m.name}</h3><p>${esc(m.desc.split('. ')[0])}.</p></button>`;
    }).join('')}</div>
  `);
}

// =====================================================================
// Modus-Setup (Around the Clock + Trainings)
// =====================================================================
function screenSetupMode({ id }) {
  const mode = MODES[id];
  const saved = (app.settings.modeCfg || {})[id] || {};
  const cfg = { ...Object.fromEntries((mode.options || []).map((o) => [o.key, o.def])), ...saved };
  if (Array.isArray(cfg.favs)) cfg.favs = [...cfg.favs];
  const sel = mode.multi ? (saved.players || [app.players[0].id]).filter((x) => app.players.some((p) => p.id === x)) : [app.settings.lastTrainingPlayer || app.players[0].id];
  if (!sel.length || !app.players.some((p) => p.id === sel[0])) sel.splice(0, sel.length, app.players[0].id);
  const render = () => mount(`
    ${topbar(mode.name, { back: mode.group === 'training' ? 'trainings' : 'home' })}
    <div class="card"><p class="desc">${esc(mode.desc)}</p></div>
    <div class="card"><h2>${mode.multi ? 'Spieler (1–6)' : 'Spieler'}</h2>${playerPicker(sel, mode.multi ? 6 : 1)}</div>
    ${(mode.options || []).length ? `<div class="card">${mode.options.map((o) => {
      if (o.showIf && !Object.entries(o.showIf).every(([k, v]) => cfg[k] === v)) return '';
      if (o.type === 'doubles') {
        return `<div class="field"><label>${o.label}</label><div class="seg" id="favs">${[...Array(20)].map((_, i) => i + 1).concat(25).map((n) => `<button class="chip small ${cfg.favs.includes(n) ? 'on' : ''}" data-n="${n}">${n === 25 ? 'Bull' : 'D' + n}</button>`).join('')}</div></div>`;
      }
      return segField(o.label, o.key, o.choices, cfg[o.key]);
    }).join('')}</div>` : ''}
    <div class="setup-actions"><button class="btn primary big" id="start">Start</button></div>
  `, (root) => {
    bindPicker(root, sel, mode.multi ? 6 : 1, render);
    bindSegs(root, cfg, render);
    $$('#favs [data-n]', root).forEach((b) => b.addEventListener('click', () => {
      const n = +b.dataset.n; const i = cfg.favs.indexOf(n);
      if (i >= 0) cfg.favs.splice(i, 1); else cfg.favs.push(n);
      render();
    }));
    $('#start', root).addEventListener('click', () => {
      if (!sel.length) return toast('Bitte Spieler wählen');
      if (id === 'doubles' && cfg.mode === 'fav' && !cfg.favs.length) return toast('Bitte Lieblingsdoppel wählen');
      app.settings.modeCfg = { ...(app.settings.modeCfg || {}), [id]: { ...cfg, players: [...sel] } };
      if (!mode.multi) app.settings.lastTrainingPlayer = sel[0];
      saveSettings();
      const players = sel.map((pid) => { const p = app.players.find((q) => q.id === pid); return { id: p.id, name: p.name, color: p.color }; });
      const config = { ...cfg, players, seed: Math.floor(Math.random() * 1e9) };
      startSession({ kind: 'mode', modeId: id, id: uid(), game: { type: id, config, events: [] } });
    });
  });
  render();
}

// =====================================================================
// Spiel-Session
// =====================================================================
function reduceSession(s) {
  return s.kind === 'x01' ? reduceX01(s.game) : MODES[s.modeId].reduce(s.game);
}

function startSession(sess, resumed = false) {
  // Wichtig für iOS: Mikro und Sprachausgabe direkt im Tap-Handler starten
  caller.unlock();
  if (speech.supported) speech.start();
  requestWakeLock();
  app.session = { ...sess, state: null, paused: false };
  app.session.state = reduceSession(app.session);
  app.ui.pad = null;
  app.ui.numVal = '';
  saveActive();
  go('play');
  const st = app.session.state;
  if (sess.kind === 'x01') {
    const p = st.players[st.current];
    if (!resumed && !app.session.game.events.length) caller.callGameOn(p.name);
    else announceNextX01(st, true);
  } else if (!st.done && app.settings.announceTarget) {
    caller.say(st.announce(caller.lang));
  }
}

function saveActive() {
  const s = app.session;
  if (!s) return;
  db.setKV('active', { kind: s.kind, modeId: s.modeId, id: s.id, game: s.game }).catch(() => {});
}

function leavePlay() {
  speech.stop();
  caller.stop();
  cancelPending(true);
  closeAsk();
  releaseWakeLock();
  $$('.confirm,.ask,.pause-ov,.menu-ov,.pad').forEach((e) => e.remove());
  app.session = null;
}

// ---------- Wake Lock ----------
async function requestWakeLock() {
  if (!app.settings.wakeLock || !('wakeLock' in navigator)) return;
  try {
    app.wakeLock = await navigator.wakeLock.request('screen');
    app.wakeLock.addEventListener?.('release', () => { app.wakeLock = null; });
  } catch { /* ignore */ }
}
function releaseWakeLock() { try { app.wakeLock?.release(); } catch { /* ignore */ } app.wakeLock = null; }

// =====================================================================
// Eingabe-Kontext + Verarbeitung
// =====================================================================
function inputCtx() {
  const s = app.session;
  if (!s) return {};
  if (app.ask) return { expect: 'count' };
  const st = s.state;
  if (s.kind === 'x01') return { expect: st.visit && st.visit.darts.length ? 'dart' : 'visit', maxDarts: 3 - (st.visit ? st.visit.darts.length : 0) };
  const mode = MODES[s.modeId];
  const ctx = mode.ctx(st);
  if (!mode.x01like && st.partial && st.partial.length && ctx.expect === 'visit') return { ...ctx, expect: 'dart', maxDarts: 3 - st.partial.length };
  if (mode.x01like && st.x && st.x.visit) return { ...ctx, maxDarts: 3 - st.x.visit.darts.length };
  return ctx;
}

/** Wird von der Spracherkennung aufgerufen. true = übernommen (Puffer leeren). */
function onPhrase(text, { final }) {
  if (!app.session) return false;
  const res = parse(text, inputCtx());
  if (!res.ok) {
    if (final) showHeard(`„${text}“ – nicht erkannt`, true);
    return false;
  }
  showHeard(`„${text}“`, false);
  return handleParsed(res, 'voice');
}

function handleParsed(res, source) {
  const s = app.session;
  if (!s) return false;

  // Pause: nur Fortsetzen erlaubt
  if (s.paused) {
    if (res.kind === 'command' && ['resume', 'next', 'confirm'].includes(res.command)) { setPaused(false); return true; }
    return false;
  }

  // Frage nach Dart-Anzahl
  if (app.ask) {
    if (res.kind === 'count') { answerAsk(res.count); return true; }
    if (res.kind === 'command' && ['wrong', 'undo'].includes(res.command)) { closeAsk(); toast('Verworfen'); return true; }
    return false;
  }

  if (res.kind === 'command') return handleCommand(res.command);

  // Neue Eingabe während Bestätigung: vorherige übernehmen
  if (app.pending) commitPending();

  const plan = planEvents(res);
  if (plan.error) { showError(plan.error); return true; }
  if (source === 'voice' && app.settings.confirmMs > 0) propose(plan);
  else applyPlan(plan);
  return true;
}

function handleCommand(cmd) {
  const s = app.session;
  switch (cmd) {
    case 'confirm': if (app.pending) { commitPending(); return true; } return false;
    case 'wrong':
      if (app.pending) { cancelPending(); return true; }
      doUndo(); return true;
    case 'undo':
      if (app.pending) { cancelPending(); return true; }
      doUndo(); return true;
    case 'pause': if (app.pending) commitPending(); setPaused(true); return true;
    case 'resume': return false;
    case 'bust': {
      if (app.pending) commitPending();
      const ok = s.kind === 'x01' || MODES[s.modeId].x01like;
      if (!ok) { toast('Bust gibt es hier nicht'); return true; }
      const plan = { events: [{ t: 'bust' }], label: 'BUST', sub: 'Aufnahme = 0' };
      app.settings.confirmMs > 0 ? propose(plan) : applyPlan(plan);
      return true;
    }
    case 'next': {
      if (app.pending) commitPending();
      const plan = { events: [{ t: 'end' }], label: 'Nächster', sub: 'Aufnahme beenden' };
      app.settings.confirmMs > 0 ? propose(plan) : applyPlan(plan);
      return true;
    }
    default: return false;
  }
}

/** Übersetzt ein Parse-Ergebnis in Spiel-Events (+ Prüfung) */
function planEvents(res) {
  const s = app.session;
  const st = s.state;
  const x01like = s.kind === 'x01' || MODES[s.modeId].x01like;
  if (x01like) {
    const validate = s.kind === 'x01' ? validateX01 : (state, ev) => MODES[s.modeId].validate(state, ev);
    if (res.kind === 'visit') {
      const ev = { t: 'visit', score: res.score };
      const err = validate(st, ev);
      if (err) return { error: err };
      const needs = s.kind === 'x01' ? needsDartCount(st, res.score) : MODES[s.modeId].needsCount(st, res.score);
      const rem = s.kind === 'x01' ? st.players[st.current].remaining : st.remaining;
      const left = rem - res.score;
      let sub = left < 0 || (left === 1 && (s.kind !== 'x01' || st.config.outMode !== 'single')) ? 'Überworfen → Bust' : left === 0 ? 'CHECKOUT!' : `Rest ${left}`;
      return { events: [ev], label: String(res.score), sub, needCount: needs ? res.score : null };
    }
    if (res.kind === 'darts') {
      const events = res.darts.map((d) => ({ t: 'dart', dart: d }));
      for (const ev of events) { const err = validate(st, ev); if (err) return { error: err }; }
      return { events, label: describeParse(res), sub: res.darts.length < 3 ? 'Einzeldarts' : '' };
    }
    if (res.kind === 'hits') return { error: 'Bitte Punkte oder Darts ansagen' };
    if (res.kind === 'count') return { error: 'Keine Frage offen' };
    return { error: 'Nicht verwendbar' };
  }
  // Trainings ohne X01
  const partial = st.partial && st.partial.length;
  if (res.kind === 'hits') {
    if (partial) return { error: 'Aufnahme läuft – bitte Darts nennen' };
    return { events: [{ t: 'hits', n: res.hits }], label: `${res.hits}`, sub: 'Treffer' };
  }
  if (res.kind === 'visit') {
    if (partial) return { error: 'Aufnahme läuft – bitte Darts nennen' };
    if (MODES[s.modeId].ctx(st).expect === 'hits') return { error: 'Bitte Treffer ansagen (0–3)' };
    return { events: [{ t: 'score', score: res.score }], label: String(res.score), sub: 'Punkte' };
  }
  if (res.kind === 'darts') return { events: [{ t: 'darts', darts: res.darts }], label: describeParse(res) };
  return { error: 'Nicht verwendbar' };
}

// ---------- Bestätigung (2 s) ----------
function propose(plan) {
  cancelPending(true);
  const ms = app.settings.confirmMs;
  const el = document.createElement('div');
  el.className = 'confirm';
  el.innerHTML = `<div class="box"><div class="t ${plan.label.length > 6 ? 'long' : ''}">${esc(plan.label)}</div>${plan.sub ? `<div class="s">${esc(plan.sub)}</div>` : ''}
    <div class="bar"><i style="animation-duration:${ms}ms"></i></div>
    <div class="acts"><button class="btn danger" data-a="no">✕ Falsch</button><button class="btn green" data-a="ok">✓ OK</button></div></div>`;
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'ok') commitPending();
    if (a === 'no') cancelPending();
  });
  document.body.appendChild(el);
  app.pending = { plan, el, timer: setTimeout(commitPending, ms) };
}
function commitPending() {
  const p = app.pending;
  if (!p) return;
  app.pending = null;
  clearTimeout(p.timer);
  p.el.remove();
  applyPlan(p.plan);
}
function cancelPending(silent) {
  const p = app.pending;
  if (!p) return;
  app.pending = null;
  clearTimeout(p.timer);
  p.el.remove();
  if (!silent) toast('Verworfen');
}
function showError(msg) {
  const el = document.createElement('div');
  el.className = 'confirm error';
  el.innerHTML = `<div class="box"><div class="t">${esc(msg)}</div></div>`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1600);
}

// ---------- Dart-Anzahl beim Checkout ----------
function openAsk(score, events) {
  const s = app.session;
  const outMode = s.kind === 'x01' ? s.state.config.outMode : 'double';
  const min = minDartsToFinish(score, outMode) || 1;
  const el = document.createElement('div');
  el.className = 'ask';
  el.innerHTML = `<div class="box"><h2>Checkout ${score}!</h2><p>Mit wie vielen Darts? (sag z. B. „zwei“)</p>
    <div class="row">${[1, 2, 3].map((n) => `<button data-n="${n}" ${n < min ? 'disabled style="opacity:.25"' : ''}>${n}</button>`).join('')}</div></div>`;
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (b && !b.disabled) answerAsk(+b.dataset.n); });
  document.body.appendChild(el);
  app.ask = { score, events, el, min };
}
function answerAsk(n) {
  const a = app.ask;
  if (!a) return;
  if (n < a.min) { showError(`Mindestens ${a.min} Darts`); return; }
  closeAsk();
  applyPlan({ events: a.events.map((ev) => ({ ...ev, darts: n })) }, true);
}
function closeAsk() { if (app.ask) { app.ask.el.remove(); app.ask = null; } }

// ---------- Events anwenden ----------
function applyPlan(plan, skipCount = false) {
  const s = app.session;
  if (!s) return;
  if (plan.needCount && !skipCount) { openAsk(plan.needCount, plan.events); return; }
  const before = s.state;
  const evs = plan.events;
  for (let i = 0; i < evs.length; i++) {
    const ev = evs[i];
    s.game.events.push({ ...ev, ts: Date.now() });
    s.state = reduceSession(s);
    if (s.kind === 'x01' ? s.state.finished : s.state.done) break;
    // Aufnahme durch Bust/Checkout vorzeitig beendet -> restliche Darts verwerfen
    if (ev.t === 'dart' && i < evs.length - 1) {
      const x = s.kind === 'x01' ? s.state : s.state.x;
      const closed = s.kind === 'x01' ? x.last && x.last.kind === 'visit' : (x && x.last && x.last.kind === 'visit') || s.state.last?.fx === 'checkout' || s.state.last?.fx === 'miss';
      if (closed) { toast(`${evs.length - 1 - i} Dart(s) ignoriert – Aufnahme beendet`); break; }
    }
  }
  saveActive();
  renderPlay();
  afterCommit(before, s.state);
}

function doUndo() {
  const s = app.session;
  if (!s || !s.game.events.length) { toast('Nichts zum Rückgängig machen'); return; }
  s.game.events.pop();
  s.state = reduceSession(s);
  saveActive();
  renderPlay();
  toast('↶ Rückgängig');
  caller.say(caller.lang === 'en' ? 'Undo' : 'Zurück');
}

function setPaused(p) {
  const s = app.session;
  if (!s) return;
  s.paused = p;
  $('.pause-ov')?.remove();
  if (p) {
    const el = document.createElement('div');
    el.className = 'pause-ov';
    el.innerHTML = `<div><h2>PAUSE</h2><p>Sag „weiter“ oder „fortsetzen“ – oder tippe hier.</p></div>`;
    el.addEventListener('click', () => setPaused(false));
    document.body.appendChild(el);
    caller.say(caller.lang === 'en' ? 'Break' : 'Pause');
  } else {
    caller.say(caller.lang === 'en' ? 'Game on' : 'Weiter geht\'s');
  }
}

// =====================================================================
// Caller + Effekte nach einer Eingabe
// =====================================================================
function afterCommit(before, st) {
  const s = app.session;
  if (s.kind === 'x01') return afterX01(st);
  const mode = MODES[s.modeId];
  const last = st.last;
  if (last) {
    if (last.fx === 'checkout') fx('co', 'Checkout', '');
    else if (last.fx === 'bust') fx('bust', 'Bust');
    else if (last.fx === 'win') fx('co', last.say?.de?.startsWith('Shanghai') ? 'Shanghai!' : 'Game Shot', '');
    else if (last.callScore === 180) fx('180', '180');
    if (last.callScore !== undefined && last.callScore !== null) caller.callScore(last.callScore, false);
    else if (last.bust) caller.callScore(0, true);
    else if (last.say && last.say[caller.lang]) caller.say(last.say[caller.lang]);
  }
  if (st.done) { finishMode(); return; }
  if (app.settings.announceTarget && st.announce) {
    const changedTarget = !before || before.view.big !== st.view.big || before.view.bigLabel !== st.view.bigLabel;
    if (mode.x01like ? (st.remaining !== before?.remaining && isFinishable(st.remaining)) || changedTarget : changedTarget) caller.say(st.announce(caller.lang));
  }
}

function afterX01(st) {
  const last = st.last;
  if (!last) return;
  if (last.kind === 'dart') return; // laufende Aufnahme: keine Ansage
  const v = last.visit;
  const name = st.config.players[last.player].name;
  if (v.bust) fx('bust', 'Bust');
  else if (last.matchWon || last.legWon) fx('co', 'Game Shot', last.matchWon ? 'and the match!' : `${v.score} Checkout`);
  else if (v.score === 180) fx('180', '180');
  else if (v.score >= 140) fx('ton', String(v.score));
  caller.callScore(v.score, v.bust);
  if (last.legWon) {
    const legNo = st.players.reduce((a, p) => a + p.legs, 0) || 1;
    const setNo = st.players.reduce((a, p) => a + p.sets, 0);
    caller.callLeg({ name, legNo, setWon: last.setWon, matchWon: last.matchWon, setNo });
    if (last.matchWon) { finishX01(); return; }
    caller.callGameOn(st.players[st.current].name);
    return;
  }
  announceNextX01(st);
}

function announceNextX01(st) {
  const p = st.players[st.current];
  const multi = st.players.length > 1;
  const rem = p.remaining;
  const mode = app.settings.announceRemaining;
  const fin = p.isIn && isFinishable(rem, st.config.outMode);
  if (mode === 'always' || (mode === 'checkout' && fin)) {
    const route = app.settings.announceRoute && fin ? routeSpeech(currentCheckout(st), caller.lang) : '';
    caller.callRequire(multi || mode === 'checkout' ? p.name : '', rem, route);
  } else if (multi && app.settings.announcePlayer) {
    caller.callTurn(p.name);
  }
}

function fx(kind, text, sub = '') {
  $$('.fx').forEach((e) => e.remove());
  const el = document.createElement('div');
  el.className = `fx f${kind}`;
  el.innerHTML = `<div class="big">${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  if (kind === '180' || kind === 'co' || kind === 'rec') {
    const colors = ['#ffd200', '#ff3d4a', '#1fd16b', '#338ced', '#fff'];
    for (let i = 0; i < 60; i++) {
      const sp = document.createElement('i');
      sp.className = 'spark';
      const ang = Math.random() * Math.PI * 2, dist = 30 + Math.random() * 55;
      sp.style.cssText = `--dx:${Math.cos(ang) * dist}vmax;--dy:${Math.sin(ang) * dist}vmax;--rot:${Math.random() * 720}deg;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.25}s`;
      el.appendChild(sp);
    }
  }
  document.body.appendChild(el);
  setTimeout(() => el.remove(), kind === 'bust' ? 1500 : 3200);
}

// =====================================================================
// Spielansicht
// =====================================================================
function micHTML() {
  const st = speech.state;
  const label = {
    listening: 'hört', paused: 'Pause', starting: '…', off: 'aus', unsupported: 'kein Mikro',
    'needs-tap': 'Tippen!', denied: 'verweigert', error: 'Fehler',
  }[st] || st;
  const icon = st === 'off' || st === 'unsupported' || st === 'denied' ? ICON.micOff : ICON.mic;
  return `<button class="mic ${st}" id="mic" aria-label="Mikrofon: ${label}">${icon}${st === 'listening' ? '<span class="lvl"><i></i><i></i><i></i></span>' : ''}<span class="txt">${label}</span></button>`;
}
function updateMic() {
  const m = $('#mic');
  if (m) { m.outerHTML = micHTML(); bindMic(); }
}
function bindMic() {
  $('#mic')?.addEventListener('click', () => {
    caller.unlock();
    if (speech.state === MIC_STATES.LISTENING || speech.state === MIC_STATES.PAUSED || speech.state === MIC_STATES.STARTING) { speech.stop(); toast('Mikro aus'); }
    else if (speech.state === MIC_STATES.UNSUPPORTED) toast('Spracherkennung wird von diesem Browser nicht unterstützt');
    else if (speech.state === MIC_STATES.DENIED) toast('Mikrofon-Zugriff verweigert – in den iOS-Einstellungen für Safari erlauben');
    else speech.retryFromGesture();
  });
}
let heardTimer = null;
function showHeard(text, err) {
  const h = $('#heard');
  if (!h) return;
  h.textContent = text;
  h.classList.toggle('err', !!err);
  clearTimeout(heardTimer);
  if (text) heardTimer = setTimeout(() => { h.textContent = ''; }, 4000);
}

function screenPlay() { renderPlay(true); }

function renderPlay(first = false) {
  const s = app.session;
  if (!s) return go('home');
  const prevRem = $('#rem')?.dataset.v;
  const html = s.kind === 'x01' ? playX01HTML(s.state) : playModeHTML(s);
  mount(html, (root) => bindPlay(root));
  const remEl = $('#rem');
  if (remEl && !first && prevRem !== remEl.dataset.v) { remEl.classList.remove('pop'); void remEl.offsetWidth; remEl.classList.add('pop'); }
  renderPad();
}

function playTop(title, sub) {
  return `<div class="topbar"><button class="iconbtn" id="menuBtn" aria-label="Menü">${ICON.menu}</button><h1>${title}<small>${sub}</small></h1><span class="heard" id="heard"></span>${micHTML()}</div>`;
}

function inputBar(padKinds) {
  return `<div class="inputbar">
    <div class="modes">${padKinds.map(([k, ic, lbl]) => `<button data-pad="${k}" class="${app.ui.pad === k ? 'on' : ''}" aria-label="${lbl}">${ic}</button>`).join('')}</div>
    <div class="quick">
      <button data-cmd="undo">↶<span class="long"> Zurück</span></button>
      ${padKinds.some((p) => p[0] === 'num') && (app.session.kind === 'x01' || MODES[app.session.modeId]?.x01like) ? '<button data-cmd="bust" class="warn">Bust</button>' : ''}
      <button data-cmd="next">Nächster</button>
      <button data-cmd="pause">Pause</button>
    </div></div>`;
}

function dartsRow(darts) {
  const slots = [0, 1, 2].map((i) => {
    const d = darts[i];
    if (!d) return `<div class="vd">–</div>`;
    return `<div class="vd set ${d.mult === 3 ? 't' : d.mult === 2 ? 'd' : ''}">${esc(dartLabel(d))}</div>`;
  });
  return `<div class="visit-darts">${slots.join('')}</div>`;
}

function routeHTML(route, rem, finishable) {
  if (route) return `<div class="route"><span class="lbl">CHECKOUT</span>${route.map((d) => `<span class="seg-pill ${d.mult === 2 ? 'dbl' : ''}">${esc(dartLabel(d))}</span>`).join('')}</div>`;
  if (finishable === false && rem <= 170) return `<div class="route none">Kein Checkout mit den restlichen Darts</div>`;
  return `<div class="route none"></div>`;
}

function playX01HTML(st) {
  const c = st.config;
  const p = st.players[st.current];
  const pc = safeColor(st.config.players[st.current].color || COLORS[st.current]);
  const route = currentCheckout(st);
  const darts = st.visit ? st.visit.darts : [];
  const stats = x01PlayerStats(st, st.current);
  const legInfo = c.sets > 1 ? `Sätze <b>${p.sets}</b> · Legs <b>${p.legs}</b>` : `Legs <b>${p.legs}</b>/${c.legs}`;
  const outTxt = { double: 'Double-Out', single: 'Single-Out', master: 'Master-Out' }[c.outMode] + (c.inMode === 'double' ? ' · Double-In' : '');
  const leg = st.legs[st.legs.length - 1];
  const hist = [];
  for (let i = st.legs.length - 1; i >= 0 && hist.length < 12; i--) {
    const L = st.legs[i];
    for (let j = L.visits.length - 1; j >= 0 && hist.length < 12; j--) hist.push({ v: L.visits[j], leg: L.no });
  }
  return `<div class="game">
    ${playTop(`${c.start}`, `${outTxt} · First to ${c.sets > 1 ? c.sets + ' Sätze' : c.legs + ' Legs'} · Leg ${leg.no}`)}
    <div class="gamebody">
      <div class="stage" style="--pcolor:${pc}" id="stage">
        <div class="who"><span class="dot" style="background:${pc};width:18px;height:18px"></span><span class="name">${esc(p.name)}</span><span class="legs">${legInfo}</span></div>
        <div class="remaining ${route ? 'finish' : ''}" id="rem" data-v="${p.remaining}">${p.remaining}${!p.isIn ? '<span class="lbl">Double-In nötig</span>' : ''}</div>
        ${dartsRow(darts)}
        ${st.finished ? '<div class="route none"></div>' : routeHTML(route, p.remaining, p.isIn ? isFinishable(p.remaining, c.outMode) : null)}
      </div>
      <div class="side">
        <div class="scoreboard">${st.players.map((q, i) => `
          <div class="sb-row ${i === st.current ? 'active' : ''}" style="--pc:${safeColor(st.config.players[i].color || COLORS[i])}">
            <span class="bar"></span>
            <span class="n">${esc(q.name)}<small>Ø ${fmt(x01PlayerStats(st, i).avg)}</small></span>
            <span class="lg">${c.sets > 1 ? `S <b>${q.sets}</b> ` : ''}L <b>${q.legs}</b></span>
            <span class="r">${q.remaining}</span>
          </div>`).join('')}</div>
        <div class="stats-mini"><div><b>${fmt(stats.avg)}</b><span>3-Dart-Ø</span></div><div><b>${fmt(stats.f9avg)}</b><span>First 9</span></div><div><b>${stats.darts}</b><span>Darts</span></div></div>
        <div class="history"><h4>Letzte Aufnahmen</h4>${hist.map(({ v }) => `
          <div class="hrow"><span class="meta">${esc(st.config.players[v.p].name)}</span><span class="s ${v.bust ? 'bust' : v.checkout ? 'co' : v.score >= 100 ? 'big' : ''}">${v.bust ? 'BUST' : v.score}${v.checkout ? ' ✓' : ''}</span><span class="meta">${v.after}</span></div>`).join('') || '<div class="hint">Noch keine Aufnahme</div>'}</div>
      </div>
    </div>
    ${inputBar([['num', '⌨', 'Ziffernblock'], ['board', '◎', 'Dartscheibe']])}
  </div>`;
}

function playModeHTML(s) {
  const mode = MODES[s.modeId];
  const st = s.state;
  const v = st.view;
  const pcol = safeColor(st.players[st.current] && st.players[st.current].color);
  const pads = v.pad === 'hits' ? [['hits', '#', 'Treffer'], ['board', '◎', 'Scheibe']] : [['num', '⌨', 'Ziffernblock'], ['board', '◎', 'Scheibe']];
  const big = mode.x01like
    ? `<div class="remaining ${v.route ? 'finish' : ''}" id="rem" data-v="${esc(v.big)}">${esc(v.big)}<span class="lbl">${esc(v.bigLabel)}</span></div>${dartsRow(v.partial || [])}${routeHTML(v.route, +v.big, isFinishable(+v.big))}`
    : `<div class="target" id="rem" data-v="${esc(v.big)}"><div>${esc(v.big)}<span class="lbl">${esc(v.bigLabel)}</span></div></div>${v.partial && v.partial.length ? dartsRow(v.partial) : ''}<div class="sub">${esc(v.sub)}</div>`;
  return `<div class="game">
    ${playTop(mode.name, optionsLabel(mode, s.game.config))}
    <div class="gamebody">
      <div class="stage tstage" style="--pcolor:${pcol}" id="stage">
        ${mode.x01like ? `<div class="who"><span class="name">${esc(v.sub)}</span></div>` : ''}
        ${big}
        ${v.hint ? `<div class="hint">${esc(v.hint)}</div>` : ''}
      </div>
      <div class="side">
        ${v.board ? `<div class="scoreboard">${v.board.map((b, i) => `<div class="sb-row ${b.active ? 'active' : ''}" style="--pc:${safeColor(st.players[i].color || COLORS[i])}"><span class="bar"></span><span class="n">${esc(b.name)}</span><span class="lg">Darts ${st.players[i].darts}</span><span class="r">${b.value}</span></div>`).join('')}</div>` : ''}
        <div class="tscore"><b>${esc(v.score)}</b><span>${esc(v.scoreLabel)}</span></div>
        ${v.stats && v.stats.length ? `<div class="stats-mini">${v.stats.map((x) => `<div><b>${esc(x.v)}</b><span>${esc(x.l)}</span></div>`).join('')}</div>` : ''}
        <div class="history"><h4>Verlauf</h4>${st.log.slice(0, 14).map((l) => `<div class="hrow ${l.good ? 'good' : ''}"><span class="s">${esc(l.text)}</span></div>`).join('') || '<div class="hint">Noch keine Eingabe</div>'}</div>
      </div>
    </div>
    ${inputBar(pads)}
  </div>`;
}

function bindPlay(root) {
  bindMic();
  $('#menuBtn', root).addEventListener('click', openMenu);
  $$('[data-pad]', root).forEach((b) => b.addEventListener('click', () => {
    caller.unlock();
    app.ui.pad = app.ui.pad === b.dataset.pad ? null : b.dataset.pad;
    $$('[data-pad]', root).forEach((x) => x.classList.toggle('on', x.dataset.pad === app.ui.pad));
    renderPad();
  }));
  $$('[data-cmd]', root).forEach((b) => b.addEventListener('click', () => {
    caller.unlock();
    const cmd = b.dataset.cmd;
    if (cmd === 'pause') { setPaused(true); return; }
    if (app.pending) commitPending();
    if (cmd === 'undo') doUndo();
    else if (cmd === 'bust') applyPlan({ events: [{ t: 'bust' }] });
    else if (cmd === 'next') applyPlan({ events: [{ t: 'end' }] });
  }));
  // iOS: Tippen auf die Bühne startet die Erkennung neu, falls blockiert
  $('#stage', root)?.addEventListener('click', () => {
    if (speech.state === MIC_STATES.NEEDS_TAP) speech.retryFromGesture();
  });
}

// ---------- Touch-Eingabe (Ziffernblock, Scheibe, Treffer) ----------
function renderPad() {
  let pad = $('.pad');
  if (!pad) { pad = document.createElement('div'); pad.className = 'pad'; document.body.appendChild(pad); }
  const kind = app.ui.pad;
  if (!kind || !app.session) { pad.classList.remove('open'); return; }
  const close = '<button class="iconbtn" data-undo aria-label="Rückgängig">↶</button><button class="iconbtn" data-close aria-label="Schließen">✕</button>';
  if (kind === 'num') {
    const quick = [0, 26, 41, 45, 60, 81, 85, 95, 100, 121, 140, 180];
    pad.innerHTML = `<div class="pad-head"><div class="val" id="numval">${esc(app.ui.numVal) || '&nbsp;'}</div>${close}</div>
      <div class="numpad">
        <div class="quickrow">${quick.map((q) => `<button data-q="${q}">${q}</button>`).join('')}</div>
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-d="${n}">${n}</button>`).join('')}
        <button data-d="del">⌫</button><button data-d="0">0</button><button class="ok" data-d="ok">OK</button>
      </div>`;
  } else if (kind === 'board') {
    const ss = app.session;
    const remTxt = ss.kind === 'x01' ? `Rest ${ss.state.players[ss.state.current].remaining}` : (MODES[ss.modeId].x01like ? `Rest ${ss.state.remaining}` : `Ziel ${ss.state.view.big}`);
    pad.innerHTML = `<div class="pad-head"><div class="val">${esc(remTxt)}</div>${close}</div>
      <div class="boardwrap"><div id="padboard">${boardSVG({ highlight: currentRouteForPad() })}</div>
      <div class="side-btns"><button class="btn" data-miss>Miss</button><button class="btn" data-cmd2="end">Fertig</button></div></div>`;
    bindBoard($('#padboard', pad), (d) => touchDart(d));
    $('[data-miss]', pad).addEventListener('click', () => touchDart({ mult: 0, num: 0, value: 0 }));
    $('[data-cmd2]', pad).addEventListener('click', () => applyPlan({ events: [{ t: 'end' }] }));
  } else if (kind === 'hits') {
    pad.innerHTML = `<div class="pad-head"><div class="val">Treffer in dieser Aufnahme</div>${close}</div>
      <div class="hitpad">${[0, 1, 2, 3].map((n) => `<button data-h="${n}">${n}<small>${n === 0 ? 'daneben' : 'Treffer'}</small></button>`).join('')}</div>`;
    $$('[data-h]', pad).forEach((b) => b.addEventListener('click', () => {
      const r = handleParsed({ ok: true, kind: 'hits', hits: +b.dataset.h }, 'touch');
      return r;
    }));
  }
  $('[data-undo]', pad).addEventListener('click', () => { if (app.pending) cancelPending(true); doUndo(); renderPad(); });
  $('[data-close]', pad).addEventListener('click', () => { app.ui.pad = null; $$('[data-pad]').forEach((x) => x.classList.remove('on')); renderPad(); });
  if (kind === 'num') {
    const upd = () => { $('#numval', pad).innerHTML = esc(app.ui.numVal) || '&nbsp;'; };
    $$('[data-d]', pad).forEach((b) => b.addEventListener('click', () => {
      const d = b.dataset.d;
      if (d === 'del') app.ui.numVal = app.ui.numVal.slice(0, -1);
      else if (d === 'ok') { submitNum(app.ui.numVal); return; }
      else if (app.ui.numVal.length < 3) app.ui.numVal += d;
      upd();
    }));
    $$('[data-q]', pad).forEach((b) => b.addEventListener('click', () => submitNum(b.dataset.q)));
  }
  requestAnimationFrame(() => pad.classList.add('open'));
}
function currentRouteForPad() {
  const s = app.session;
  if (!s) return [];
  if (s.kind === 'x01') return currentCheckout(s.state) || [];
  return s.state.view?.route || [];
}
function submitNum(v) {
  if (v === '') return;
  const n = parseInt(v, 10);
  app.ui.numVal = '';
  const ctx = inputCtx();
  let res;
  if (ctx.expect === 'hits') res = n <= (ctx.maxHits ?? 3) ? { ok: true, kind: 'hits', hits: n } : { ok: false, reason: 'Treffer 0–3' };
  else if (ctx.expect === 'dart') res = { ok: false, reason: 'Aufnahme läuft – Scheibe nutzen oder „Nächster“' };
  else res = parse(String(n), { expect: 'visit' });
  if (!res.ok) { showError(res.reason); renderPad(); return; }
  handleParsed(res, 'touch');
}
function touchDart(d) {
  const s = app.session;
  if (!s) return;
  if (app.pending) commitPending();
  const x01like = s.kind === 'x01' || MODES[s.modeId].x01like;
  const plan = x01like ? planEvents({ ok: true, kind: 'darts', darts: [d] }) : { events: [{ t: 'darts', darts: [d] }] };
  if (plan.error) { showError(plan.error); return; }
  applyPlan(plan);
  if (app.ui.pad === 'board') renderPad();
}

// ---------- Menü ----------
function openMenu() {
  const s = app.session;
  const el = document.createElement('div');
  el.className = 'menu-ov';
  el.innerHTML = `<div class="menu">
    <button class="btn" data-m="undo">↶ Rückgängig</button>
    <button class="btn" data-m="pause">⏸ Pause</button>
    <button class="btn" data-m="caller">${app.settings.callerOn ? '🔇 Caller aus' : '🔊 Caller an'}</button>
    <button class="btn" data-m="style">🗣 Caller: ${app.settings.callerStyle === 'en' ? 'Englisch → Deutsch' : 'Deutsch → Englisch'}</button>
    <button class="btn" data-m="help">❔ Sprachbefehle</button>
    <div style="flex:1"></div>
    <button class="btn danger" data-m="quit">Spiel beenden</button>
    <button class="btn" data-m="close">Schließen</button></div>`;
  el.addEventListener('click', async (e) => {
    if (e.target === el) { el.remove(); return; }
    const m = e.target.closest('[data-m]')?.dataset.m;
    if (!m) return;
    el.remove();
    if (m === 'undo') doUndo();
    if (m === 'pause') setPaused(true);
    if (m === 'caller') { app.settings.callerOn = !app.settings.callerOn; saveSettings(); toast(app.settings.callerOn ? 'Caller an' : 'Caller aus'); }
    if (m === 'style') { app.settings.callerStyle = app.settings.callerStyle === 'en' ? 'de' : 'en'; saveSettings(); caller.say(app.settings.callerStyle === 'en' ? 'Game on' : 'Los geht\'s'); }
    if (m === 'help') showHelp();
    if (m === 'quit') quitGame();
  });
  document.body.appendChild(el);
}

function showHelp() {
  const el = document.createElement('div');
  el.className = 'menu-ov';
  el.innerHTML = `<div class="menu" style="overflow:auto"><h2 style="font-family:var(--cond);margin:0">Sprachbefehle</h2>
   <div class="hint" style="text-align:left;font-size:16px;line-height:1.6">
   <b>Aufnahme:</b> „85“, „hundertachtzig“, „kein Score“<br>
   <b>Einzeldarts:</b> „Triple 20, 19, Doppel 5“, „T20“, „Dreifach zwanzig“, „Bull“, „Bullseye“, „daneben“<br>
   <b>Training:</b> „2 Treffer“, „kein Treffer“, „Doppel, daneben, Doppel“<br>
   <b>Befehle:</b> „zurück“ / „rückgängig“, „falsch“ (verwirft Anzeige), „ja“/„OK“ (sofort übernehmen), „Bust“ / „überworfen“, „nächster“, „Pause“ / „weiter“<br>
   <b>Checkout:</b> „mit zwei Darts“, „drei“</div>
   <button class="btn" data-x>Schließen</button></div>`;
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-x]')) el.remove(); });
  document.body.appendChild(el);
}

async function quitGame() {
  const s = app.session;
  if (!s) return;
  const hasData = s.game.events.length > 0;
  let save = false;
  if (hasData && s.kind === 'x01') save = confirm('Spiel beenden. Bisherige Statistik speichern?');
  else if (!confirm('Spiel wirklich beenden?')) return;
  if (save) {
    const rec = x01Record(s.game, s.state, { id: s.id, aborted: true });
    await db.put('games', rec);
  }
  await db.del('kv', 'active');
  go('home');
}

// =====================================================================
// Spielende
// =====================================================================
async function finishX01() {
  const s = app.session;
  const st = s.state;
  const rec = x01Record(s.game, st, { id: s.id });
  await db.put('games', rec).catch(() => {});
  await db.del('kv', 'active').catch(() => {});
  setTimeout(() => { if (app.session === s) { app.lastSummary = { kind: 'x01', st, rec, game: s.game }; go('summary'); } }, 3400);
}

async function finishMode() {
  const s = app.session;
  const st = s.state;
  const mode = MODES[s.modeId];
  const cfg = s.game.config;
  const better = betterOf(mode, cfg);
  const key = recordKey(mode, cfg);
  const winner = st.winner ?? 0;
  const player = cfg.players[winner];
  const all = await db.all('trainings').catch(() => []);
  const prev = all.filter((t) => t.key === key && t.playerId === player.id);
  const prevBest = prev.reduce((b, t) => (b === null || (better === 'low' ? t.result.score < b : t.result.score > b) ? t.result.score : b), null);
  const isRecord = prevBest === null || (better === 'low' ? st.result.score < prevBest : st.result.score > prevBest);
  const rec = {
    id: s.id, date: Date.now(), mode: mode.id, key, label: `${mode.name}${optionsLabel(mode, cfg) ? ' · ' + optionsLabel(mode, cfg) : ''}`,
    better, playerId: player.id, playerName: player.name, config: { ...cfg, players: cfg.players.map((p) => ({ id: p.id, name: p.name })) },
    result: { score: st.result.score, text: st.result.text, detail: st.result.detail }, doubles: st.doubles || st.result.doubles || null,
    events: s.game.events,
  };
  await db.put('trainings', rec).catch(() => {});
  await db.del('kv', 'active').catch(() => {});
  if (isRecord && prev.length) {
    setTimeout(() => { fx('rec', 'Neuer Rekord!'); caller.say(caller.lang === 'en' ? 'A new personal best!' : 'Neuer Rekord!'); }, 1200);
  }
  setTimeout(() => {
    if (app.session === s) { app.lastSummary = { kind: 'mode', st, rec, mode, prev, prevBest, isRecord: isRecord && prev.length > 0 }; go('summary'); }
  }, 3600);
}

function screenSummary() {
  const sm = app.lastSummary;
  if (!sm) return go('home');
  if (sm.kind === 'x01') {
    const { st, rec } = sm;
    const w = st.winner !== null ? st.config.players[st.winner] : null;
    const cols = rec.players;
    const row = (label, f) => `<tr><td>${label}</td>${cols.map((p) => `<td>${f(p)}</td>`).join('')}</tr>`;
    mount(`
      ${topbar('Match-Statistik')}
      <div class="summary-hero"><div class="trophy">🏆</div><h2>${esc(w ? w.name : '')}</h2><p>${st.config.start} · ${cols.map((p) => (st.config.sets > 1 ? p.sets : p.legs)).join(' : ')}</p></div>
      <div class="card tablewrap"><table class="st"><thead><tr><th></th>${cols.map((p) => `<th>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>
        ${row('3-Dart-Average', (p) => fmt(p.darts ? (p.points / p.darts) * 3 : 0, 2))}
        ${row('First-9-Average', (p) => fmt(p.f9darts ? (p.f9points / p.f9darts) * 3 : 0, 2))}
        ${row('Checkout-Quote', (p) => `${pctf(p.chances ? p.checkouts / p.chances : NaN)} <small style="color:var(--muted)">(${p.checkouts}/${p.chances})</small>`)}
        ${row('Höchstes Finish', (p) => p.highFinish || '–')}
        ${row('Bestes Leg', (p) => (p.bestLeg ? p.bestLeg + ' Darts' : '–'))}
        ${row('Ø Darts pro Leg', (p) => (p.legDarts.length ? fmt(p.legDarts.reduce((a, b) => a + b, 0) / p.legDarts.length) : '–'))}
        ${row('180er', (p) => p.c180)}${row('140+', (p) => p.c140)}${row('100+', (p) => p.c100)}
        ${row('Höchste Aufnahme', (p) => p.highest)}${row('Darts', (p) => p.darts)}
      </tbody></table></div>
      <div class="row"><button class="btn primary" id="again">Revanche</button><button class="btn" data-go="home">Startseite</button><button class="btn" data-go="stats">Statistik</button></div>
    `, (root) => {
      $('#again', root).addEventListener('click', () => {
        const cfg = { ...sm.game.config, players: [...sm.game.config.players.slice(1), sm.game.config.players[0]] };
        startSession({ kind: 'x01', id: uid(), game: newX01(cfg) });
      });
    });
  } else {
    const { st, rec, mode, prev, isRecord } = sm;
    const runs = [...prev.map((t) => t.result.score), rec.result.score];
    mount(`
      ${topbar(mode.name, { back: mode.group === 'training' ? 'trainings' : 'home' })}
      <div class="summary-hero"><div class="trophy">${isRecord ? '🏅' : '🎯'}</div><h2>${esc(rec.result.text)}</h2><p>${esc(rec.result.detail || '')}</p>
        ${isRecord ? '<p style="color:var(--accent);font-weight:700">Neuer persönlicher Rekord!</p>' : sm.prevBest !== null ? `<p>Rekord: ${esc(prev.find((t) => t.result.score === sm.prevBest)?.result.text || sm.prevBest)}</p>` : ''}
      </div>
      ${runs.length > 1 ? `<div class="card"><h2>Verlauf (${runs.length} Durchgänge)</h2>${lineChart({ id: 'trun', labels: [...prev.map((t) => t.date), rec.date], series: [{ name: 'Ergebnis', color: SERIES[0], values: runs }], unit: 'day', digits: 0 })}</div>` : ''}
      <div class="card"><h2>Ablauf</h2>${st.log.slice(0, 40).map((l) => `<div class="hrow ${l.good ? 'good' : ''}"><span class="s">${esc(l.text)}</span></div>`).join('')}</div>
      <div class="row"><button class="btn primary" id="again">Nochmal</button><button class="btn" data-go="${mode.group === 'training' ? 'trainings' : 'home'}">Zurück</button></div>
    `, (root) => {
      bindCharts(root);
      $('#again', root).addEventListener('click', () => {
        const config = { ...rec.config, players: rec.config.players.map((p) => app.players.find((q) => q.id === p.id) || p), seed: Math.floor(Math.random() * 1e9) };
        if (mode.multi) config.players = sm.st.players.map((p) => ({ id: p.id, name: p.name, color: p.color }));
        startSession({ kind: 'mode', modeId: mode.id, id: uid(), game: { type: mode.id, config, events: [] } });
      });
    });
  }
}

// =====================================================================
// Statistik-Dashboard
// =====================================================================
async function screenStats() {
  const games = await db.all('games').catch(() => []);
  const trainings = await db.all('trainings').catch(() => []);
  const f = app.statsFilter;
  if (!f.playerId || !app.players.some((p) => p.id === f.playerId)) f.playerId = app.players[0].id;
  const d = dashboard(games, trainings, f);
  const k = d.kpi;
  const trs = trainingRecords(trainings, f.playerId, f.period);

  const dblItems = [...Array(20)].map((_, i) => 20 - i).concat(25).map((n) => ({ n, v: d.doubles[n] })).filter((x) => x.v && x.v.att)
    .map((x) => ({ label: x.n === 25 ? 'Bull' : 'D' + x.n, value: x.v.hit / x.v.att, text: pctf(x.v.hit / x.v.att), sub: `${x.v.hit}/${x.v.att}` }));
  const heatTotal = Object.values(d.heat).reduce((a, b) => a + b, 0);
  const recent = games.filter((g) => g.players.some((p) => p.id === f.playerId)).sort((a, b) => b.date - a.date).slice(0, 8);

  mount(`
    ${topbar('Statistik')}
    <div class="filters">
      <select id="fp">${app.players.map((p) => `<option value="${p.id}" ${p.id === f.playerId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      <select id="fper">${PERIODS.map(([v, t]) => `<option value="${v}" ${v === f.period ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <select id="fmode">${[['all', 'Alle X01'], ['301', '301'], ['501', '501'], ['701', '701']].map(([v, t]) => `<option value="${v}" ${v === f.mode ? 'selected' : ''}>${t}</option>`).join('')}</select>
    </div>
    <div class="kpis">
      <div class="kpi hero"><span>3-Dart-Average</span><b>${fmt(k.avg, 2)}</b><small>Bestes Match ${fmt(k.bestAvg, 2)}</small></div>
      <div class="kpi"><span>First-9-Ø</span><b>${fmt(k.f9avg, 2)}</b></div>
      <div class="kpi"><span>Checkout-Quote</span><b>${pctf(k.chances ? k.coRate : NaN)}</b><small>${k.checkouts}/${k.chances} Chancen</small></div>
      <div class="kpi"><span>Ø Darts / Leg</span><b>${k.dartsPerLeg ? fmt(k.dartsPerLeg) : '–'}</b><small>${k.legsWon} Legs gewonnen</small></div>
      <div class="kpi"><span>Bestes Leg</span><b>${k.bestLeg ?? '–'}</b><small>Darts</small></div>
      <div class="kpi"><span>180er</span><b>${k.c180}</b></div>
      <div class="kpi"><span>140+</span><b>${k.c140}</b></div>
      <div class="kpi"><span>100+</span><b>${k.c100}</b></div>
      <div class="kpi"><span>Höchstes Finish</span><b>${k.highFinish || '–'}</b></div>
      <div class="kpi"><span>Matches</span><b>${k.games}</b><small>${k.wins} Siege</small></div>
    </div>
    <div class="dgrid">
      <div class="card"><h2>Average-Verlauf (${d.unit === 'month' ? 'Monate' : d.unit === 'week' ? 'Wochen' : 'Tage'})</h2>
        ${lineChart({ id: 'cavg', labels: d.trend.map((t) => t.date), series: [{ name: '3-Dart-Ø', color: SERIES[0], values: d.trend.map((t) => t.avg) }, { name: 'First 9', color: SERIES[1], values: d.trend.map((t) => t.f9) }], unit: d.unit })}
        ${tableView(['Zeitraum', '3-Dart-Ø', 'First 9', 'Checkout %'], d.trend.map((t) => [t.key, fmt(t.avg, 2), fmt(t.f9, 2), Math.round(t.co) + ' %']))}
      </div>
      <div class="card"><h2>Checkout-Quote</h2>
        ${lineChart({ id: 'cco', labels: d.trend.map((t) => t.date), series: [{ name: 'Checkout', color: SERIES[2], values: d.trend.map((t) => t.co) }], unit: d.unit, suffix: ' %', digits: 0 })}
      </div>
      <div class="card"><h2>Trefferquote pro Doppel</h2>${barList(dblItems, SERIES[2])}<p class="hint">Aus Einzeldart-Eingaben in X01 und Doppel-Trainings.</p></div>
      <div class="card"><h2>Heatmap</h2>
        ${heatTotal ? `<div class="heatwrap">${boardSVG({ counts: d.heat })}<div class="heatlegend">selten <i></i> häufig · ${heatTotal} Darts</div></div>` : '<div class="empty">Heatmap entsteht aus Einzeldart-Eingaben („Triple 20, 19, Doppel 5“ oder Scheibe antippen).</div>'}
        ${heatTotal ? tableView(['Feld', 'Darts'], Object.entries(d.heat).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([kk, v]) => { const [m, n] = kk.split('-').map(Number); return [dartLabel({ mult: m, num: n }), v]; })) : ''}
      </div>
    </div>
    <div class="card"><h2>Trainings-Rekorde &amp; Fortschritt</h2>
      ${trs.length ? `<div class="list">${trs.map((t) => `<div class="item"><div class="grow"><b>${esc(t.label)}</b><small>${t.runs.length} Durchgänge · zuletzt ${esc(t.runs[t.runs.length - 1].text)}</small></div>${sparkline(t.runs.map((r) => r.score))}<div style="text-align:right"><b style="color:var(--accent);font-family:var(--cond);font-size:26px">${esc(t.best.text)}</b><small>Rekord</small></div></div>`).join('')}</div>` : '<div class="empty">Noch keine Trainings im Zeitraum</div>'}
    </div>
    <div class="card"><h2>Letzte Matches</h2>
      ${recent.length ? `<div class="list">${recent.map((g) => { const me = g.players.find((p) => p.id === f.playerId); return `<div class="item"><div class="grow"><b>${g.config.start} · ${g.players.map((p) => esc(p.name)).join(' vs ')}</b><small>${new Date(g.date).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}${g.aborted ? ' · abgebrochen' : ''}</small></div><div style="text-align:right"><b>Ø ${fmt(me.darts ? (me.points / me.darts) * 3 : 0, 2)}</b><small>${g.winner === f.playerId ? '🏆 Sieg' : ''}</small></div><button class="iconbtn" data-delg="${g.id}" aria-label="Löschen">🗑</button></div>`; }).join('')}</div>` : '<div class="empty">Noch keine Matches</div>'}
    </div>
  `, (root) => {
    bindCharts(root);
    $('#fp', root).addEventListener('change', (e) => { f.playerId = e.target.value; screenStats(); });
    $('#fper', root).addEventListener('change', (e) => { f.period = e.target.value; screenStats(); });
    $('#fmode', root).addEventListener('change', (e) => { f.mode = e.target.value; screenStats(); });
    $$('[data-delg]', root).forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Dieses Match aus der Statistik löschen?')) return;
      await db.del('games', b.dataset.delg);
      screenStats();
    }));
  });
}

function tableView(head, rows) {
  if (!rows.length) return '';
  return `<details class="tableview"><summary>Als Tabelle</summary><div class="tablewrap"><table class="st"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}

// =====================================================================
// Spieler
// =====================================================================
function screenPlayers() {
  mount(`
    ${topbar('Spieler')}
    <div class="card"><div class="list">${app.players.map((p) => `
      <div class="item"><span class="dot" style="background:${safeColor(p.color)};width:22px;height:22px"></span>
        <div class="grow"><b>${esc(p.name)}</b></div>
        <button class="iconbtn" data-color="${p.id}" aria-label="Farbe">🎨</button>
        <button class="iconbtn" data-ren="${p.id}" aria-label="Umbenennen">✎</button>
        <button class="iconbtn" data-del="${p.id}" aria-label="Löschen">🗑</button>
      </div>`).join('')}</div></div>
    <div class="row"><input type="text" id="newname" placeholder="Neuer Spieler" maxlength="20" style="flex:1"><button class="btn primary" id="add">Hinzufügen</button></div>
    <p class="hint">Tipp: Kurze Namen werden vom Caller am schönsten angesagt.</p>
  `, (root) => {
    $('#add', root).addEventListener('click', async () => {
      const n = $('#newname', root).value.trim();
      if (!n) return;
      await addPlayer(n);
      screenPlayers();
    });
    $$('[data-ren]', root).forEach((b) => b.addEventListener('click', async () => {
      const p = app.players.find((x) => x.id === b.dataset.ren);
      const n = prompt('Neuer Name', p.name);
      if (!n || !n.trim()) return;
      p.name = n.trim();
      await db.put('players', p);
      screenPlayers();
    }));
    $$('[data-color]', root).forEach((b) => b.addEventListener('click', async () => {
      const p = app.players.find((x) => x.id === b.dataset.color);
      p.color = COLORS[(COLORS.indexOf(p.color) + 1) % COLORS.length];
      await db.put('players', p);
      screenPlayers();
    }));
    $$('[data-del]', root).forEach((b) => b.addEventListener('click', async () => {
      if (app.players.length <= 1) return toast('Mindestens ein Spieler nötig');
      const p = app.players.find((x) => x.id === b.dataset.del);
      if (!confirm(`${p.name} löschen? Gespeicherte Statistiken bleiben erhalten.`)) return;
      await db.del('players', p.id);
      app.players = app.players.filter((x) => x.id !== p.id);
      screenPlayers();
    }));
  });
}

// =====================================================================
// Einstellungen
// =====================================================================
function screenSettings() {
  const s = app.settings;
  const tg = (key, label, sub = '') => `<div class="switch"><div>${label}${sub ? `<small>${sub}</small>` : ''}</div><button class="toggle ${s[key] ? 'on' : ''}" data-tg="${key}" aria-pressed="${!!s[key]}"></button></div>`;
  const voices = (prefix) => caller.voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith(prefix));
  const vsel = (key, prefix) => `<select data-vs="${key}" style="width:100%"><option value="">Automatisch</option>${voices(prefix).map((v) => `<option value="${esc(v.voiceURI)}" ${s[key] === v.voiceURI ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}</select>`;
  mount(`
    ${topbar('Einstellungen')}
    <div class="card"><h2>Caller</h2>
      ${tg('callerOn', 'Caller aktiv', 'Ansagen per Sprachausgabe')}
      ${segField('Stil', 'callerStyle', [['en', 'TV-Caller (Englisch)'], ['de', 'Deutsch']], s.callerStyle)}
      <div class="field"><label>Englische Stimme</label>${vsel('voiceEn', 'en')}</div>
      <div class="field"><label>Deutsche Stimme</label>${vsel('voiceDe', 'de')}</div>
      <div class="field"><label>Lautstärke: ${Math.round(s.volume * 100)} %</label><input type="range" min="0.1" max="1" step="0.05" value="${s.volume}" data-rng="volume"></div>
      <div class="field"><label>Sprechtempo: ${fmt(s.rate, 2)}×</label><input type="range" min="0.6" max="1.4" step="0.05" value="${s.rate}" data-rng="rate"></div>
      ${segField('Rest ansagen', 'announceRemaining', [['checkout', 'Im Checkout-Bereich'], ['always', 'Immer'], ['never', 'Nie']], s.announceRemaining)}
      ${tg('announceRoute', 'Checkout-Weg ansagen', 'z. B. „treble 20, double 16“')}
      ${tg('announcePlayer', 'Spieler am Zug ansagen', 'bei mehreren Spielern')}
      ${tg('announceTarget', 'Ziel im Training ansagen')}
      <div class="switch"><div>Eigene Caller-Aufnahmen verwenden<small>${pack.count ? `${pack.count} von ${allPhrases().length} Ansagen aufgenommen – fehlende kommen per Sprachausgabe` : 'Noch keine Aufnahmen – im Caller-Studio aufnehmen oder importieren'}</small></div><button class="toggle ${s.useSoundPack ? 'on' : ''}" data-tg="useSoundPack"></button></div>
      <div class="row" style="margin-top:10px"><button class="btn" id="test">▶ Probe-Ansage</button><button class="btn primary" data-go="studio">🎙 Caller-Studio</button></div>
    </div>
    <div class="card"><h2>Spracheingabe</h2>
      ${segField('Anzeige vor Übernahme', 'confirmMs', [[0, 'Sofort'], [1500, '1,5 s'], [2000, '2 s'], [3000, '3 s']], s.confirmMs)}
      <p class="desc">Während der Anzeige kannst du „falsch“ sagen, um die Eingabe zu verwerfen, oder „ja“ für sofortige Übernahme.</p>
      <button class="btn" id="mictest">🎤 Erkennung testen</button>
      <div id="mtest" class="hint" style="text-align:left;font-size:18px;margin-top:10px"></div>
    </div>
    <div class="card"><h2>Gerät</h2>
      ${tg('wakeLock', 'Display anlassen (Wake Lock)', 'wakeLock' in navigator ? 'Von diesem Gerät unterstützt' : 'Von diesem Browser NICHT unterstützt – iOS 16.4+ nötig')}
    </div>
    <div class="card"><h2>Datensicherung</h2>
      <p class="desc">Alle Daten liegen nur auf diesem Gerät (IndexedDB). Exportiere regelmäßig ein Backup – z. B. in die Dateien-App oder iCloud Drive.</p>
      <div class="row"><button class="btn primary" id="exp">⬇ Export (JSON)</button><label class="btn" for="imp">⬆ Import</label><input type="file" id="imp" accept="application/json,.json" class="hidden"></div>
      <div class="row" style="margin-top:12px"><button class="btn danger" id="wipe">Alle Statistiken löschen</button></div>
    </div>
    <p class="hint">Dartcaller v1.0 · läuft offline · keine Daten verlassen das Gerät</p>
  `, (root) => {
    const rerender = () => { saveSettings(); screenSettings(); };
    bindSegs(root, s, rerender);
    $$('[data-tg]', root).forEach((b) => b.addEventListener('click', () => { s[b.dataset.tg] = !s[b.dataset.tg]; rerender(); }));
    $$('[data-vs]', root).forEach((sel) => sel.addEventListener('change', () => { s[sel.dataset.vs] = sel.value; saveSettings(); }));
    $$('[data-rng]', root).forEach((r) => {
      r.addEventListener('input', () => { s[r.dataset.rng] = parseFloat(r.value); r.previousElementSibling.textContent = r.dataset.rng === 'volume' ? `Lautstärke: ${Math.round(s.volume * 100)} %` : `Sprechtempo: ${fmt(s.rate, 2)}×`; });
      r.addEventListener('change', saveSettings);
    });
    $('#test', root).addEventListener('click', async () => {
      caller.unlock();
      caller.demo();
    });
    $('#mictest', root).addEventListener('click', () => micTest(root));
    $('#exp', root).addEventListener('click', exportData);
    $('#imp', root).addEventListener('change', importData);
    $('#wipe', root).addEventListener('click', async () => {
      if (!confirm('Wirklich ALLE Matches und Trainings löschen? (Vorher exportieren!)')) return;
      await db.clear('games'); await db.clear('trainings');
      toast('Statistiken gelöscht');
    });
  });
  if (!caller.voices.length) setTimeout(() => { if (app.screen === 'settings' && caller.voices.length) screenSettings(); }, 800);
}

let testRec = null;
function micTest(root) {
  const out = $('#mtest', root);
  if (!speech.supported) { out.textContent = 'Spracherkennung wird von diesem Browser nicht unterstützt.'; return; }
  if (testRec) { testRec.stop(); testRec = null; out.textContent = 'Test beendet.'; return; }
  testRec = new SpeechInput({
    onPhrase: (text) => {
      const r = parse(text, { expect: 'visit' });
      out.innerHTML = `Gehört: <b>„${esc(text)}“</b><br>${r.ok ? `✅ verstanden als <b>${esc(describeParse(r))}</b>` : `❌ ${esc(r.reason)}`}`;
      return r.ok;
    },
    onInterim: (t) => { if (t) out.textContent = `… ${t}`; },
    onState: (st) => { if (st === 'denied') out.textContent = 'Mikrofon verweigert.'; },
  });
  testRec.start();
  out.textContent = 'Sprich z. B. „Triple 20, 19, Doppel 5“ … (nochmal tippen zum Beenden)';
}

async function exportData() {
  const data = await db.exportAll();
  const json = JSON.stringify(data);
  const name = `dartcaller-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([json], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Dartcaller Backup' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

async function importData(e) {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const replace = confirm('Vorhandene Daten ERSETZEN? (Abbrechen = zusammenführen)');
    const c = await db.importAll(data, replace ? 'replace' : 'merge');
    app.players = (await db.all('players')).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const s = await db.getKV('settings', null);
    if (s) Object.assign(app.settings, s);
    const skipped = (c.playersSkipped || 0) + (c.gamesSkipped || 0) + (c.trainingsSkipped || 0);
    toast(`Importiert: ${c.players || 0} Spieler, ${c.games || 0} Matches, ${c.trainings || 0} Trainings${skipped ? ` (${skipped} ungültige Einträge verworfen)` : ''}`);
    screenSettings();
  } catch (err) {
    toast('Import fehlgeschlagen: ' + err.message);
  }
}

// =====================================================================
// Toast
// =====================================================================
let toastTimer = null;
function toast(msg) {
  $('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2600);
}

// =====================================================================
// Caller-Studio: eigene Ansagen aufnehmen / importieren
// =====================================================================
const studio = { idx: 0, onlyMissing: true, recording: false, rec: null };

function screenStudio() {
  const phrases = allPhrases();
  if (!studio.rec) studio.rec = new Recorder();
  const missing = phrases.filter((p) => !pack.has(p.key));
  const list = studio.onlyMissing && missing.length ? missing : phrases;
  if (studio.idx >= list.length) studio.idx = 0;
  const cur = list[studio.idx];
  const done = phrases.length - missing.length;
  const recOk = Recorder.supported();
  mount(`
    ${topbar('Caller-Studio', { back: 'settings' })}
    <div class="card"><p class="desc">Nimm die Ansagen mit echter Caller-Stimme auf – laut, gedehnt, mit Gefühl („One hundred and eigh-tyyy!“). Stille am Anfang und Ende wird automatisch abgeschnitten. Fehlende Ansagen spricht weiterhin die Computerstimme, du kannst also mit den wichtigsten anfangen. Spielernamen kommen immer aus der Sprachausgabe.</p>
      <div class="bar-track" style="height:12px"><span class="bar-fill" style="width:${(done / phrases.length) * 100}%;background:var(--green)"></span></div>
      <p class="hint" style="text-align:left">${done} von ${phrases.length} aufgenommen</p></div>
    <div class="card studio-rec">
      <div class="seg" style="margin-bottom:10px"><button class="chip small ${studio.onlyMissing ? 'on' : ''}" id="onlyMissing">Nur fehlende</button><button class="chip small ${!studio.onlyMissing ? 'on' : ''}" id="allP">Alle</button></div>
      <div class="studio-phrase">${esc(cur.text)}</div>
      <div class="hint">${esc(cur.hint || '')} · ${studio.idx + 1}/${list.length} ${pack.has(cur.key) ? '· <b style="color:var(--green)">✓ aufgenommen</b>' : ''}</div>
      <div class="row studio-btns">
        <button class="btn" id="prev">◀</button>
        ${recOk ? `<button class="btn ${studio.recording ? 'danger' : 'primary'} recbtn" id="rec">${studio.recording ? '■ Stopp' : '● Aufnehmen'}</button>` : '<span class="hint">Aufnahme wird von diesem Browser nicht unterstützt</span>'}
        <button class="btn" id="play" ${pack.has(cur.key) ? '' : 'disabled'}>▶</button>
        <button class="btn" id="next">▶▶</button>
      </div>
    </div>
    <div class="card"><h2>Import &amp; Export</h2>
      <p class="desc">Audiodateien importieren, an denen du die Rechte hast. Der Dateiname bestimmt die Ansage: <code>180.mp3</code>, <code>0.mp3</code> (No score), <code>game_shot.mp3</code>, <code>game_shot_set.mp3</code>, <code>game_shot_match.mp3</code>, <code>you_require.mp3</code>, <code>game_on.mp3</code>, <code>to_throw_first.mp3</code>, <code>bust.mp3</code>.</p>
      <div class="row"><label class="btn" for="impAudio">⬆ Audiodateien</label><input type="file" id="impAudio" accept="audio/*,.mp3,.m4a,.wav,.aac" multiple class="hidden">
        <button class="btn" id="expPack">⬇ Pack exportieren</button><label class="btn" for="impPack">⬆ Pack importieren</label><input type="file" id="impPack" accept="application/json,.json" class="hidden">
        <button class="btn danger" id="delPack">Alle löschen</button></div>
    </div>
    <div class="card"><h2>Alle Ansagen</h2><div class="list">${phrases.map((p) => `<div class="item"><div class="grow"><b>${esc(p.text)}</b><small>${esc(p.key)}</small></div>${pack.has(p.key) ? `<button class="iconbtn" data-pl="${p.key}">▶</button><button class="iconbtn" data-rm="${p.key}">🗑</button>` : `<button class="iconbtn" data-sel="${p.key}">●</button>`}</div>`).join('')}</div></div>
  `, (root) => {
    const rer = () => screenStudio();
    $('#onlyMissing', root).addEventListener('click', () => { studio.onlyMissing = true; studio.idx = 0; rer(); });
    $('#allP', root).addEventListener('click', () => { studio.onlyMissing = false; studio.idx = phrases.indexOf(cur); rer(); });
    $('#prev', root).addEventListener('click', () => { studio.idx = (studio.idx - 1 + list.length) % list.length; rer(); });
    $('#next', root).addEventListener('click', () => { studio.idx = (studio.idx + 1) % list.length; rer(); });
    $('#play', root).addEventListener('click', () => { pack.unlock(); pack.volume = app.settings.volume; pack.play(cur.key); });
    $('#rec', root)?.addEventListener('click', async () => {
      pack.unlock();
      try {
        if (!studio.recording) {
          await studio.rec.start();
          studio.recording = true;
          rer();
        } else {
          studio.recording = false;
          const blob = await studio.rec.stop();
          if (blob && blob.size > 500) {
            await pack.save(cur.key, blob);
            pack.volume = app.settings.volume;
            const ok = await pack.play(cur.key).catch(() => false);
            if (!ok) toast('Aufnahme gespeichert, Wiedergabe nicht möglich');
            // In "Nur fehlende" rutscht die nächste Ansage automatisch nach
            if (!studio.onlyMissing) studio.idx = (studio.idx + 1) % list.length;
          } else toast('Aufnahme zu kurz');
          rer();
        }
      } catch (e) {
        studio.recording = false;
        toast('Mikrofon nicht verfügbar: ' + (e.message || e.name));
        rer();
      }
    });
    $$('[data-pl]', root).forEach((b) => b.addEventListener('click', () => { pack.unlock(); pack.play(b.dataset.pl); }));
    $$('[data-rm]', root).forEach((b) => b.addEventListener('click', async () => { await pack.remove(b.dataset.rm); rer(); }));
    $$('[data-sel]', root).forEach((b) => b.addEventListener('click', () => {
      studio.onlyMissing = false; studio.idx = phrases.findIndex((p) => p.key === b.dataset.sel); window.scrollTo(0, 0); rer();
    }));
    $('#impAudio', root).addEventListener('change', async (e) => {
      const r = await pack.importFiles([...e.target.files]);
      toast(`${r.ok.length} importiert${r.skipped.length ? `, ${r.skipped.length} unbekannte Dateinamen übersprungen` : ''}`);
      rer();
    });
    $('#expPack', root).addEventListener('click', async () => {
      if (!pack.count) return toast('Noch keine Aufnahmen');
      const json = JSON.stringify(await pack.exportPack());
      await shareFile(new File([json], 'dartcaller-caller-pack.json', { type: 'application/json' }));
    });
    $('#impPack', root).addEventListener('change', async (e) => {
      try { const n = await pack.importPack(JSON.parse(await e.target.files[0].text())); toast(`${n} Ansagen importiert`); } catch (err) { toast('Import fehlgeschlagen: ' + err.message); }
      rer();
    });
    $('#delPack', root).addEventListener('click', async () => { if (confirm('Alle Caller-Aufnahmen löschen?')) { await pack.clearAll(); rer(); } });
  });
}

async function shareFile(file) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: file.name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

const SCREENS = {
  studio: screenStudio,
  home: screenHome, setupX01: screenSetupX01, trainings: screenTrainings, setupMode: screenSetupMode,
  play: screenPlay, summary: screenSummary, stats: screenStats, players: screenPlayers, settings: screenSettings,
};

// Für Tests/Debugging im Browser
window.dartcaller = { app, speech, caller, handleParsed, parse, onPhrase };

init();
