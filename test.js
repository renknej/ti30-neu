'use strict';
/*
 * TI-30 neu — automatisierte Prüfung.
 *
 * Aufruf:
 *   node test.js          (Node: lädt calculator.js mit minimalem DOM-Stub)
 *   index.html?test=1     (Browser: läuft nach calculator.js, Ergebnis
 *                          in der Konsole und in einem <pre>-Feld)
 *
 * Ergebnis: PASS/FAIL pro Test, am Ende Zähler. Exit-Code 1 bei Fehlern
 * (nur Node). Die Tests treiben die öffentliche API (TI30.press) und prüfen
 * getState() / getDisplay() / getExponent().
 */
(function () {
  var IS_NODE = typeof process !== 'undefined' && !!(process.versions && process.versions.node);

  // ---------------------------------------------------------------------------
  // Node: minimales DOM, damit calculator.js init()/render() laufen kann.
  // Im Browser wird das echte DOM benutzt.
  // ---------------------------------------------------------------------------
  if (IS_NODE) {
    function FakeClassList() { this.s = new Set(); }
    FakeClassList.prototype.add = function () { for (var i = 0; i < arguments.length; i++) this.s.add(arguments[i]); };
    FakeClassList.prototype.remove = function () { for (var i = 0; i < arguments.length; i++) this.s.delete(arguments[i]); };
    FakeClassList.prototype.toggle = function (n, f) {
      if (f === undefined) f = !this.s.has(n);
      if (f) this.s.add(n); else this.s.delete(n);
      return f;
    };
    FakeClassList.prototype.contains = function (n) { return this.s.has(n); };

    function FakeEl(id) {
      this.id = id || '';
      this.textContent = '';
      this.classList = new FakeClassList();
      this.attrs = {};
      this.listeners = {};
      this.offsetWidth = 10;
      this.dataset = {};
    }
    FakeEl.prototype.setAttribute = function (k, v) { this.attrs[k] = String(v); };
    FakeEl.prototype.getAttribute = function (k) { return k in this.attrs ? this.attrs[k] : null; };
    FakeEl.prototype.addEventListener = function (t, fn) {
      (this.listeners[t] || (this.listeners[t] = [])).push(fn);
    };

    var byId = {}, bySel = {};
    global.window = globalThis;
    global.document = {
      readyState: 'complete',
      getElementById: function (id) { return byId[id] || (byId[id] = new FakeEl(id)); },
      querySelector: function (sel) { return bySel[sel] || (bySel[sel] = new FakeEl(sel)); },
      querySelectorAll: function () { return []; },
      addEventListener: function () {}
    };
    require('./calculator.js');
  }

  var TI30 = (typeof window !== 'undefined' && window.TI30) || globalThis.TI30;
  if (!TI30) {
    console.log('FAIL  TI30-API nicht gefunden (calculator.js geladen?)');
    if (IS_NODE) process.exit(1);
    return;
  }

  // ---------------------------------------------------------------------------
  // Mini-Testrahmen
  // ---------------------------------------------------------------------------
  var passed = 0, failed = 0, failures = [];
  function report(ok, name, detail) {
    if (ok) {
      passed++;
      console.log('PASS  ' + name);
    } else {
      failed++;
      failures.push(name + (detail ? ' — ' + detail : ''));
      console.log('FAIL  ' + name + (detail ? '  [' + detail + ']' : ''));
    }
  }
  function near(actual, expected) {
    var tol = Math.max(1e-9, Math.abs(expected) * 1e-9);
    return Math.abs(actual - expected) <= tol;
  }
  function state() { return TI30.getState(); }
  // Wert + kein Fehler.
  function expectValue(name, expected) {
    var s = state();
    report(!s.error && near(s.current, expected), name,
      'current=' + s.current + ' erwartet ' + expected + ', error=' + s.error);
  }
  function expectError(name) {
    var s = state();
    report(s.error && TI30.getDisplay() === 'Error', name,
      'error=' + s.error + ', display=' + JSON.stringify(TI30.getDisplay()));
  }
  function expectDisplay(name, expected, exp) {
    var ok = TI30.getDisplay() === expected && (exp === undefined || TI30.getExponent() === exp);
    report(ok, name, 'display=' + JSON.stringify(TI30.getDisplay()) + ' exponent=' +
      JSON.stringify(TI30.getExponent()) + ' erwartet ' + JSON.stringify(expected) +
      (exp === undefined ? '' : ' / ' + JSON.stringify(exp)));
  }
  function expectState(name, fn) {
    var ok, detail = '';
    try { ok = !!fn(state()); } catch (e) { ok = false; detail = String(e && e.message || e); }
    if (!ok && !detail) {
      var s = state();
      detail = 'current=' + s.current + ' error=' + s.error + ' mem=' + s.memory +
        ' const=' + JSON.stringify(s.constant) + ' mode=' + s.angleMode + ' stack=' + JSON.stringify(s.stack);
    }
    report(ok, name, detail || undefined);
  }

  // ---------------------------------------------------------------------------
  // Steuerung über die Tastatur-Aktionen
  // ---------------------------------------------------------------------------
  var MAP = {
    '(': 'lparen', ')': 'rparen', '+': 'add', '-': 'subtract',
    '*': 'multiply', '/': 'divide', '^': 'power', '=': 'equals'
  };
  function seq() {
    for (var i = 0; i < arguments.length; i++) {
      var a = arguments[i];
      if (typeof a === 'string' && MAP[a]) TI30.press(MAP[a]);
      else if (/^[0-9.]+$/.test(String(a))) String(a).split('').forEach(function (c) { TI30.press(c); });
      else TI30.press(a);
    }
  }
  // Sauberer Zustand inkl. Speicher 0: off/on, 0 STO, on (fullClear, lastAction='start').
  function reset() {
    TI30.press('off'); TI30.press('on'); TI30.press('0'); TI30.press('STO'); TI30.press('on');
  }

  // ---------------------------------------------------------------------------
  // Tests
  // ---------------------------------------------------------------------------
  function runTests() {
    console.log('TI-30 Prüfung gestartet');

    // --- Punkt-vor-Strich / Assoziativität ---------------------------------
    reset(); seq('2', '+', '3', '*', '4', '='); expectValue('Punkt-vor-Strich: 2+3*4 = 14', 14);
    reset(); seq('2', '*', '3', '+', '4', '*', '5', '='); expectValue('2*3+4*5 = 26', 26);
    reset(); seq('10', '-', '4', '/', '2', '='); expectValue('10-4/2 = 8', 8);
    reset(); seq('2', '^', '3', '*', '4', '='); expectValue('Potenz vor *: 2^3*4 = 32', 32);
    reset(); seq('2', '*', '3', '^', '2', '='); expectValue('Potenz vor *: 2*3^2 = 18', 18);
    reset(); seq('8', '/', '4', '/', '2', '='); expectValue('Division linksassoziativ: 8/4/2 = 1', 1);
    reset(); seq('10', '-', '3', '-', '2', '='); expectValue('Subtraktion linksassoziativ: 10-3-2 = 5', 5);
    reset(); seq('2', '^', '3', '^', '2', '='); expectValue('Potenz rechtassoziativ: 2^3^2 = 512', 512);
    reset(); seq('2', '^', '2', '^', '3', '='); expectValue('Potenz rechtassoziativ: 2^2^3 = 256', 256);
    reset(); seq('2', '+', '3', '=', '='); expectValue('Wiederhol-=: 2+3== = 8', 8);
    reset(); seq('2', '+', '-', '3', '='); expectValue('Operator ersetzen: 2+-3 = -1', -1);

    // --- Klammern -----------------------------------------------------------
    reset(); seq('(', '2', '+', '3', ')', '='); expectValue('(2+3) = 5', 5);
    reset(); seq('(', '2', '+', '3', ')', '*', '4', '='); expectValue('(2+3)*4 = 20', 20);
    reset(); seq('2', '(', '3', '+', '4', ')', '='); expectValue('Implizites *: 2(3+4) = 14', 14);
    reset(); seq('(', '(', '2', '+', '3', ')', '*', '(', '4', '-', '1', ')', ')', '=');
    expectValue('Verschachtelt: ((2+3)*(4-1)) = 15', 15);
    reset(); seq('1', '+', '(', '2', '+', '3', ')', '='); expectValue('1+(2+3) = 6', 6);
    reset(); seq('10', '-', '(', '2', '+', '3', ')', '='); expectValue('10-(2+3) = 5', 5);
    reset(); seq('(', '2', '+', '3', ')', '(', '4', '+', '5', ')', '=');
    expectValue('Implizites * nach ): (2+3)(4+5) = 45', 45);
    reset(); seq('(', '2', '+', '3', '='); expectValue('Ungeschlossene Klammer wird auto-geschlossen: (2+3= = 5', 5);
    reset(); seq('5', '(', ')', '='); expectValue('Leere Klammern: 5()= = 25 (Anzeige wird wiederverwendet)', 25);
    reset(); seq('5', ')', '='); expectValue('Unmatched ) wird ignoriert: 5)= = 5', 5);
    reset(); seq('(', '(', '1', '+', '2', ')', '*', '(', '3', '+', '4', ')', ')', '-', '5', '=');
    expectValue('Gemischt: ((1+2)*(3+4))-5 = 16', 16);
    reset();
    for (var p = 0; p < 15; p++) TI30.press('lparen');
    expectState('15 Klammern öffnen: kein Fehler', function (s) { return !s.error && s.parenDepth === 15; });
    TI30.press('lparen');
    expectError('16. offene Klammer: Error');

    // --- Trigonometrie (DEG) ----------------------------------------------
    reset(); seq('30', 'sin'); expectValue('DEG: sin 30 = 0.5', 0.5);
    reset(); seq('60', 'cos'); expectValue('DEG: cos 60 = 0.5', 0.5);
    reset(); seq('45', 'tan'); expectValue('DEG: tan 45 = 1', 1);
    reset(); seq('180', 'sin'); expectValue('DEG: sin 180 = 0', 0);
    reset(); seq('0.5', 'asin'); expectValue('DEG: asin 0.5 = 30', 30);
    reset(); seq('0.5', 'acos'); expectValue('DEG: acos 0.5 = 60', 60);
    reset(); seq('1', 'atan'); expectValue('DEG: atan 1 = 45', 45);
    reset(); expectState('Startwinkelmodus ist DEG', function (s) { return s.angleMode === 'DEG'; });

    // --- Trigonometrie (RAD) ------------------------------------------------
    reset(); seq('DRG', 'pi', '/', '6', '=', 'sin'); expectValue('RAD: sin(pi/6) = 0.5', 0.5);
    reset(); seq('DRG', 'pi', '/', '2', '=', 'cos'); expectValue('RAD: cos(pi/2) = 0', 0);
    reset(); seq('DRG', '0', 'tan'); expectValue('RAD: tan 0 = 0', 0);
    reset(); seq('DRG'); expectState('DRG wechselt DEG -> RAD', function (s) { return s.angleMode === 'RAD'; });

    // --- Trigonometrie (GRAD) ----------------------------------------------
    reset(); seq('DRG', 'DRG', '100', 'sin'); expectValue('GRAD: sin 100 = 1', 1);
    reset(); seq('DRG', 'DRG', '50', 'tan'); expectValue('GRAD: tan 50 = 1', 1);
    reset(); seq('DRG', 'DRG', '1', 'asin'); expectValue('GRAD: asin 1 = 100', 100);
    reset(); seq('DRG', 'DRG', 'DRG'); expectState('DRG dreimal: zurück zu DEG', function (s) { return s.angleMode === 'DEG'; });

    // --- Logarithmen / Exponentialfunktionen --------------------------------
    reset(); seq('1000', 'log'); expectValue('log 1000 = 3', 3);
    reset(); seq('100', 'log'); expectValue('log 100 = 2', 2);
    reset(); seq('10', 'log'); expectValue('log 10 = 1', 1);
    reset(); seq('1', 'e^x', 'ln'); expectValue('ln(e^1) = 1', 1);
    reset(); seq('2', 'e^x', 'ln'); expectValue('ln(e^2) = 2', 2);
    reset(); seq('3', '10^x'); expectValue('10^3 = 1000', 1000);
    reset(); seq('1', 'negate', '10^x'); expectValue('10^-1 = 0.1', 0.1);
    reset(); seq('0', 'e^x'); expectValue('e^0 = 1', 1);
    reset(); seq('2', '10^x', 'log'); expectValue('log(10^2) = 2', 2);

    // --- Potenzen / Wurzeln / Fakultät / Umkehrung ---------------------------
    reset(); seq('2', '^', '10', '='); expectValue('2^10 = 1024', 1024);
    reset(); seq('9', '^', '0.5', '='); expectValue('9^0.5 = 3', 3);
    reset(); seq('2', 'negate', '^', '2', '='); expectValue('(-2)^2 = 4', 4);
    reset(); seq('16', 'nroot', '2', '='); expectValue('2. Wurzel von 16 = 4', 4);
    reset(); seq('27', 'nroot', '3', '='); expectValue('3. Wurzel von 27 = 3', 3);
    reset(); seq('16', 'sqrt'); expectValue('sqrt 16 = 4', 4);
    reset(); seq('7', 'square'); expectValue('7^2 = 49', 49);
    reset(); seq('4', 'reciprocal'); expectValue('1/4 = 0.25', 0.25);
    reset(); seq('5', 'factorial'); expectValue('5! = 120', 120);
    reset(); seq('0', 'factorial'); expectValue('0! = 1', 1);
    reset(); seq('8', 'negate', '^', '(', '1', '/', '3', ')', '='); expectError('(-8)^(1/3): Error (negative Basis, gebrochen)');

    // --- Speicher (STO / RCL / SUM / EXC) -----------------------------------
    reset(); seq('42', 'STO', '0', 'RCL'); expectValue('STO/RCL: 42 gespeichert, RCL = 42', 42);
    reset(); seq('5', 'STO', '3', 'SUM');
    expectState('SUM: Speicher 5+3 = 8, Anzeige bleibt 3', function (s) { return s.memory === 8 && near(s.current, 3); });
    reset(); seq('10', 'STO', '5', 'EXC');
    expectState('EXC: Anzeige und Speicher vertauscht (10 <-> 5)', function (s) { return near(s.current, 10) && s.memory === 5; });
    reset(); seq('33', 'STO', 'off', 'on', 'RCL'); expectValue('Speicher überlebt OFF/ON: RCL = 33', 33);
    reset(); seq('99', 'STO'); reset(); seq('RCL'); expectValue('Reset löscht Speicher: RCL = 0', 0);

    // --- K-Modus -------------------------------------------------------------
    reset(); seq('5', '+', 'K');
    expectState('K speichert 5 mit + (Anzeige zeigt 5)', function (s) {
      return !!s.constant && s.constant.op === '+' && s.constant.value === 5 && near(s.current, 5);
    });
    reset(); seq('5', '+', 'K', '3', '=', '='); expectValue('K: 5+K, 3= = 8, = = 13', 13);
    reset(); seq('5', '*', 'K', '2', '='); expectValue('K: 5*K, 2= = 10', 10);
    reset(); seq('10', '-', 'K', '3', '='); expectValue('K: 10-K, 3= = -7', -7);
    reset(); seq('5', 'K');
    expectState('K ohne offenen Operator: keine Wirkung', function (s) {
      return s.constant === null && near(s.current, 5) && !s.error;
    });

    // --- Edge Cases: Fehler ---------------------------------------------------
    reset(); seq('5', '/', '0', '='); expectError('Division durch 0: 5/0= -> Error');
    reset(); seq('0', 'reciprocal'); expectError('Kehrwert von 0 -> Error');
    reset(); seq('999', '10^x'); expectError('Überlauf: 10^999 -> Error');
    reset(); seq('9', '^', '999', '='); expectError('Überlauf: 9^999= -> Error');
    reset(); seq('171', 'factorial'); expectError('Überlauf: 171! -> Error');
    reset(); seq('0', 'log'); expectError('log 0 -> Error');
    reset(); seq('5', 'negate', 'log'); expectError('log(-5) -> Error');
    reset(); seq('0', 'ln'); expectError('ln 0 -> Error');
    reset(); seq('4', 'negate', 'sqrt'); expectError('sqrt(-4) -> Error');
    reset(); seq('2', 'asin'); expectError('asin 2 -> Error');
    reset(); seq('1', '+', '(', '2', '*', '(', '3', '^', '(', '4', '+', '5', '*');
    expectError('Mehr als 4 offene Operatoren -> Error');
    // Nach Error: Ziffern ignoriert, ON stellt wieder her.
    reset(); seq('5', '/', '0', '=', '9'); expectError('Nach Error bleibt Error (Ziffer ignoriert)');
    reset(); seq('5', '/', '0', '=', 'on', '1', '+', '1', '='); expectValue('Nach Error: ON stellt her, 1+1 = 2', 2);

    // --- Anzeige / Formatierung ----------------------------------------------
    reset(); seq('1', '/', '3', '='); expectDisplay('Anzeige: 1/3 = 0.33333333', '0.33333333');
    reset(); seq('1', '/', '3', '=', 'fix2'); expectDisplay('FIX 2: 1/3 = 0.33', '0.33');
    TI30.press('fix-off'); expectDisplay('FIX aus: Anzeige wieder 0.33333333', '0.33333333');
    reset(); seq('12345678', '*', '9', '='); expectDisplay('Wissenschaftlich: 12345678*9 = 1.1111 E+08', '1.1111', 'E+08');
    reset(); seq('42', '=', 'EE'); expectDisplay('EE allein: 42 = 4.2000 E+01', '4.2000', 'E+01');
    TI30.press('normal'); expectDisplay('normal: Anzeige wieder 42', '42', '');
    reset(); seq('1.5', 'EE', '3', '='); expectValue('EE-Eingabe: 1.5 EE 3 = = 1500', 1500);
    reset(); seq('50', 'percent'); expectValue('50% = 0.5', 0.5);
    reset(); seq('10', '+', '20', 'percent', '='); expectValue('10+20% = 12', 12);
    reset(); seq('pi'); expectValue('pi = 3.1415926536', 3.1415926536);
    expectDisplay('pi-Anzeige: 3.1415927', '3.1415927');
    reset(); seq('5', 'negate'); expectValue('Vorzeichen: 5 +/- = -5', -5);
    TI30.press('negate'); expectValue('Vorzeichen zurück: -5 +/- = 5', 5);
    reset(); seq('123456789'); expectDisplay('Eingabelimit: 9. Ziffer ignoriert (12345678)', '12345678');

    // --- Zusammenfassung -------------------------------------------------------
    console.log('---');
    console.log('Ergebnis: ' + passed + ' PASS, ' + failed + ' FAIL');
    if (failed) {
      console.log('Fehler:');
      failures.forEach(function (f) { console.log('  - ' + f); });
    }
    // Rechner in Ausgangszustand zurückversetzen.
    TI30.press('off'); TI30.press('on');

    if (!IS_NODE) {
      var pre = document.createElement('pre');
      pre.id = 'test-output';
      pre.style.cssText = 'position:fixed;left:0;right:0;bottom:0;max-height:45vh;overflow:auto;' +
        'background:#111;color:#eee;padding:10px;margin:0;font:12px/1.4 monospace;z-index:9999;';
      pre.textContent = 'Ergebnis: ' + passed + ' PASS, ' + failed + ' FAIL' +
        (failed ? '\n' + failures.map(function (f) { return '- ' + f; }).join('\n') : '');
      document.body.appendChild(pre);
    }
    if (IS_NODE) process.exit(failed ? 1 : 0);
  }

  // Im Browser erst nach init() (DOMContentLoaded); in Node sofort.
  if (typeof document !== 'undefined' && document.readyState !== 'complete') {
    document.addEventListener('DOMContentLoaded', runTests);
  } else {
    runTests();
  }
})();
