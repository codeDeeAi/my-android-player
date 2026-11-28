/* Equalizer City — a skyline of glass towers; each row is a moment of the song, flowing into the distance. */
PulseThemes.register({
  id: 'city',
  name: 'Equalizer City',
  description: 'A neon skyline where every row of towers is a moment of the song',
  create: function (ctx) {
    var THREE = ctx.THREE, P = ctx.palette, q = ctx.quality;
    var scene = new THREE.Scene();
    scene.environment = ctx.env;
    scene.fog = new THREE.Fog(P.bg, 14, 44);
    var camera = new THREE.PerspectiveCamera(48, ctx.width / ctx.height, 0.1, 200);

    var COLS = 24, ROWS = q.detail === 0 ? 16 : 24, GAP = 1.05, N = COLS * ROWS;
    var hist = new Float32Array(N);       // heights, row 0 = newest (front)
    var bodyGeo = new THREE.BoxGeometry(0.82, 1, 0.82);
    bodyGeo.translate(0, 0.5, 0);
    var towers = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({
      color: 0x9aa3b8, metalness: 0.9, roughness: 0.22, envMapIntensity: 1.1
    }), N);
    var roofGeo = new THREE.BoxGeometry(0.84, 0.06, 0.84);
    var roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
    var tmp = new THREE.Color();
    for (var i = 0; i < N; i++) { towers.setColorAt(i, tmp.setRGB(1, 1, 1)); roofs.setColorAt(i, tmp.setRGB(0, 0, 0)); }
    var city = new THREE.Group();
    city.add(towers, roofs);
    scene.add(city);

    scene.add(ctx.addMirror({
      size: 80, color: P.bg.clone().multiplyScalar(0.5), bg: P.bg, strength: 0.7, blur: 1.4,
      grid: 0.5, gridSize: GAP, gridColor: P.b.clone().multiplyScalar(0.18), fadeNear: 12, fadeFar: 34
    }));

    // Moon-like disc on the horizon + stars
    var moon = new THREE.Mesh(new THREE.CircleGeometry(4, 64), new THREE.MeshBasicMaterial({ color: P.c.clone().multiplyScalar(1.6), fog: false }));
    moon.position.set(-6, 8, -40);
    scene.add(moon);
    scene.add(Visualizer.starfield(Math.round(600 * q.particles), 120, 0xffffff));
    scene.add(new THREE.HemisphereLight(P.a, P.bg, 0.35));
    var sweep = new THREE.PointLight(P.a, 10, 22, 1.4);
    scene.add(sweep);

    var dummy = new THREE.Object3D(), acc = 0, STEP = 0.11, glow = new THREE.Color(), body = new THREE.Color();
    var x0 = -(COLS - 1) * GAP / 2;

    function shift(f) {
      hist.copyWithin(COLS, 0, N - COLS);
      for (var c = 0; c < COLS; c++) {
        var t = Math.abs(c / (COLS - 1) - 0.5) * 2;        // bass in the middle, treble at the edges
        hist[c] = 0.12 + Math.pow(f.at(t * 0.95), 1.25) * 7.5;
      }
    }

    return {
      scene: scene,
      camera: camera,
      post: { bloom: 1.0, threshold: 0.95, vignette: 0.65 },
      update: function (f, dt) {
        acc += dt;
        while (acc >= STEP) { acc -= STEP; shift(f); }
        var frac = acc / STEP;
        for (var r = 0; r < ROWS; r++) {
          var z = 4 - (r + frac) * GAP;
          var fade = 1 - r / ROWS;
          for (var c = 0; c < COLS; c++) {
            var k = r * COLS + c, h = hist[k];
            dummy.position.set(x0 + c * GAP, 0, z);
            dummy.scale.set(1, h, 1);
            dummy.updateMatrix();
            towers.setMatrixAt(k, dummy.matrix);
            dummy.position.y = h + 0.03;
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            roofs.setMatrixAt(k, dummy.matrix);
            var t = Math.min(1, h / 6.5);
            P.at(1 - t, glow).multiplyScalar((0.6 + t * 3.2 + (r === 0 ? f.beat * 2 : 0)) * (0.35 + fade * 0.65));
            roofs.setColorAt(k, glow);
            body.copy(P.at(1 - t)).lerp(tmp.setRGB(1, 1, 1), 0.65);
            towers.setColorAt(k, body);
          }
        }
        towers.instanceMatrix.needsUpdate = true;
        roofs.instanceMatrix.needsUpdate = true;
        roofs.instanceColor.needsUpdate = true;
        towers.instanceColor.needsUpdate = true;

        sweep.position.set(Math.sin(f.time * 0.6) * 10, 6, -6 + Math.cos(f.time * 0.4) * 6);
        sweep.intensity = 6 + f.bass * 24;
        moon.scale.setScalar(1 + f.bass * 0.08);

        var a = Math.sin(f.time * 0.07) * 0.6;
        camera.position.set(Math.sin(a) * 17, 7.5 + Math.sin(f.time * 0.13) * 1.5, 13 + Math.cos(a) * 2);
        camera.lookAt(0, 1.5, -7);
      }
    };
  }
});
