/*
 * Bridge: one API for the UI, two backends.
 *  - On the head unit: calls into Kotlin (window.PulseNative) — ExoPlayer + native FFT.
 *  - In a desktop browser: an <audio> element + Web Audio AnalyserNode, so the
 *    visualizer can be previewed without a phone or car.
 * Spectrum values are always 64 log-spaced bands (35 Hz – 16 kHz) in 0..1.
 */
(function () {
  'use strict';
  var BANDS = 64;
  var listeners = {};

  function emit(ev) {
    (listeners[ev] || []).forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
  }

  window.Pulse = {
    onNative: emit,
    onBack: function () { return window.App ? App.handleBack() : false; }
  };

  var base = {
    BANDS: BANDS,
    on: function (ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); }
  };

  // ------------------------------------------------------------------ native
  var N = window.PulseNative;
  if (N) {
    window.Bridge = Object.assign(base, {
      isNative: true,
      state: function () { try { return JSON.parse(N.getState()); } catch (e) { return {}; } },
      library: function () { try { return JSON.parse(N.getLibrary()); } catch (e) { return []; } },
      artwork: function () { return N.getArtwork(); },
      spectrum: function (out) {
        var s = N.getSpectrum();
        if (!s) return false;
        var parts = s.split(',');
        for (var i = 0; i < BANDS; i++) out[i] = (parts[i] | 0) / 255;
        return true;
      },
      playIndex: function (i) { N.playIndex(i); },
      toggle: function () { N.togglePlay(); },
      next: function () { N.next(); },
      prev: function () { N.previous(); },
      seek: function (ms) { N.seekTo(ms); },
      setShuffle: function (on) { N.setShuffle(!!on); },
      cycleRepeat: function () { N.cycleRepeat(); },
      rescan: function () { N.rescan(); },
      addFolder: function () { N.addFolder(); },
      clearFolders: function () { N.clearFolders(); },
      setLatency: function (ms) { N.setLatency(ms | 0); },
      setResume: function (on) { N.setResume(!!on); },
      keepScreenOn: function (on) { N.keepScreenOn(!!on); }
    });
    return;
  }

  // ------------------------------------------------------------------ browser preview
  var audio = new Audio();
  audio.preload = 'auto';
  var ctx = null, analyser = null, freq = null, bandLo = [], bandHi = [];
  var tracks = [];
  var index = -1, shuffle = false, repeat = 0, art = '';

  function ensureAudioGraph() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    var src = ctx.createMediaElementSource(audio);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0;
    src.connect(analyser);
    analyser.connect(ctx.destination);
    freq = new Float32Array(analyser.frequencyBinCount);
    var binHz = ctx.sampleRate / analyser.fftSize;
    var top = Math.min(16000, ctx.sampleRate / 2 - binHz), ratio = Math.log(top / 35);
    var maxBin = freq.length - 1;
    for (var k = 0; k < BANDS; k++) {
      var f0 = 35 * Math.exp(ratio * k / BANDS), f1 = 35 * Math.exp(ratio * (k + 1) / BANDS);
      var lo = Math.min(maxBin, Math.max(1, Math.floor(f0 / binHz)));
      bandLo[k] = lo;
      bandHi[k] = Math.min(maxBin, Math.max(lo, Math.ceil(f1 / binHz) - 1));
    }
  }

  function load(i, autoplay) {
    if (i < 0 || i >= tracks.length) return;
    index = i;
    audio.src = tracks[i].url;
    art = '';
    if (autoplay) { ensureAudioGraph(); audio.play(); }
    readTags(tracks[i]);
    emit('state'); emit('art');
  }

  function pickNext(dir) {
    if (!tracks.length) return -1;
    if (shuffle) return Math.floor(Math.random() * tracks.length);
    var n = index + dir;
    if (n >= tracks.length) return repeat === 2 ? 0 : -1;
    if (n < 0) return repeat === 2 ? tracks.length - 1 : 0;
    return n;
  }

  audio.addEventListener('ended', function () {
    if (repeat === 1) { audio.currentTime = 0; audio.play(); return; }
    var n = pickNext(1);
    if (n >= 0) load(n, true); else emit('state');
  });
  ['play', 'pause', 'loadedmetadata', 'seeked'].forEach(function (e) {
    audio.addEventListener(e, function () { emit('state'); });
  });

  // Minimal ID3v2 reader (title/artist/album/APIC) so the browser preview shows tags & art.
  function readTags(t) {
    if (t.tagged || !t.file || !window.FileReader) return;
    t.tagged = true;
    var r = new FileReader();
    r.onload = function () {
      try {
        var b = new Uint8Array(r.result);
        if (b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return;
        var ver = b[3];
        var size = (b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9];
        var p = 10, end = Math.min(b.length, 10 + size);
        while (p + 10 < end) {
          var id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
          var len = ver === 4
            ? (b[p + 4] << 21) | (b[p + 5] << 14) | (b[p + 6] << 7) | b[p + 7]
            : (b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7];
          if (!id.trim() || len <= 0) break;
          var body = b.subarray(p + 10, p + 10 + len);
          if (id === 'TIT2') t.title = txt(body) || t.title;
          else if (id === 'TPE1') t.artist = txt(body);
          else if (id === 'TALB') t.album = txt(body);
          else if (id === 'APIC' && tracks[index] === t) art = apic(body);
          p += 10 + len;
        }
        emit('state'); emit('art'); emit('library');
      } catch (e) { /* tags are best effort */ }
    };
    r.readAsArrayBuffer(t.file.slice(0, 1024 * 1024));
  }
  function txt(body) {
    var enc = body[0], d = body.subarray(1);
    var label = enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : enc === 3 ? 'utf-8' : 'latin1';
    return new TextDecoder(label).decode(d).replace(/\u0000/g, '').trim();
  }
  function apic(body) {
    var enc = body[0], i = 1;
    var mimeEnd = body.indexOf(0, i);
    var mime = new TextDecoder('latin1').decode(body.subarray(i, mimeEnd)) || 'image/jpeg';
    i = mimeEnd + 2; // skip picture type
    if (enc === 1 || enc === 2) { while (i + 1 < body.length && !(body[i] === 0 && body[i + 1] === 0)) i += 2; i += 2; }
    else { while (i < body.length && body[i] !== 0) i++; i++; }
    return URL.createObjectURL(new Blob([body.subarray(i)], { type: mime }));
  }

  // ?demo in the URL: a synthetic 124 BPM signal, for previewing themes without music.
  var DEMO = /[?&]demo\b/.test(location.search);
  function demo(out) {
    var t = performance.now() / 1000, beat = (t * 124 / 60) % 1, kick = Math.exp(-beat * 7);
    for (var k = 0; k < BANDS; k++) {
      var x = k / BANDS;
      var v = 0.55 - x * 0.35 + Math.sin(t * 1.3 + k * 0.35) * 0.12 + Math.sin(t * 3.1 - k * 0.8) * 0.08;
      if (k < 12) v += kick * 0.45 * (1 - k / 12);
      if (k > 40) v += (Math.sin(t * 17 + k) > 0.6 ? 0.2 : 0);
      out[k] = Math.max(0, Math.min(1, v));
    }
    return true;
  }

  var picker = document.createElement('input');
  picker.type = 'file';
  picker.multiple = true;
  picker.accept = 'audio/*';
  picker.style.display = 'none';
  picker.addEventListener('change', function () {
    var files = Array.prototype.filter.call(picker.files, function (f) {
      return /^audio\//.test(f.type) || /\.(mp3|m4a|aac|flac|ogg|opus|wav)$/i.test(f.name);
    });
    files.forEach(function (f) {
      var base = f.name.replace(/\.[^.]+$/, ''), parts = base.split(' - ');
      tracks.push({
        file: f, url: URL.createObjectURL(f),
        title: parts.length > 1 ? parts.slice(1).join(' - ') : base,
        artist: parts.length > 1 ? parts[0] : '', album: '', dur: 0
      });
    });
    picker.value = '';
    emit('library');
    if (index < 0 && tracks.length) load(0, true);
  });
  document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(picker); });

  function openPicker(folder) {
    if (folder) picker.setAttribute('webkitdirectory', ''); else picker.removeAttribute('webkitdirectory');
    picker.click();
  }

  window.Bridge = Object.assign(base, {
    isNative: false,
    state: function () {
      var t = tracks[index] || {};
      return {
        connected: true, playing: !audio.paused && !audio.ended, id: t.url || '', index: index,
        title: t.title || '', artist: t.artist || '', album: t.album || '',
        pos: (audio.currentTime || 0) * 1000, dur: isFinite(audio.duration) ? audio.duration * 1000 : 0,
        shuffle: shuffle, repeat: repeat, scanning: false, latency: 0, resume: false
      };
    },
    library: function () {
      return tracks.map(function (t, i) {
        return { i: i, id: t.url, title: t.title, artist: t.artist, album: t.album, dur: t.dur };
      });
    },
    artwork: function () { return art; },
    spectrum: function (out) {
      if (DEMO && (!analyser || audio.paused)) return demo(out);
      if (!analyser || audio.paused) return false;
      analyser.getFloatFrequencyData(freq);
      for (var k = 0; k < BANDS; k++) {
        var peak = -200;
        for (var b = bandLo[k]; b <= bandHi[k]; b++) if (freq[b] > peak) peak = freq[b];
        // Match the native mapping (-72 dB .. -10 dB).
        out[k] = Math.max(0, Math.min(1, (peak + 72) / 62));
      }
      return true;
    },
    playIndex: function (i) { load(i, true); },
    toggle: function () {
      if (index < 0) { if (tracks.length) load(0, true); else openPicker(false); return; }
      ensureAudioGraph();
      if (audio.paused) audio.play(); else audio.pause();
    },
    next: function () { var n = pickNext(1); if (n >= 0) load(n, true); },
    prev: function () {
      if (audio.currentTime > 3) { audio.currentTime = 0; return; }
      var n = pickNext(-1); if (n >= 0) load(n, true);
    },
    seek: function (ms) { audio.currentTime = ms / 1000; },
    setShuffle: function (on) { shuffle = !!on; emit('state'); },
    cycleRepeat: function () { repeat = (repeat + 1) % 3; emit('state'); },
    rescan: function () { openPicker(false); },
    addFolder: function () { openPicker(true); },
    clearFolders: function () { tracks = []; index = -1; audio.pause(); audio.removeAttribute('src'); emit('library'); emit('state'); },
    setLatency: function () {},
    setResume: function () {},
    keepScreenOn: function () {}
  });
})();
