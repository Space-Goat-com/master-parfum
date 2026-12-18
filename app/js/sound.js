/*
 * Sound effects and small vibrations, made on the fly with the Web Audio API.
 * There are no audio files: nothing to download, works offline and in the
 * single-file build. Every sound is a short list of notes in SOUNDS below,
 * so a sound can be tuned or added without touching the rest of the app.
 *
 *   MP.sound.play('correct')     play a sound (does nothing when muted)
 *   MP.sound.play('pour', 0.3, { level: 1 })   with a delay and options
 *   MP.sound.enabled()           true / false
 *   MP.sound.setEnabled(bool)    saved on the phone
 *
 * Browsers only allow audio after the first tap, so the audio engine starts
 * on the first touch or click on the page.
 */
(function (MP) {
  'use strict';
  var KEY = 'masterparfum.sound';
  var ctx = null, master = null, echo = null;
  var on = true;
  try { on = localStorage.getItem(KEY) !== 'off'; } catch (e) { /* private mode */ }

  /* Note names → frequency, so the sound list below stays readable. */
  var SEMI = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
  function hz(n) {
    if (typeof n === 'number') return n;
    var m = /^([A-G])(#|b)?(\d)$/.exec(n);
    var s = SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) - 4) * 12;
    return 440 * Math.pow(2, s / 12);
  }

  /*
   * Each sound: a list of notes. A note is
   *   { f: 'C5' or Hz, to: glide target, at: start (s), d: length (s), hold: stay loud for (s),
   *     w: wave (sine, triangle, square, sawtooth, noise), v: volume 0..1 }
   * plus an optional vibration pattern in ms (Android phones).
   */
  var SOUNDS = {
    // Right answer: two bright rising chimes.
    correct: {
      notes: [{ f: 'C6', d: 0.12, w: 'triangle', v: 0.45 }, { f: 'C7', d: 0.12, w: 'sine', v: 0.12 },
        { f: 'G6', at: 0.1, d: 0.35, w: 'triangle', v: 0.5 }, { f: 'G7', at: 0.1, d: 0.3, w: 'sine', v: 0.12 }],
      vibrate: 30
    },
    // Several right answers in a row: the same chime, one note higher.
    streak: {
      notes: [{ f: 'C6', d: 0.1, w: 'triangle', v: 0.4 }, { f: 'E6', at: 0.08, d: 0.1, w: 'triangle', v: 0.42 },
        { f: 'G6', at: 0.16, d: 0.1, w: 'triangle', v: 0.45 }, { f: 'C7', at: 0.24, d: 0.4, w: 'triangle', v: 0.45 },
        { f: 'C8', at: 0.24, d: 0.3, w: 'sine', v: 0.08 }],
      vibrate: [30, 40, 30]
    },
    // Wrong answer: a soft low "bwomp", not harsh.
    wrong: {
      notes: [{ f: 'E3', to: 'C3', d: 0.18, w: 'square', v: 0.16 }, { f: 'Eb3', to: 'A2', at: 0.16, d: 0.32, w: 'square', v: 0.16 },
        { f: 'E2', at: 0, d: 0.45, w: 'sine', v: 0.4 }],
      vibrate: [60, 50, 90]
    },
    // The last 5 seconds of a timed card: a wood block tick each second,
    // a higher double tick on the very last one.
    tick: { notes: [{ f: 'A5', to: 'F5', d: 0.05, w: 'square', v: 0.14 }, { f: 'A4', d: 0.04, w: 'sine', v: 0.25 }] },
    tickLast: {
      notes: [{ f: 'D6', to: 'A5', d: 0.05, w: 'square', v: 0.18 }, { f: 'D6', to: 'A5', at: 0.12, d: 0.05, w: 'square', v: 0.18 }],
      vibrate: 15
    },
    // Time is up: three falling notes.
    timeout: {
      notes: [{ f: 'G4', d: 0.14, w: 'triangle', v: 0.35 }, { f: 'E4', at: 0.15, d: 0.14, w: 'triangle', v: 0.35 },
        { f: 'C4', to: 'A3', at: 0.3, d: 0.45, w: 'triangle', v: 0.4 }],
      vibrate: [80, 60, 80]
    },
    // A winner: a little fanfare, then a sparkling chord.
    win: {
      notes: [{ f: 'G4', d: 0.12, w: 'square', v: 0.12 }, { f: 'G4', d: 0.12, w: 'triangle', v: 0.3 },
        { f: 'C5', at: 0.14, d: 0.12, w: 'square', v: 0.12 }, { f: 'C5', at: 0.14, d: 0.12, w: 'triangle', v: 0.3 },
        { f: 'E5', at: 0.28, d: 0.12, w: 'square', v: 0.12 }, { f: 'E5', at: 0.28, d: 0.12, w: 'triangle', v: 0.3 },
        { f: 'G5', at: 0.42, d: 0.22, w: 'square', v: 0.12 }, { f: 'G5', at: 0.42, d: 0.22, w: 'triangle', v: 0.3 },
        { f: 'E5', at: 0.66, d: 0.12, w: 'triangle', v: 0.3 },
        { f: 'C5', at: 0.8, d: 1.2, w: 'triangle', v: 0.3 }, { f: 'E5', at: 0.8, d: 1.2, w: 'triangle', v: 0.25 },
        { f: 'G5', at: 0.8, d: 1.2, w: 'triangle', v: 0.25 }, { f: 'C6', at: 0.8, d: 1.2, w: 'square', v: 0.1 },
        { f: 'C7', at: 0.95, d: 0.1, w: 'sine', v: 0.15 }, { f: 'E7', at: 1.05, d: 0.1, w: 'sine', v: 0.15 },
        { f: 'G7', at: 1.15, d: 0.1, w: 'sine', v: 0.15 }, { f: 'C8', at: 1.25, d: 0.4, w: 'sine', v: 0.12 }],
      vibrate: [40, 60, 40, 60, 120]
    },
    // The game ends with no winner (no points, or ended early).
    end: { notes: [{ f: 'C5', d: 0.6, w: 'triangle', v: 0.3 }, { f: 'G4', at: 0.15, d: 0.6, w: 'triangle', v: 0.25 }, { f: 'E4', at: 0.3, d: 0.8, w: 'triangle', v: 0.25 }] }
  };
  /*
   * Liquid poured into a perfume bottle, for a right answer that fills a
   * third of a bottle. A real bottle sounds higher as it fills: the hiss of
   * the liquid is a narrow filter sweeping up, with small bubbles on top.
   * opts.level: which third is filled (0 bottom, 1 middle, 2 top), so each
   * answer sounds a little higher than the last. Bubbles are random, so two
   * pours never sound quite the same.
   */
  SOUNDS.pour = function (opts) {
    var lv = Math.max(0, Math.min(2, opts.level || 0));
    var lo = [320, 480, 700][lv], hi = [520, 760, 1100][lv], d = 0.9;
    var notes = [
      // the stream of liquid
      { f: lo, to: hi, d: d, hold: d * 0.7, w: 'noise', q: 7, v: 3 },
      { f: lo * 2.1, to: hi * 2.1, d: d * 0.9, hold: d * 0.6, w: 'noise', q: 12, v: 1.2 }
    ];
    // bubbles: quick upward blips, higher and closer together as it fills
    for (var i = 0, t = 0.05; t < d - 0.08; i++) {
      var k = t / d, f = (lo + (hi - lo) * k) * (1.6 + Math.random() * 0.8);
      notes.push({ f: f, to: f * (1.5 + Math.random() * 0.4), at: t, d: 0.035 + Math.random() * 0.03, w: 'sine', v: 0.12 + Math.random() * 0.1 });
      t += 0.05 + Math.random() * 0.09 * (1.2 - k);
    }
    // a last little "glug" as the pour stops
    notes.push({ f: hi * 1.2, to: hi * 1.9, at: d - 0.02, d: 0.08, w: 'sine', v: 0.22 });
    return { notes: notes, vibrate: [10, 30, 10, 30, 10] };
  };

  /* A bottle is full (a category is complete): a cork pops, then a shimmer. */
  SOUNDS.bottleFull = {
    notes: [
      { f: 2400, to: 900, d: 0.05, w: 'noise', q: 3, v: 0.5 },
      { f: 'C6', to: 'C5', d: 0.09, w: 'sine', v: 0.5 },
      { f: 'C6', at: 0.18, d: 0.5, w: 'triangle', v: 0.25 }, { f: 'E6', at: 0.26, d: 0.5, w: 'triangle', v: 0.25 },
      { f: 'G6', at: 0.34, d: 0.5, w: 'triangle', v: 0.25 }, { f: 'C7', at: 0.42, d: 0.9, w: 'triangle', v: 0.3 },
      { f: 'E7', at: 0.5, d: 0.08, w: 'sine', v: 0.12 }, { f: 'G7', at: 0.58, d: 0.08, w: 'sine', v: 0.12 },
      { f: 'C8', at: 0.66, d: 0.5, w: 'sine', v: 0.1 }
    ],
    vibrate: [20, 40, 60]
  };


  function vibrate(pattern) {
    if (pattern && navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) { /* not allowed */ } }
  }

  function engine() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.6;
    // A light echo gives the chimes some room, like a small hall.
    echo = ctx.createDelay(0.5);
    echo.delayTime.value = 0.11;
    var fb = ctx.createGain(); fb.gain.value = 0.22;
    var wet = ctx.createGain(); wet.gain.value = 0.18;
    echo.connect(fb); fb.connect(echo); echo.connect(wet); wet.connect(ctx.destination);
    master.connect(ctx.destination);
    master.connect(echo);
    return ctx;
  }

  var noiseBuf = null;
  function noise() {
    if (noiseBuf) return noiseBuf;
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  function note(n, t0) {
    var start = t0 + (n.at || 0), d = n.d || 0.1, v = n.v == null ? 0.3 : n.v;
    var g = ctx.createGain();
    // Quick attack, smooth fade: no clicks.
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(v, start + Math.min(0.012, d / 4));
    if (n.hold) g.gain.setValueAtTime(v, start + n.hold); // stay loud, then fade
    g.gain.exponentialRampToValueAtTime(0.0001, start + d);
    g.connect(master);
    var src;
    if (n.w === 'noise') {
      src = ctx.createBufferSource(); src.buffer = noise();
      var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = n.q || 1.2;
      bp.frequency.setValueAtTime(hz(n.f), start);
      if (n.to) bp.frequency.exponentialRampToValueAtTime(hz(n.to), start + d);
      src.connect(bp); bp.connect(g);
    } else {
      src = ctx.createOscillator(); src.type = n.w || 'sine';
      src.frequency.setValueAtTime(hz(n.f), start);
      if (n.to) src.frequency.exponentialRampToValueAtTime(hz(n.to), start + d);
      src.connect(g);
    }
    src.start(start);
    src.stop(start + d + 0.05);
  }

  function play(name, delay, opts) {
    if (!on) return;
    var s = SOUNDS[name];
    if (typeof s === 'function') s = s(opts || {});
    if (!s) return;
    vibrate(s.vibrate);
    var c = engine();
    if (!c) return;
    if (c.state !== 'running') { unlock(); c.resume(); }
    try {
      var t0 = c.currentTime + 0.01 + (delay || 0);
      s.notes.forEach(function (n) { note(n, t0); });
    } catch (e) { /* audio is a bonus, never break the game */ }
  }

  /*
   * Unlocking. Browsers keep audio off until a tap, and iPhones also mute web
   * audio when the side switch is on silent. So, on each tap until it works:
   *  - ask for "playback" audio (Safari 17+), which plays like a video does;
   *  - on older iPhones, play a tiny silent <audio> clip, which does the same;
   *  - resume the audio engine and play one silent sample through it.
   * Only taps, clicks and keys count as a user gesture on iOS (touchstart
   * and pointerdown do not), so all of them are listened to.
   */
  var unlocked = false, htmlAudio = null;
  function silentWav() {
    // 0.05 s of silence, 8 kHz mono 8-bit PCM.
    var n = 400, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
    var w = function (o, str) { for (var i = 0; i < str.length; i++) b[o + i] = str.charCodeAt(i); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true);
    v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
    for (var i = 0; i < n; i++) b[44 + i] = 128;
    return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  }
  function unlock() {
    if (!on || unlocked) return;
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      else if (!htmlAudio && window.Audio && /iP(hone|ad|od)|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document) {
        htmlAudio = new Audio(silentWav());
        htmlAudio.setAttribute('playsinline', '');
        var pr = htmlAudio.play(); if (pr && pr.catch) pr.catch(function () { htmlAudio = null; });
      }
    } catch (e) { /* best effort */ }
    var c = engine();
    if (!c) return;
    if (c.state !== 'running') c.resume();
    try {
      var src = c.createBufferSource(); src.buffer = c.createBuffer(1, 1, 22050);
      src.connect(c.destination); src.start(0);
    } catch (e) { /* ignore */ }
    if (c.state === 'running') unlocked = true;
  }
  ['touchend', 'click', 'keydown', 'pointerup'].forEach(function (ev) { window.addEventListener(ev, unlock, { capture: true, passive: true }); });
  // Coming back to the app (phone call, other app): the engine may be paused.
  document.addEventListener('visibilitychange', function () { if (!document.hidden) unlocked = false; });

  function setEnabled(v) {
    on = !!v;
    unlocked = false;
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* private mode */ }
    if (on) play('correct');
  }

  MP.sound = { play: play, enabled: function () { return on; }, setEnabled: setEnabled, sounds: SOUNDS };
})(window.MP = window.MP || {});
