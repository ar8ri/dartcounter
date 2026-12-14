# 🎯 Dartcaller – Steeldart-Zähler mit Spracheingabe

Statische Web-App (PWA) für iPad und iPhone. Punkte ansagen statt tippen, ein Caller im TV-Stil sagt die Scores an.
Kein Backend, kein Login. Alle Daten bleiben auf dem Gerät (IndexedDB) und lassen sich als JSON sichern.

## Funktionen

| Bereich | Inhalt |
|---|---|
| **Spracheingabe** | Mikro bleibt dauerhaft an und startet automatisch neu. Während der Caller spricht, hört die App nicht zu. Erkanntes wird 2 s groß angezeigt („falsch“ verwirft es). |
| **Eingabearten** | Pro Aufnahme („85“, „hundertachtzig“) oder pro Dart („Triple 20, 19, Doppel 5“). Ersatz ohne Sprache: Dartscheibe zum Antippen und Ziffernblock. |
| **Caller** | Englischer TV-Stil („One hundred and eighty!“, „Game shot, and the leg!“, „You require 32“) oder Deutsch. Stimme, Lautstärke und Tempo wählbar. |
| **Caller-Studio** | Eigene Caller-Stimme aufnehmen (geführt, Satz für Satz, Stille wird abgeschnitten) oder Audiodateien per Dateiname importieren. Fehlende Ansagen ergänzt die Sprachausgabe. Pack als Datei exportieren, um es z. B. vom iPad aufs iPhone zu übertragen. |
| **X01** | 301/501/701, Single-/Double-/Master-Out, Double-In, Legs und Sätze, 1–6 Spieler, Bust-Erkennung, Checkout-Wege passend zum Out-Modus |
| **Around the Clock** | Single, Doppel oder Triple, mit mehreren Spielern |
| **Trainings** | Bob's 27, 121 Checkout, Zufalls-Checkout (Bereich wählbar), Doppel-Training (Rundgang oder Lieblingsdoppel), 99 Darts auf T20/T19, Halve-It, Shanghai, Catch 40. Jeweils mit Rekord und Verlauf. |
| **Statistik** | 3-Dart-Average, First-9-Average, Checkout-Quote, Darts pro Leg, bestes Leg, 180er/140+/100+, höchstes Finish, Trefferquote pro Doppel, Heatmap, Verlauf nach Wochen/Monaten, Filter nach Zeitraum und Spielmodus |
| **Gerät** | Display bleibt an (Wake Lock), läuft offline (Service Worker), installierbar, optimiert für iPad quer und iPhone hoch |

## Sprachbefehle

| Was | Beispiele |
|---|---|
| Aufnahme | „85“, „hundertvierzig“, „hundert achtzig“, „one hundred and eighty“, „kein Score“, „null“ |
| Einzeldarts | „Triple 20, 19, Doppel 5“ · „T20 T20 T19“ · „Dreifach zwanzig“ · „Doppelsechzehn“ · „Double Tops“ |
| Bull | „Bull“ / „Single Bull“ = 25 · „Bullseye“ / „Doppel Bull“ = 50 |
| Daneben | „daneben“, „Miss“, „vorbei“ |
| Trainings | „2 Treffer“, „kein Treffer“, „Doppel, daneben, Doppel“ (bei Shanghai: „Triple, Single, daneben“) |
| Checkout-Frage | „mit zwei Darts“, „drei“, „mit dem ersten“ |
| Befehle | „zurück“ / „rückgängig“, „falsch“ / „nein“, „ja“ / „OK“ (sofort übernehmen), „Bust“ / „überworfen“, „nächster“ / „weiter“, „Pause“ → „weiter“ / „fortsetzen“ |

**Schutz vor Gesprächen:** Es wird nur übernommen, was komplett aus Dart-Wörtern besteht.
„Ich hole mir ein Bier“ oder „Triple 20 war knapp“ werden ignoriert. Unmögliche Scores (z. B. 179) werden abgelehnt.

## Auf GitHub Pages veröffentlichen

GitHub Pages liefert HTTPS. Das ist Pflicht, sonst gibt Safari das Mikrofon nicht frei.

1. Auf github.com ein **neues Repository** anlegen, z. B. `dartcaller`, Sichtbarkeit **Public**.
   Für private Repos ist GitHub Pages nur mit einem kostenpflichtigen Plan verfügbar.
