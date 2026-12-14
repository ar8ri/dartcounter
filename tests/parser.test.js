import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parse, normalize, parseGermanNumberWord, isPossibleVisitScore, dartLabel, describe as describeRes } from '../js/parser.js';

const labels = (r) => r.darts.map(dartLabel);
const visit = (text, score, ctx) => {
  const r = parse(text, ctx);
  assert.equal(r.ok, true, `"${text}" sollte gültig sein: ${r.reason}`);
  assert.equal(r.kind, 'visit', `"${text}" sollte Aufnahme sein, ist ${r.kind}`);
  assert.equal(r.score, score, `"${text}"`);
};
const darts = (text, expected, ctx) => {
  const r = parse(text, ctx);
  assert.equal(r.ok, true, `"${text}" sollte gültig sein: ${r.reason}`);
  assert.equal(r.kind, 'darts', `"${text}" sollte Darts sein, ist ${r.kind}`);
  assert.deepEqual(labels(r), expected, `"${text}"`);
  return r;
};
const command = (text, cmd, ctx) => {
  const r = parse(text, ctx);
  assert.equal(r.ok, true, `"${text}" sollte gültig sein: ${r.reason}`);
  assert.equal(r.kind, 'command', `"${text}"`);
  assert.equal(r.command, cmd, `"${text}"`);
};
const invalid = (text, ctx) => {
  const r = parse(text, ctx);
  assert.equal(r.ok, false, `"${text}" sollte abgelehnt werden, ergab ${JSON.stringify(r)}`);
};

describe('Normalisierung', () => {
  test('Kleinschreibung, Umlaute, Satzzeichen', () => {
    assert.equal(normalize('Triple 20, 19. Doppel 5!'), 'triple 20 19 doppel 5');
    assert.equal(normalize('Fünfundzwanzig'), 'funfundzwanzig');
    assert.equal(normalize('fuenf'), 'funf');
    assert.equal(normalize('Zurück'), 'zuruck');
    assert.equal(normalize('T20'), 't 20');
    assert.equal(normalize('D-16'), 'd 16');
    assert.equal(normalize("Bull's Eye"), 'bulls eye');
    assert.equal(normalize('Dreißig'), 'dreissig');
  });
});

describe('Deutsche Zahlwörter', () => {
  const cases = {
    null: 0, eins: 1, zwei: 2, zwo: 2, drei: 3, funf: 5, elf: 11, zwolf: 12, sechzehn: 16, siebzehn: 17,
    zwanzig: 20, einundzwanzig: 21, funfundzwanzig: 25, dreissig: 30, vierzig: 40, funfzig: 50,
    siebenundfunfzig: 57, sechzig: 60, achtzig: 80, neunundneunzig: 99, hundert: 100, einhundert: 100,
    hunderteins: 101, hundertzwanzig: 120, hundertundzwanzig: 120, hunderteinundzwanzig: 121,
    hundertvierzig: 140, einhundertvierzig: 140, hundertsiebzig: 170, hundertachtzig: 180,
    hundertundachtzig: 180, einhundertachtzig: 180, zweihundert: 200,
  };
  for (const [w, n] of Object.entries(cases)) {
    test(`${w} = ${n}`, () => assert.equal(parseGermanNumberWord(w), n));
  }
  test('Kein Zahlwort', () => {
    assert.equal(parseGermanNumberWord('hallo'), null);
    assert.equal(parseGermanNumberWord('undzwanzig'), null);
    assert.equal(parseGermanNumberWord('hundertfoo'), null);
  });
});

