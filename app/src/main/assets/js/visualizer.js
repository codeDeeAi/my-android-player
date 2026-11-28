/*
 * Visualizer manager: renderer, HDR post-processing, shared studio environment,
 * mirror floors, theme + palette switching, and quality scaling for weak GPUs.
 *
 * Pipeline (medium / high quality):
 *   scene → HDR target → bright pass → 5-level dual-filter blur (bloom)
 *         → composite (bloom + ACES filmic tone map + vignette + grain + chromatic fringe) → screen
 * Low quality renders straight to the screen with tone mapping only.
 *
 * Themes register with PulseThemes.register({ id, name, description, create(ctx) }).
 * create() returns { scene, camera, update(features, dt), resize?(w, h), dispose?(), post?: {...} }.
 * ctx gives: THREE, palette, quality, renderer, env (studio reflections),
 *            addMirror(opts) → reflective floor mesh, contactShadow(radius, opacity).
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
    low:    { name: 'low',    pixelRatio: 0.75, particles: 0.35, detail: 0, fps: 30, post: false, bloomScale: 0,   mirror: 0,    msaa: 0 },
    medium: { name: 'medium', pixelRatio: 1.0,  particles: 0.7,  detail: 1, fps: 60, post: true,  bloomScale: 0.5, mirror: 0.35, msaa: 0 },
    high:   { name: 'high',   pixelRatio: 2.0,  particles: 1.0,  detail: 2, fps: 60, post: true,  bloomScale: 0.5, mirror: 0.6,  msaa: 4 }
  };

  var POST_DEFAULTS = { bloom: 0.9, threshold: 0.85, knee: 0.35, radius: 1.0, exposure: 1.0, vignette: 0.55, grain: 0.025, aberration: 0.0012 };

  var themes = [];
  window.PulseThemes = {
    register: function (t) { themes.push(t); },
    list: function () { return themes.slice(); },
    palettes: PALETTES
  };

  // Shader chunks appended to custom fragment shaders so they tone-map correctly
  // when drawn straight to screen (low quality) and stay linear inside the HDR target.
  var OUTPUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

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

  // ------------------------------------------------------------------ post shaders
  var FS_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

  var BRIGHT_FRAG = [
    'uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThreshold, uKnee; varying vec2 vUv;',
    'void main(){',
    '  vec2 o = uTexel * 0.5;',
    '  vec3 c = (texture2D(tMap, vUv + vec2(-o.x,-o.y)).rgb + texture2D(tMap, vUv + vec2(o.x,-o.y)).rgb +',
    '            texture2D(tMap, vUv + vec2(-o.x, o.y)).rgb + texture2D(tMap, vUv + vec2(o.x, o.y)).rgb) * 0.25;',
    '  float l = max(c.r, max(c.g, c.b));',
    '  float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);',
    '  soft = soft * soft / (4.0 * uKnee + 1e-4);',
    '  float w = max(soft, l - uThreshold) / max(l, 1e-4);',
    '  gl_FragColor = vec4(min(c * w, vec3(40.0)), 1.0);',
    '}'
  ].join('\n');

  var DOWN_FRAG = [
    'uniform sampler2D tMap; uniform vec2 uTexel; varying vec2 vUv;',
    'void main(){',
    '  vec2 h = uTexel;',
    '  vec3 s = texture2D(tMap, vUv).rgb * 4.0;',
    '  s += texture2D(tMap, vUv - h).rgb + texture2D(tMap, vUv + h).rgb;',
    '  s += texture2D(tMap, vUv + vec2(h.x, -h.y)).rgb + texture2D(tMap, vUv - vec2(h.x, -h.y)).rgb;',
    '  gl_FragColor = vec4(s / 8.0, 1.0);',
    '}'
  ].join('\n');

  var UP_FRAG = [
    'uniform sampler2D tLow, tHigh; uniform vec2 uTexel; uniform float uRadius; varying vec2 vUv;',
    'void main(){',
    '  vec2 h = uTexel * uRadius;',
    '  vec3 s = texture2D(tLow, vUv + vec2(-h.x * 2.0, 0.0)).rgb;',
    '  s += texture2D(tLow, vUv + vec2(-h.x, h.y)).rgb * 2.0;',
    '  s += texture2D(tLow, vUv + vec2(0.0, h.y * 2.0)).rgb;',
    '  s += texture2D(tLow, vUv + vec2(h.x, h.y)).rgb * 2.0;',
    '  s += texture2D(tLow, vUv + vec2(h.x * 2.0, 0.0)).rgb;',
    '  s += texture2D(tLow, vUv + vec2(h.x, -h.y)).rgb * 2.0;',
    '  s += texture2D(tLow, vUv + vec2(0.0, -h.y * 2.0)).rgb;',
    '  s += texture2D(tLow, vUv + vec2(-h.x, -h.y)).rgb * 2.0;',
    '  gl_FragColor = vec4(s / 12.0 + texture2D(tHigh, vUv).rgb, 1.0);',
    '}'
  ].join('\n');

  var COMPOSITE_FRAG = [
    'uniform sampler2D tScene, tBloom; uniform float uBloom, uExposure, uVignette, uGrain, uAberr, uTime;',
    'varying vec2 vUv;',
    'vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }',
    'vec3 toSRGB(vec3 c){ return mix(pow(c, vec3(1.0 / 2.4)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }',
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
    'void main(){',
    '  vec2 d = vUv - 0.5;',
    '  vec3 c;',
    '  if (uAberr > 0.0) {',
    '    vec2 o = d * uAberr * 2.0;',
    '    c = vec3(texture2D(tScene, vUv + o).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - o).b);',
    '  } else c = texture2D(tScene, vUv).rgb;',
    '  c += texture2D(tBloom, vUv).rgb * uBloom;',
    '  c = aces(c * uExposure);',
    '  float v = smoothstep(0.95, 0.25, length(d * vec2(1.0, 0.85)));',
    '  c *= mix(1.0, v, uVignette);',
    '  c = toSRGB(c);',
    '  c += (hash(vUv * 731.0 + fract(uTime * 7.3)) - 0.5) * uGrain;',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  function passMaterial(frag, uniforms) {
    return new THREE.ShaderMaterial({
      uniforms: uniforms, vertexShader: FS_VERT, fragmentShader: frag,
      depthTest: false, depthWrite: false, toneMapped: false
    });
  }

  // ------------------------------------------------------------------ mirror floor
  var MIRROR_VERT = [
    'uniform mat4 uTexMat; varying vec4 vCoord; varying vec3 vWorld;',
    'void main(){',
    '  vCoord = uTexMat * vec4(position, 1.0);',
    '  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;',
    '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
    '}'
  ].join('\n');

  var MIRROR_FRAG = [
    'uniform sampler2D tReflect; uniform vec2 uTexel; uniform vec3 uColor, uBg, uGridColor;',
    'uniform float uStrength, uBlur, uFadeNear, uFadeFar, uGrid, uGridSize, uRipple, uTime;',
    'varying vec4 vCoord; varying vec3 vWorld;',
    'void main(){',
    '  vec2 uv = vCoord.xy / vCoord.w;',
    '  if (uRipple > 0.0) uv += vec2(sin(vWorld.z * 1.7 + uTime * 1.3) + sin(vWorld.x * 2.3 - uTime * 0.9),',
    '                                cos(vWorld.x * 1.9 + uTime * 1.1) + sin(vWorld.z * 0.7 + uTime)) * uRipple;',
    '  vec3 r = vec3(0.0); float tot = 0.0;',
    '  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {',
    '    float w = (i == 0 && j == 0) ? 2.0 : 1.0;',
    '    r += texture2D(tReflect, uv + vec2(float(i), float(j)) * uTexel * uBlur).rgb * w; tot += w;',
    '  }',
    '  r /= tot;',
    '  float dist = length(vWorld.xz);',
    '  float fade = 1.0 - smoothstep(uFadeNear, uFadeFar, dist);',
    '  vec3 col = uColor + r * uStrength;',
    '  if (uGrid > 0.0) {',
    '    vec2 gp = vWorld.xz / uGridSize;',
    '    vec2 g = abs(fract(gp - 0.5) - 0.5) / fwidth(gp);',
    '    col += uGridColor * (1.0 - min(min(g.x, g.y), 1.0)) * uGrid;',
    '  }',
    '  gl_FragColor = vec4(mix(uBg, col, fade), 1.0);',
    OUTPUT,
    '}'
  ].join('\n');

  function Mirror(viz, opts) {
    var THREE_ = THREE;
    this.viz = viz;
    this.scale = viz.q.mirror;
    this.rt = new THREE_.WebGLRenderTarget(1, 1, { type: viz.hdrType });
    this.cam = new THREE_.PerspectiveCamera();
    this.texMat = new THREE_.Matrix4();
    var size = opts.size || 60;
    this.uniforms = {
      tReflect: { value: this.rt.texture }, uTexMat: { value: this.texMat }, uTexel: { value: new THREE_.Vector2(1, 1) },
      uColor: { value: (opts.color || new THREE_.Color(0x050508)).clone() },
      uBg: { value: (opts.bg || new THREE_.Color(0)).clone() },
      uGridColor: { value: (opts.gridColor || new THREE_.Color(0x222244)).clone() },
      uStrength: { value: this.scale > 0 ? (opts.strength != null ? opts.strength : 0.6) : 0 },
      uBlur: { value: opts.blur != null ? opts.blur : 1.5 },
      uFadeNear: { value: opts.fadeNear != null ? opts.fadeNear : size * 0.15 },
      uFadeFar: { value: opts.fadeFar != null ? opts.fadeFar : size * 0.48 },
      uGrid: { value: opts.grid || 0 }, uGridSize: { value: opts.gridSize || 2 },
      uRipple: { value: opts.ripple || 0 }, uTime: { value: 0 }
    };
    this.mesh = new THREE_.Mesh(new THREE_.PlaneGeometry(size, size), new THREE_.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: MIRROR_VERT, fragmentShader: MIRROR_FRAG,
      extensions: { derivatives: true }
    }));
    this.mesh.rotation.x = -Math.PI / 2;
    if (opts.y) this.mesh.position.y = opts.y;
    this._dir = new THREE_.Vector3(); this._up = new THREE_.Vector3(); this._target = new THREE_.Vector3();
  }
  Mirror.prototype.setSize = function (w, h) {
    if (!this.scale) return;
    var rw = Math.max(2, Math.round(w * this.scale)), rh = Math.max(2, Math.round(h * this.scale));
    this.rt.setSize(rw, rh);
    this.uniforms.uTexel.value.set(1 / rw, 1 / rh);
  };
  Mirror.prototype.render = function (renderer, scene, camera, time) {
    this.uniforms.uTime.value = time;
    if (!this.scale || !this.mesh.visible) return;
    var y0 = this.mesh.position.y, cam = this.cam;
    camera.updateMatrixWorld();
    this.mesh.updateMatrixWorld();
    cam.position.copy(camera.position); cam.position.y = 2 * y0 - cam.position.y;
    this._dir.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this._target.copy(camera.position).add(this._dir); this._target.y = 2 * y0 - this._target.y;
    this._up.set(0, 1, 0).applyQuaternion(camera.quaternion); this._up.y = -this._up.y;
    cam.up.copy(this._up);
    cam.lookAt(this._target);
    cam.fov = camera.fov; cam.aspect = camera.aspect; cam.near = camera.near; cam.far = camera.far;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.texMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse).multiply(this.mesh.matrixWorld);
    this.mesh.visible = false;
    var prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(prev);
    this.mesh.visible = true;
  };
  Mirror.prototype.dispose = function () { this.rt.dispose(); };

  // ------------------------------------------------------------------ visualizer
  function Visualizer(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas: canvas, antialias: false, alpha: false, stencil: false,
      powerPreference: 'high-performance', preserveDrawingBuffer: false
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    var r = this.renderer, ext = r.extensions;
    var canHalf = r.capabilities.isWebGL2
      ? (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'))
      : (ext.has('OES_texture_half_float') && ext.has('EXT_color_buffer_half_float') && ext.has('OES_texture_half_float_linear'));
    this.hdrType = canHalf ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.quality = 'medium';
    this.q = QUALITY.medium;
    this.paletteId = 'neon';
    this.themeId = null;
    this.active = null;
    this.mirrors = [];
    this.time = 0;
    this._acc = 0;
    this._post = null;

    var self = this;
    window.addEventListener('resize', function () { self.resize(); });
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
    canvas.addEventListener('webglcontextrestored', function () { self._envRT = null; self.rebuild(); });
  }

  Visualizer.prototype._size = function () {
    var v = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(v);
    return v;
  };

  Visualizer.prototype.resize = function () {
    var w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.pixelRatio));
    this.renderer.setSize(w, h, false);
    var px = this._size();
    if (this._post) this._sizePost(px.x, px.y);
    this.mirrors.forEach(function (m) { m.setSize(px.x, px.y); });
    if (this.active) {
      var cam = this.active.camera;
      if (cam.isPerspectiveCamera) { cam.aspect = w / h; cam.updateProjectionMatrix(); }
      if (this.active.resize) this.active.resize(w, h);
    }
  };

  // ---- post-processing setup
  Visualizer.prototype._buildPost = function () {
    this._disposePost();
    if (!this.q.post) return;
    var type = this.hdrType, opts = { type: type, depthBuffer: false };
    var P = {
      scene: new THREE.WebGLRenderTarget(1, 1, {
        type: type, samples: this.renderer.capabilities.isWebGL2 ? this.q.msaa : 0
      }),
      down: [], up: [], levels: 5
    };
    for (var i = 0; i < P.levels; i++) P.down.push(new THREE.WebGLRenderTarget(1, 1, opts));
    for (var j = 0; j < P.levels - 1; j++) P.up.push(new THREE.WebGLRenderTarget(1, 1, opts));
    P.bright = passMaterial(BRIGHT_FRAG, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 }, uKnee: { value: 0.3 } });
    P.downMat = passMaterial(DOWN_FRAG, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } });
    P.upMat = passMaterial(UP_FRAG, { tLow: { value: null }, tHigh: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1 } });
    P.comp = passMaterial(COMPOSITE_FRAG, {
      tScene: { value: null }, tBloom: { value: null }, uBloom: { value: 1 }, uExposure: { value: 1 },
      uVignette: { value: 0.5 }, uGrain: { value: 0.02 }, uAberr: { value: 0 }, uTime: { value: 0 }
    });
    P.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), P.comp);
    P.quad.frustumCulled = false;
    P.fsScene = new THREE.Scene();
    P.fsScene.add(P.quad);
    P.fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._post = P;
    var px = this._size();
    this._sizePost(px.x, px.y);
  };

  Visualizer.prototype._sizePost = function (w, h) {
    var P = this._post;
    P.scene.setSize(w, h);
    var bw = Math.max(2, Math.round(w * this.q.bloomScale)), bh = Math.max(2, Math.round(h * this.q.bloomScale));
    for (var i = 0; i < P.levels; i++) {
      var lw = Math.max(1, bw >> i), lh = Math.max(1, bh >> i);
      P.down[i].setSize(lw, lh);
      if (i < P.levels - 1) P.up[i].setSize(lw, lh);
    }
  };

  Visualizer.prototype._disposePost = function () {
    var P = this._post;
    if (!P) return;
    P.scene.dispose();
    P.down.concat(P.up).forEach(function (t) { t.dispose(); });
    [P.bright, P.downMat, P.upMat, P.comp].forEach(function (m) { m.dispose(); });
    P.quad.geometry.dispose();
    this._post = null;
  };

  Visualizer.prototype._pass = function (mat, target) {
    var P = this._post;
    P.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(P.fsScene, P.fsCam);
  };

  // ---- shared studio environment (soft boxes + strip lights → PMREM reflections)
  Visualizer.prototype._env = function (pal) {
    if (this._envRT && this._envId === pal.id) return this._envRT.texture;
    if (this._envRT) this._envRT.dispose();
    var s = new THREE.Scene();
    var geos = [], mats = [];
    function add(geo, color, k, pos, rot) {
      var m = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(k), side: THREE.DoubleSide });
      var mesh = new THREE.Mesh(geo, m);
      mesh.position.set(pos[0], pos[1], pos[2]);
      if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
      s.add(mesh); geos.push(geo); mats.push(m);
    }
    var room = new THREE.BoxGeometry(40, 16, 40);
    add(room, new THREE.Color(0x0c0c12), 1, [0, 6, 0]);
    var white = new THREE.Color(0xffffff);
    for (var i = -1; i <= 1; i++) add(new THREE.PlaneGeometry(24, 1.1), white, 6, [0, 13.5, i * 6], [Math.PI / 2, 0, 0]);
    add(new THREE.PlaneGeometry(10, 7), pal.a, 4, [-19, 6, 0], [0, Math.PI / 2, 0]);
    add(new THREE.PlaneGeometry(10, 7), pal.c, 4, [19, 6, 0], [0, -Math.PI / 2, 0]);
    add(new THREE.PlaneGeometry(16, 3), pal.b, 3, [0, 4, -19]);
    add(new THREE.PlaneGeometry(8, 4), white, 2, [0, 7, 19], [0, Math.PI, 0]);
    add(new THREE.PlaneGeometry(40, 40), new THREE.Color(0x1a1a22), 1, [0, -1.9, 0], [-Math.PI / 2, 0, 0]);
    var pm = new THREE.PMREMGenerator(this.renderer);
    this._envRT = pm.fromScene(s, 0.035);
    this._envId = pal.id;
    pm.dispose();
    geos.forEach(function (g) { g.dispose(); });
    mats.forEach(function (m) { m.dispose(); });
    return this._envRT.texture;
  };

  Visualizer.prototype.setTheme = function (id) { this.themeId = id; this.rebuild(); };
  Visualizer.prototype.setPalette = function (id) { this.paletteId = id; this.rebuild(); };
  Visualizer.prototype.setQuality = function (q) {
    this.quality = QUALITY[q] ? q : 'medium';
    this.rebuild();
  };

  Visualizer.prototype.rebuild = function () {
    this.dispose();
    this.q = QUALITY[this.quality] || QUALITY.medium;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.pixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    if (this._postQ !== this.q) { this._buildPost(); this._postQ = this.q; }

    var pal = PALETTES.filter(function (p) { return p.id === this.paletteId; }, this)[0] || PALETTES[0];
    var palette = makePalette(pal);
    var self = this;
    var ctx = {
      THREE: THREE,
      palette: palette,
      quality: this.q,
      qualityName: this.quality,
      renderer: this.renderer,
      hdr: this.q.post && this.hdrType === THREE.HalfFloatType,
      width: window.innerWidth,
      height: window.innerHeight,
      get env() { return self._env(palette); },
      addMirror: function (opts) {
        var m = new Mirror(self, opts || {});
        self.mirrors.push(m);
        var px = self._size();
        m.setSize(px.x, px.y);
        return m.mesh;
      },
      contactShadow: function (radius, opacity) { return Visualizer.contactShadow(radius, opacity); }
    };

    var def = themes.filter(function (t) { return t.id === this.themeId; }, this)[0] || themes[0];
    try {
      this.active = def.create(ctx);
    } catch (e) {
      console.error('Theme failed: ' + def.id, e);
      this.dispose();
      def = themes[0];
      this.active = def.create(ctx);
    }
    this.themeId = def.id;
    var scene = this.active.scene;
    if (!scene.background) scene.background = palette.bg.clone();
    this.postSettings = Object.assign({}, POST_DEFAULTS, this.active.post || {});
    if (this.hdrType !== THREE.HalfFloatType) this.postSettings.threshold = Math.min(this.postSettings.threshold, 0.7);
    this.renderer.toneMappingExposure = this.postSettings.exposure;
    this.resize();
  };

  Visualizer.prototype.dispose = function () {
    this.mirrors.forEach(function (m) { m.dispose(); });
    this.mirrors = [];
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
    var cap = this.q.fps;
    this._acc += dt;
    if (cap < 60 && this._acc < 1 / cap - 0.004) return false;
    var step = this._acc;
    this._acc = 0;
    this.time += step;

    var a = this.active, r = this.renderer, scene = a.scene, cam = a.camera;
    a.update(features, step);
    for (var i = 0; i < this.mirrors.length; i++) this.mirrors[i].render(r, scene, cam, this.time);

    var P = this._post;
    if (!P) {
      r.setRenderTarget(null);
      r.render(scene, cam);
      return true;
    }
    var S = this.postSettings;
    r.setRenderTarget(P.scene);
    r.render(scene, cam);

    var u = P.bright.uniforms;
    u.tMap.value = P.scene.texture;
    u.uTexel.value.set(1 / P.scene.width, 1 / P.scene.height);
    u.uThreshold.value = S.threshold;
    u.uKnee.value = S.knee;
    this._pass(P.bright, P.down[0]);
    for (var d = 1; d < P.levels; d++) {
      P.downMat.uniforms.tMap.value = P.down[d - 1].texture;
      P.downMat.uniforms.uTexel.value.set(1 / P.down[d - 1].width, 1 / P.down[d - 1].height);
      this._pass(P.downMat, P.down[d]);
    }
    for (var k = P.levels - 2; k >= 0; k--) {
      var low = k === P.levels - 2 ? P.down[P.levels - 1] : P.up[k + 1];
      P.upMat.uniforms.tLow.value = low.texture;
      P.upMat.uniforms.tHigh.value = P.down[k].texture;
      P.upMat.uniforms.uTexel.value.set(1 / low.width, 1 / low.height);
      P.upMat.uniforms.uRadius.value = S.radius;
      this._pass(P.upMat, P.up[k]);
    }
    var c = P.comp.uniforms;
    c.tScene.value = P.scene.texture;
    c.tBloom.value = P.up[0].texture;
    c.uBloom.value = S.bloom;
    c.uExposure.value = S.exposure;
    c.uVignette.value = S.vignette;
    c.uGrain.value = S.grain;
    c.uAberr.value = this.q.name === 'high' ? S.aberration : 0;
    c.uTime.value = this.time;
    this._pass(P.comp, null);
    return true;
  };

  /** Shared GLSL: soft round point sprite (HDR-bright core so it blooms). */
  Visualizer.POINT_FRAG = [
    'varying vec3 vColor; varying float vAlpha;',
    'void main(){',
    '  vec2 c = gl_PointCoord - 0.5; float d = length(c);',
    '  float a = smoothstep(0.5, 0.0, d);',
    '  gl_FragColor = vec4(vColor * (0.5 + a * a * 2.0), a * vAlpha);',
    OUTPUT,
    '}'
  ].join('\n');
  Visualizer.OUTPUT = OUTPUT;

  /** Ashima 3D simplex noise (MIT), for vertex/fragment shaders. */
  Visualizer.NOISE = [
    'vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}',
    'vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}',
    'vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}',
    'vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}',
    'float snoise(vec3 v){',
    ' const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);',
    ' vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);',
    ' vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);',
    ' vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;',
    ' i=mod289(i);',
    ' vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));',
    ' float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;',
    ' vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);',
    ' vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);',
    ' vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);',
    ' vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));',
    ' vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;',
    ' vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);',
    ' vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));',
    ' p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;',
    ' vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;',
    ' return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));',
    '}'
  ].join('\n');

  /** Soft radial shadow decal to ground floating objects (like a studio contact shadow). */
  Visualizer.contactShadow = function (radius, opacity) {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.45, 'rgba(0,0,0,0.55)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    var tex = new THREE.CanvasTexture(c);
    var m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: opacity != null ? opacity : 0.8, depthWrite: false, color: 0x000000
    }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.01;
    m.renderOrder = 1;
    return m;
  };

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