2. Dateien hochladen, entweder per **Web** oder per **Git**:
   - **Web:** Im leeren Repo auf „uploading an existing file“ klicken. Den *Inhalt* des Ordners `dartcaller/` hineinziehen (`index.html` muss im Hauptverzeichnis liegen), dann „Commit changes“.
   - **Git:**
     ```bash
     cd dartcaller
     git add . && git commit -m "Dartcaller"
     git branch -M main
     git remote add origin https://github.com/<DEIN-NAME>/dartcaller.git
     git push -u origin main
     ```
3. Im Repo **Settings → Pages** öffnen.
   Unter „Build and deployment“ als Source **Deploy from a branch** wählen, dann Branch **main**, Ordner **/ (root)** und **Save**.
4. Nach 1–2 Minuten ist die App erreichbar unter
   `https://<DEIN-NAME>.github.io/<REPO-NAME>/` (der Link steht auch oben auf der Pages-Seite).
5. **Auf iPad/iPhone installieren:** Den Link in **Safari** öffnen, dann **Teilen-Symbol → „Zum Home-Bildschirm“**.
6. **Updates:** Dateien ändern, in `sw.js` die Zeile `const VERSION = 'dartcaller-v1.0.0'` hochzählen und pushen.
   Die App lädt die neue Version beim übernächsten Öffnen.

Die Datei `.nojekyll` sorgt dafür, dass GitHub die Dateien unverändert ausliefert.

## Echter Caller-Sound

Die Stimmen der TV-Caller sind geschützte Aufnahmen realer Personen, deshalb liefert die App keine mit.
Für Ally-Pally-Atmosphäre: **Einstellungen → Caller-Studio** öffnen und die Ansagen selbst (oder mit jemandem mit Caller-Stimme) aufnehmen – laut, gedehnt, mit Emotion.
Am besten mit den wichtigsten anfangen (Game on, 180, Game shot, You require, 100, 140, 60, 45, 26 …), der Rest kommt per Sprachausgabe.

Eigene oder lizenzierte Audiodateien lassen sich auch importieren. Der Dateiname bestimmt die Ansage:

| Datei | Ansage |
|---|---|
| `0.mp3` … `180.mp3` | Score der Aufnahme (auch die Zahl bei „You require …“) |
| `you_require.mp3` | „You require …“ |
| `game_on.mp3`, `to_throw_first.mp3` | Spielbeginn |
| `game_shot.mp3`, `game_shot_set.mp3`, `game_shot_match.mp3` | Leg / Satz / Match gewonnen |
| `bust.mp3` | Überworfen |

Formate: mp3, m4a/aac, wav. Spielernamen werden immer per Sprachausgabe gesprochen.

## Lokal testen

```bash
cd dartcaller
npm test                 # 148 Unit-Tests (Parser, Checkout, X01, Trainings, Spracherkennung, Caller, Import-Prüfung)
python3 -m http.server 8080
```

Danach im Browser `http://localhost:8080` öffnen. Spracherkennung gibt es in Safari und Chrome.
Auf dem iPad funktioniert das Mikrofon nur über HTTPS, also über GitHub Pages.

## iOS-Einschränkungen (nicht umgehbar)

1. **Diktierfunktion muss an sein.** Die Web-Spracherkennung nutzt Apples Diktierdienst:
   *Einstellungen → Allgemein → Tastatur → Diktierfunktion aktivieren.*
   Auch Siri bzw. die Spracherkennung darf nicht per Bildschirmzeit gesperrt sein.
2. **Ein erster Tipp ist Pflicht.** iOS startet Mikrofon und Sprachausgabe nur nach einer Berührung.
   Das passiert beim Tipp auf „Game on“. Danach startet die App die Erkennung selbst neu.
   Blockiert iOS das trotzdem, wird das Mikro-Symbol rot („Tippen!“). Ein Tipp auf die Anzeige genügt dann.
3. **Mikrofon-Abfrage kann sich wiederholen.** Safari fragt die Mikrofon-Erlaubnis teils bei jedem Start erneut ab.
   Dauerhaft erlauben: in Safari **aA → Website-Einstellungen → Mikrofon → Erlauben**
   oder unter *Einstellungen → Apps → Safari → Mikrofon*.
4. **Kurze Lücken beim Zuhören.** Safari beendet die Erkennung nach Stille oder etwa einer Minute.
   Die App startet sofort neu, trotzdem kann ein Wort genau in dieser Lücke verloren gehen. Dann einfach wiederholen.
5. **Internet für die Erkennung.** Je nach Gerät und Sprache schickt iOS das Audio zur Erkennung an Apple-Server.
   Die App selbst läuft offline. Ohne Netz funktioniert dann aber nur Scheibe und Ziffernblock.