describe('Aufnahme-Summe (Kontext: visit)', () => {
  test('Ziffern', () => {
    visit('85', 85);
    visit('180', 180);
    visit('0', 0);
    visit('26', 26);
    visit('100', 100);
    visit('140.', 140);
  });
  test('Zahlwörter', () => {
    visit('hundertachtzig', 180);
    visit('Hundertachtzig!', 180);
    visit('einhundertvierzig', 140);
    visit('hundert achtzig', 180);
    visit('hundert und achtzig', 180);
    visit('ein hundert vierzig', 140);
    visit('Fünfundachtzig', 85);
    visit('sechzig', 60);
    visit('neunundneunzig', 99);
    visit('hundert', 100);
    visit('sechsundzwanzig', 26);
    visit('Hundertvierzig.', 140);
  });
  test('Mit Füll- und Score-Wörtern', () => {
    visit('85 Punkte', 85);
    visit('Hundert Punkte', 100);
    visit('und dann 60', 60);
    visit('äh 45', 45);
    visit('insgesamt 81', 81);
  });
  test('Null-Aufnahmen', () => {
    visit('null', 0);
    visit('nichts', 0);
    visit('kein Score', 0);
    visit('No Score', 0);
    visit('keine Punkte', 0);
  });
  test('Englisch', () => {
    visit('one hundred and eighty', 180);
    visit('one hundred and forty', 140);
    visit('sixty', 60);
    visit('twenty six', 26);
    visit('one hundred and twenty one', 121);
  });
  test('Unmögliche Aufnahmen werden abgelehnt', () => {
    for (const n of [163, 166, 169, 172, 173, 175, 176, 178, 179]) invalid(String(n));
    invalid('181');
    invalid('hundertneunundsiebzig');
  });
  test('Mögliche Grenzwerte', () => {
    for (const n of [170, 171, 174, 177, 167, 168, 164]) visit(String(n), n);
  });
});

describe('Einzelne Darts', () => {
  test('Triple-Varianten', () => {
    darts('Triple 20', ['T20']);
    darts('triple zwanzig', ['T20']);
    darts('Tripel 19', ['T19']);
    darts('Trippel 18', ['T18']);
    darts('Dreifach 20', ['T20']);
    darts('dreifache neunzehn', ['T19']);
    darts('T20', ['T20']);
    darts('T 20', ['T20']);
    darts('t-20', ['T20']);
    darts('treble twenty', ['T20']);
    darts('Triple20', ['T20']);
    darts('Triplezwanzig', ['T20']);
    darts('Dreifachsiebzehn', ['T17']);
  });
  test('Doppel-Varianten', () => {
    darts('Doppel 5', ['D5']);
    darts('Double 16', ['D16']);
    darts('doppelt acht', ['D8']);
    darts('D 20', ['D20']);
    darts('D16', ['D16']);
    darts('Doppelsechzehn', ['D16']);
    darts('Doppel-Zwölf', ['D12']);
    darts('Double Top', ['D20']);
    darts('Tops', ['D20']);
    darts('Madhouse', ['D1']);
  });
  test('Single-Varianten', () => {
    darts('Single 20', ['20']);
    darts('einfach 19', ['19']);
    darts('S 5', ['5']);
  });
  test('Bull', () => {
    darts('Bull', ['25']);
    darts('Single Bull', ['25']);
    darts('Bully', ['25']);
    darts('Bullseye', ['Bull']);
    darts("Bull's Eye", ['Bull']);
    darts('Bulls Eye', ['Bull']);
    darts('Doppel Bull', ['Bull']);
    darts('Double Bull', ['Bull']);
    darts('Doppelbull', ['Bull']);
    darts('D-Bull', ['Bull']);
    invalid('Triple Bull');
  });
  test('Daneben', () => {
    darts('daneben', ['Miss']);
    darts('Miss', ['Miss']);
    darts('vorbei', ['Miss']);
  });
  test('Bull-Werte', () => {
    assert.equal(parse('Bull').total, 25);
    assert.equal(parse('Bullseye').total, 50);
  });
});

