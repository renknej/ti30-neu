#!/bin/bash
set -e # Bricht sofort ab, falls ein Schritt fehlschlägt

# Hilfsfunktion für übersichtliche Live-Ausgabe aus dem Pi-JSON-Stream
run_pi() {
  local prompt="$1"
  if command -v jq >/dev/null 2>&1; then
    pi --mode json --no-session "$prompt" | jq -rj --unbuffered '
      if .type == "message_update" and .assistantMessageEvent.type == "text_delta" then
        .assistantMessageEvent.delta
      elif .type == "tool_execution_start" then
        "\n\u001b[36m▶ [Tool: \(.toolName)]\u001b[0m " + ((.args.path // .args.command // "") | tostring) + "\n"
      elif .type == "tool_execution_end" then
        "\u001b[32m✓ [Fertig: \(.toolName)]\u001b[0m\n"
      else
        empty
      end
    '
    echo ""
  else
    # Fallback ohne jq (zeigt kompakte JSON-Events)
    pi --mode json --no-session "$prompt"
  fi
}

#echo "=== Schritt 1/5: Architektur-Plan erstellen ==="
#run_pi "Wir bauen einen originalgetreuen Texas Instruments TI-30 Taschenrechner (Modell von 1979, Slimline / LED-Version) als reine Vanilla-Web-App (HTML, CSS, JS ohne Build-Tools) für GitHub Pages. Erstelle NUR eine kompakte Datei PLAN.md im Projektverzeichnis (noch keinen App-Code). Definiere: 1. Dateistruktur (index.html, style.css, audio.js, calculator.js mit relativen Pfaden). 2. 1979er Hardware-Layout (dunkelbraun/anthrazit, gebürstetes Aluminium, gold-gelbe Linien, rotes 8-stelliges 7-Segment-LED-Display, exakte 5x8 Tasten-Matrix mit 2nd-Belegung und TI-Farbkodierung). 3. Synthetisches Klixon-Tastengeräusch via Web Audio API (audio.js). 4. AOS-Rechenlogik mit Operator-Präzedenz, Klammern und TI-30 Error-Verhalten."

#echo "=== Schritt 2/5: HTML & Touch-optimiertes 1979er CSS ==="
#run_pi "Lies PLAN.md und erstelle index.html und style.css (noch kein JS). Anforderungen: Exaktes 5x8-Tastenraster des 1979er TI-30 mit data-key/data-second und gelben Zweitfunktionen, rotes LED-Display mit Status-Indikatoren (2nd, DEG/RAD/GRAD, BAT), Sound-Toggle und ON/OFF-Schalter. Touch/iOS-Optimierung: Viewport user-scalable=no und viewport-fit=cover, Apple Web-App Meta-Tags, touch-action: manipulation, -webkit-user-select: none, env(safe-area-inset-*), authentischer 3D-Tastenlook und roter LED-Glow. Relative Pfade für GitHub Pages."

#echo "=== Schritt 3/5: Synthetisches Klixon-Tastengeräusch (audio.js) ==="
#run_pi "Lies PLAN.md und index.html und erstelle audio.js. Nutze ausschließlich die native Web Audio API ohne externe Dateien. Implementiere KeyClickSound für das mechanische Klick beim pointerdown und Klack beim pointerup (kurzer gefilterter Noise-Burst + hochfrequenter Impuls). Entsperre den AudioContext auf iOS beim ersten pointerdown (inkl. resume() und stummem Buffer-Impuls). Verknüpfe alle Tasten und respektiere den Sound-Schalter."

#echo "=== Schritt 4/5: TI-30 Rechenlogik & Display (calculator.js) ==="
#run_pi "Lies PLAN.md, index.html und audio.js und erstelle calculator.js. Implementiere die TI-30 AOS-Rechenlogik (Punkt-vor-Strich, verschachtelte Klammern, EE, STO/RCL/SUM/EXC, Konstante K, DRG DEG/RAD/GRAD, alle Erst- und Zweitfunktionen inkl. INV/arc). 8-stelliges LED-Display mit kurzem rotem Flackern (~200ms) bei komplexen Funktionen, Error-Anzeige bei Fehlern (rücksetzbar mit ON/C) und Tastatur-Support. Prüfe, dass alle Pfade relativ für GitHub Pages sind."

echo "=== Schritt 5/5: Automatische Tests & Feinschliff (test.js) ==="
run_pi "Lies PLAN.md, index.html, style.css, audio.js und calculator.js. Erstelle ein Prüfskript test.js und prüfe Punkt-vor-Strich, Klammern, Trigonometrie (DEG/RAD/GRAD), Logarithmen, Potenzen, Speicher (STO/RCL/SUM/EXC), K-Modus und Edge-Cases (Division durch 0, Überlauf -> Error) mit PASS/FAIL-Ausgabe. Lade test.js in index.html nur bei URL-Parameter ?test=1. Führe node test.js aus (falls verfügbar) und behebe eventuelle Fehler."

echo "=== Fertig! Alle Dateien wurden erstellt. ==="
