// =====================================================================
// Dauerhafte Spracherkennung für iOS/iPadOS Safari (webkitSpeechRecognition)
//
// Safari beendet die Erkennung regelmäßig von selbst (Stille, ~60 s Limit,
// Netzwerk). Wir starten dann automatisch neu, solange der Nutzer das
// Mikro nicht ausgeschaltet hat. Während der Caller spricht, wird die
// Erkennung pausiert, damit sie die eigene Ansage nicht "hört".
// =====================================================================

const Recognition = typeof window !== 'undefined'
  ? (window.SpeechRecognition || window.webkitSpeechRecognition)
  : null;

export const MIC_STATES = {
  UNSUPPORTED: 'unsupported', // Browser kann es nicht
  OFF: 'off',                 // aus (Nutzer)
  STARTING: 'starting',       // wird gestartet
  LISTENING: 'listening',     // hört zu
  PAUSED: 'paused',           // pausiert (Caller spricht / Spiel pausiert)
  NEEDS_TAP: 'needs-tap',     // iOS verlangt eine Berührung zum Neustart
  DENIED: 'denied',           // Berechtigung verweigert
  ERROR: 'error',
};

export class SpeechInput {
  constructor({ lang = 'de-DE', onPhrase, onInterim, onState } = {}) {
    this.lang = lang;
    this.onPhrase = onPhrase || (() => {});   // (text, {final}) => boolean  (true = verarbeitet)
    this.onInterim = onInterim || (() => {});
    this.onState = onState || (() => {});
    this.supported = !!Recognition;
    this.wanted = false;     // Nutzer möchte, dass zugehört wird
    this.pauseCount = 0;     // >0 = pausiert (z. B. Caller spricht)
    this.rec = null;
    this.running = false;
    this.state = this.supported ? MIC_STATES.OFF : MIC_STATES.UNSUPPORTED;
    this.restartTimer = null;
    this.interimTimer = null;
    this.consumed = 0;       // Index der bereits verarbeiteten Ergebnisse
    this.failures = 0;       // schnelle Fehlstarts in Folge
    this.lastStart = 0;
    this.interimDelay = 1100; // ms Stille, bevor ein Zwischenergebnis übernommen wird
  }

  setState(s) {
    if (this.state !== s) { this.state = s; this.onState(s); }
  }

  /** Muss beim ersten Mal aus einem Tap heraus aufgerufen werden (iOS). */
  start() {
    if (!this.supported) return false;
    this.wanted = true;
    this.failures = 0;
    this._startNow();
    return true;
  }

  stop() {
    this.wanted = false;
    clearTimeout(this.restartTimer);
    clearTimeout(this.interimTimer);
    this._kill();
    this.setState(this.supported ? MIC_STATES.OFF : MIC_STATES.UNSUPPORTED);
  }

  toggle() { this.wanted ? this.stop() : this.start(); }

  /** Pausieren (verschachtelbar). Gibt Funktion zum Fortsetzen zurück. */
  pause() {
    this.pauseCount++;
    clearTimeout(this.restartTimer);
    clearTimeout(this.interimTimer);
    this._kill();
    if (this.wanted) this.setState(MIC_STATES.PAUSED);
    let done = false;
    return () => { if (!done) { done = true; this.resume(); } };
  }

  resume() {
    this.pauseCount = Math.max(0, this.pauseCount - 1);
    if (this.pauseCount === 0 && this.wanted) this._scheduleRestart(250);
  }

  /** Nach einem Tap, wenn iOS den Auto-Neustart blockiert hat. */
  retryFromGesture() {
    if (!this.wanted) return this.start();
    this.failures = 0;
    this._startNow();
  }

  /** Puffer leeren (nach einer übernommenen Eingabe). */
  flush() {
    clearTimeout(this.interimTimer);
    if (this.running && this.rec) {
      // abort() leert die Ergebnisliste; onend startet sofort neu
      this.flushing = true;
      try { this.rec.abort(); } catch { /* ignore */ }
    }
  }

