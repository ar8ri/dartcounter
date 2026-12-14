// =====================================================================
// Strenge Prüfung importierter Daten (Backup-Dateien sind fremde Eingaben!)
// Alles, was nicht dem erwarteten Format entspricht, wird verworfen oder
// auf sichere Standardwerte gesetzt. So kann eine manipulierte Datei weder
// Code einschleusen noch die App zum Absturz bringen.
// =====================================================================

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max = 60) => (typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const num = (v, min = -1e9, max = 1e15, def = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def);
const int = (v, min, max, def) => Math.round(num(v, min, max, def));
const oneOf = (v, list, def) => (list.includes(v) ? v : def);
const id = (v) => str(v, 64).replace(/[^a-zA-Z0-9_-]/g, '');
const color = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : '#ffd200');
const arr = (v, max, fn) => (Array.isArray(v) ? v.slice(0, max).map(fn).filter((x) => x !== null) : []);

const validField = (n) => n === 0 || n === 25 || (Number.isInteger(n) && n >= 1 && n <= 20);

export function sDart(d) {
  if (!isObj(d)) return null;
  const mult = int(d.mult, 0, 3, 0);
  const n = d.num === null ? null : int(d.num, 0, 25, 0);
  if (n !== null && !validField(n)) return null;
  if (mult === 0 || n === 0) return { mult: 0, num: 0, value: 0 };
  if (n === 25 && mult === 3) return null;
  return { mult, num: n, value: n === null ? null : mult * n };
}

const EVENT_TYPES = ['dart', 'visit', 'end', 'bust', 'hits', 'score', 'darts'];
export function sEvent(e) {
  if (!isObj(e) || !EVENT_TYPES.includes(e.t)) return null;
  const out = { t: e.t, ts: num(e.ts, 0, 1e15, 0) };
  if (e.t === 'dart') { const d = sDart(e.dart); if (!d) return null; out.dart = d; }
  if (e.t === 'visit') { out.score = int(e.score, 0, 180, 0); if (e.darts !== undefined) out.darts = int(e.darts, 1, 3, 3); }
  if (e.t === 'score') out.score = int(e.score, 0, 180, 0);
  if (e.t === 'hits') out.n = int(e.n, 0, 9, 0);
  if (e.t === 'darts') { out.darts = arr(e.darts, 3, sDart); if (!out.darts.length) return null; }
  return out;
}

function sDoubles(v) {
  const out = {};
  if (!isObj(v)) return out;
  for (const [k, x] of Object.entries(v)) {
    const n = parseInt(k, 10);
    if (String(n) !== k || !(n === 25 || (n >= 1 && n <= 20)) || !isObj(x)) continue;
    const att = int(x.att, 0, 1e7, 0);
    out[n] = { att, hit: int(x.hit, 0, att, 0) };
  }
  return out;
}

function sHeat(v) {
  const out = {};
  if (!isObj(v)) return out;
  for (const [k, x] of Object.entries(v)) {
    const m = /^([0-3])-(\d{1,2})$/.exec(k);
    if (!m || !validField(+m[2])) continue;
    out[k] = int(x, 0, 1e7, 0);
  }
  return out;
}

export function sPlayer(p) {
  if (!isObj(p) || !id(p.id)) return null;
  return { id: id(p.id), name: str(p.name, 40) || 'Spieler', color: color(p.color), order: int(p.order, 0, 1000, 0), created: num(p.created, 0, 1e15, 0) };
}

const STAT_FIELDS = ['points', 'darts', 'f9points', 'f9darts', 'c180', 'c140', 'c100', 'c60', 'highest', 'highFinish', 'checkouts', 'chances', 'legsWon', 'sets', 'legs'];
function sGamePlayer(p) {
  if (!isObj(p) || !id(p.id)) return null;
  const out = { id: id(p.id), name: str(p.name, 40) || 'Spieler' };
  for (const f of STAT_FIELDS) out[f] = int(p[f], 0, 1e7, 0);
  out.bestLeg = p.bestLeg === null || p.bestLeg === undefined ? null : int(p.bestLeg, 1, 1e5, null);
  out.legDarts = arr(p.legDarts, 1000, (x) => (typeof x === 'number' && x > 0 ? Math.round(x) : null));
  out.doubles = sDoubles(p.doubles);
  out.heat = sHeat(p.heat);
  return out;
}

