# TI-30 · 1976 — Texas Instruments

Reine Vanilla-Web-App einer Rekonstruktion des Texas-Instruments-Taschenrechners **TI-30 (1976)**:
8-stelliges rotes LED-Display, schwarze Tasten auf gebürsteter Aluminiumplatte, 5×8-Tastenraster, AOS.

## Live

➡️ GitHub Pages: https://renknej.github.io/ti30-neu/

## Lokal starten

Einfach `index.html` im Browser öffnen — kein Build, kein Server nötig.

Optional mit lokalem Server:

```bash
python3 -m http.server 8080
```

## Tests

```bash
node test.js        # Node (mit minimalem DOM-Stub)
```

Im Browser: `index.html?test=1` — Ergebnisse in Konsole und `<pre>`-Feld.

## Struktur

| Datei | Inhalt |
|---|---|
| `index.html` | Markup, Tastenraster, Display |
| `style.css` | styling (LED-Display, Aluminiumplatte) |
| `calculator.js` | Rechenwerk + öffentliche API (`TI30.press`) |
| `audio.js` | synthetischer Metall-Klick der Tasten (Web Audio) |
| `test.js` | automatisierte Tests |
| `build_ti30.sh` | Helper-Skript für die pi-gestützte Entwicklung |
| `PLAN.md` | Design-/Umsetzungsplan |
| `icon.svg` / `apple-touch-icon.png` | App-Icon (Favicon + iOS Touch-Icon), Vorbild: Foto des Originals |

## Lizenz

Privates Projekt.