  // ---------------------------------------------------------------

  _create() {
    const rec = new Recognition();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;

    rec.onstart = () => {
      this.running = true;
      this.consumed = 0;
      this.setState(MIC_STATES.LISTENING);
    };
    rec.onresult = (e) => this._handleResult(e);
    rec.onerror = (e) => {
      const err = e.error;
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        // Entweder generell verweigert oder iOS verlangt eine Geste
        this.running = false;
        if (this.everStarted) this.setState(MIC_STATES.NEEDS_TAP);
        else { this.wanted = false; this.setState(MIC_STATES.DENIED); }
        this.blocked = true;
        return;
      }
      if (err === 'aborted' || err === 'no-speech') return; // normal
      this.lastError = err;
    };
    rec.onend = () => {
      this.running = false;
      this.rec = null;
      if (this.blocked) { this.blocked = false; return; }
      if (!this.wanted) return;
      if (this.pauseCount > 0) { this.flushing = false; this.setState(MIC_STATES.PAUSED); return; }
      if (this.flushing) { this.flushing = false; this.failures = 0; this._scheduleRestart(60); return; }
      // Schnelle Fehlstarts erkennen (z. B. kein Netz) -> Backoff
      const lived = Date.now() - this.lastStart;
      if (lived < 1000) this.failures++; else this.failures = 0;
      if (this.failures > 6) { this.setState(MIC_STATES.NEEDS_TAP); return; }
      this._scheduleRestart(this.failures ? Math.min(3000, 300 * this.failures) : 120);
    };
    return rec;
  }

  _scheduleRestart(ms) {
    clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => this._startNow(), ms);
  }

  _startNow() {
    clearTimeout(this.restartTimer);
    if (!this.wanted || this.pauseCount > 0) return;
    if (this.running) return;
    try {
      this.rec = this._create();
      this.lastStart = Date.now();
      this.setState(MIC_STATES.STARTING);
      this.rec.start();
      this.everStarted = true;
    } catch (err) {
      // InvalidStateError = läuft schon; sonst: Geste nötig
      if (err && err.name === 'InvalidStateError') return;
      this.setState(MIC_STATES.NEEDS_TAP);
    }
  }

  _kill() {
    if (this.rec) {
      const r = this.rec;
      this.rec = null;
      r.onend = null; r.onresult = null; r.onerror = null;
      try { r.abort(); } catch { /* ignore */ }
    }
    this.running = false;
  }

  _handleResult(e) {
    if (this.pauseCount > 0) return;
    const results = e.results;
    // Finale Ergebnisse, die neu sind
    for (let i = this.consumed; i < results.length; i++) {
      const res = results[i];
      if (!res.isFinal) break;
      this.consumed = i + 1;
      clearTimeout(this.interimTimer);
      const alts = [];
      for (let a = 0; a < res.length; a++) alts.push(res[a].transcript);
      if (this._emit(alts, true)) { this.flush(); return; }
    }
    // Zwischenergebnis (iOS liefert im Dauer-Modus oft nie "final")
    let interim = '';
    const alts = [];
    for (let i = this.consumed; i < results.length; i++) {
      interim += results[i][0].transcript + ' ';
      if (i === results.length - 1) for (let a = 1; a < results[i].length; a++) alts.push(results[i][a].transcript);
    }
    interim = interim.trim();
    if (!interim) return;
    this.onInterim(interim);
    clearTimeout(this.interimTimer);
    const snapshot = results.length;
    this.interimTimer = setTimeout(() => {
      // nach kurzer Stille übernehmen
      if (this._emit([interim, ...alts], false)) {
        this.consumed = snapshot;
        this.flush();
      }
    }, this.interimDelay);
  }

  /** Probiert alle Alternativen, bis eine gültig ist. */
  _emit(alternatives, final) {
    for (const text of alternatives) {
      if (text && this.onPhrase(text.trim(), { final })) return true;
    }
    if (final) this.onInterim('');
    return false;
  }
}
