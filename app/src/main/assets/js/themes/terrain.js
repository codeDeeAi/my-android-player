/* Retro Highway — the spectrum becomes neon mountains that roll toward you under a striped sun. */
PulseThemes.register({
  id: 'terrain',
  name: 'Retro Highway',
  description: 'Wireframe mountains built from the music, flowing toward you',
  create: function (ctx) {
    var THREE = ctx.THREE, P = ctx.palette, q = ctx.quality;
    var scene = new THREE.Scene();
    scene.fog = new THREE.Fog(P.bg, 14, 58);
    var camera = new THREE.PerspectiveCamera(62, ctx.width / ctx.height, 0.1, 300);
    camera.position.set(0, 2.4, 9);

    var COLS = 64, ROWS = q.detail === 0 ? 36 : 52, W = 44, D = 64;
    var dz = D / (ROWS - 1);
    var count = COLS * ROWS;
    var pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
    var hist = new Float32Array(count);   // heights, row 0 = horizon
    for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) {
      var i = r * COLS + c;
      pos[i * 3] = (c / (COLS - 1) - 0.5) * W;
      pos[i * 3 + 2] = -D + r * dz + 8;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

    // Grid lines only (no triangle diagonals)
    var lines = [];
    for (var r2 = 0; r2 < ROWS; r2++) for (var c2 = 0; c2 < COLS; c2++) {
      var k = r2 * COLS + c2;
      if (c2 < COLS - 1) lines.push(k, k + 1);
      if (r2 < ROWS - 1) lines.push(k, k + COLS);
    }
    var lineGeo = new THREE.BufferGeometry();  // shares buffers with geo
    lineGeo.setAttribute('position', geo.attributes.position);
    lineGeo.setAttribute('color', geo.attributes.color);
    lineGeo.setIndex(lines);
    var wire = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 }));

    // Solid dark surface under the lines hides what is behind the mountains
    var tris = [];
    for (var r3 = 0; r3 < ROWS - 1; r3++) for (var c3 = 0; c3 < COLS - 1; c3++) {
      var a = r3 * COLS + c3, b = a + 1, d = a + COLS, e = d + 1;
      tris.push(a, d, b, b, d, e);
    }
    var solidGeo = new THREE.BufferGeometry();
    solidGeo.setAttribute('position', geo.attributes.position);
    solidGeo.setIndex(tris);
    var solid = new THREE.Mesh(solidGeo, new THREE.MeshBasicMaterial({
      color: P.bg, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
    }));
    var land = new THREE.Group();
    land.add(solid, wire);
    scene.add(land);

    // Striped sun
    var sunU = { uTop: { value: P.a }, uBottom: { value: P.c }, uTime: { value: 0 }, uBass: { value: 0 } };
    var sun = new THREE.Mesh(new THREE.CircleGeometry(9, 64), new THREE.ShaderMaterial({
      uniforms: sunU, transparent: true, depthWrite: false, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: [
        'uniform vec3 uTop, uBottom; uniform float uTime, uBass; varying vec2 vUv;',
        'void main(){',
        '  vec3 c = mix(uBottom, uTop, smoothstep(0.1, 0.9, vUv.y));',
        '  float y = vUv.y;',
        '  float bands = step(0.5, fract(y * 14.0 - uTime * 0.4));',
        '  float cut = y < 0.48 ? mix(1.0, bands, smoothstep(0.48, 0.1, y)) : 1.0;',
        '  gl_FragColor = vec4(c * (1.25 + uBass * 0.7), cut);',
        Visualizer.OUTPUT,
        '}'
      ].join('\n')
    }));
    sun.position.set(0, 6, -62);
    scene.add(sun);

    var halo = new THREE.Mesh(new THREE.CircleGeometry(14, 48), new THREE.MeshBasicMaterial({
      color: P.c, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    }));
    halo.position.set(0, 6, -63);
    scene.add(halo);
    scene.add(Visualizer.starfield(Math.round(700 * q.particles), 140, 0xffffff));

    var scroll = 0, tmp = new THREE.Color(), cA = P.b.clone(), cTop = P.a.clone();

    function heightFor(c, f) {
      var x = Math.abs(c / (COLS - 1) - 0.5) * 2;           // 0 at road, 1 at edge
      var road = Math.min(1, Math.max(0, (x - 0.08) / 0.3)); // flat road down the middle
      var v = f.at(Math.pow(x, 0.8));
      var noise = (Math.sin(c * 1.7 + f.time) + 1) * 0.04;
      return road * (v * 7.5 + noise + x * 0.6);
    }

    return {
      scene: scene,
      camera: camera,
      post: { bloom: 1.1, threshold: 0.9, vignette: 0.55, aberration: 0 },
      update: function (f, dt) {
        var speed = 5 + f.level * 22 + f.beat * 8;
        scroll += dt * speed;
        while (scroll >= dz) {
          scroll -= dz;
          // shift every row one step toward the camera; new data appears at the horizon
          hist.copyWithin(COLS, 0, count - COLS);
          for (var c = 0; c < COLS; c++) hist[c] = heightFor(c, f);
        }
        var p = geo.attributes.position.array, cl = geo.attributes.color.array;
        for (var i = 0; i < count; i++) {
          var h = hist[i];
          p[i * 3 + 1] = h;
          var t = Math.min(1, h / 6);
          tmp.copy(cA).lerp(cTop, t).multiplyScalar(1.0 + t * 0.7 + f.beat * 0.6);
          cl[i * 3] = tmp.r; cl[i * 3 + 1] = tmp.g; cl[i * 3 + 2] = tmp.b;
        }
        geo.attributes.position.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;
        land.position.z = scroll;

        sunU.uTime.value = f.time;
        sunU.uBass.value = f.bass;
        var s = 1 + f.bass * 0.12 + f.beat * 0.05;
        sun.scale.setScalar(s);
        halo.scale.setScalar(s * (1 + f.bass * 0.2));

        camera.position.x = Math.sin(f.time * 0.3) * 0.8;
        camera.position.y = 2.4 + f.bass * 0.4;
        camera.lookAt(Math.sin(f.time * 0.3) * 0.3, 2.2, -30);
        camera.rotation.z = Math.sin(f.time * 0.25) * 0.04;
      }
    };
  }
});
