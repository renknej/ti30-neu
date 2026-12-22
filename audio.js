/*
 * audio.js — Synthetischer Kontakt-Klick für den TI-30 (PLAN §1, §3)
 *
 * Am Original (1976) sind die Tasten KEINE Gummikuppeln, sondern
 * metallische Kontaktfedern (wie Microswitch / Maustaster): beim Drücken
 * ein kurzer, knackiger Metall-Klick, beim Loslassen nur ein weiches,
 * leises Schnappen. Deshalb: Bandpass-Noise-Transienten + kurzer
 * Dreieck-Ping, KEIN Sinus-Beep und kein tiefer Thock. Jede Betätigung
 * wird leicht entzerrt (Frequenz/Lautstärke ±), damit Wiederholungen
 * nicht synthetisch klingen.
 *
 * Reine native Web Audio API — keine externen Dateien, keine Samples.
 * Klassisches <script> (kein Modul), damit auch file:// funktioniert.
 * Muss vor calculator.js geladen werden.
 *
 * Schnittstelle:
 *   KeyClickSound.playDown()     // pointerdown: Klick
 *   KeyClickSound.playUp()       // pointerup:   Klack
 *   KeyClickSound.unlock()      // erster pointerdown: resume() + Stumm-Buffer
 *   KeyClickSound.setEnabled(b)  // Sound-Schalter
 *
 * Diese Datei verdrahtet zusätzlich selbst alle `.key`-Tasten und den
 * Sound-Schalter ([data-control="sound"]), damit der Klang auch ohne
 * calculator.js funktioniert. Die Verdrahtung ist idempotent im Effekt
 * (classList.add/remove, setEnabled), falls calculator.js später ebenfalls
 * auf `is-pressed` / den Schalter zugreift.
 */
