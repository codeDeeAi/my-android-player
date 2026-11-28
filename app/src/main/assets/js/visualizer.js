/*
 * Visualizer manager: owns the WebGL renderer, switches themes and colour palettes,
 * and adapts quality for weak head-unit GPUs.
 *
 * A theme registers itself with PulseThemes.register({ id, name, description, create(ctx) }).
 * create() returns { scene, camera, update(features, dt), resize?(w, h), dispose?() }.
 */
(function () {
  'use strict';

  var PALETTES = [
    { id: 'neon',   name: 'Neon',   colors: ['#00e5ff', '#7c4dff', '#ff2d95'], bg: '#05030d' },
    { id: 'sunset', name: 'Sunset', colors: ['#ffc46b', '#ff5e62', '#9b27b0'], bg: '#0c0309' },
    { id: 'aurora', name: 'Aurora', colors: ['#7dffb2', '#00b8ff', '#5a3dff'], bg: '#02080c' },
    { id: 'ember',  name: 'Ember',  colors: ['#ffe082', '#ff6d00', '#c62828'], bg: '#0a0402' },
    { id: 'ice',    name: 'Ice',    colors: ['#ffffff', '#6fd3ff', '#3f51b5'], bg: '#02050c' },
    { id: 'acid',   name: 'Acid',   colors: ['#eaff00', '#00ff9d', '#ff00e1'], bg: '#040604' },
    { id: 'mono',   name: 'Mono',   colors: ['#ffffff', '#a0a0a0', '#505050'], bg: '#000000' }
  ];

  var QUALITY = {
    low:    { pixelRatio: 0.75, particles: 0.35, detail: 0, fps: 30 },
    medium: { pixelRatio: 1.0,  particles: 0.7,  detail: 1, fps: 60 },
    high:   { pixelRatio: 2.0,  particles: 1.0,  detail: 2, fps: 60 }
  };

  var themes = [];
  window.PulseThemes = {
    register: function (t) { themes.push(t); },
    list: function () { return themes.slice(); },
    palettes: PALETTES
  };

  function makePalette(p) {
    var cols = p.colors.map(function (c) { return new THREE.Color(c); });
    return {
      id: p.id,
      a: cols[0], b: cols[1], c: cols[2],
      bg: new THREE.Color(p.bg),
      /** Gradient a → b → c for t in 0..1. Writes into `out` if given. */
      at: function (t, out) {
        out = out || new THREE.Color();
        t = Math.max(0, Math.min(1, t));
        if (t < 0.5) return out.copy(cols[0]).lerp(cols[1], t * 2);
        return out.copy(cols[1]).lerp(cols[2], (t - 0.5) * 2);
      }
    };
  }

  function Visualizer(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas: canvas, antialias: false, alpha: false,
      powerPreference: 'high-performance', preserveDrawingBuffer: false
    });
    this.quality = 'medium';
    this.paletteId = 'neon';
    this.themeId = null;
    this.active = null;
    this._acc = 0;
    var self = this;
    window.addEventListener('resize', function () { self.resize(); });
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
    canvas.addEventListener('webglcontextrestored', function () { self.rebuild(); });
  }

  Visualizer.prototype.resize = function () {
    var q = QUALITY[this.quality];
    var w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
    this.renderer.setSize(w, h, false);
    if (this.active) {
      var cam = this.active.camera;
      if (cam.isPerspectiveCamera) { cam.aspect = w / h; cam.updateProjectionMatrix(); }
      if (this.active.resize) this.active.resize(w, h);
    }
  };

  Visualizer.prototype.setTheme = function (id) { this.themeId = id; this.rebuild(); };
  Visualizer.prototype.setPalette = function (id) { this.paletteId = id; this.rebuild(); };
  Visualizer.prototype.setQuality = function (q) { this.quality = QUALITY[q] ? q : 'medium'; this.rebuild(); };

  Visualizer.prototype.rebuild = function () {
    this.dispose();
    var def = themes.filter(function (t) { return t.id === this.themeId; }, this)[0] || themes[0];
    this.themeId = def.id;
    var pal = PALETTES.filter(function (p) { return p.id === this.paletteId; }, this)[0] || PALETTES[0];
    var q = QUALITY[this.quality];
    this.active = def.create({
      THREE: THREE,
      palette: makePalette(pal),
      quality: q,
      qualityName: this.quality,
      width: window.innerWidth,
      height: window.innerHeight
    });
    var scene = this.active.scene;
    if (!scene.background) scene.background = new THREE.Color(pal.bg);
    this.resize();
  };

  Visualizer.prototype.dispose = function () {
    if (!this.active) return;
    if (this.active.dispose) this.active.dispose();
    this.active.scene.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
          for (var k in m) if (m[k] && m[k].isTexture) m[k].dispose();
          m.dispose();
        });
      }
    });
    this.active = null;
  };

  /** Returns true if a frame was drawn (low quality caps at 30 fps to save the GPU). */
  Visualizer.prototype.frame = function (features, dt) {
    if (!this.active) return false;
    var cap = QUALITY[this.quality].fps;
    this._acc += dt;
    if (cap < 60 && this._acc < 1 / cap - 0.004) return false;
    var step = this._acc;
    this._acc = 0;
    this.active.update(features, step);
    this.renderer.render(this.active.scene, this.active.camera);
    return true;
  };

  /** Shared GLSL: soft round point sprite. */
  Visualizer.POINT_FRAG = [
    'varying vec3 vColor; varying float vAlpha;',
    'void main(){',
    '  vec2 c = gl_PointCoord - 0.5; float d = length(c);',
    '  float a = smoothstep(0.5, 0.0, d);',
    '  gl_FragColor = vec4(vColor * (0.6 + a), a * vAlpha);',
    '}'
  ].join('\n');

  /** Shared: a sky full of faint stars. */
  Visualizer.starfield = function (count, radius, color) {
    var pos = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) {
      var u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      var r = radius * (0.7 + Math.random() * 0.3);
      pos[i * 3] = s * Math.cos(th) * r; pos[i * 3 + 1] = u * r; pos[i * 3 + 2] = s * Math.sin(th) * r;
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var m = new THREE.PointsMaterial({ color: color || 0xffffff, size: 1.5, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false });
    return new THREE.Points(g, m);
  };

  window.Visualizer = Visualizer;
})();
