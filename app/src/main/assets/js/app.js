/* App: wires the UI, the Bridge (player) and the Visualizer together. */
(function () {
  'use strict';

  var ICONS = {
    play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.6-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" fill="currentColor"/>',
    pause: '<rect x="5.5" y="4" width="4.5" height="16" rx="1.2" fill="currentColor"/><rect x="14" y="4" width="4.5" height="16" rx="1.2" fill="currentColor"/>',
    next: '<path d="M4 5.2v13.6a1 1 0 0 0 1.53.85L16 13.2V18a1 1 0 0 0 2 0V6a1 1 0 0 0-2 0v4.8L5.53 4.35A1 1 0 0 0 4 5.2z" fill="currentColor"/>',
    prev: '<path d="M20 5.2v13.6a1 1 0 0 1-1.53.85L8 13.2V18a1 1 0 0 1-2 0V6a1 1 0 0 1 2 0v4.8l10.47-6.45A1 1 0 0 1 20 5.2z" fill="currentColor"/>',
    shuffle: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    repeat: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    library: '<path d="M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    palette: '<path d="M12 2a10 10 0 1 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A5.6 5.6 0 0 0 22 9.8C22 5.5 17.5 2 12 2z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="7.5" cy="11" r="1.5" fill="currentColor"/><circle cx="10.5" cy="7" r="1.5" fill="currentColor"/><circle cx="15.5" cy="7.5" r="1.5" fill="currentColor"/>',
    settings: '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/>',
    close: '<path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    bluetooth: '<path d="M7 7l10 10-5 5V2l5 5L7 17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    usb: '<path d="M12 2v15M12 2l-3 4h6l-3-4zM12 17a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM12 13l-5-3V8M12 11l5-3V6.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><rect x="5.5" y="6" width="3" height="2.5" fill="currentColor"/><circle cx="17" cy="5.5" r="1.4" fill="currentColor"/>'
  };
  function icon(el, name) { el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>'; }
  function $(id) { return document.getElementById(id); }

  // ------------------------------------------------------------ settings
  var DEFAULTS = { theme: 'ring', palette: 'neon', quality: 'medium', autohide: 10, showFps: false, screenOn: true };
  var settings = {};
  try { settings = JSON.parse(localStorage.getItem('pulse.settings') || '{}'); } catch (e) { settings = {}; }
  for (var k in DEFAULTS) if (!(k in settings)) settings[k] = DEFAULTS[k];
  // URL overrides, e.g. index.html?demo&theme=tunnel&palette=sunset
  location.search.replace(/[?&](theme|palette|quality)=(\w+)/g, function (_, key, val) { settings[key] = val; });
  function save() { try { localStorage.setItem('pulse.settings', JSON.stringify(settings)); } catch (e) {} }

  // ------------------------------------------------------------ visualizer
  var viz = new Visualizer($('viz'));
  viz.quality = settings.quality;
  viz.paletteId = settings.palette;
  viz.setTheme(settings.theme);
  var features = new AudioFeatures();

  var last = performance.now(), fpsFrames = 0, fpsTime = 0;
  function loop(now) {
    var dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    var has = Bridge.spectrum(features.raw);
    if (!has && state.source === 'external' && state.playing && state.vizInput !== 'off') {
      synthBeat(features.raw, now / 1000);
      has = true;
    }
    features.update(has, dt);
    if (viz.frame(features, dt)) fpsFrames++;
    fpsTime += dt;
    if (fpsTime >= 1) {
      if (settings.showFps) $('fps').textContent = fpsFrames + ' fps';
      fpsFrames = 0; fpsTime = 0;
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  /** A believable 120 BPM spectrum, used when Bluetooth audio can't be heard by the app. */
  function synthBeat(out, t) {
    var beat = (t * 2) % 1, kick = Math.exp(-beat * 7), snare = Math.exp(-((t * 2 + 0.5) % 1) * 9);
    for (var k = 0; k < out.length; k++) {
      var x = k / out.length;
      var v = 0.5 - x * 0.3 + Math.sin(t * 1.3 + k * 0.35) * 0.1 + Math.sin(t * 2.7 - k * 0.7) * 0.07;
      if (k < 12) v += kick * 0.45 * (1 - k / 12);
      if (k > 20 && k < 44) v += snare * 0.2;
      out[k] = Math.max(0, Math.min(1, v));
    }
  }

  var themes = PulseThemes.list();
  function themeName(id) { var t = themes.filter(function (x) { return x.id === id; })[0]; return t ? t.name : id; }
  function setTheme(id, announce) {
    settings.theme = id; save();
    viz.setTheme(id);
    renderThemes();
    if (announce) toast(themeName(id));
  }
  function stepTheme(dir) {
    var i = themes.map(function (t) { return t.id; }).indexOf(settings.theme);
    setTheme(themes[(i + dir + themes.length) % themes.length].id, true);
  }

  // ------------------------------------------------------------ toast
  var toastTimer = 0;
  function toast(text) {
    var el = $('toast');
    el.textContent = text;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('on'); }, 1400);
  }

  // ------------------------------------------------------------ player state
  var state = {}, seeking = false;
  function fmt(ms) {
    if (!ms || ms < 0) return '0:00';
    var s = Math.floor(ms / 1000), m = Math.floor(s / 60);
    var h = Math.floor(m / 60);
    s = s % 60;
    if (h) return h + ':' + String(m % 60).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    return m + ':' + String(s).padStart(2, '0');
  }
  function setRange(el, value, max) {
    el.max = Math.max(1, max);
    el.value = value;
    el.style.setProperty('--p', (max ? value / max * 100 : 0) + '%');
  }

  var latencySynced = false;
  function refresh() {
    state = Bridge.state();
    if (!latencySynced && state.connected && state.latency != null) {
      latencySynced = true;
      $("latency").value = state.latency; showLatency();
      $("resume").checked = state.resume !== false;
    }
    $('title').textContent = state.title || (library.length ? 'Ready to play' : 'No song playing');
    var sub = [state.artist, state.album].filter(Boolean).join(' • ');
    $('sub').textContent = sub || (state.title ? '' : library.length ? library.length + ' songs in library' : 'Tap Library to pick music');
    icon($('play'), state.playing || state.playWhenReady && state.buffering ? 'pause' : 'play');
    $('pos').textContent = fmt(state.pos);
    $('dur').textContent = fmt(state.dur);
    if (!seeking) setRange($('seek'), state.pos || 0, state.dur || 0);
    $('shuffle').classList.toggle('on', !!state.shuffle);
    var rep = $('repeat');
    rep.classList.toggle('on', state.repeat > 0);
    rep.classList.toggle('repeat-one', state.repeat === 1);
    var isExt = state.source === 'external';
    document.body.classList.toggle('ext', isExt);
    $('sourceLabel').textContent = state.sourceLabel || 'USB / SD';
    if ($('sourceIcon')._src !== state.source) { $('sourceIcon')._src = state.source; icon($('sourceIcon'), isExt ? 'bluetooth' : 'usb'); }
    $('seek').parentNode.classList.toggle('locked', state.canSeek === false);
    if (isExt && !state.title) {
      if (state.control === 'buttons' || state.control === 'keys') {
        $('title').textContent = 'Bluetooth music';
        $('sub').textContent = 'Controls go to ' + (state.sourceLabel || 'the Bluetooth app') + (state.ext && state.ext.access ? '' : ' · song names need media access');
      } else if (state.ext && state.ext.connected) {
        $('title').textContent = 'Nothing playing on ' + (state.sourceLabel || 'Bluetooth');
        $('sub').textContent = 'Press play on your phone or here';
      } else {
        $('title').textContent = 'Waiting for your phone';
        $('sub').textContent = 'Connect it over Bluetooth, then press play';
      }
    }
    renderBtStatus();
    if (state.id !== lastCurrentId) { lastCurrentId = state.id; renderList(true); }
    if (!state.playing) wake(); // keep controls visible while paused
  }
  Bridge.on('state', refresh);
  setInterval(refresh, 500);

  Bridge.on('art', function () {
    var src = Bridge.artwork();
    var img = $('artImg');
    if (src) img.src = src; else img.removeAttribute('src');
  });

  // ------------------------------------------------------------ controls
  function bindTap(id, fn) { $(id).addEventListener('click', function (e) { e.stopPropagation(); wake(); fn(); }); }
  bindTap('play', function () { Bridge.toggle(); });
  bindTap('next', function () { Bridge.next(); });
  bindTap('prev', function () { Bridge.prev(); });
  bindTap('shuffle', function () { Bridge.setShuffle(!state.shuffle); });
  bindTap('repeat', function () { Bridge.cycleRepeat(); });
  bindTap('hideUi', function () { hideUi(); });

  var seek = $('seek');
  seek.addEventListener('input', function () {
    seeking = true;
    seek.style.setProperty('--p', (seek.value / seek.max * 100) + '%');
    $('pos').textContent = fmt(+seek.value);
    wake();
  });
  seek.addEventListener('change', function () { Bridge.seek(+seek.value); seeking = false; });

  // ------------------------------------------------------------ auto-hide + gestures
  var hideTimer = 0;
  function hideUi() {
    if (openPanel) return;
    document.body.classList.add('ui-hidden');
  }
  function wake() {
    document.body.classList.remove('ui-hidden');
    clearTimeout(hideTimer);
    if (settings.autohide > 0 && state.playing && !openPanel) {
      hideTimer = setTimeout(hideUi, settings.autohide * 1000);
    }
  }
  var canvas = $('viz'), touchX = 0, touchY = 0, touchT = 0;
  function down(x, y) { touchX = x; touchY = y; touchT = Date.now(); }
  function up(x, y) {
    var dx = x - touchX, dy = y - touchY;
    if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - touchT < 600) {
      stepTheme(dx < 0 ? 1 : -1);
    } else if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      if (document.body.classList.contains('ui-hidden')) wake(); else hideUi();
    }
  }
  canvas.addEventListener('touchstart', function (e) { var t = e.changedTouches[0]; down(t.clientX, t.clientY); }, { passive: true });
  canvas.addEventListener('touchend', function (e) { var t = e.changedTouches[0]; up(t.clientX, t.clientY); });
  canvas.addEventListener('mousedown', function (e) { down(e.clientX, e.clientY); });
  canvas.addEventListener('mouseup', function (e) { up(e.clientX, e.clientY); });
  document.addEventListener('keydown', function (e) {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === ' ') { e.preventDefault(); Bridge.toggle(); }
    else if (e.key === 'ArrowRight') Bridge.next();
    else if (e.key === 'ArrowLeft') Bridge.prev();
    else if (e.key === 't') stepTheme(1);
    wake();
  });
  document.addEventListener('touchstart', function () { if (!document.body.classList.contains('ui-hidden')) wake(); }, { passive: true });

  // ------------------------------------------------------------ panels
  var openPanel = null;
  function showPanel(name) {
    closePanel();
    openPanel = $('panel-' + name);
    openPanel.classList.add('open');
    $('scrim').classList.add('on');
    clearTimeout(hideTimer);
    if (name === 'library') renderList(true);
  }
  function closePanel() {
    if (!openPanel) return false;
    openPanel.classList.remove('open');
    $('scrim').classList.remove('on');
    var s = $('search');
    if (document.activeElement === s) s.blur();
    openPanel = null;
    wake();
    return true;
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-panel]'), function (b) {
    b.addEventListener('click', function (e) { e.stopPropagation(); showPanel(b.getAttribute('data-panel')); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (b) {
    b.addEventListener('click', closePanel);
  });
  $('scrim').addEventListener('click', closePanel);

  // ------------------------------------------------------------ library (virtual list)
  var library = [], filtered = [], lastCurrentId = null, ROW = 64;
  var list = $('list'), spacer = $('spacer'), rows = [];

  function loadLibrary() {
    library = Bridge.library();
    applyFilter();
    $('libCount').textContent = library.length ? library.length : '';
    var empty = !library.length;
    $('empty').classList.toggle('hidden', !empty);
    list.classList.toggle('hidden', empty);
    $('emptyText').textContent = Bridge.isNative
      ? 'No music found. Plug in a USB stick or SD card, then rescan — or pick a folder.'
      : 'Browser preview: load some MP3s from your computer.';
    $('emptyAdd').textContent = Bridge.isNative ? 'Add music folder' : 'Load music files';
    refresh();
  }
  Bridge.on('library', loadLibrary);
  Bridge.on('scanning', function () { $('libCount').textContent = 'scanning…'; });

  function applyFilter() {
    var q = $('search').value.trim().toLowerCase();
    filtered = !q ? library : library.filter(function (t) {
      return (t.title + ' ' + t.artist + ' ' + t.album).toLowerCase().indexOf(q) >= 0;
    });
    spacer.style.height = (filtered.length * ROW + 16) + 'px';
    list.scrollTop = 0;
    renderList(true);
  }
  $('search').addEventListener('input', applyFilter);

  function renderList(force) {
    if (!openPanel || openPanel.id !== 'panel-library') return;
    var top = list.scrollTop, h = list.clientHeight || 600;
    var first = Math.max(0, Math.floor(top / ROW) - 4);
    var lastRow = Math.min(filtered.length, Math.ceil((top + h) / ROW) + 4);
    var key = first + ':' + lastRow + ':' + filtered.length;
    if (!force && key === list._key) return;
    list._key = key;
    rows.forEach(function (r) { r.remove(); });
    rows = [];
    for (var i = first; i < lastRow; i++) {
      var t = filtered[i], el = document.createElement('div');
      el.className = 'row' + (t.id === state.id ? ' current' : '');
      el.style.top = (i * ROW + 4) + 'px';
      el.setAttribute('data-i', t.i);
      el.innerHTML = '<div class="n">' + (t.id === state.id ? '▶' : (t.i + 1)) + '</div>' +
        '<div class="t"><b></b><span></span></div><div class="d">' + (t.dur ? fmt(t.dur) : '') + '</div>';
      el.querySelector('b').textContent = t.title;
      el.querySelector('span').textContent = [t.artist, t.album].filter(Boolean).join(' • ') || ' ';
      list.appendChild(el);
      rows.push(el);
    }
  }
  list.addEventListener('scroll', function () { renderList(false); }, { passive: true });
  list.addEventListener('click', function (e) {
    var row = e.target.closest('.row');
    if (!row) return;
    Bridge.playIndex(+row.getAttribute('data-i'));
    setTimeout(closePanel, 150);
  });
  $('emptyAdd').addEventListener('click', function () { Bridge.isNative ? Bridge.addFolder() : Bridge.rescan(); });

  // ------------------------------------------------------------ visuals panel
  function renderThemes() {
    var grid = $('themeGrid');
    grid.innerHTML = '';
    themes.forEach(function (t) {
      var b = document.createElement('button');
      b.className = 'theme-card' + (t.id === settings.theme ? ' on' : '');
      b.innerHTML = '<b></b><span></span>';
      b.querySelector('b').textContent = t.name;
      b.querySelector('span').textContent = t.description;
      b.addEventListener('click', function () { setTheme(t.id, false); });
      grid.appendChild(b);
    });
    var row = $('paletteRow');
    row.innerHTML = '';
    PulseThemes.palettes.forEach(function (p) {
      var s = document.createElement('button');
      s.className = 'swatch' + (p.id === settings.palette ? ' on' : '');
      s.style.background = 'linear-gradient(135deg,' + p.colors.join(',') + ')';
      s.setAttribute('aria-label', p.name + ' colours');
      s.innerHTML = '<small></small>';
      s.querySelector('small').textContent = p.name;
      s.addEventListener('click', function () {
        settings.palette = p.id; save();
        viz.setPalette(p.id);
        applyAccent();
        renderThemes();
      });
      row.appendChild(s);
    });
  }

  /** Tint the UI chrome to match the chosen palette. */
  function applyAccent() {
    var p = PulseThemes.palettes.filter(function (x) { return x.id === settings.palette; })[0] || PulseThemes.palettes[0];
    var root = document.documentElement.style;
    root.setProperty('--accent', p.colors[0]);
    root.setProperty('--accent-2', p.colors[2]);
    root.setProperty('--bg', p.bg);
  }

  // ------------------------------------------------------------ settings panel
  function seg(id, value, onPick) {
    var el = $(id);
    function paint(v) {
      Array.prototype.forEach.call(el.children, function (b) { b.classList.toggle('on', b.getAttribute('data-v') === String(v)); });
    }
    paint(value);
    var current = String(value);
    el.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var v = b.getAttribute('data-v');
      paint(v);
      onPick(v);
    });
    return function (v) { if (String(v) !== current) { current = String(v); paint(v); } };
  }
  seg('quality', settings.quality, function (v) { settings.quality = v; save(); viz.setQuality(v); });
  var paintSource = seg('sourceMode', 'auto', function (v) { Bridge.setSourceMode(v); });
  var paintViz = seg('vizInput', 'auto', function (v) { Bridge.setVizInput(v); });

  $('sourceChip').addEventListener('click', function (e) {
    e.stopPropagation();
    if (!Bridge.isNative) { toast('Bluetooth works on the head unit only'); return; }
    if (state.source !== 'external' && state.ext && !state.ext.access && !state.ext.connected) {
      showPanel('settings');
      toast('Allow media access first');
      return;
    }
    var to = state.source === 'external' ? 'local' : 'external';
    Bridge.setSourceMode(to);
    toast(to === 'external' ? 'Bluetooth / phone' : 'USB / SD');
  });
  $('btAccess').addEventListener('click', function () { Bridge.openMediaAccess(); });
  $('btSettings').addEventListener('click', function () { Bridge.openBluetoothSettings(); });
  $('btRefresh').addEventListener('click', function () { Bridge.refreshExternal(); });
  $('btMic').addEventListener('click', function () { Bridge.requestMic(); });
  $('btOpenApp').addEventListener('click', function () { Bridge.openBtApp(); });
  $('btAppSelect').addEventListener('change', function () { Bridge.setBtApp(this.value); });

  var TAP_TEXT = {
    'system:ok': ['ok', 'Visuals: hearing the phone audio directly'],
    'system:waiting': ['warn', 'Visuals: listening for system audio…'],
    'system:silent': ['warn', 'Visuals: system audio is silent (Bluetooth bypasses Android on this unit) — using a simulated beat'],
    'system:unavailable': ['bad', 'Visuals: system audio capture not supported here'],
    'system:no-permission': ['bad', 'Visuals: microphone/recording permission needed'],
    'mic:ok': ['ok', 'Visuals: listening through the microphone'],
    'mic:no-permission': ['bad', 'Visuals: microphone permission needed'],
    'mic:unavailable': ['bad', 'Visuals: microphone not available — using a simulated beat'],
    'sim': ['ok', 'Visuals: simulated beat'],
    'off': ['warn', 'Visuals: start when Bluetooth music plays']
  };
  function row(kind, text, small) {
    var mark = kind === 'ok' ? '✓' : kind === 'bad' ? '✕' : '•';
    return '<div class="status-row"><b class="' + kind + '">' + mark + '</b><div>' + esc(text) +
      (small ? '<small>' + esc(small) + '</small>' : '') + '</div></div>';
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var lastBt = '';
  function renderBtStatus() {
    if (!Bridge.isNative || !state.ext) return;
    var e = state.ext;
    var bt = state.btApp || {};
    var html = '';
    if (state.device) html += row('ok', state.device);
    if (e.connected) {
      html += row('ok', 'Controls: connected to ' + (e.app || e.pkg), (e.viaAvrcp ? 'Android Bluetooth (AVRCP)' : e.pkg) + (e.canSeek ? ' · seeking supported' : ' · no seeking'));
    } else if (state.control === 'buttons') {
      html += row('ok', 'Controls: media buttons → ' + bt.label, bt.pkg + (bt.buttons ? ' · has a media-button receiver' : ' · via system media keys'));
    } else {
      html += row('ok', 'Controls: system media buttons', 'Sent to whichever app played audio last (normally BT Music). Pick your Bluetooth app below for a direct connection.');
    }
    html += e.access
      ? row('ok', 'Media access allowed')
      : row('warn', 'Media access not allowed (optional)', 'Controls still work without it. It\'s only needed to show song names and progress. If “Allow media access” opens nothing, your unit hides that setting.');
    if (state.broadcast) html += row('ok', 'Receiving song info broadcasts');
    if (e.sessions) html += row('ok', 'Players on this unit', e.sessions);
    html += row(e.avrcp ? 'ok' : 'warn', e.avrcp ? 'Android Bluetooth stack: available' : 'Android Bluetooth stack: not used by this unit',
      e.avrcp ? '' : 'Your unit probably uses its own Bluetooth app — that\'s fine if it appears above.');
    var t = TAP_TEXT[state.tapStatus] || ['warn', 'Visuals: ' + state.tapStatus];
    html += row(t[0], t[1]);
    if (!state.micPermission && state.vizInput !== 'sim') html += row('warn', 'Microphone permission not granted', 'Needed for System and Mic visuals. Tap “Allow microphone”.');
    $('btMic').classList.toggle('hidden', !!state.micPermission);
    var sel = $('btAppSelect'), key = JSON.stringify(bt.candidates || []) + bt.chosen;
    if (sel._key !== key) {
      sel._key = key;
      var opts = '<option value="">Automatic' + (bt.label && !bt.chosen ? ' (' + esc(bt.label) + ')' : '') + '</option>';
      (bt.candidates || []).forEach(function (c) {
        opts += '<option value="' + esc(c.pkg) + '"' + (c.pkg === bt.chosen ? ' selected' : '') + '>' +
          esc(c.label) + ' — ' + esc(c.pkg) + (c.buttons ? ' ✓' : '') + '</option>';
      });
      sel.innerHTML = opts;
    }
    if (html !== lastBt) { $('btStatus').innerHTML = html; lastBt = html; }
    $('btAccess').classList.toggle('hidden', !!e.access);
    paintSource(state.sourceMode || 'auto');
    paintViz(state.vizInput || 'auto');
    $('vizHint').textContent = {
      auto: 'Tries system audio first, then the microphone, then a simulated beat.',
      system: 'Reads the audio Android plays. Works only if Bluetooth audio passes through Android.',
      mic: 'Listens to the cabin through the head unit microphone. Reacts to bass and beats.',
      sim: 'No listening — animates to a steady beat while your phone plays.'
    }[state.vizInput] || '';
  }
  seg('autohide', settings.autohide, function (v) { settings.autohide = +v; save(); });

  $('showFps').checked = settings.showFps;
  $('fps').classList.toggle('hidden', !settings.showFps);
  $('showFps').addEventListener('change', function () {
    settings.showFps = this.checked; save();
    $('fps').classList.toggle('hidden', !settings.showFps);
  });
  $('screenOn').checked = settings.screenOn;
  Bridge.keepScreenOn(settings.screenOn);
  $('screenOn').addEventListener('change', function () { settings.screenOn = this.checked; save(); Bridge.keepScreenOn(this.checked); });

  var latency = $('latency');
  function showLatency() { $('latencyVal').textContent = latency.value + ' ms'; latency.style.setProperty('--p', (latency.value / latency.max * 100) + '%'); }
  var st0 = Bridge.state();
  latency.value = st0.latency != null ? st0.latency : 250;
  showLatency();
  latency.addEventListener('input', function () { showLatency(); Bridge.setLatency(+latency.value); });
  $('resume').checked = st0.resume !== false;
  $('resume').addEventListener('change', function () { Bridge.setResume(this.checked); });

  $('rescan').addEventListener('click', function () { Bridge.rescan(); });
  $('addFolder').addEventListener('click', function () { Bridge.addFolder(); });
  $('clearFolders').addEventListener('click', function () { Bridge.clearFolders(); });
  if (!Bridge.isNative) {
    $('rescan').textContent = 'Load music files';
    $('addFolder').textContent = 'Load a folder';
    $('clearFolders').textContent = 'Clear list';
    $('musicHint').textContent = 'Browser preview — on the car, music is read from USB / SD automatically.';
  } else {
    $('musicHint').textContent = 'Music on USB/SD is found automatically. If your head unit hides a drive, use “Add music folder”.';
  }

  // ------------------------------------------------------------ back button (Android)
  window.App = {
    viz: viz, features: features,
    handleBack: function () {
      if (closePanel()) return true;
      if (document.body.classList.contains('ui-hidden')) { wake(); return true; }
      return false;
    }
  };

  document.body.classList.toggle('native', Bridge.isNative);
  Array.prototype.forEach.call(document.querySelectorAll('[data-icon]'), function (el) { icon(el, el.getAttribute('data-icon')); });
  applyAccent();
  renderThemes();
  loadLibrary();
  wake();
})();
