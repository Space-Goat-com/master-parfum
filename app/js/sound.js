/*
 * Sound effects and small vibrations, made on the fly with the Web Audio API.
 * There are no audio files: nothing to download, works offline and in the
 * single-file build. Every sound is a short list of notes in SOUNDS below,
 * so a sound can be tuned or added without touching the rest of the app.
 *
 *   MP.sound.play('correct')     play a sound (does nothing when muted)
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
   *   { f: 'C5' or Hz, to: glide target, at: start (s), d: length (s),
   *     w: wave (sine, triangle, square, sawtooth, noise), v: volume 0..1 }
   * plus an optional vibration pattern in ms (Android phones).
   */
  var SOUNDS = {
    // A choice is tapped: a soft bubble pop.
    pick: { notes: [{ f: 'A5', to: 'E6', d: 0.07, w: 'sine', v: 0.35 }], vibrate: 8 },
    // A category or level is chosen.
    select: { notes: [{ f: 'E5', d: 0.06, w: 'triangle', v: 0.3 }, { f: 'B5', at: 0.05, d: 0.08, w: 'triangle', v: 0.25 }] },
    // A card is dealt: a quick swish, like a card sliding on the table.
    card: { notes: [{ f: 1800, to: 600, d: 0.18, w: 'noise', v: 0.22 }, { f: 'G5', at: 0.1, d: 0.12, w: 'sine', v: 0.18 }] },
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
    // Time is up: three falling notes.
    timeout: {
      notes: [{ f: 'G4', d: 0.14, w: 'triangle', v: 0.35 }, { f: 'E4', at: 0.15, d: 0.14, w: 'triangle', v: 0.35 },
        { f: 'C4', to: 'A3', at: 0.3, d: 0.45, w: 'triangle', v: 0.4 }],
      vibrate: [80, 60, 80]
    },
    // The last seconds of the timer: a wood block tick.
    tick: { notes: [{ f: 'A5', to: 'F5', d: 0.04, w: 'square', v: 0.12 }] },
    tickLast: { notes: [{ f: 'D6', to: 'A5', d: 0.05, w: 'square', v: 0.16 }], vibrate: 15 },
    // Card skipped: a little whoosh down.
    skip: { notes: [{ f: 900, to: 250, d: 0.2, w: 'noise', v: 0.18 }] },
    // "Show the answer" on spoken cards.
    reveal: { notes: [{ f: 'E6', d: 0.08, w: 'sine', v: 0.25 }, { f: 'B6', at: 0.06, d: 0.08, w: 'sine', v: 0.22 }, { f: 'E7', at: 0.12, d: 0.2, w: 'sine', v: 0.18 }] },
    // A category gauge is full: a sparkle.
    gauge: {
      notes: [{ f: 'E6', at: 0.35, d: 0.12, w: 'sine', v: 0.25 }, { f: 'G#6', at: 0.42, d: 0.12, w: 'sine', v: 0.25 },
        { f: 'B6', at: 0.49, d: 0.12, w: 'sine', v: 0.25 }, { f: 'E7', at: 0.56, d: 0.4, w: 'sine', v: 0.25 }]
    },
    // Pass the phone: a two-tone door bell.
    handoff: { notes: [{ f: 'E5', d: 0.3, w: 'sine', v: 0.3 }, { f: 'C5', at: 0.22, d: 0.5, w: 'sine', v: 0.3 }] },
    // The new player is ready: a short "let's go".
    go: { notes: [{ f: 'G5', d: 0.08, w: 'triangle', v: 0.3 }, { f: 'D6', at: 0.07, d: 0.18, w: 'triangle', v: 0.3 }] },
    // Extra turn after a right answer.
    bonus: {
      notes: [{ f: 'G5', d: 0.09, w: 'square', v: 0.12 }, { f: 'G5', at: 0.11, d: 0.09, w: 'square', v: 0.12 },
        { f: 'D6', at: 0.22, d: 0.3, w: 'square', v: 0.14 }, { f: 'D6', at: 0.22, d: 0.3, w: 'triangle', v: 0.3 }]
    },
    // The game starts.
    start: {
      notes: [{ f: 'C5', d: 0.1, w: 'triangle', v: 0.3 }, { f: 'E5', at: 0.09, d: 0.1, w: 'triangle', v: 0.3 },
        { f: 'G5', at: 0.18, d: 0.1, w: 'triangle', v: 0.3 }, { f: 'C6', at: 0.27, d: 0.35, w: 'triangle', v: 0.35 }]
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
    g.gain.exponentialRampToValueAtTime(0.0001, start + d);
    g.connect(master);
    var src;
    if (n.w === 'noise') {
      src = ctx.createBufferSource(); src.buffer = noise();
      var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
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

  function play(name, delay) {
    if (!on) return;
    var s = SOUNDS[name];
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
    if (on) play('pick');
  }

  MP.sound = { play: play, enabled: function () { return on; }, setEnabled: setEnabled, sounds: SOUNDS };
})(window.MP = window.MP || {});