6. **Home-Bildschirm-Modus.** Auf manchen iOS-Versionen ist die Spracherkennung in installierten Web-Apps unzuverlässig oder nicht verfügbar.
   Bleibt das Mikro dort rot, die Seite direkt im Safari-Tab nutzen. Daten und Funktionen sind identisch, aber Safari-Tab und Home-Bildschirm-App haben **getrennte Speicher**.
7. **Lautstärke der Ansagen.** Bei aktivem Mikrofon schaltet iOS die Audio-Ausgabe in einen Gesprächsmodus.
   Ansagen können dadurch leiser sein oder auf dem iPhone aus dem Hörer-Lautsprecher kommen.
   Die App pausiert die Erkennung während jeder Ansage, das hilft meist. Ein Bluetooth-Lautsprecher ist die sicherste Lösung.
8. **Stimmen.** Web-Apps bekommen keine Siri-Stimmen.
   Für einen guten britischen Caller unter *Einstellungen → Bedienungshilfen → Gesprochene Inhalte → Stimmen → Englisch* die Stimme **„Daniel (Verbessert)“** laden und in der App auswählen.
9. **Display anlassen.** Wake Lock braucht iOS 16.4 oder neuer. Ältere Versionen hatten im Home-Bildschirm-Modus Fehler.
   Notlösung: *Einstellungen → Anzeige & Helligkeit → Automatische Sperre → Nie*.
10. **Kein Hintergrundbetrieb.** Bei gesperrtem Bildschirm oder App-Wechsel stoppen Mikrofon und Ansagen.
11. **Datenlöschung durch Safari.** Für Websites, die 7 Tage nicht geöffnet wurden, kann Safari gespeicherte Daten löschen.
    Installierte Home-Bildschirm-Apps sind davon ausgenommen. Trotzdem regelmäßig **Einstellungen → Export** nutzen.
12. **Orangener Punkt.** Solange zugehört wird, zeigt iOS oben den orangenen Mikrofon-Punkt. Das ist so gewollt.

## Datenschutz & Sicherheit

- **Keine Server, kein Tracking, keine externen Dienste.** Die App lädt nichts von fremden Domains (auch die Schriften liegen im Repo). Spielstände, Statistiken und Caller-Aufnahmen liegen nur im Speicher des jeweiligen Geräts.
- **Spracherkennung:** Das Mikrofon-Audio verarbeitet iOS bzw. Apples Diktierdienst – es geht weder an GitHub noch an diese App-Seite.
- **Content-Security-Policy:** Der Browser darf nur Skripte aus dem eigenen Repo ausführen; eingeschleuster Code würde blockiert.
- **Import-Prüfung:** Backup- und Sound-Pack-Dateien werden beim Import streng geprüft (Typen, Wertebereiche, bekannte Felder). Ungültige Einträge werden verworfen.
- **Öffentliches Repo:** Sichtbar ist nur der Quellcode, nie deine Daten.

## Aufbau

```
index.html, manifest.webmanifest, sw.js   App-Shell, PWA, Offline-Cache
css/app.css                               TV-Design, iPad quer / iPhone hoch
js/parser.js        Sprach-Parser (rein, getestet)
js/speech.js        Dauer-Erkennung mit Auto-Neustart und Pause
js/caller.js        Ansagen (Aufnahme oder Sprachausgabe, TV-Englisch / Deutsch)
js/soundpack.js     Caller-Studio: Aufnahme, Import/Export, Wiedergabe
js/checkout.js      Checkout-Rechner (Double/Master/Single-Out)
js/x01.js           X01-Engine (event-basiert, Undo-sicher)
js/modes/trainings.js  Around the Clock + 8 Trainings
js/stats.js         Langzeit-Statistik
js/db.js            IndexedDB + JSON-Export/Import
js/sanitize.js      strenge Prüfung importierter Dateien
js/ui/board.js      SVG-Dartscheibe (Eingabe + Heatmap)
js/ui/charts.js     Linien- und Balken-Charts
js/app.js           Oberfläche und Spielablauf
tests/              node:test-Suites
```

Jedes Spiel wird als Liste von Ereignissen gespeichert, und der Spielstand wird daraus immer neu berechnet.
Darum funktioniert „zurück“ beliebig oft und immer korrekt.
Ein laufendes Spiel übersteht auch das Schließen der App und kann auf der Startseite fortgesetzt werden.
