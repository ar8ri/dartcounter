// =====================================================================
// IndexedDB-Speicher + JSON-Backup
// Stores: players, games (fertige X01/ATC-Matches), trainings, kv (Einstellungen, laufendes Spiel)
// =====================================================================
import { SANITIZERS, sSettings } from './sanitize.js';

const DB_NAME = 'dartcaller';
const DB_VERSION = 2;
const STORES = ['players', 'games', 'trainings', 'kv', 'audio'];
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('players')) db.createObjectStore('players', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('games')) db.createObjectStore('games', { keyPath: 'id' }).createIndex('date', 'date');
      if (!db.objectStoreNames.contains('trainings')) db.createObjectStore('trainings', { keyPath: 'id' }).createIndex('date', 'date');
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio'); // Caller-Aufnahmen (seit v2)
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

async function tx(store, mode, fn) {
  const db = await open();
  const t = db.transaction(store, mode);
  const result = fn(t.objectStore(store));
  await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  return result instanceof IDBRequest ? result.result : result;
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const db = {
  async all(store) { const d = await open(); return wrap(d.transaction(store).objectStore(store).getAll()); },
  async keys(store) { const d = await open(); return wrap(d.transaction(store).objectStore(store).getAllKeys()); },
  async get(store, key) { const d = await open(); return wrap(d.transaction(store).objectStore(store).get(key)); },
  put(store, value, key) { return tx(store, 'readwrite', (s) => (key === undefined ? s.put(value) : s.put(value, key))); },
  del(store, key) { return tx(store, 'readwrite', (s) => s.delete(key)); },
  clear(store) { return tx(store, 'readwrite', (s) => s.clear()); },

  async getKV(key, def) { const v = await this.get('kv', key); return v === undefined ? def : v; },
  setKV(key, value) { return this.put('kv', value, key); },

  async exportAll() {
    const out = { app: 'dartcaller', version: 1, exported: new Date().toISOString() };
    for (const s of ['players', 'games', 'trainings']) out[s] = await this.all(s);
    const settings = await this.getKV('settings', null);
    if (settings) out.settings = settings;
    return out;
  },

  /** mode: 'merge' (Standard) oder 'replace' */
  async importAll(data, mode = 'merge') {
    if (!data || data.app !== 'dartcaller') throw new Error('Keine gültige Dartcaller-Sicherung');
    // Erst alles prüfen, dann schreiben (fremde Datei = nicht vertrauenswürdig)
    const clean = {};
    for (const s of ['players', 'games', 'trainings']) {
      clean[s] = Array.isArray(data[s]) ? data[s].slice(0, 100000).map(SANITIZERS[s]).filter(Boolean) : null;
    }
    const counts = {};
    for (const s of ['players', 'games', 'trainings']) {
      if (!clean[s]) continue;
      if (mode === 'replace') await this.clear(s);
      await tx(s, 'readwrite', (st) => { for (const item of clean[s]) st.put(item); });
      counts[s] = clean[s].length;
      counts[s + 'Skipped'] = data[s].length - clean[s].length;
    }
    if (data.settings) {
      const cur = (await this.getKV('settings', null)) || {};
      await this.setKV('settings', { ...cur, ...sSettings(data.settings) });
    }
    return counts;
  },

  /** Bittet den Browser, die Daten nicht automatisch zu löschen */
  async persist() {
    try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch { /* ignore */ }
    return false;
  },
};
