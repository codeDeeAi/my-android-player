/* Liquid Chrome — a mirror-finish blob that ripples with the music in a lit studio. */
PulseThemes.register({
  id: 'orb',
  name: 'Liquid Chrome',
  description: 'A molten chrome sphere in a studio, rippling with every beat',
  create: function (ctx) {
    var THREE = ctx.THREE, P = ctx.palette, q = ctx.quality;
    var scene = new THREE.Scene();
    scene.environment = ctx.env;
    scene.fog = new THREE.Fog(P.bg, 16, 40);
    var camera = new THREE.PerspectiveCamera(42, ctx.width / ctx.height, 0.1, 200);

    var uniforms = {
      uTime: { value: 0 }, uBass: { value: 0 }, uMid: { value: 0 }, uTreble: { value: 0 }, uBeat: { value: 0 },
      uBands: { value: new Float32Array(64) }
    };

    // PBR chrome; the vertex shader is patched to displace the surface and rebuild normals,
    // so reflections of the studio lights bend correctly over the ripples.
    var useIri = q.detail === 2;
    var mat = new (useIri ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({
      color: new THREE.Color(0xffffff).lerp(P.a, 0.18), metalness: 1, roughness: 0.07, envMapIntensity: 1.35
    });
    if (useIri) { mat.iridescence = 0.55; mat.iridescenceIOR = 1.4; mat.clearcoat = 0.6; }
    mat.onBeforeCompile = function (shader) {
      for (var k in uniforms) shader.uniforms[k] = uniforms[k];
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', [
          '#include <common>',
          'uniform float uTime, uBass, uMid, uTreble, uBeat; uniform float uBands[64];',
          Visualizer.NOISE,
          'float dispAt(vec3 p){',
          '  vec3 n = normalize(p);',
          '  float band = uBands[int(min(63.0, abs(n.y) * 64.0))];',
          '  float slow = snoise(n * 1.25 + vec3(uTime * 0.22));',
          '  float fast = snoise(n * 3.0 + vec3(uTime * 0.6)) * (0.025 + uTreble * 0.12);',
          '  return slow * (0.14 + uMid * 0.3) + fast + band * 0.28 + uBass * 0.22 + uBeat * 0.1;',
          '}',
          'vec3 displaced(vec3 p){ return p + normalize(p) * dispAt(p); }'
        ].join('\n'))
        .replace('#include <beginnormal_vertex>', [
          'vec3 _n = normalize(position);',
          'vec3 _t = normalize(cross(_n, abs(_n.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));',
          'vec3 _b = cross(_n, _t);',
          'vec3 _d0 = displaced(position);',
          'vec3 _d1 = displaced(position + _t * 0.015);',
          'vec3 _d2 = displaced(position + _b * 0.015);',
          'vec3 objectNormal = normalize(cross(_d1 - _d0, _d2 - _d0));',
          'if (dot(objectNormal, _n) < 0.0) objectNormal = -objectNormal;',
          '#ifdef USE_TANGENT',
          'vec3 objectTangent = vec3(tangent.xyz);',
          '#endif'
        ].join('\n'))
        .replace('#include <begin_vertex>', 'vec3 transformed = _d0;');
    };
    var blob = new THREE.Mesh(new THREE.IcosahedronGeometry(1.9, [3, 4, 4][q.detail]), mat);
    blob.position.y = 3;
    scene.add(blob);

    // Glowing orbit rings
    var rings = [];
    for (var i = 0; i < 3; i++) {
      var ring = new THREE.Mesh(new THREE.TorusGeometry(3.1 + i * 0.45, 0.018, 8, 160),
        new THREE.MeshBasicMaterial({ color: P.at(i / 2).clone().multiplyScalar(1.7) }));
      ring.rotation.set(Math.PI / 2 + (i - 1) * 0.35, i * 0.6, 0);
      ring.position.y = 3;
      rings.push(ring);
      scene.add(ring);
    }

    // Satellites: small emissive beads riding the rings
    var SAT = 18, satGeo = new THREE.SphereGeometry(0.07, 12, 8), sats = [];
    for (var s = 0; s < SAT; s++) {
      var bead = new THREE.Mesh(satGeo, new THREE.MeshBasicMaterial({ color: P.at(s / SAT).clone().multiplyScalar(2.4) }));
      bead.userData = { ring: s % 3, phase: Math.random() * Math.PI * 2, speed: 0.4 + Math.random() * 0.6 };
      sats.push(bead);
      scene.add(bead);
    }

    scene.add(ctx.addMirror({
      size: 60, color: P.bg.clone().multiplyScalar(0.5), bg: P.bg, strength: 0.85, blur: 1.6,
      grid: 0.18, gridSize: 2, gridColor: new THREE.Color(0x30303a), fadeNear: 7, fadeFar: 26
    }));
    var shadow = ctx.contactShadow(2.6, 0.85);
    scene.add(shadow);

    // Key + rim lights add speculars on top of the environment
    var key = new THREE.SpotLight(0xffffff, 30, 30, 0.6, 0.6, 1.5);
    key.position.set(4, 10, 6);
    key.target = blob;
    var rim = new THREE.PointLight(P.c, 12, 20, 1.5);
    rim.position.set(-5, 4, -5);
    scene.add(key, rim);

    var tmpV = new THREE.Vector3(), orbit = 0.3;

    return {
      scene: scene,
      camera: camera,
      post: { bloom: 0.55, threshold: 1.5, exposure: 0.85, vignette: 0.6 },
      update: function (f, dt) {
        uniforms.uTime.value = f.time;
        uniforms.uBass.value = f.bass;
        uniforms.uMid.value = f.mid;
        uniforms.uTreble.value = f.treble;
        uniforms.uBeat.value = f.beat;
        uniforms.uBands.value.set(f.bands);

        blob.rotation.y += dt * (0.12 + f.mid * 0.4);
        blob.position.y = 3 + Math.sin(f.time * 0.7) * 0.18;
        shadow.scale.setScalar(1 + f.bass * 0.2);
        for (var i = 0; i < rings.length; i++) {
          rings[i].rotation.z += dt * (0.15 + i * 0.08 + f.treble * 0.8) * (i % 2 ? -1 : 1);
          rings[i].scale.setScalar(1 + f.beat * 0.06 + f.bass * 0.05);
          rings[i].position.y = blob.position.y;
          rings[i].updateMatrixWorld();
        }
        for (var s = 0; s < sats.length; s++) {
          var u = sats[s].userData, R = rings[u.ring];
          u.phase += dt * u.speed * (0.6 + f.level * 2.5) * (u.ring % 2 ? -1 : 1);
          var rad = R.geometry.parameters.radius;
          tmpV.set(Math.cos(u.phase) * rad, Math.sin(u.phase) * rad, 0);
          sats[s].position.copy(R.localToWorld(tmpV));
          sats[s].scale.setScalar(1 + f.treble * 2);
        }
        rim.intensity = 8 + f.bass * 30;

        orbit += dt * (0.08 + f.level * 0.18);
        camera.position.set(Math.sin(orbit) * 15, 4.6 + Math.sin(f.time * 0.17) * 1.2, Math.cos(orbit) * 15);
        camera.lookAt(0, 2.7, 0);
      }
    };
  }
});
