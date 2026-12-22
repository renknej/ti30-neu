/*
 * calculator.js — TI-30 (1979) AOS-Rechenlogik, Display-Steuerung,
 * Tastatur-Support. Klassisches <script> (kein Modul), damit auch
 * file:// funktioniert. Muss nach audio.js geladen werden.
 * Nur relative Pfade (GitHub Pages), keine externen Dateien.
 *
 * Modellierung (PLAN §4):
 *  - AOS: Einvariable Funktionen wirken sofort auf die Anzeige,
 *    Potenz/Wurzel > × ÷ > + − > =.
 *  - Operanden-Stack: Frames {kind:'op', op, left} und {kind:'paren'}.
 *    Ein neuer Operator reduziert alle gleich/höher prioren offenen
 *    Operatoren mit der aktuellen Anzeige als rechtem Operand.
 *  - Intern 11 signifikante Ziffern, Anzeige 8 Stellen Standard
 *    (wissenschaftlich 5 Mantisse + 2 Exponent), Rundung ≥5 aufrunden.
 *  - Konstant: N <op> K speichert N mit Operator; danach gilt
 *    <Zahl> =  ->  Zahl <op> N, wiederholtes = wiederholt das.
 *  - Speicher in localStorage, überlebt OFF / ON/C.
 *
 * Tastatur: Ziffern, . , + - * / = Enter, ( ) ^ ! % ± π,
 * Escape = ON/C, Backspace = Eingabe löschen, Delete = OFF,
 * s/c/t sin/cos/tan (Shift: arc-), l log (Shift: 10^x), n ln
 * (Shift: e^x), q x², r √, p π, k K, E EE (Shift: Normalform),
 * d DRG, m STO, v RCL, u SUM, x EXC, Alt+1..7 Fix, Alt+0/8/9 Fix aus.
 */