(function () {
  'use strict';

  var enabled = true;       // zentraler Schalter; wird beim Init aus aria-checked gelesen
  var audioContext = null;  // lazy: erst im ersten Nutzer-Gestus erzeugen (Autoplay-Politik)
  var noiseBuffer = null;    // gecachter Weiß-Rauschen-Puffer
  var unlocked = false;     // stummer Impuls wurde bereits einmal abgespielt

  function getAudioContextConstructor() {
    if (typeof window !== 'undefined') {
      return window.AudioContext || window.webkitAudioContext || null;
    }
    return null;
  }

  function ensureContext() {
    if (audioContext) return audioContext;
    var Ctor = getAudioContextConstructor();
    if (!Ctor) return null;
    try {
      audioContext = new Ctor();
    } catch {
      audioContext = null;
    }
    return audioContext;
  }

  function resumeContext(context) {
    if (context && context.state === 'suspended' && typeof context.resume === 'function') {
      try {
        var result = context.resume();
        if (result && typeof result.catch === 'function') {
          result.catch(function () { /* nächster pointerdown versucht es erneut */ });
        }
      } catch { /* ignorieren: nächster pointerdown versucht es erneut */ }
    }
  }

  function getNoiseBuffer(context) {
    if (noiseBuffer) return noiseBuffer;
    var duration = 0.1; // s — länger als jeder Burst (max. 35 ms)
    var buffer = context.createBuffer(1, Math.floor(context.sampleRate * duration), context.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buffer;
    return buffer;
  }

  // Kurzer gefilterter Noise-Burst mit exponentiell abklingender Envelope.
  function playNoise(context, startTime, duration, filterType, frequency, q, peakGain) {
    var source = context.createBufferSource();
    source.buffer = getNoiseBuffer(context);

    var filter = context.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = frequency;
    filter.Q.value = q;

    var gain = context.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);

    source.start(startTime);
    source.stop(startTime + duration + 0.01);
  }

  // Reiner Ton-Impuls mit exponentiell abklingender Envelope
  // (optionaler Frequenzabfall, z. B. 180 -> 120 Hz für den Thock).
  function playTone(context, startTime, duration, type, frequency, endFrequency, peakGain) {
    var oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, startTime);
    if (endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(endFrequency, startTime + duration);
    }

    var gain = context.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    oscillator.connect(gain);
    gain.connect(context.destination);

    oscillator.start(startTime);
    oscillator.stop(startTime + duration + 0.01);
  }

  // Stummer 1-Sample-Impuls: löst auf iOS/Safari die Audio-Ausgabe aus,
  // nachdem resume() aufgerufen wurde.
  function playSilentImpulse(context) {
    var buffer = context.createBuffer(1, 1, context.sampleRate);
    var source = context.createBufferSource();
    source.buffer = buffer;
    var gain = context.createGain();
    gain.gain.value = 0;
    source.connect(gain);
    gain.connect(context.destination);
    source.start();
    source.stop(context.currentTime + 0.01);
  }

  var KeyClickSound = {
    // iOS-Entsperrung: Context erzeugen, resume() und stummer Buffer-Impuls.
    // Wird bei jedem pointerdown aufgerufen; der Impuls läuft nur einmal,
    // resume() wird wiederholt versucht, solange der Context suspendiert ist.
    unlock: function () {
      var context = ensureContext();
      if (!context) return;
      resumeContext(context);
      if (!unlocked) {
        unlocked = true;
        try {
          playSilentImpulse(context);
        } catch { /* Context noch nicht bereit: nächster pointerdown */ }
      }
    },

    // pointerdown — Kontakt schließt: metallischer Klick.
    // Bandpass-Noise-Transiente (~3,2 kHz, ~12 ms) + kurzer Dreieck-Ping
    // (~3,8 -> 2,6 kHz, ~10 ms). Kein Sinus-Beep, keine tiefe Komponente.
    playDown: function () {
      if (!enabled) return;
      var context = ensureContext();
      if (!context) return;
      resumeContext(context);
      var t = context.currentTime;
      var jitter = 1 + (Math.random() * 0.16 - 0.08); // ±8 % Frequenz
      var level = 0.85 + Math.random() * 0.3;          // ±15 % Lautstärke
      playNoise(context, t, 0.012, 'bandpass', 3200 * jitter, 1.1, 0.30 * level);
      playTone(context, t, 0.010, 'triangle', 3800 * jitter, 2600 * jitter, 0.12 * level);
      playNoise(context, t, 0.006, 'bandpass', 1400 * jitter, 0.8, 0.08 * level);
    },

    // pointerup — Kontakt öffnet: weiches, leises Schnappen.
    // Deutlich kürzer/leiser und tiefer als beim Drücken, kein Thock.
    playUp: function () {
      if (!enabled) return;
      var context = ensureContext();
      if (!context) return;
      resumeContext(context);
      var t = context.currentTime;
      var jitter = 1 + (Math.random() * 0.14 - 0.07);
      playNoise(context, t, 0.007, 'bandpass', 1500 * jitter, 1.0, 0.11);
      playTone(context, t, 0.006, 'triangle', 1600 * jitter, 1100 * jitter, 0.05);
    },

    setEnabled: function (value) {
      enabled = !!value;
      return enabled;
    },

    isEnabled: function () {
      return enabled;
    }
  };

  // ---------------------------------------------------------------------------
  // Verdrahtung: alle Tasten + Sound-Schalter
  // ---------------------------------------------------------------------------

  function bindKey(key) {
    var isDown = false;

    key.addEventListener('pointerdown', function () {
      isDown = true;
      key.classList.add('is-pressed');
      KeyClickSound.unlock();   // erst entsperren, dann klingen
      KeyClickSound.playDown();
    });

    function release() {
      if (!isDown) return;      // z. B. pointerleave nach bereits gefeuertem pointerup
      isDown = false;
      key.classList.remove('is-pressed');
      KeyClickSound.playUp();
    }

    key.addEventListener('pointerup', release);
    key.addEventListener('pointercancel', release);
    // Finger/Maus rutscht vor dem Loslassen weg: trotzdem Klack.
    key.addEventListener('pointerleave', release);
  }

  function bindSoundSwitch(switchEl) {
    // Ist-Zustand aus dem Markup übernehmen (aria-checked="true" = an).
    KeyClickSound.setEnabled(switchEl.getAttribute('aria-checked') !== 'false');

    switchEl.addEventListener('pointerdown', function () {
      // Auch der Schalter ist ein Nutzer-Gestus und darf den Context entsperren.
      KeyClickSound.unlock();
    });

    switchEl.addEventListener('click', function () {
      var next = !KeyClickSound.isEnabled();
      switchEl.setAttribute('aria-checked', String(next));
      KeyClickSound.setEnabled(next);
    });
  }

  function init() {
    var keys = document.querySelectorAll('.key');
    Array.prototype.forEach.call(keys, bindKey);

    var soundSwitch = document.querySelector('[data-control="sound"]');
    if (soundSwitch) bindSoundSwitch(soundSwitch);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  if (typeof window !== 'undefined') {
    window.KeyClickSound = KeyClickSound;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.KeyClickSound = KeyClickSound;
  }
})();
