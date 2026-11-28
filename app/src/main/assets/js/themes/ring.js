/* Neon Ring — 128 mirrored 3D bars on a circle, a reflective floor, a pulsing core. */
PulseThemes.register({
  id: 'ring',
  name: 'Neon Ring',
  description: 'Circle of 3D bars with a reflection and a bass-driven core',
  create: function (ctx) {
    var THREE = ctx.THREE, P = ctx.palette, q = ctx.quality;
    var scene = new THREE.Scene();
    scene.fog = new THREE.Fog(P.bg, 18, 42);
    var camera = new THREE.PerspectiveCamera(55, ctx.width / ctx.height, 0.1, 200);

    var COUNT = 128, RADIUS = 6.2;
    var geo = new THREE.BoxGeometry(0.24, 1, 0.24);
    geo.translate(0, 0.5, 0);

    var mat = new THREE.MeshLambertMaterial({ emissive: 0x000000, emissiveIntensity: 1 });
    var bars = new THREE.InstancedMesh(geo, mat, COUNT);
    var refMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
    var reflection = new THREE.InstancedMesh(geo, refMat, COUNT);
    var tmp = new THREE.Color();
    for (var i = 0; i < COUNT; i++) {
      var t = Math.abs(i / COUNT * 2 - 1);
      P.at(t, tmp);
      bars.setColorAt(i, tmp);
      reflection.setColorAt(i, tmp);
    }
    scene.add(bars, reflection);

    // Floor grid
    var grid = new THREE.PolarGridHelper(16, 32, 12, 64, P.b, P.b);
    grid.material.transparent = true;
    grid.material.opacity = 0.18;
    grid.position.y = -0.01;
    scene.add(grid);

    // Core
    var core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.2, 1),
      new THREE.MeshBasicMaterial({ color: P.c, wireframe: true, transparent: true, opacity: 0.85 })
    );
    var glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 24, 16),
      new THREE.MeshBasicMaterial({ color: P.a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    core.position.y = glow.position.y = 2.2;
    scene.add(core, glow);

    // Rising sparks
    var SPARKS = Math.round(600 * q.particles);
    var sp = new Float32Array(SPARKS * 3), spSpeed = new Float32Array(SPARKS);
    for (var s = 0; s < SPARKS; s++) {
      var a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 10;
      sp[s * 3] = Math.cos(a) * r; sp[s * 3 + 1] = Math.random() * 12; sp[s * 3 + 2] = Math.sin(a) * r;
      spSpeed[s] = 0.3 + Math.random();
    }
    var spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    var sparks = new THREE.Points(spGeo, new THREE.PointsMaterial({
      color: P.a, size: 0.07, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    scene.add(sparks);

    scene.add(new THREE.HemisphereLight(0xffffff, P.bg, 0.6));
    var light = new THREE.PointLight(P.c, 2, 30);
    light.position.set(0, 2.2, 0);
    scene.add(light);

    var dummy = new THREE.Object3D();
    var orbit = 0;

    return {
      scene: scene,
      camera: camera,
      update: function (f, dt) {
        for (var i = 0; i < COUNT; i++) {
          var half = COUNT / 2;
          var band = i < half ? i / half : (COUNT - 1 - i) / half; // mirror both halves
          var v = f.at(band * 0.92);
          var h = 0.12 + Math.pow(v, 1.4) * 6.5;
          var ang = i / COUNT * Math.PI * 2;
          dummy.position.set(Math.cos(ang) * RADIUS, 0, Math.sin(ang) * RADIUS);
          dummy.rotation.set(0, -ang, 0);
          dummy.scale.set(1, h, 1);
          dummy.updateMatrix();
          bars.setMatrixAt(i, dummy.matrix);
          dummy.scale.set(1, -h * 0.6, 1);
          dummy.updateMatrix();
          reflection.setMatrixAt(i, dummy.matrix);
        }
        bars.instanceMatrix.needsUpdate = true;
        reflection.instanceMatrix.needsUpdate = true;
        mat.emissive.copy(P.b).multiplyScalar(0.08 + f.level * 0.2 + f.beat * 0.25);

        var pulse = 1 + f.bass * 0.9 + f.beat * 0.35;
        core.scale.setScalar(pulse);
        core.rotation.y += dt * (0.3 + f.treble * 2);
        core.rotation.x += dt * 0.2;
        glow.scale.setScalar(pulse * (1.1 + f.beat * 0.4));
        glow.material.opacity = 0.2 + f.bass * 0.5;
        light.intensity = 1 + f.bass * 4;

        var arr = spGeo.attributes.position.array;
        for (var s = 0; s < SPARKS; s++) {
          arr[s * 3 + 1] += dt * spSpeed[s] * (0.6 + f.level * 4);
          if (arr[s * 3 + 1] > 12) arr[s * 3 + 1] = 0;
        }
        spGeo.attributes.position.needsUpdate = true;

        orbit += dt * (0.12 + f.level * 0.35);
        var dist = 14 - f.beat * 0.8;
        camera.position.set(Math.cos(orbit) * dist, 5.5 + Math.sin(f.time * 0.23) * 2, Math.sin(orbit) * dist);
        camera.lookAt(0, 1.6, 0);
      }
    };
  }
});
