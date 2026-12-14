// =====================================================================
// Caller: Ansagen im Stil eines TV-Callers (Englisch) oder Deutsch.
//
// Jede Ansage besteht aus Bausteinen { clip, text, rate, pitch }:
//  - Gibt es eine eigene Aufnahme (Sound-Pack) für `clip`, wird sie gespielt.
//  - Sonst wird `text` per Sprachausgabe gesprochen.
// Während der gesamten Ansage ist die Spracherkennung pausiert.
// =====================================================================

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** 180 -> "one hundred and eighty" (britisch) */
export function englishNumber(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
  const h = Math.floor(n / 100), r = n % 100;
  return ONES[h] + ' hundred' + (r ? ' and ' + englishNumber(r) : '');
}
const ORD_EN = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth'];
const ordEn = (n) => ORD_EN[n - 1] || `${n}th`;

/** Qualität einer Stimme für den TV-Caller (höher = besser) */
export function voiceScore(v) {
  let s = 0;
  if (/en-gb/i.test(v.lang)) s += 50;
  else if (/^en/i.test(v.lang)) s += 10;
  if (/premium/i.test(v.voiceURI + v.name)) s += 40;
  if (/enhanced|verbessert/i.test(v.voiceURI + v.name)) s += 30;
  if (/daniel|arthur|oliver|malcolm|george/i.test(v.name)) s += 20;
  if (/compact|eloquence|novelty|grandpa|grandma|bubbles|bells|bahh|boing|whisper|zarvox|trinoids|organ|cellos|wobble|jester|superstar|bad news|good news/i.test(v.name + v.voiceURI)) s -= 100;
  return s;
}

export class Caller {
  constructor(settings, hooks = {}, pack = null) {
    this.settings = settings;
    this.hooks = hooks;
    this.pack = pack;
    this.chain = Promise.resolve();
    this.supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    this.voices = [];
    if (this.supported) {
      const load = () => { this.voices = speechSynthesis.getVoices(); this.hooks.onVoices?.(this.voices); };
      load();
      speechSynthesis.addEventListener?.('voiceschanged', load);
    }
  }

  get lang() { return this.settings.callerStyle === 'de' ? 'de' : 'en'; }
  get enabled() { return this.settings.callerOn && (this.supported || this.usePack); }
  get usePack() { return !!(this.pack && this.settings.useSoundPack && this.pack.count); }

