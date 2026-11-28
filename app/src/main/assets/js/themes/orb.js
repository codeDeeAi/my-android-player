/* Liquid Orb — a noise-deformed sphere that ripples with the music, inside a spinning cage. */
PulseThemes.register({
  id: 'orb',
  name: 'Liquid Orb',
  description: 'A molten sphere that ripples and swells with every beat',
  create: function (ctx) {
    var THREE = ctx.THREE, P = ctx.palette, q = ctx.quality;
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(50, ctx.width / ctx.height, 0.1, 400);
    camera.position.set(0, 0, 11);

    // Ashima 3D simplex noise (MIT)
    var NOISE = [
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

    var uniforms = {
      uTime: { value: 0 }, uBass: { value: 0 }, uMid: { value: 0 }, uTreble: { value: 0 }, uBeat: { value: 0 },
      uBands: { value: new Float32Array(64) },
      uA: { value: P.a }, uB: { value: P.b }, uC: { value: P.c }
    };
    var detail = [3, 4, 5][q.detail];
    var orb = new THREE.Mesh(new THREE.IcosahedronGeometry(2.1, detail), new THREE.ShaderMaterial({
      uniforms: uniforms,
      vertexShader: [
        NOISE,
        'uniform float uTime, uBass, uMid, uTreble, uBeat; uniform float uBands[64];',
        'varying float vDisp; varying vec3 vNormal; varying vec3 vView;',
        'void main(){',
        '  vec3 n = normalize(position);',
        '  float lat = abs(n.y);',
        '  float band = uBands[int(min(63.0, lat * 64.0))];',
        '  float slow = snoise(n * 1.4 + vec3(uTime * 0.25));',
        '  float fast = snoise(n * 4.0 + vec3(uTime * 0.9)) * (0.1 + uTreble * 0.5);',
        '  float disp = slow * (0.18 + uMid * 0.5) + fast + band * 0.55 + uBass * 0.35 + uBeat * 0.2;',
        '  vDisp = disp;',
        '  vec3 p = position + n * disp;',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
        '  vNormal = normalize(normalMatrix * n);',
        '  vView = normalize(-mv.xyz);',
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uA, uB, uC; uniform float uBeat;',
        'varying float vDisp; varying vec3 vNormal; varying vec3 vView;',
        'void main(){',
        '  float fres = pow(1.0 - max(dot(vNormal, vView), 0.0), 2.2);',
        '  float t = clamp(vDisp * 0.6 + 0.3, 0.0, 1.0);',
        '  vec3 base = mix(uC, uB, t);',
        '  vec3 col = mix(base * 0.35, uA, fres) + uA * uBeat * 0.25;',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    }));
    scene.add(orb);

    var cage = new THREE.Mesh(new THREE.IcosahedronGeometry(4.6, 1), new THREE.MeshBasicMaterial({
      color: P.b, wireframe: true, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    scene.add(cage);

    // Orbiting dust
    var DUST = Math.round(2500 * q.particles);
    var dp = new Float32Array(DUST * 3);
    for (var i = 0; i < DUST; i++) {
      var a = Math.random() * Math.PI * 2, r = 5.5 + Math.random() * 3.5, y = (Math.random() - 0.5) * 1.4;
      dp[i * 3] = Math.cos(a) * r; dp[i * 3 + 1] = y; dp[i * 3 + 2] = Math.sin(a) * r;
    }
    var dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    var dust = new THREE.Points(dGeo, new THREE.PointsMaterial({ color: P.a, size: 0.05, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    dust.rotation.x = 0.4;
    scene.add(dust);
    scene.add(Visualizer.starfield(Math.round(700 * q.particles), 120, P.c));

    return {
      scene: scene,
      camera: camera,
      update: function (f, dt) {
        uniforms.uTime.value = f.time;
        uniforms.uBass.value = f.bass;
        uniforms.uMid.value = f.mid;
        uniforms.uTreble.value = f.treble;
        uniforms.uBeat.value = f.beat;
        uniforms.uBands.value.set(f.bands);
        orb.rotation.y += dt * (0.15 + f.mid * 0.5);
        orb.rotation.x += dt * 0.05;
        cage.rotation.y -= dt * (0.1 + f.treble * 0.8);
        cage.rotation.z += dt * 0.07;
        cage.scale.setScalar(1 + f.beat * 0.12 + f.bass * 0.08);
        cage.material.opacity = 0.15 + f.beat * 0.35;
        dust.rotation.y += dt * (0.1 + f.level * 0.9);
        var a = f.time * 0.05;
        camera.position.set(Math.sin(a) * 14, Math.sin(f.time * 0.11) * 2.5, Math.cos(a) * 14);
        camera.lookAt(0, 0, 0);
      }
    };
  }
});