describe('Mehrere Darts pro Aufnahme', () => {
  test('Beispiel aus der Anforderung', () => {
    const r = darts('Triple 20, 19, Doppel 5', ['T20', '19', 'D5']);
    assert.equal(r.total, 89);
  });
  test('Verschiedene Formulierungen', () => {
    darts('Triple 20 Triple 20 Triple 20', ['T20', 'T20', 'T20']);
    assert.equal(parse('T20 T20 T20').total, 180);
    darts('20, 20, 20', ['20', '20', '20']);
    darts('20 und 5 und 1', ['20', '5', '1']);
    darts('zwanzig, fünf, eins', ['20', '5', '1']);
    darts('Triple 19, Triple 19, Bull', ['T19', 'T19', '25']);
    darts('Triple 20, Triple 20, Bullseye', ['T20', 'T20', 'Bull']);
    darts('Doppel 16, daneben, Doppel 8', ['D16', 'Miss', 'D8']);
    darts('daneben daneben daneben', ['Miss', 'Miss', 'Miss']);
    darts('Triple zwanzig, neunzehn, Doppel fünf', ['T20', '19', 'D5']);
    darts('dreifach zwanzig dann einfach eins', ['T20', '1']);
    darts('T20, D16', ['T20', 'D16']);
    darts('Single 20, Triple 20, daneben', ['20', 'T20', 'Miss']);
    darts('Triple 20 null Doppel 10', ['T20', 'Miss', 'D10']);
  });
  test('Zusammengeklebte Zahlen von Safari', () => {
    darts('Triple 2019 Doppel 5', ['T20', '19', 'D5']);
    darts('2019', ['20', '19']);
    darts('201919', ['20', '19', '19']);
  });
  test('Zu viele Darts', () => {
    invalid('20 20 20 20');
    invalid('Triple 20 Triple 20 Triple 20 Triple 20');
  });
  test('Ungültige Felder', () => {
    invalid('Triple 21');
    invalid('Doppel 30');
    invalid('Triple 0');
    invalid('Doppel 22 Triple 1');
  });
  test('maxDarts im Kontext', () => {
    invalid('20 20 20', { maxDarts: 2 });
    darts('20 20', ['20', '20'], { maxDarts: 2 });
  });
});

describe('Kontext: einzelner Dart (laufende Aufnahme)', () => {
  const ctx = { expect: 'dart' };
  test('Zahl = Single', () => {
    darts('19', ['19'], ctx);
    darts('neunzehn', ['19'], ctx);
    darts('25', ['25'], ctx);
    darts('50', ['Bull'], ctx);
    darts('null', ['Miss'], ctx);
    darts('nichts', ['Miss'], ctx);
  });
  test('Zu große Zahl ist kein Dart', () => {
    invalid('45', ctx);
    invalid('21', ctx);
  });
});

describe('Kontext: Treffer (Training)', () => {
  const ctx = { expect: 'hits' };
  const hits = (text, n, c = ctx) => {
    const r = parse(text, c);
    assert.equal(r.ok, true, `"${text}": ${r.reason}`);
    assert.equal(r.kind, 'hits', `"${text}"`);
    assert.equal(r.hits, n, `"${text}"`);
  };
  test('Varianten', () => {
    hits('2', 2);
    hits('zwei', 2);
    hits('zwo', 2);
    hits('2 Treffer', 2);
    hits('zwei Treffer', 2);
    hits('einen Treffer', 1);
    hits('ein Treffer', 1);
    hits('eins', 1);
    hits('drei Treffer', 3);
    hits('kein Treffer', 0);
    hits('keinen Treffer', 0);
    hits('null', 0);
    hits('nichts', 0);
    hits('daneben', 0);
    hits('nicht getroffen', 0);
    hits('zwei drin', 2);
    hits('Treffer', 1);
  });
  test('Grenzen', () => {
    invalid('4', ctx);
    invalid('vier Treffer', ctx);
    hits('5', 5, { expect: 'hits', maxHits: 6 });
  });
  test('Darts im Treffer-Kontext bleiben Darts', () => {
    darts('Doppel 1, daneben, Doppel 1', ['D1', 'Miss', 'D1'], ctx);
  });
  test('Multiplikatoren ohne Zahl (Shanghai)', () => {
    const r = parse('Triple, Doppel, Single', { expect: 'hits', allowBareMult: true });
    assert.equal(r.kind, 'darts');
    assert.deepEqual(r.darts.map((d) => d.mult), [3, 2, 1]);
    assert.equal(r.darts[0].num, null);
    const r2 = parse('Triple Triple daneben', { allowBareMult: true });
    assert.deepEqual(r2.darts.map((d) => d.mult), [3, 3, 0]);
    invalid('Triple');
    invalid('Doppel');
  });
});

