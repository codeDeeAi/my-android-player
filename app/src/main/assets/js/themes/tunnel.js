/* Hyper Tunnel — fly through rings; each ring freezes the spectrum at the moment it was born. */
PulseThemes.register({
  id: 'tunnel',
  name: 'Hyper Tunnel',
  description: 'A winding tunnel of rings shaped by the music',
  create: function (ctx) {
    var THREE = ctx.THREE, P = ctx.palette, q = ctx.quality;
    var scene = new THREE.Scene();
    scene.fog = new THREE.Fog(P.bg, 10, 70);
    var camera = new THREE.PerspectiveCamera(75, ctx.width / ctx.height, 0.1, 200);

    var RINGS = q.detail === 0 ? 32 : 48, SEG = 96, GAP = 1.6, LEN = RINGS * GAP;
    var verts = RINGS * SEG;
    var pos = new Float32Array(verts * 3), col = new Float32Array(verts * 3);
    var shape = new Float32Array(verts);       // radius per vertex, frozen at birth
    var ringZ = new Float32Array(RINGS), ringHue = new Float32Array(RINGS), ringKick = new Float32Array(RINGS);
    for (var r = 0; r < RINGS; r++) {
      ringZ[r] = -r * GAP;
      for (var s = 0; s < SEG; s++) shape[r * SEG + s] = 4;
    }
    var idx = [];
    for (var r2 = 0; r2 < RINGS; r2++) for (var s2 = 0; s2 < SEG; s2++) {
      idx.push(r2 * SEG + s2, r2 * SEG + (s2 + 1) % SEG);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    var rings = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
    scene.add(rings);

    // Speed streaks
    var STREAKS = Math.round(900 * q.particles);
    var sp = new Float32Array(STREAKS * 3);
    for (var i = 0; i < STREAKS; i++) {
      var a = Math.random() * Math.PI * 2, rr = 1 + Math.random() * 7;
      sp[i * 3] = Math.cos(a) * rr; sp[i * 3 + 1] = Math.sin(a) * rr; sp[i * 3 + 2] = -Math.random() * LEN;
    }
    var spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    var streaks = new THREE.Points(spGeo, new THREE.PointsMaterial({ color: P.a.clone().multiplyScalar(3), size: 0.06, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    scene.add(streaks);

    function pathX(z, t) { return Math.sin(z * 0.045 + t * 0.4) * 3.2; }
    function pathY(z, t) { return Math.cos(z * 0.035 + t * 0.3) * 2.2; }

    var hue = 0, tmp = new THREE.Color(), travel = 0;

    function birth(r, f) {
      for (var s = 0; s < SEG; s++) {
        var x = Math.abs(s / SEG * 2 - 1);  // mirror left/right
        shape[r * SEG + s] = 3.2 + f.at(x) * 3.2 + f.bass * 0.8;
      }
      ringHue[r] = hue;
      ringKick[r] = f.beat;
    }

    return {
      scene: scene,
      camera: camera,
      post: { bloom: 1.3, threshold: 0.85, radius: 1.1, aberration: 0.0025 },
      update: function (f, dt) {
        var speed = 10 + f.level * 40 + f.beat * 15;
        travel += dt * speed;
        hue = (hue + dt * (0.05 + f.treble * 0.3)) % 1;
        var p = geo.attributes.position.array, c = geo.attributes.color.array;
        for (var r = 0; r < RINGS; r++) {
          ringZ[r] += dt * speed;
          if (ringZ[r] > 2) { ringZ[r] -= LEN; birth(r, f); }
          var worldZ = ringZ[r] - travel;  // path coordinate
          var cx = pathX(worldZ, f.time), cy = pathY(worldZ, f.time);
          var depth = Math.min(1, -ringZ[r] / LEN);
          P.at((ringHue[r] + depth * 0.5) % 1, tmp).multiplyScalar((1.2 - depth * 0.7 + ringKick[r] * 0.8) * 2.2);
          var twist = worldZ * 0.02;
          for (var s = 0; s < SEG; s++) {
            var v = r * SEG + s, ang = s / SEG * Math.PI * 2 + twist, rad = shape[v];
            p[v * 3] = cx + Math.cos(ang) * rad;
            p[v * 3 + 1] = cy + Math.sin(ang) * rad;
            p[v * 3 + 2] = ringZ[r];
            c[v * 3] = tmp.r; c[v * 3 + 1] = tmp.g; c[v * 3 + 2] = tmp.b;
          }
        }
        geo.attributes.position.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;

        var sa = spGeo.attributes.position.array;
        for (var i = 0; i < STREAKS; i++) {
          sa[i * 3 + 2] += dt * speed * 1.6;
          if (sa[i * 3 + 2] > 2) sa[i * 3 + 2] -= LEN;
        }
        spGeo.attributes.position.needsUpdate = true;

        var camZ = -travel;
        camera.position.set(pathX(camZ, f.time) * 0.85, pathY(camZ, f.time) * 0.85, 4);
        camera.lookAt(pathX(camZ - 14, f.time), pathY(camZ - 14, f.time), -14);
        camera.rotation.z += Math.sin(f.time * 0.2) * 0.15;
        camera.fov = 75 + f.beat * 8 + f.bass * 4;
        camera.updateProjectionMatrix();
      }
    };
  }
});
