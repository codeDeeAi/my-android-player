/* Particle Nebula — a breathing sphere of particles; each latitude reacts to a frequency band. */
PulseThemes.register({
  id: 'nebula',
  name: 'Particle Nebula',
  description: 'Thousands of glowing particles shaped by the spectrum',
  create: function (ctx) {
    var THREE = ctx.THREE, P = ctx.palette, q = ctx.quality;
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(60, ctx.width / ctx.height, 0.1, 400);
    camera.position.set(0, 0, 13);

    var COUNT = Math.round(16000 * q.particles);
    var pos = new Float32Array(COUNT * 3), band = new Float32Array(COUNT), rnd = new Float32Array(COUNT);
    var golden = Math.PI * (3 - Math.sqrt(5));
    for (var i = 0; i < COUNT; i++) {
      var y = 1 - (i / (COUNT - 1)) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
      var shell = 0.85 + Math.random() * 0.3;
      pos[i * 3] = Math.cos(th) * r * shell; pos[i * 3 + 1] = y * shell; pos[i * 3 + 2] = Math.sin(th) * r * shell;
      band[i] = Math.min(63, Math.floor(Math.abs(y) * 64));   // poles = treble, equator = bass
      rnd[i] = Math.random();
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aBand', new THREE.BufferAttribute(band, 1));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));

    var uniforms = {
      uTime: { value: 0 }, uBands: { value: new Float32Array(64) },
      uBass: { value: 0 }, uBeat: { value: 0 }, uLevel: { value: 0 },
      uA: { value: P.a }, uB: { value: P.b }, uC: { value: P.c },
      uScale: { value: ctx.height / 600 }
    };
    var mat = new THREE.ShaderMaterial({
      uniforms: uniforms,
      vertexShader: [
        'uniform float uTime, uBass, uBeat, uLevel, uScale; uniform float uBands[64];',
        'uniform vec3 uA, uB, uC;',
        'attribute float aBand, aRand;',
        'varying vec3 vColor; varying float vAlpha;',
        'void main(){',
        '  float b = uBands[int(aBand)];',
        '  float wobble = sin(uTime * (0.6 + aRand) + aRand * 40.0) * 0.08;',
        '  float radius = 3.6 + b * 1.4 + uBass * 0.6 + uBeat * 0.35 + wobble;',
        '  vec3 p = position * radius;',
        '  float sw = uTime * 0.15 * (0.5 + aRand);',
        '  p.xz = mat2(cos(sw), -sin(sw), sin(sw), cos(sw)) * p.xz;',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
        '  gl_Position = projectionMatrix * mv;',
        '  gl_PointSize = (1.5 + b * 3.5 + uBeat * 1.5) * uScale * (14.0 / -mv.z);',
        '  vColor = mix(mix(uC, uB, aBand / 40.0), uA, b);',
        '  vAlpha = 0.35 + b * 0.65;',
        '}'
      ].join('\n'),
      fragmentShader: Visualizer.POINT_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    var sphere = new THREE.Points(geo, mat);
    scene.add(sphere);

    // Galaxy disk around the sphere
    var DISK = Math.round(3000 * q.particles);
    var dp = new Float32Array(DISK * 3), dc = new Float32Array(DISK * 3), tmp = new THREE.Color();
    for (var d = 0; d < DISK; d++) {
      var a = Math.random() * Math.PI * 2, rr = 6.5 + Math.pow(Math.random(), 2) * 6;
      dp[d * 3] = Math.cos(a) * rr; dp[d * 3 + 1] = (Math.random() - 0.5) * 0.35; dp[d * 3 + 2] = Math.sin(a) * rr;
      P.at((rr - 6.5) / 6, tmp).multiplyScalar(1.8); dc[d * 3] = tmp.r; dc[d * 3 + 1] = tmp.g; dc[d * 3 + 2] = tmp.b;
    }
    var dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    dGeo.setAttribute('color', new THREE.BufferAttribute(dc, 3));
    var disk = new THREE.Points(dGeo, new THREE.PointsMaterial({
      size: 0.06, vertexColors: true, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    disk.rotation.x = 0.35;
    scene.add(disk);
    scene.add(Visualizer.starfield(Math.round(800 * q.particles), 120, P.a));

    var spin = 0;
    return {
      scene: scene,
      camera: camera,
      post: { bloom: 1.2, threshold: 0.75, radius: 1.15 },
      resize: function (w, h) { uniforms.uScale.value = h / 600; },
      update: function (f, dt) {
        uniforms.uTime.value = f.time;
        uniforms.uBands.value.set(f.bands);
        uniforms.uBass.value = f.bass;
        uniforms.uBeat.value = f.beat;
        uniforms.uLevel.value = f.level;
        spin += dt * (0.08 + f.level * 0.4);
        sphere.rotation.y = spin;
        sphere.rotation.z = Math.sin(f.time * 0.1) * 0.3;
        disk.rotation.y -= dt * (0.05 + f.mid * 0.6);
        disk.scale.setScalar(1 + f.mid * 0.25);
        var a = f.time * 0.07;
        camera.position.set(Math.sin(a) * 13, Math.sin(f.time * 0.13) * 3, Math.cos(a) * 13);
        camera.lookAt(0, 0, 0);
      }
    };
  }
});