describe('Kontext: Dart-Anzahl (Checkout)', () => {
  const ctx = { expect: 'count' };
  const count = (text, n, c = ctx) => {
    const r = parse(text, c);
    assert.equal(r.ok, true, `"${text}": ${r.reason}`);
    assert.equal(r.kind, 'count', `"${text}"`);
    assert.equal(r.count, n);
  };
  test('Varianten', () => {
    count('2', 2);
    count('drei', 3);
    count('mit zwei', 2);
    count('mit 2 Darts', 2, {});
    count('zwei Darts', 2, {});
    count('ein Dart', 1, {});
    count('mit einem Dart', 1, {});
    count('mit einem', 1);
    count('mit dem dritten', 3, {});
    count('mit dem ersten Dart', 1, {});
    count('im zweiten', 2, {});
  });
  test('Ungültig', () => {
    invalid('4', ctx);
    invalid('null', ctx);
    invalid('vier Darts');
  });
});

describe('Befehle', () => {
  test('Rückgängig', () => {
    command('zurück', 'undo');
    command('Zurück!', 'undo');
    command('rückgängig', 'undo');
    command('rückgängig machen', 'undo');
    command('mach rückgängig', 'undo');
    command('Undo', 'undo');
    command('letzte zurück', 'undo');
    command('nein zurück', 'undo');
  });
  test('Falsch', () => {
    command('falsch', 'wrong');
    command('Falsch!', 'wrong');
    command('nein', 'wrong');
    command('stopp', 'wrong');
    command('das war falsch', 'wrong');
    command('nein falsch', 'wrong');
  });
  test('Bestätigen', () => {
    command('ja', 'confirm');
    command('passt', 'confirm');
    command('richtig', 'confirm');
    command('OK', 'confirm');
    command('okay', 'confirm');
  });
  test('Bust', () => {
    command('Bust', 'bust');
    command('bust!', 'bust');
    command('überworfen', 'bust');
    command('Bus', 'bust');
  });
  test('Nächster', () => {
    command('nächster', 'next');
    command('Nächster Spieler', 'next');
    command('weiter', 'next');
    command('next', 'next');
    command('Spiel weiter', 'next');
  });
  test('Pause / Fortsetzen', () => {
    command('Pause', 'pause');
    command('pausieren', 'pause');
    command('fortsetzen', 'resume');
    command('weitermachen', 'resume');
    command('los', 'resume');
  });
  test('Befehl mit Zahl ist ungültig', () => {
    invalid('zurück 20');
    invalid('Bust 60');
  });
});

describe('Schutz vor Gesprächen', () => {
  const chatter = [
    'Hallo wie geht es dir',
    'Ich hole mir mal ein Bier',
    'Das war ein guter Wurf',
    'wer ist dran',
    'Ich habe heute 20 Euro bezahlt',
    'Kannst du mal das Licht anmachen',
    'Der Pfeil ist kaputt',
    'Schatz, das Essen ist fertig',
    'Triple 20 war knapp',
    'zweimal Pizza bitte',
    'oh nein',
    'Mist',
    'Scheiße daneben',
    'geil',
  ];
  for (const s of chatter) test(`"${s}" wird ignoriert`, () => invalid(s));
  test('Leere Eingabe', () => {
    invalid('');
    invalid('   ');
    invalid('und dann');
  });
});

describe('Hilfsfunktionen', () => {
  test('isPossibleVisitScore', () => {
    assert.equal(isPossibleVisitScore(180), true);
    assert.equal(isPossibleVisitScore(179), false);
    assert.equal(isPossibleVisitScore(-1), false);
    assert.equal(isPossibleVisitScore(181), false);
    assert.equal(isPossibleVisitScore(1), true);
  });
  test('describe', () => {
    assert.equal(describeRes(parse('Triple 20, 19, Doppel 5')), 'T20 · 19 · D5 = 89');
    assert.equal(describeRes(parse('180')), '180');
    assert.equal(describeRes(parse('zurück')), 'Zurück');
  });
});
