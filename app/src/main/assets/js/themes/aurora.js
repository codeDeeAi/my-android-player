/* Aurora Lake — curtains of northern lights dance with the music above a still, reflective lake. */
PulseThemes.register({
  id: 'aurora',
  name: 'Aurora Lake',
  description: 'Northern lights dancing to the music over a mirror-still lake',
  create: function (ctx) {
    var THREE = ctx.THREE, P = ctx.palette, q = ctx.quality;
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(58, ctx.width / ctx.height, 0.1, 400);

    // Sky dome: deep night gradient
    var sky = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { uTop: { value: P.bg.clone().multiplyScalar(0.6) }, uHorizon: { value: P.bg.clone().lerp(P.b, 0.12) } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uTop, uHorizon; varying vec3 vDir; void main(){ float h = clamp(vDir.y, 0.0, 1.0); gl_FragColor = vec4(mix(uHorizon, uTop, pow(h, 0.45)), 1.0);' + Visualizer.OUTPUT + '}'
    }));
    scene.add(sky);
    var stars = Visualizer.starfield(Math.round(1400 * q.particles), 150, 0xffffff);
    scene.add(stars);

    // Aurora curtains
    var curtains = [], uniforms = {
      uTime: { value: 0 }, uBands: { value: new Float32Array(64) }, uLevel: { value: 0 }, uBeat: { value: 0 },
      uA: { value: P.a }, uB: { value: P.b }, uC: { value: P.c }
    };
    var VERT = [
      'uniform float uTime, uLevel; uniform float uBands[64]; attribute float aSeed; varying vec2 vUv; varying float vSeed; varying float vBand;',
      'void main(){',
      '  vUv = uv; vSeed = aSeed;',
      '  vBand = uBands[int(clamp(abs(uv.x * 2.0 - 1.0), 0.0, 0.99) * 63.0)];',
      '  vec3 p = position;',
      '  float w = sin(p.x * 0.09 + uTime * 0.35 + aSeed * 6.0) * 4.0 + sin(p.x * 0.23 - uTime * 0.5) * 1.5;',
      '  p.z += w * (0.6 + uv.y * 0.6) * (1.0 + uLevel);',
      '  p.y += sin(p.x * 0.15 + uTime * 0.6 + aSeed * 3.0) * 0.8;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);',
      '}'
    ].join('\n');
    var FRAG = [
      'uniform float uTime, uLevel, uBeat; uniform vec3 uA, uB, uC;',
      'varying vec2 vUv; varying float vSeed; varying float vBand;',
      Visualizer.NOISE,
      'void main(){',
      '  float x = vUv.x;',
      '  float band = vBand;',
      '  float rays = snoise(vec3(x * 38.0 + vSeed * 9.0, uTime * 0.35, vSeed)) * 0.5 + 0.5;',
      '  rays = pow(rays, 2.2);',
      '  float folds = snoise(vec3(x * 6.0 - uTime * 0.12, vSeed * 3.0, uTime * 0.08)) * 0.5 + 0.5;',
      '  float height = 0.35 + band * 0.6 + uLevel * 0.2;',
      '  float y = vUv.y;',
      '  float body = smoothstep(0.0, 0.08, y) * (1.0 - smoothstep(height * 0.4, height, y));',
      '  float edge = smoothstep(0.0, 0.05, y) * (1.0 - smoothstep(0.05, 0.22, y));',
      '  float side = smoothstep(0.0, 0.1, x) * (1.0 - smoothstep(0.9, 1.0, x));',
      '  vec3 col = mix(uA, uB, smoothstep(0.1, 0.6, y / max(height, 0.01)));',
      '  col = mix(col, uC, smoothstep(0.55, 1.0, y / max(height, 0.01)));',
      '  float k = (body * (0.25 + rays * 0.9) * (0.4 + folds) + edge * 0.8 * (0.5 + band)) * side;',
      '  k *= 0.55 + band * 1.6 + uBeat * 0.5;',
      '  gl_FragColor = vec4(col * k * 0.55, 1.0);',
      Visualizer.OUTPUT,
      '}'
    ].join('\n');
    var layers = [{ z: -48, y: 6, w: 150, h: 26, seed: 0.1 }, { z: -62, y: 9, w: 170, h: 30, seed: 0.55 }, { z: -38, y: 5, w: 120, h: 20, seed: 0.9 }];
    layers.forEach(function (L) {
      var geo = new THREE.PlaneGeometry(L.w, L.h, q.detail === 0 ? 90 : 180, 1);
      var seeds = new Float32Array(geo.attributes.position.count).fill(L.seed);
      geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
      geo.translate(0, L.h / 2, 0);
      var m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: uniforms, vertexShader: VERT, fragmentShader: FRAG,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
      }));
      m.position.set(0, L.y, L.z);
      curtains.push(m);
      scene.add(m);
    });

    // Mountain silhouettes (two layers for depth)
    function ridge(z, height, jag, color, seed) {
      var shape = new THREE.Shape(), W = 260, steps = 60;
      shape.moveTo(-W / 2, 0);
      for (var i = 0; i <= steps; i++) {
        var x = -W / 2 + W * i / steps;
        var y = height * (0.35 + 0.65 * Math.abs(Math.sin(i * 0.37 + seed) * Math.cos(i * 0.13 + seed * 2)))
          + (Math.sin(i * 1.7 + seed) * jag);
        shape.lineTo(x, Math.max(0.5, y));
      }
      shape.lineTo(W / 2, 0);
      var mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: color }));
      mesh.position.set(0, -0.05, z);
      scene.add(mesh);
    }
    ridge(-70, 14, 1.2, P.bg.clone().lerp(P.b, 0.06), 1.3);
    ridge(-44, 8, 0.8, P.bg.clone().multiplyScalar(0.5), 4.1);

    // The lake
    scene.add(ctx.addMirror({
      size: 240, color: P.bg.clone().multiplyScalar(0.3), bg: P.bg.clone().lerp(P.b, 0.1), strength: 0.9, blur: 1.0,
      ripple: 0.0015, fadeNear: 60, fadeFar: 120
    }));

    // Fireflies over the water
    var FLY = Math.round(260 * q.particles);
    var fp = new Float32Array(FLY * 3), fs = new Float32Array(FLY);
    for (var i = 0; i < FLY; i++) {
      fp[i * 3] = (Math.random() - 0.5) * 50; fp[i * 3 + 1] = 0.3 + Math.random() * 3; fp[i * 3 + 2] = -Math.random() * 30;
      fs[i] = Math.random() * 10;
    }
    var flyGeo = new THREE.BufferGeometry();
    flyGeo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    var flies = new THREE.Points(flyGeo, new THREE.PointsMaterial({
      color: P.a.clone().multiplyScalar(2.5), size: 0.09, transparent: true, opacity: 0.8,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    scene.add(flies);

    return {
      scene: scene,
      camera: camera,
      post: { bloom: 0.85, threshold: 0.75, radius: 1.2, exposure: 1.0, vignette: 0.5 },
      update: function (f, dt) {
        uniforms.uTime.value = f.time;
        uniforms.uBands.value.set(f.bands);
        uniforms.uLevel.value = f.level;
        uniforms.uBeat.value = f.beat;
        stars.rotation.y += dt * 0.004;

        var a = flyGeo.attributes.position.array;
        for (var i = 0; i < FLY; i++) {
          fs[i] += dt;
          a[i * 3] += Math.sin(fs[i] * 0.7) * dt * 0.4;
          a[i * 3 + 1] += Math.cos(fs[i] * 0.9) * dt * 0.2 * (1 + f.treble * 3);
        }
        flyGeo.attributes.position.needsUpdate = true;
        flies.material.opacity = 0.4 + f.treble * 0.6;

        var t = f.time * 0.05;
        camera.position.set(Math.sin(t) * 6, 2.2 + Math.sin(f.time * 0.11) * 0.4, 14);
        camera.lookAt(Math.sin(t) * 3, 9, -40);
      }
    };
  }
});
