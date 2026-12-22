# PLAN — Texas Instruments TI-30 (1976, Erstausgabe / LED)

> Korrektur nach Recherche (Wikipedia/Datamath, Fotos des Originals):
> Das erste TI-30 erschien **1976** (nicht 1979) und ist **kein** Slimline —
> die schmale Form ist erst das TI-30 II (1981). Die frühere „1979/Slimline“-
> Annahme war falsch.

Reine Vanilla-Web-App (HTML, CSS, JS, keine Build-Tools, keine externen Dateien)
für GitHub Pages. Nur relative Pfade.

## 1. Dateistruktur

| Datei | Zweck |
|---|---|
| `index.html` | Markup: schwarzer Rahmen, silberner Display-Rahmen, LED-Display, Texas-Panel, 5×8-Tastenraster, Meta-Tags (iOS) |
| `style.css` | 1976er Original-Look: schwarzer Rahmen, gebürstete hellbeige Aluminiumplatte, schwarze Tasten, LED-Glow, Touch-Optimierung |
| `audio.js` | Synthetischer Kontakt-Klick via Web Audio API (nur native API) |
| `calculator.js` | AOS-Rechenlogik, Display-Steuerung, Tastatur-Support |
| `test.js` | Prüfskript (Schritt 5), in `index.html` nur bei `?test=1` geladen |

Anbindung: klassische `<script src="audio.js"></script>` + `<script src="calculator.js"></script>`
am Ende von `body` (kein `type="module"`, damit auch `file://` funktioniert).
`audio.js` wird vor `calculator.js` geladen; Schnittstelle:

```js
KeyClickSound.playDown()   // pointerdown: Klick
KeyClickSound.playUp()    // pointerup:   Klack
KeyClickSound.unlock()     // erster pointerdown: AudioContext resume() + Stumm-Buffer
KeyClickSound.setEnabled(bool) // Sound-Schalter
```

Jede Taste trägt `data-key` (Primärfunktion) und ggf. `data-second` (2nd-Funktion).

## 2. Hardware-Layout (1976, Erstausgabe)

- **Gehäuse:** hoher, schmaler schwarzer Kunststoffrahmen (9-V-Batterie,
  kein Solar). Kein Slimline — das ist erst das TI-30 II (1981).
- **Display-Einheit:** silberner Rahmen; rotes 8-stelliges 7-Segment-LED
  (5 Mantisse + 2 Exponent), dunkel rotbraunes, hohes Fenster — die
  Ziffern sitzen klein in der Fenster-Mitte, darüber/darunter bleibt viel
  dunkles Rot; unbeleuchtete Segmente („Geister-8er“) sind durch die Folie
  sichtbar, Exponent kleiner und angehoben. Darunter schwarzes,
  strukturiertes Panel mit Texas-Logo und `TEXAS INSTRUMENTS`.
  **Keine Indikatoren** (kein `DEG`/`RAD`/`M`/`Error` — das LED zeigt nur
  Ziffern).
- **Frontplatte:** gebürstete hellbeige Aluminiumplatte
  (`linear-gradient` + feine Riefen via `repeating-linear-gradient`),
  `TI-30` oben rechts, feine gravierte Zellteilung.
- **Beschriftung:** schwarz **gedruckt ÜBER** jeder Taste (nicht auf der
  Taste); Funktionsreihen (`INV`, `sin`, `cos`, `tan`, `EE↓`, `log`,
  `lnx`, `yˣ`) **blau**. `K`-Zelle leicht dunkler hinterlegt.
  **Zweitfunktionen sind nicht aufgedruckt** (nur im Handbuch).
- **Tasten:** alle schwarz, unbeschriftet. Keine Schalter — nur die Tasten
  `OFF` und `ON/C` (Web-App hat daher keine Schalter mehr).

### Tasten-Matrix 5 × 8 (Primär / 2nd)

| 1/x | x² | √x | OFF | ON/C |
|---|---|---|---|---|
| **INV** | sin / sin⁻¹ | cos / cos⁻¹ | tan / tan⁻¹ | DRG |
| K | EE↓ / INV EE (Normalform) | log / 10ˣ | lnx / eˣ | yˣ / ⁿ√y |
| π | % / y% | ( | ) | ÷ |
| STO | 7 / Fix 7 | 8 / Fix aus | 9 / Fix aus | X |
| RCL | 4 / Fix 4 | 5 / Fix 5 | 6 / Fix 6 | − |
| SUM | 1 / Fix 1 | 2 / Fix 2 | 3 / Fix 3 | + |
| EXC / x! | 0 / Fix aus | . | +/− | = |

Hinweise:

- `INV` ist die Schlüsseltaste für alle Zweitfunktionen (interner
  Schlüsselname in `calculator.js`/`index.html`: weiterhin `2nd`).
  Am Original gibt es dafür keine Anzeige; die Web-App markiert die
  INV-Taste nur als gedrückt (`.calculator--inv`).
- `DRG` (Primär) wechselt DEG → RAD → GRAD. `K` = Konstante, kein 2nd.
- Zweitfunktionen ohne Eintrag: keine. Hyperbel-Funktionen (Anhang A des
  Handbuchs) sind **nicht** Teil dieses Plans.
- Kein `CE/C`/`DEL` auf der Hardware: Eingabefehler via `ON/C` vor der nächsten
  Funktions-/Operationstaste (löscht nur die Eingabe), `ON/C` danach löscht
  alles außer Speicher. Tastatur-`Backspace` = Eingabe löschen.

## 3. Klixon-Tastengeräusch (`audio.js`)

- `pointerdown`: kurzer gefilterter Noise-Burst (Highpass ~2–3 kHz) +
  hochfrequenter Impuls (~4 kHz, ~8–12 ms) = **Klick**.
- `pointerup`: zweiter, tieferer/dämpfer Noise-Burst + Sinus-Thock
  (~180 Hz, ~30–40 ms) = **Klack**.
- Envelopes exponentiell abklingend, moderate Lautstärke. Kein externer Sound.
- iOS-Entsperrung: bei erstem `pointerdown` `AudioContext.resume()` +
  stummer Buffer-Impuls. Sound-Schalter steuert alles zentral.

## 4. AOS-Rechenlogik (`calculator.js`)

- **AOS (Algebraic Operating System):** Eingabe in algebraischer Reihenfolge,
  interne Präzedenz:
  1. Einvariable Funktionen sofort auf Anzeige (sin/cos/tan, log/ln,
     √, x², 1/x, x!, %, EE)
  2. Potenz/Wurzel (`yˣ`, ⁿ√y)
  3. `×`, `÷`
  4. `+`, `−`
  5. `=`
- **Klammern:** verschachtelbar, bis 15 offene Ebenen; `)` wertet bis zur
  nächsten `(` aus. Leer nach `(` = Wiederverwendung der Anzeige.
- **Grenzen:** max. 4 offene Operationen, sonst `Error`.
- **Genauigkeit/Anzeige:** intern 11 Ziffern; Anzeige 8 Stellen Standard,
  wissenschaftlich 5 Mantisse + 2 Exponent. Rundung 5/4 (≥ 5 aufrunden).
- **Eingabe:** max. 8 Ziffern, max. 7 Ziffern nach dem Komma (weitere
  Zifferntasten werden ignoriert). `π` = 3.1415927 (intern 11 Ziffern).
  `±` wechselt Vorzeichen (nach `EE`: Vorzeichen des Exponenten).
  `EE`: Exponenteneingabe (nur letzte 2 Exponenten-Ziffern behalten),
  `EE` allein konvertiert die Anzeige in wissenschaftliche Schreibweise.
- **Speicher:** `STO` speichern, `RCL` rufen, `SUM` zum Speicher addieren,
  `EXC` Anzeige ↔ Speicher tauschen. Speicher überlebt `OFF`/`ON/C`
  (Constant Memory → `localStorage`).
- **Konstante `K`:** Zahl + Operation speichern (`m + K`, `m × K` …), danach
  wiederholtes `=`. Durch `=`, `1` oder arithmetische Taste gelöscht.
- **Fix Decimal:** INV 1–7 fixiert Nachkommastellen, INV 0/8/9 hebt auf;
  durch Power-Zyklus aufgehoben.
- **Power:** `OFF` → Display leer. `ON/C` → Einschalten, `DEG`, `0`,
  alle offenen Operationen gelöscht. APD: automatisches Ausschalten
  nach 30 Min. Inaktivität (Handbuch: 15–35 Min.).
- **Display-Verhalten:** bei komplexen Funktionen (~200 ms) kurzes rotes
  Flackern (Display kurz leer). Fehler: `Error`, nur `OFF` und `ON/C`
  akzeptiert; `ON/C` löscht Fehler + offene Operationen, Speicher bleibt.
- **Fehlerfälle:** Über-/Unterlauf (|x| ≥ 10¹⁰⁰ oder 0 < |x| < 10⁻⁹⁹),
  Division durch 0, 0. Wurzel / 0⁰, log/ln/√/Potenz/Wurzel von Negativen,
  asin/acos mit |x| > 1, tan an 90°/270°/π/2 … (inkl. Vielfache),
  > 15 Klammern, > 4 offene Operationen, Fakultät nicht ganzzahlig oder > 68.