  /** iOS: Sprachausgabe/Audio muss einmal aus einem Tap heraus gestartet werden */
  unlock() {
    this.pack?.unlock();
    if (!this.supported || this.unlocked) return;
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
      this.unlocked = true;
    } catch { /* ignore */ }
  }

  pickVoice() {
    const want = this.lang === 'en' ? this.settings.voiceEn : this.settings.voiceDe;
    const prefix = this.lang === 'en' ? 'en' : 'de';
    const list = this.voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith(prefix));
    const chosen = list.find((v) => v.voiceURI === want);
    if (chosen) return chosen;
    if (prefix === 'en') return [...list].sort((a, b) => voiceScore(b) - voiceScore(a))[0] || null;
    return [...list].sort((a, b) => (/premium|enhanced/i.test(b.voiceURI) ? 1 : 0) - (/premium|enhanced/i.test(a.voiceURI) ? 1 : 0))[0] || null;
  }

  /** Freitext sprechen (TTS) */
  say(text, { rate = 1, pitch = 1, force = false } = {}) {
    if (!text) return Promise.resolve();
    return this.sayParts([{ text, rate, pitch }], { force });
  }

  /** Bausteine nacheinander abspielen (Aufnahme oder TTS), Erkennung pausiert */
  sayParts(parts, { force = false } = {}) {
    if (!parts.length || (!this.enabled && !force)) return Promise.resolve();
    this.chain = this.chain.then(async () => {
      const resume = this.hooks.onStart ? this.hooks.onStart() : null;
      try {
        for (const p of parts) {
          let played = false;
          if (p.clip && this.usePack && this.pack.has(p.clip)) {
            this.pack.volume = this.settings.volume ?? 1;
            played = await this.pack.play(p.clip).catch(() => false);
          }
          if (!played && p.text && this.supported) await this._tts(p.text, p.rate || 1, p.pitch || 1);
        }
      } finally {
        // kurze Pause, damit der Nachhall nicht erkannt wird
        await new Promise((r) => setTimeout(r, 350));
        resume?.();
        this.hooks.onEnd?.();
      }
    });
    return this.chain;
  }

  _tts(text, rate, pitch) {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
      const u = new SpeechSynthesisUtterance(text);
      const v = this.pickVoice();
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = this.lang === 'en' ? 'en-GB' : 'de-DE';
      u.volume = this.settings.volume ?? 1;
      u.rate = (this.settings.rate ?? 1) * rate;
      u.pitch = pitch;
      u.onend = finish;
      u.onerror = finish;
      // Fallback: iOS feuert onend nicht immer
      const timer = setTimeout(finish, 2500 + (text.length * 110) / rate);
      try { speechSynthesis.speak(u); } catch { finish(); }
    });
  }

  stop() { if (this.supported) speechSynthesis.cancel(); this.pack?.stop(); }

  // ---------- Ansagen ----------

  scoreParts(score, bust) {
    const clip = bust ? 'bust' : 's' + score;
    if (this.lang === 'en') {
      if (bust || score === 0) return [{ clip: bust ? 'bust' : 's0', text: 'No score!', rate: 0.95 }];
      // Gedehnte TV-Ansage: "One hundred and ... eigh-tyyy!"
      if (score === 180) return [{ clip, text: 'One hundred and', rate: 0.85, pitch: 1.05, next: { text: 'eighty!', rate: 0.5, pitch: 1.25 } }];
      if (score >= 100) {
        const rest = score % 100;
        return [{ clip, text: rest ? `One hundred and ${englishNumber(rest)}!` : 'One hundred!', rate: 0.86, pitch: 1.1 }];
      }
      return [{ clip, text: englishNumber(score), rate: 0.92 }];
    }
    if (bust) return [{ clip, text: 'Überworfen' }];
    if (score === 0) return [{ clip, text: 'Kein Score' }];
    if (score === 180) return [{ clip, text: 'Hundertachtzig!', rate: 0.75, pitch: 1.15 }];
    return [{ clip, text: String(score), rate: score >= 100 ? 0.88 : 1, pitch: score >= 100 ? 1.08 : 1 }];
  }

  /** Bausteine mit Folge-Teil (z. B. das gedehnte "eighty") auflösen */
  _expand(parts) {
    const out = [];
    for (const p of parts) {
      if (p.next) {
        // Mit Aufnahme: nur der Clip; ohne: zwei TTS-Teile
        if (p.clip && this.usePack && this.pack.has(p.clip)) out.push({ clip: p.clip });
        else { out.push({ text: p.text, rate: p.rate, pitch: p.pitch }); out.push(p.next); }
      } else out.push(p);
    }
    return out;
  }

  callScore(score, bust) { return this.sayParts(this._expand(this.scoreParts(score, bust))); }

  callRequire(name, rem, route) {
    const parts = [];
    if (this.lang === 'en') {
      if (name) parts.push({ text: name + ',' });
      parts.push({ clip: 'you_require', text: 'you require', rate: 0.95 });
      parts.push({ clip: 's' + rem, text: englishNumber(rem), rate: 0.92, numOnly: true });
    } else {
      if (name) parts.push({ text: name + ',' });
      parts.push({ clip: 'you_require', text: 'noch' });
      parts.push({ clip: 's' + rem, text: String(rem), numOnly: true });
    }
    if (route) parts.push({ text: route, rate: 0.95 });
    return this.sayParts(parts);
  }

  callLeg({ name, legNo, setWon, matchWon, setNo }) {
    const clip = matchWon ? 'game_shot_match' : setWon ? 'game_shot_set' : 'game_shot';
    let text;
    if (this.lang === 'en') {
      text = matchWon ? 'Game shot, and the match!' : setWon ? `Game shot, and the ${ordEn(setNo)} set!` : `Game shot, and the ${ordEn(legNo)} leg!`;
    } else {
      text = matchWon ? 'Game Shot! Spiel, Satz und Sieg!' : setWon ? 'Game Shot! Satz!' : 'Game Shot! Leg!';
    }
    return this.sayParts([{ clip, text, rate: 0.9, pitch: 1.1 }, { text: this.lang === 'en' ? `${name}!` : `für ${name}!` }]);
  }

  callGameOn(name) {
    if (this.lang === 'en') return this.sayParts([{ text: name }, { clip: 'to_throw_first', text: 'to throw first.' }, { clip: 'game_on', text: 'Game on!', rate: 0.9, pitch: 1.1 }]);
    return this.sayParts([{ text: `${name} beginnt.` }, { clip: 'game_on', text: 'Game on!' }]);
  }

  callTurn(name) { return this.say(this.lang === 'en' ? name : `${name} ist dran`); }

  /** Probe-Ansage für die Einstellungen */
  demo(name = 'Anna') {
    const force = { force: true };
    return this.sayParts(this._expand(this.scoreParts(180, false)), force)
      .then(() => this.sayParts([{ text: name + ',' }, { clip: 'you_require', text: this.lang === 'en' ? 'you require' : 'noch' }, { clip: 's32', text: this.lang === 'en' ? 'thirty-two' : '32' }], force));
  }
}