(function () {
  'use strict';

  var PI_11 = 3.1415926536; // π, intern 11 signifikante Ziffern
  var MEMORY_KEY = 'ti30-memory';
  var MAX_DIGITS = 8;        // Eingabeziffern gesamt
  var MAX_FRACTION_DIGITS = 7;
  var MAX_PARENS = 15;
  var MAX_OPEN_OPS = 4;
  var APD_MS = 30 * 60 * 1000; // automatisches Ausschalten (PLAN: 30 Min.)
  var FLICKER_MS = 200;

  // ---------------------------------------------------------------------------
  // Zustand
  // ---------------------------------------------------------------------------
  var power = true;
  var error = false;
  var second = false;                    // 2nd-Indikator latched
  var angleMode = 'DEG';                 // 'DEG' | 'RAD' | 'GRAD'
  var fix = null;                        // null = schwebend, sonst 1..7
  var sciMode = false;                   // erzwungene wissenschaftliche Form
  var memory = 0;
  var constant = null;                   // {op, value} — N <op> K
  var repeatOp = null;                   // {op, right} für wiederholtes =

  var current = 0;                       // Wert auf dem Display
  var entering = false;                   // Ziffern werden eingegeben
  var entryText = '0';                   // Eingabe als Text (wörtlich anzeigen)
  var eeMode = false;                     // Exponenteneingabe aktiv
  var eeMantissa = '0';                   // Mantisse vor EE
  var eeDigits = '';                     // nur letzte 2 Exponenten-Ziffern
  var eeSign = 1;

  var stack = [];                       // {kind:'op', op, left} | {kind:'paren'}
  var lastAction = 'start';              // digit|operator|function|equals|
                                         // lparen|rparen|memory|pi|ee|drg|value
  var parenEmpty = false;                // unmittelbar nach '(' (Display wiederverwenden)

  var apdTimer = null;
  var flickerTimer = null;

  // ---------------------------------------------------------------------------
  // DOM-Hilfen (Elemente werden erst in init() gebunden)
  // ---------------------------------------------------------------------------
  var el = {
    display: null, exponent: null, displayBox: null, calculator: null,
    ledPanel: null,
    ind2nd: null, indM: null, indK: null, indParen: null, indError: null,
    indDeg: null, indRad: null, indGrad: null, indBat: null, powerSwitch: null
  };

  function $(id) { return document.getElementById(id); }
  function setIndicator(node, on) {
    if (node) node.classList.toggle('indicator--active', !!on);
  }
  function parenDepth() {
    var n = 0;
    for (var i = 0; i < stack.length; i++) if (stack[i].kind === 'paren') n++;
    return n;
  }
  function openOpCount() {
    var n = 0;
    for (var i = 0; i < stack.length; i++) if (stack[i].kind === 'op') n++;
    return n;
  }
  function topFrame() { return stack.length ? stack[stack.length - 1] : null; }

  // ---------------------------------------------------------------------------
  // Rundung / Bereich
  // ---------------------------------------------------------------------------
  // toPrecision wählt bei Gleichstand die größere Magnitude (≥5 aufrunden).
  function roundSig(x, digits) {
    if (x === 0 || !isFinite(x)) return x;
    return Number(x.toPrecision(digits));
  }
  function inRange(x) {
    if (!isFinite(x)) return false;
    if (x !== 0 && (Math.abs(x) >= 1e100 || Math.abs(x) < 1e-99)) return false;
    return true;
  }
  // Jede Rechenergebnis intern auf 11 Ziffern runden; null bei Fehler.
  function checked(result) {
    var r = roundSig(result, 11);
    return inRange(r) ? r : null;
  }

  // ---------------------------------------------------------------------------
  // Fehler / Flackern
  // ---------------------------------------------------------------------------
  function setError() {
    error = true;
    second = false;
    stack = [];
    repeatOp = null;
    entering = false;
    eeMode = false;
    lastAction = 'error';
    render();
  }

  // Kurzes rotes Flackern (~200 ms) bei komplexen Funktionen (PLAN §4).
  function flicker() {
    if (!el.displayBox) return;
    el.displayBox.classList.remove('display--flicker');
    void el.displayBox.offsetWidth; // Animation neu starten
    el.displayBox.classList.add('display--flicker');
    if (flickerTimer) clearTimeout(flickerTimer);
    flickerTimer = setTimeout(function () {
      if (el.displayBox) el.displayBox.classList.remove('display--flicker');
    }, FLICKER_MS);
  }

  // ---------------------------------------------------------------------------
  // Speicher (localStorage, überlebt OFF / ON/C)
  // ---------------------------------------------------------------------------
  function loadMemory() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(MEMORY_KEY);
      var v = raw === null ? 0 : Number(raw);
      memory = isFinite(v) ? v : 0;
    } catch { memory = 0; } // file:// / private Modi: ohne Persistenz weiter
  }
  function saveMemory() {
    try {
      if (window.localStorage) window.localStorage.setItem(MEMORY_KEY, String(memory));
    } catch { /* Speicher bleibt nur im RAM */ }
  }

  // ---------------------------------------------------------------------------
  // Winkel
  // ---------------------------------------------------------------------------
  function toRadians(angle) {
    if (angleMode === 'RAD') return angle;
    if (angleMode === 'GRAD') return angle * Math.PI / 200;
    return angle * Math.PI / 180;
  }
  function fromRadians(rad) {
    if (angleMode === 'RAD') return rad;
    if (angleMode === 'GRAD') return rad * 200 / Math.PI;
    return rad * 180 / Math.PI;
  }

  // ---------------------------------------------------------------------------
  // Binäre / einvariable Rechenoperationen (null = Fehler)
  // ---------------------------------------------------------------------------
  function applyBinary(op, left, right) {
    var result;
    switch (op) {
      case '+': result = left + right; break;
      case '-': result = left - right; break;
      case '*': result = left * right; break;
      case '/':
        if (right === 0) return null;
        result = left / right; break;
      case '^':
        if (left === 0 && right === 0) return null;          // 0^0
        if (left === 0 && right < 0) return null;            // Division durch 0
        if (left < 0 && !Number.isInteger(right)) return null; // Potenz von Negativem
        result = Math.pow(left, right); break;
      case 'nroot': // ⁿ√y: left = y, right = n
        if (right === 0) return null;
        if (left === 0) {
          if (right < 0) return null;
          return 0;
        }
        if (left < 0) {
          if (!Number.isInteger(right) || right % 2 === 0) return null;
          return checked(-Math.pow(-left, 1 / right));
        }
        result = Math.pow(left, 1 / right); break;
      default: return null;
    }
    return checked(result);
  }

  function applyUnary(name, x) {
    var result;
    switch (name) {
      case 'sin': result = Math.sin(toRadians(x)); break;
      case 'cos': result = Math.cos(toRadians(x)); break;
      case 'tan': {
        if (Math.abs(Math.cos(toRadians(x))) < 1e-12) return null; // 90°/270°/π/2 …
        result = Math.tan(toRadians(x)); break;
      }
      case 'asin':
        if (Math.abs(x) > 1) return null;
        result = fromRadians(Math.asin(x)); break;
      case 'acos':
        if (Math.abs(x) > 1) return null;
        result = fromRadians(Math.acos(x)); break;
      case 'atan': result = fromRadians(Math.atan(x)); break;
      case 'log':
        if (x <= 0) return null;
        result = Math.log10(x); break;
      case 'ln':
        if (x <= 0) return null;
        result = Math.log(x); break;
      case '10^x': result = Math.pow(10, x); break;
      case 'e^x': result = Math.exp(x); break;
      case 'sqrt':
        if (x < 0) return null;
        result = Math.sqrt(x); break;
      case 'square': result = x * x; break;
      case 'reciprocal':
        if (x === 0) return null;
        result = 1 / x; break;
      case 'factorial': {
        if (!Number.isInteger(x) || x < 0 || x > 68) return null;
        var f = 1;
        for (var i = 2; i <= x; i++) f *= i;
        result = f; break;
      }
      default: return null;
    }
    return checked(result);
  }

  // ---------------------------------------------------------------------------
  // Anzeigeformatierung
  // ---------------------------------------------------------------------------
  function expandExponential(text) {
    var m = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(text);
    if (!m) return text;
    var digits = m[2] + (m[3] || '');
    var point = 1 + Number(m[4]); // Position des Kommas innerhalb von digits
    var out;
    if (point <= 0) out = '0.' + new Array(-point + 1).join('0') + digits;
    else if (point >= digits.length) out = digits + new Array(point - digits.length + 1).join('0');
    else out = digits.slice(0, point) + '.' + digits.slice(point);
    return (m[1] === '-' ? '-' : '') + out;
  }
  function formatNormal(x) {
    if (x === 0) return { main: '0', exp: '' };
    var s = expandExponential(roundSig(x, 8).toPrecision(8));
    if (s.indexOf('.') !== -1) {
      s = s.replace(/0+$/, '').replace(/\.$/, '');
    }
    return { main: s, exp: '' };
  }
  function formatScientific(x) {
    if (x === 0) return { main: '0.0000', exp: 'E+00' };
    var exponent = Math.floor(Math.log10(Math.abs(x)));
    var mantissa = x / Math.pow(10, exponent);
    var mStr = mantissa.toPrecision(5);
    if (Math.abs(Number(mStr)) >= 10) { // Aufrundung auf 10.000
      mantissa /= 10; exponent += 1;
      mStr = mantissa.toPrecision(5);
    }
    if (mStr.indexOf('.') === -1) mStr += '.0000';
    else while (mStr.split('.')[1].length < 4) mStr += '0';
    var sign = exponent < 0 ? '-' : '+';
    return { main: mStr, exp: 'E' + sign + String(Math.abs(exponent)).padStart(2, '0') };
  }
  function formatValue(x) {
    if (fix !== null) {
      if (isFinite(x) && Math.abs(x) < 1e21) {
        var s = x.toFixed(fix);
        var intDigits = s.replace('-', '').split('.')[0].length;
        if (intDigits + fix <= MAX_DIGITS) return { main: s, exp: '' };
      }
      // FIX passt nicht in 8 Stellen: wissenschaftlich als Fallback.
      return formatScientific(x);
    }
    if (sciMode || (x !== 0 && (Math.abs(x) >= 1e8 || Math.abs(x) < 1e-7))) {
      return formatScientific(x);
    }
    return formatNormal(x);
  }

  // ---------------------------------------------------------------------------
  // 7-Segment-LED-Stick — wie am Original (TI-30, 1976):
  // Immer 8 Ziffernstellen (5 Mantisse + 2 Exponent + Vorzeichen), auch
  // unbeleuchtete Stellen schimmern als dunkle Geister-8er durch das rote
  // Filterglas. Echte Segment-Ziffern (keine Textschrift), inline SVG.
  // ---------------------------------------------------------------------------
  var LED_CELL = 44;    // Zellenbreite je Ziffer in ViewBox-Einheiten
  var LED_SLOTS = 8;    // physische Stellen des LED-Sticks
  var LED_H = 2.5;      // halbe Segmentdicke
  var LED_DOT = '38,46 41.5,49.5 38,53 34.5,49.5'; // Dezimalpunkt rechts unten

  function ledHSeg(cy) {
    return '10,' + cy + ' 12.8,' + (cy - LED_H) + ' 27.2,' + (cy - LED_H) +
      ' 30,' + cy + ' 27.2,' + (cy + LED_H) + ' 12.8,' + (cy + LED_H);
  }
  function ledVSeg(cx, y1, y2) {
    return cx + ',' + y1 + ' ' + (cx - LED_H) + ',' + (y1 + LED_H) + ' ' +
      (cx - LED_H) + ',' + (y2 - LED_H) + ' ' + cx + ',' + y2 + ' ' +
      (cx + LED_H) + ',' + (y2 - LED_H) + ' ' + (cx + LED_H) + ',' + (y1 + LED_H);
  }
  var LED_SEGPTS = {
    a: ledHSeg(5), g: ledHSeg(27), d: ledHSeg(49),
    f: ledVSeg(8, 8, 24), b: ledVSeg(32, 8, 24),
    e: ledVSeg(8, 30, 46), c: ledVSeg(32, 30, 46),
    // Mittelbalken für '+': Exponenten-/Vorzeichen
    v: ledVSeg(20, 10, 44)
  };
  var LED_GLYPHS = {
    '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abcdg', '4': 'bcfg',
    '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
    '-': 'g', 'E': 'adefg', 'r': 'eg', '+': 'gv'
  };

  var LED_NS = 'http://www.w3.org/2000/svg';

  function ledPoly(points, cls) {
    var p = document.createElementNS(LED_NS, 'polygon');
    p.setAttribute('points', points);
    if (cls) p.setAttribute('class', cls);
    return p;
  }
  function ledGroup(cls, children) {
    var g = document.createElementNS(LED_NS, 'g');
    if (cls) g.setAttribute('class', cls);
    for (var i = 0; i < children.length; i++) g.appendChild(children[i]);
    return g;
  }

  // Ziffernfolge in Zellen zerlegen; Dezimalpunkte hängen rechts an der
  // vorangehenden Zelle (verbrauchen keine eigene Stelle).
  function ledPushString(cells, str, dropE) {
    var s = String(str || '');
    if (dropE && s.charAt(0) === 'E') s = s.slice(1);
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === '.') {
        if (cells.length) cells[cells.length - 1].dot = true;
        else cells.push({ ch: '', dot: true });
      } else {
        cells.push({ ch: ch, dot: false });
      }
    }
  }

  // Erzeugt den kompletten 8-stelligen LED-Stick als SVG. Kürzere Anzeigen
  // werden rechtsbündig gesetzt, links bleiben Geister-8er stehen.
  function ledSVG(cells) {
    var slots = Math.max(LED_SLOTS, cells.length);
    var pad = slots - cells.length;
    var svg = document.createElementNS(LED_NS, 'svg');
    svg.setAttribute('class', 'led');
    svg.setAttribute('viewBox', '0 0 ' + (slots * LED_CELL) + ' 54');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('aria-hidden', 'true');
    var KEYS = 'abcdefg';
    for (var i = 0; i < slots; i++) {
      var cell = cells[i - pad] || { ch: '', dot: false };
      var g = document.createElementNS(LED_NS, 'g');
      g.setAttribute('transform', 'translate(' + (i * LED_CELL) + ' 0)');
      var ghostSegs = [], litSegs = [], j, pts;
      for (j = 0; j < 7; j++) ghostSegs.push(ledPoly(LED_SEGPTS[KEYS.charAt(j)]));
      ghostSegs.push(ledPoly(LED_DOT));
      pts = LED_GLYPHS[cell.ch] || '';
      for (j = 0; j < pts.length; j++) litSegs.push(ledPoly(LED_SEGPTS[pts.charAt(j)]));
      if (cell.dot) litSegs.push(ledPoly(LED_DOT));
      g.appendChild(ledGroup('led-ghost', ghostSegs));
      g.appendChild(ledGroup('led-lit', litSegs));
      svg.appendChild(g);
    }
    return svg;
  }

  // Anzeige setzen: textContent bleibt die Klartext-Version (Tests, Screen-
  // Reader). Die sichtbare LED-Stick-Grafik zeichnet renderLedPanel().
  function setLed(node, str, textOverride) {
    if (!node) return;
    node.textContent = textOverride !== undefined ? textOverride : str;
  }

  function renderLedPanel(mainStr, expStr) {
    if (!el.ledPanel || typeof el.ledPanel.appendChild !== 'function') return;
    while (el.ledPanel.firstChild) el.ledPanel.removeChild(el.ledPanel.firstChild);
    var cells = [];
    if (power) {
      ledPushString(cells, mainStr, false);
      ledPushString(cells, expStr, true); // 'E' ist keine eigene Stelle
    }
    el.ledPanel.appendChild(ledSVG(cells));
  }

  function render() {
    if (!el.display) return;
    var vMain = '', vExp = '';
    if (!power) {
      setLed(el.display, '');
      if (el.exponent) setLed(el.exponent, '');
    } else if (error) {
      setLed(el.display, 'Err', 'Error');
      if (el.exponent) setLed(el.exponent, '');
      vMain = 'Err';
      if (el.display) el.display.setAttribute('aria-label', 'Anzeige: Error');
    } else if (entering || eeMode) {
      setLed(el.display, entryText);
      var eeText = eeMode ? 'E' + (eeSign < 0 ? '-' : '') + eeDigits : '';
      if (el.exponent) setLed(el.exponent, eeText);
      vMain = entryText; vExp = eeText;
      if (el.display) el.display.setAttribute('aria-label', 'Anzeige: ' + entryText);
    } else {
      var f = formatValue(current);
      setLed(el.display, f.main);
      if (el.exponent) setLed(el.exponent, f.exp);
      vMain = f.main; vExp = f.exp;
      if (el.display) el.display.setAttribute('aria-label', 'Anzeige: ' + f.main + f.exp);
    }
    renderLedPanel(vMain, vExp);
    setIndicator(el.ind2nd, second);
    if (el.calculator) el.calculator.classList.toggle('calculator--inv', second);
    setIndicator(el.indM, memory !== 0);
    setIndicator(el.indK, constant !== null);
    setIndicator(el.indParen, parenDepth() > 0);
    setIndicator(el.indError, error);
    setIndicator(el.indDeg, angleMode === 'DEG');
    setIndicator(el.indRad, angleMode === 'RAD');
    setIndicator(el.indGrad, angleMode === 'GRAD');
    setIndicator(el.indBat, power);
  }

  // ---------------------------------------------------------------------------
  // Power
  // ---------------------------------------------------------------------------
  function resetApd() {
    if (apdTimer) clearTimeout(apdTimer);
    if (power) {
      apdTimer = setTimeout(function () { doOff(); }, APD_MS);
    }
  }
  function syncPowerSwitch(on) {
    if (el.powerSwitch) el.powerSwitch.setAttribute('aria-checked', String(!!on));
  }
  function fullClear() {
    stack = [];
    constant = null;
    repeatOp = null;
    fix = null;
    angleMode = 'DEG';
    sciMode = false;
    error = false;
    second = false;
    current = 0;
    entering = false;
    entryText = '0';
    eeMode = false;
    eeDigits = '';
    eeSign = 1;
    parenEmpty = false;
    lastAction = 'start';
  }
  function powerOnFull() {
    power = true;
    if (el.calculator) el.calculator.classList.remove('calculator--off');
    fullClear();
    syncPowerSwitch(true);
    resetApd();
    render();
  }
  function doOff() {
    power = false;
    if (apdTimer) { clearTimeout(apdTimer); apdTimer = null; }
    stack = [];
    constant = null;
    repeatOp = null;
    second = false;
    error = false;
    entering = false;
    eeMode = false;
    parenEmpty = false;
    lastAction = 'off';
    if (el.calculator) el.calculator.classList.add('calculator--off');
    syncPowerSwitch(false);
    render(); // leer
  }
  function doOnClear() {
    if (!power) { powerOnFull(); return; }
    if (error) { fullClear(); resetApd(); render(); return; }
    if (entering || eeMode) {
      // Nur Eingabe löschen (PLAN §2): offene Operationen bleiben.
      entering = false;
      eeMode = false;
      eeDigits = '';
      entryText = '0';
      current = 0;
      lastAction = 'clear-entry';
      resetApd();
      render();
      return;
    }
    fullClear();
    resetApd();
    render();
  }

  // ---------------------------------------------------------------------------
  // Eingabe-Hilfen
  // ---------------------------------------------------------------------------
  function entryDigitCount() {
    var n = 0;
    for (var i = 0; i < entryText.length; i++) if (entryText[i] >= '0' && entryText[i] <= '9') n++;
    return n;
  }
  function fractionDigitCount() {
    var dot = entryText.indexOf('.');
    return dot === -1 ? 0 : entryText.length - dot - 1;
  }
  function implicitMultiply() {
    // Zahl / ')' / Funktionsergebnis gefolgt von Ziffer oder '('.
    if (openOpCount() >= MAX_OPEN_OPS) { setError(); return false; }
    stack.push({ kind: 'op', op: '*', left: current });
    constant = null;
    return true;
  }
  function startEntry(text) {
    if (lastAction === 'rparen' && !implicitMultiply()) return;
    entryText = text;
    entering = true;
    parenEmpty = false;
    lastAction = 'digit';
  }
  function finalizeEe() {
    if (!eeMode) return true;
    var exp = eeSign * (eeDigits === '' ? 0 : parseInt(eeDigits, 10));
    var value = checked(parseFloat(eeMantissa) * Math.pow(10, exp));
    eeMode = false;
    eeDigits = '';
    entering = false;
    if (value === null) { setError(); return false; }
    current = value;
    lastAction = 'value';
    return true;
  }
  function syncEntry() {
    if (entering) current = parseFloat(entryText);
  }

  // ---------------------------------------------------------------------------
  // Tastenaktionen
  // ---------------------------------------------------------------------------
  function pressDigit(d) {
    if (eeMode) {
      eeDigits = (eeDigits + d).slice(-2); // nur letzte 2 Exponenten-Ziffern
      resetApd(); render();
      return;
    }
    if (!entering) { startEntry(d === '0' ? '0' : d); }
    else {
      if (entryText === '0') entryText = d;
      else if (entryText === '-0') entryText = '-' + d;
      else {
        if (entryText.indexOf('.') !== -1 && fractionDigitCount() >= MAX_FRACTION_DIGITS) return;
        if (entryDigitCount() >= MAX_DIGITS) return;
        entryText += d;
      }
      parenEmpty = false;
      lastAction = 'digit';
    }
    syncEntry();
    resetApd(); render();
  }
  function pressDot() {
    if (eeMode) return;
    if (!entering) startEntry('0.');
    else if (entryText.indexOf('.') === -1) entryText += '.';
    syncEntry();
    resetApd(); render();
  }
  function pressNegate() {
    if (eeMode) { eeSign = -eeSign; resetApd(); render(); return; }
    if (entering) {
      entryText = entryText.charAt(0) === '-' ? entryText.slice(1) : '-' + entryText;
      syncEntry();
    } else {
      current = -current;
      lastAction = 'negate';
    }
    resetApd(); render();
  }
  function pressPi() {
    if (eeMode) finalizeEe();
    current = PI_11;
    entering = false;
    parenEmpty = false;
    repeatOp = null;
    lastAction = 'pi';
    resetApd(); render();
  }
  function pressEe() {
    if (eeMode) { // zweites EE: Eingabe abschließen
      if (finalizeEe()) { resetApd(); render(); }
      return;
    }
    if (entering) {
      eeMantissa = entryText;
      eeMode = true;
      eeDigits = '';
      eeSign = 1;
    } else {
      // EE allein: Anzeige in wissenschaftliche Schreibweise konvertieren.
      sciMode = true;
    }
    resetApd(); render();
  }
  function pressNormal() {
    if (eeMode) finalizeEe();
    sciMode = false;
    resetApd(); render();
  }
  function pressDrg() {
    angleMode = angleMode === 'DEG' ? 'RAD' : angleMode === 'RAD' ? 'GRAD' : 'DEG';
    resetApd(); render();
  }
  function pressFix(value) { // null = aus
    fix = value;
    resetApd(); render();
  }
  function pressK() {
    // N <op> K: letzter Operator + dessen linke Seite (N) werden gespeichert.
    if (eeMode) finalizeEe();
    syncEntry();
    entering = false;
    var top = topFrame();
    if (lastAction === 'operator' && top && top.kind === 'op') {
      constant = { op: top.op, value: top.left };
      stack = [];
      current = top.left; // Anzeige zeigt N
      entering = false;
      lastAction = 'constant';
      resetApd(); render();
    }
    // K ohne offenen Operator: keine Wirkung.
  }

  var COMPLEX_UNARY = {
    sin: 1, cos: 1, tan: 1, asin: 1, acos: 1, atan: 1,
    log: 1, ln: 1, '10^x': 1, 'e^x': 1, sqrt: 1, factorial: 1
  };
  function pressUnary(name) {
    if (eeMode && !finalizeEe()) return;
    syncEntry();
    if (COMPLEX_UNARY[name]) flicker();
    var result = applyUnary(name, current);
    if (result === null) { setError(); return; }
    current = result;
    entering = false;
    parenEmpty = false;
    repeatOp = null;
    lastAction = 'function';
    resetApd(); render();
  }
  function pressPercent() {
    if (eeMode && !finalizeEe()) return;
    syncEntry();
    var top = topFrame();
    if (top && top.kind === 'op' && (top.op === '+' || top.op === '-')) {
      // 10 + 20% -> 10 + 2: Prozent vom linken Operand.
      var result = checked(top.left * current / 100);
    } else {
      result = checked(current / 100);
    }
    if (result === null) { setError(); return; }
    current = result;
    entering = false;
    parenEmpty = false;
    lastAction = 'function';
    resetApd(); render();
  }
  function pressMemory(action) {
    if (eeMode && !finalizeEe()) return;
    syncEntry();
    if (action === 'STO') {
      memory = current; saveMemory();
    } else if (action === 'RCL') {
      current = memory;
    } else if (action === 'SUM') {
      var sum = checked(memory + current);
      if (sum === null) { setError(); return; }
      memory = sum; saveMemory();
    } else if (action === 'EXC') {
      var tmp = memory; memory = current; current = tmp; saveMemory();
    }
    entering = false;
    parenEmpty = false;
    lastAction = 'memory';
    resetApd(); render();
  }

  // ---------------------------------------------------------------------------
  // Operatoren / Klammern / =
  // ---------------------------------------------------------------------------
  function precedence(op) {
    if (op === '+' || op === '-') return 1;
    if (op === '*' || op === '/') return 2;
    return 3; // ^ und nroot
  }
  // Reduziert gleich/höher prioren Operatoren mit current als rechtem Operand.
  // Gibt false bei Fehler zurück.
  function reduceWhile(incoming) {
    while (stack.length && topFrame().kind === 'op') {
      var top = topFrame();
      var pTop = precedence(top.op);
      var pIn = precedence(incoming);
      if (pTop < pIn || (pTop === pIn && incoming === '^')) break; // ^ ist recht-assoziativ
      stack.pop();
      var result = applyBinary(top.op, top.left, current);
      if (result === null) { setError(); return false; }
      current = result;
    }
    return true;
  }
  function pressBinary(op) {
    if (eeMode && !finalizeEe()) return;
    syncEntry();
    entering = false;
    var top = topFrame();
    if (lastAction === 'operator' && top && top.kind === 'op') {
      top.op = op; // Operator ersetzen, statt zu evaluieren
      resetApd(); render();
      return;
    }
    if (!reduceWhile(op)) return;
    if (openOpCount() >= MAX_OPEN_OPS) { setError(); return; }
    constant = null; // neue Rechnung: Konstante löschen
    repeatOp = null;
    stack.push({ kind: 'op', op: op, left: current });
    lastAction = 'operator';
    resetApd(); render();
  }
  function pressLParen() {
    if (eeMode && !finalizeEe()) return;
    syncEntry();
    entering = false;
    if (lastAction === 'digit' || lastAction === 'function' || lastAction === 'pi' ||
        lastAction === 'rparen' || lastAction === 'equals' || lastAction === 'memory' ||
        lastAction === 'negate' || lastAction === 'value') {
      if (!implicitMultiply()) return;
    }
    if (parenDepth() >= MAX_PARENS) { setError(); return; }
    stack.push({ kind: 'paren' });
    parenEmpty = true;
    lastAction = 'lparen';
    resetApd(); render();
  }
  function pressRParen() {
    if (parenDepth() === 0) return; // unmatched ')' ignorieren
    if (eeMode && !finalizeEe()) return;
    syncEntry();
    entering = false;
    if (!parenEmpty) {
      while (stack.length && topFrame().kind === 'op') {
        var top = stack.pop();
        var result = applyBinary(top.op, top.left, current);
        if (result === null) { setError(); return; }
        current = result;
      }
    }
    // Leer nach '(' : current (Anzeige) wird implizit der Operand.
    if (topFrame() && topFrame().kind === 'paren') stack.pop();
    parenEmpty = false;
    lastAction = 'rparen';
    resetApd(); render();
  }
  function pressEquals() {
    if (eeMode && !finalizeEe()) return;
    syncEntry();
    entering = false;
    if (openOpCount() > 0) {
      var firstOp = null; // erstes reduziertes Paar = Wiederhol-Operation
      while (stack.length) {
        if (topFrame().kind === 'paren') { stack.pop(); continue; } // ungeschlossene Klammern auto-schließen
        var top = stack.pop();
        var right = current;
        var result = applyBinary(top.op, top.left, right);
        if (result === null) { setError(); return; }
        if (!firstOp) firstOp = { op: top.op, right: right };
        current = result;
      }
      repeatOp = firstOp;
      lastAction = 'equals';
      resetApd(); render();
      return;
    }
    if (constant) {
      // <Zahl> = : Zahl <op> N; Konstante bleibt für wiederholtes =.
      var cResult = applyBinary(constant.op, current, constant.value);
      if (cResult === null) { setError(); return; }
      current = cResult;
      lastAction = 'equals';
      resetApd(); render();
      return;
    }
    if (repeatOp) {
      var rResult = applyBinary(repeatOp.op, current, repeatOp.right);
      if (rResult === null) { setError(); return; }
      current = rResult;
      lastAction = 'equals';
      resetApd(); render();
    }
  }

  // ---------------------------------------------------------------------------
  // Dispatch: data-key / data-second und Tastatur
  // ---------------------------------------------------------------------------
  function pressAction(action) {
    if (!action) return;
    if (action === '2nd') {
      if (!power || error) return;
      second = !second;
      resetApd(); render();
      return;
    }
    if (action === 'off') { doOff(); return; }
    if (action === 'on') { doOnClear(); return; }
    if (!power || error) return; // Fehler: nur OFF und ON/C
    if (action.length === 1 && action >= '0' && action <= '9') pressDigit(action);
    else if (action === '.') pressDot();
    else if (action === 'negate') pressNegate();
    else if (action === 'pi') pressPi();
    else if (action === 'EE') pressEe();
    else if (action === 'normal') pressNormal();
    else if (action === 'DRG') pressDrg();
    else if (action === 'K') pressK();
    else if (action === 'fix1' || action === 'fix2' || action === 'fix3' || action === 'fix4' ||
             action === 'fix5' || action === 'fix6' || action === 'fix7') pressFix(Number(action.slice(3)));
    else if (action === 'fix-off') pressFix(null);
    else if (action === 'percent' || action === 'y-percent') pressPercent();
    else if (action === 'power') pressBinary('^');
    else if (action === 'nroot') pressBinary('nroot');
    else if (action === 'add') pressBinary('+');
    else if (action === 'subtract') pressBinary('-');
    else if (action === 'multiply') pressBinary('*');
    else if (action === 'divide') pressBinary('/');
    else if (action === 'lparen') pressLParen();
    else if (action === 'rparen') pressRParen();
    else if (action === 'equals') pressEquals();
    else if (action === 'STO' || action === 'RCL' || action === 'SUM' || action === 'EXC') pressMemory(action);
    else if (action === 'sin' || action === 'cos' || action === 'tan' ||
             action === 'asin' || action === 'acos' || action === 'atan' ||
             action === 'log' || action === 'ln' || action === '10^x' || action === 'e^x' ||
             action === 'sqrt' || action === 'square' || action === 'reciprocal' ||
             action === 'factorial') pressUnary(action);
    // unbekannte Aktionen ignorieren
  }

  function onKeyButtonClick(event) {
    var btn = event.currentTarget;
    var action;
    if (second && btn.dataset && btn.dataset.second) {
      action = btn.dataset.second;
      second = false;
    } else {
      action = btn.dataset ? btn.dataset.key : null;
    }
    pressAction(action);
  }

  function onKeyDown(event) {
    if (event.ctrlKey || event.metaKey) return;
    var key = event.key;
    if (event.altKey) {
      // Alt+Ziffer: Fix Decimal (Alt+0/8/9 hebt auf)
      if (key >= '0' && key <= '7' && key !== '0') { pressAction('fix' + key); event.preventDefault(); }
      else if (key === '0' || key === '8' || key === '9') { pressAction('fix-off'); event.preventDefault(); }
      return;
    }
    var action = null;
    if (key >= '0' && key <= '9') action = key;
    else if (key === '.' || key === ',') action = '.';
    else if (key === '+') action = 'add';
    else if (key === '-') action = 'subtract';
    else if (key === '*' || key === '×') action = 'multiply';
    else if (key === '/') action = 'divide';
    else if (key === '=' || key === 'Enter') action = 'equals';
    else if (key === 'Escape') action = 'on';
    else if (key === 'Delete') action = 'off';
    else if (key === 'Backspace') {
      // Eingabe löschen (PLAN §2)
      if (power && !error && entering) {
        if (eeMode) {
          eeDigits = eeDigits.slice(0, -1);
        } else {
          entryText = entryText.length <= 1 ? '0' : entryText.slice(0, -1);
          if (entryText === '-') entryText = '0';
          syncEntry();
        }
        resetApd(); render();
        event.preventDefault();
      }
      return;
    }
    else if (key === '(') action = 'lparen';
    else if (key === ')') action = 'rparen';
    else if (key === '^' || key === 'y') action = 'power';
    else if (key === '!') action = 'factorial';
    else if (key === '%') action = 'percent';
    else if (key === '±') action = 'negate';
    else if (key === 'π') action = 'pi';
    else if (key === '√') action = 'sqrt';
    else if (key === 'S') action = 'asin';
    else if (key === 'C') action = 'acos';
    else if (key === 'T') action = 'atan';
    else if (key === 'L') action = '10^x';
    else if (key === 'N') action = 'e^x';
    else if (key === 'E') action = 'normal';
    else if (key === 's') action = 'sin';
    else if (key === 'c') action = 'cos';
    else if (key === 't') action = 'tan';
    else if (key === 'l') action = 'log';
    else if (key === 'n') action = 'ln';
    else if (key === 'q') action = 'square';
    else if (key === 'w') action = 'sqrt';
    else if (key === 'p') action = 'pi';
    else if (key === 'k') action = 'K';
    else if (key === 'e') action = 'EE';
    else if (key === 'd') action = 'DRG';
    else if (key === 'm') action = 'STO';
    else if (key === 'v') action = 'RCL';
    else if (key === 'u') action = 'SUM';
    else if (key === 'x') action = 'EXC';
    else if (key === 'P') action = 'nroot';
    if (action) {
      pressAction(action);
      event.preventDefault();
    }
  }

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  function init() {
    el.display = $('display');
    el.exponent = $('exponent');
    el.ledPanel = $('led-panel');
    el.displayBox = document.querySelector('.display');
    el.calculator = document.querySelector('.calculator');
    el.ind2nd = $('ind-2nd');
    el.indM = $('ind-m');
    el.indK = $('ind-k');
    el.indParen = $('ind-paren');
    el.indError = $('ind-error');
    el.indDeg = $('ind-deg');
    el.indRad = $('ind-rad');
    el.indGrad = $('ind-grad');
    el.indBat = $('ind-bat');
    el.powerSwitch = document.querySelector('[data-control="power"]');

    loadMemory();

    var keys = document.querySelectorAll('.key');
    Array.prototype.forEach.call(keys, function (btn) {
      btn.addEventListener('click', onKeyButtonClick);
    });

    if (el.powerSwitch) {
      el.powerSwitch.addEventListener('click', function () {
        if (el.powerSwitch.getAttribute('aria-checked') === 'true') doOff();
        else powerOnFull();
      });
    }
    document.addEventListener('keydown', onKeyDown);

    if (el.powerSwitch && el.powerSwitch.getAttribute('aria-checked') === 'false') {
      doOff();
    } else {
      render();
      resetApd();
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  // Kleine Prüf-API (PLAN Schritt 5 / test.js), ohne Einfluss auf die App.
  var api = {
    press: function (action) { pressAction(action); },
    pressSecond: function (action) { pressAction(action); },
    getDisplay: function () { return el.display ? el.display.textContent : ''; },
    getExponent: function () { return el.exponent ? el.exponent.textContent : ''; },
    getState: function () {
      return {
        power: power, error: error, second: second, angleMode: angleMode,
        fix: fix, sciMode: sciMode, memory: memory, constant: constant,
        current: current, entering: entering, entryText: entryText,
        eeMode: eeMode, stack: stack.slice(), parenDepth: parenDepth()
      };
    }
  };
  if (typeof window !== 'undefined') window.TI30 = api;
  if (typeof globalThis !== 'undefined') globalThis.TI30 = api;
})();
