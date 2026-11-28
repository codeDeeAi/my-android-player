/* Neon Ring — brushed-metal bars with glowing caps on a mirror floor, around a chrome core. */
PulseThemes.register({
  id: 'ring',
  name: 'Neon Ring',
  description: 'Metal bars with glowing tips around a chrome core, on a mirror floor',
  create: function (ctx) {
    var THREE = ctx.THREE, P = ctx.palette, q = ctx.quality;
    var scene = new THREE.Scene();
    scene.environment = ctx.env;
    scene.fog = new THREE.Fog(P.bg, 20, 46);
    var camera = new THREE.PerspectiveCamera(50, ctx.width / ctx.height, 0.1, 200);

    var COUNT = 96, RADIUS = 6.4;
    var bodyGeo = new THREE.BoxGeometry(0.26, 1, 0.26);
    bodyGeo.translate(0, 0.5, 0);
    var body = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 0.85, roughness: 0.28, envMapIntensity: 1.2
    }), COUNT);
    var caps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.09, 0.3), new THREE.MeshBasicMaterial({ color: 0xffffff }), COUNT);
    var tint = [], tmp = new THREE.Color(), white = new THREE.Color(0xffffff);
    for (var i = 0; i < COUNT; i++) {
      tint.push(P.at(Math.abs(i / COUNT * 2 - 1)).clone());
      body.setColorAt(i, tmp.copy(tint[i]).lerp(white, 0.55));
      caps.setColorAt(i, tint[i]);
    }
    scene.add(body, caps);

    // Mirror floor with a faint grid
    scene.add(ctx.addMirror({
      size: 70, color: P.bg.clone().multiplyScalar(0.6), bg: P.bg, strength: 0.75, blur: 1.2,
      grid: 0.35, gridSize: 1.5, gridColor: P.b.clone().multiplyScalar(0.25), fadeNear: 10, fadeFar: 30
    }));

    // Chrome core + neon cage + halo
    var core = new THREE.Mesh(new THREE.SphereGeometry(1.15, 48, 32), new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 1, roughness: 0.06
    }));
    var cage = new THREE.Mesh(new THREE.IcosahedronGeometry(1.75, 1), new THREE.MeshBasicMaterial({
      color: P.c.clone().multiplyScalar(2.2), wireframe: true, transparent: true, opacity: 0.9
    }));
    var halo = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.025, 8, 128), new THREE.MeshBasicMaterial({ color: P.a.clone().multiplyScalar(3) }));
    halo.rotation.x = Math.PI / 2;
    var coreGroup = new THREE.Group();
    coreGroup.add(core, cage, halo);
    coreGroup.position.y = 2.4;
    scene.add(coreGroup);
    var shadow = ctx.contactShadow(2.4, 0.7);
    scene.add(shadow);

    var light = new THREE.PointLight(P.c, 6, 18, 1.5);
    light.position.set(0, 2.4, 0);
    scene.add(light);
    scene.add(new THREE.HemisphereLight(0xffffff, P.bg, 0.25));

    // Rising sparks
    var SPARKS = Math.round(500 * q.particles);
    var sp = new Float32Array(SPARKS * 3), spSpeed = new Float32Array(SPARKS);
    for (var s = 0; s < SPARKS; s++) {
      var a = Math.random() * Math.PI * 2, r = 2.5 + Math.random() * 11;
      sp[s * 3] = Math.cos(a) * r; sp[s * 3 + 1] = Math.random() * 12; sp[s * 3 + 2] = Math.sin(a) * r;
      spSpeed[s] = 0.3 + Math.random();
    }
    var spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    scene.add(new THREE.Points(spGeo, new THREE.PointsMaterial({
      color: P.a.clone().multiplyScalar(2), size: 0.06, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false
    })));

    var dummy = new THREE.Object3D(), glow = new THREE.Color(), orbit = 0.6, kick = 0;

    return {
      scene: scene,
      camera: camera,
      post: { bloom: 1.1, threshold: 0.9, vignette: 0.6 },
      update: function (f, dt) {
        var half = COUNT / 2;
        for (var i = 0; i < COUNT; i++) {
          var band = i < half ? i / half : (COUNT - 1 - i) / half;
          var v = f.at(band * 0.92);
          var h = 0.15 + Math.pow(v, 1.35) * 6.2;
          var ang = i / COUNT * Math.PI * 2;
          var x = Math.cos(ang) * RADIUS, z = Math.sin(ang) * RADIUS;
          dummy.position.set(x, 0, z);
          dummy.rotation.set(0, -ang, 0);
          dummy.scale.set(1, h, 1);
          dummy.updateMatrix();
          body.setMatrixAt(i, dummy.matrix);
          dummy.position.y = h + 0.05;
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          caps.setMatrixAt(i, dummy.matrix);
          caps.setColorAt(i, glow.copy(tint[i]).multiplyScalar(1.2 + v * 4 + f.beat * 1.5));
        }
        body.instanceMatrix.needsUpdate = true;
        caps.instanceMatrix.needsUpdate = true;
        caps.instanceColor.needsUpdate = true;

        core.scale.setScalar(1 + f.bass * 0.35 + f.beat * 0.15);
        cage.scale.setScalar(1 + f.bass * 0.5 + f.beat * 0.25);
        cage.rotation.y += dt * (0.3 + f.treble * 2);
        cage.rotation.x += dt * 0.15;
        halo.scale.setScalar(1 + f.mid * 0.4);
        coreGroup.position.y = 2.4 + Math.sin(f.time * 0.8) * 0.15;
        shadow.scale.setScalar(1 + f.bass * 0.25);
        light.intensity = 3 + f.bass * 14;

        var arr = spGeo.attributes.position.array;
        for (var s = 0; s < SPARKS; s++) {
          arr[s * 3 + 1] += dt * spSpeed[s] * (0.5 + f.level * 4);
          if (arr[s * 3 + 1] > 12) arr[s * 3 + 1] = 0;
        }
        spGeo.attributes.position.needsUpdate = true;

        orbit += dt * (0.1 + f.level * 0.25);
        kick = Math.max(kick * Math.exp(-dt * 8), f.beat * 0.6);
        var dist = 15.5 - kick;
        camera.position.set(Math.cos(orbit) * dist, 4.2 + Math.sin(f.time * 0.21) * 1.6, Math.sin(orbit) * dist);
        camera.lookAt(0, 2.2, 0);
      }
    };
  }
});