export function sGame(g) {
  if (!isObj(g) || !id(g.id) || !isObj(g.config)) return null;
  const c = g.config;
  const players = arr(g.players, 6, sGamePlayer);
  if (!players.length) return null;
  return {
    id: id(g.id), type: 'x01', date: num(g.date, 0, 1e15, 0), aborted: g.aborted === true,
    config: {
      start: oneOf(c.start, [301, 501, 701], 501), outMode: oneOf(c.outMode, ['double', 'single', 'master'], 'double'),
      inMode: oneOf(c.inMode, ['straight', 'double'], 'straight'), legs: int(c.legs, 1, 21, 1), sets: int(c.sets, 1, 21, 1),
    },
    winner: g.winner === null ? null : id(g.winner) || null,
    players,
    events: arr(g.events, 5000, sEvent),
  };
}

const MODE_IDS = ['atc', 'bobs27', 'c121', 'randomco', 'doubles', 'scoring99', 'halveit', 'shanghai', 'catch40'];
function sPrimitiveObj(v, depth = 0) {
  const out = {};
  if (!isObj(v) || depth > 2) return out;
  for (const [k, x] of Object.entries(v).slice(0, 40)) {
    if (!/^[a-zA-Z0-9_]{1,30}$/.test(k)) continue;
    if (typeof x === 'number' && Number.isFinite(x)) out[k] = x;
    else if (typeof x === 'boolean') out[k] = x;
    else if (typeof x === 'string') out[k] = x.slice(0, 40);
    else if (Array.isArray(x)) out[k] = x.slice(0, 30).filter((y) => typeof y === 'number' && Number.isFinite(y));
  }
  return out;
}

export function sTraining(t) {
  if (!isObj(t) || !id(t.id) || !MODE_IDS.includes(t.mode)) return null;
  const cfg = sPrimitiveObj(t.config);
  if (Array.isArray(cfg.favs)) cfg.favs = cfg.favs.filter((n) => n === 25 || (Number.isInteger(n) && n >= 1 && n <= 20));
  cfg.players = arr(t.config?.players, 6, (p) => (isObj(p) && id(p.id) ? { id: id(p.id), name: str(p.name, 40) } : null));
  const r = isObj(t.result) ? t.result : {};
  return {
    id: id(t.id), date: num(t.date, 0, 1e15, 0), mode: t.mode, key: str(t.key, 200), label: str(t.label, 120),
    better: oneOf(t.better, ['high', 'low'], 'high'), playerId: id(t.playerId), playerName: str(t.playerName, 40),
    config: cfg,
    result: { score: num(r.score, -1e6, 1e6, 0), text: str(r.text, 60), detail: str(r.detail, 200) },
    doubles: t.doubles ? sDoubles(t.doubles) : null,
    events: arr(t.events, 5000, sEvent),
  };
}

const SETTINGS_SCHEMA = {
  callerOn: 'bool', callerStyle: ['en', 'de'], voiceEn: 'str', voiceDe: 'str', volume: [0.1, 1], rate: [0.6, 1.4],
  announceRemaining: ['checkout', 'always', 'never'], announceRoute: 'bool', announcePlayer: 'bool', announceTarget: 'bool',
  confirmMs: [0, 1500, 2000, 3000], wakeLock: 'bool', useSoundPack: 'bool',
};
export function sSettings(s) {
  const out = {};
  if (!isObj(s)) return out;
  for (const [k, type] of Object.entries(SETTINGS_SCHEMA)) {
    if (!(k in s)) continue;
    const v = s[k];
    if (type === 'bool') { if (typeof v === 'boolean') out[k] = v; }
    else if (type === 'str') { if (typeof v === 'string') out[k] = v.slice(0, 200); }
    else if (typeof type[0] === 'number' && type.length === 2 && k !== 'confirmMs') { if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(type[1], Math.max(type[0], v)); }
    else if (type.includes(v)) out[k] = v;
  }
  return out;
}

export const SANITIZERS = { players: sPlayer, games: sGame, trainings: sTraining };
