// Sagittarius A*: the stars that gave it away, then the hole itself. Unit = radius of the horizon (12.7 million km).
import * as THREE from 'three';
import { DEG, TAU, blackbody, clamp, lerp, pulse, random, seg, smooth } from '../../engine/math.js';
import { COLOR, COMMON, STAR } from '../../engine/glsl.js';
import { LIGHT } from './light.glsl.js';
import { S_STARS } from './orbits.js';

const ARCSEC = 96300; // one arcsecond at the distance of the galactic centre, in horizon radii
const YEARS_PER_SECOND = 1.1;

export async function create(ctx) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1e6);
  camera.userData.fov = 42;
  const target = new THREE.Vector3();
  const u = { uDisc: { value: 1 }, uSky: { value: 1 }, uPixel: { value: 0.001 }, uFade: { value: 1 } };
  const light = ctx.volume({
    steps: 150, scale: { high: 0.85, mid: 0.6, low: 0.4 }[ctx.quality.tier], keep: 0.82, uniforms: u, march: COLOR + LIGHT, renderOrder: 0,
  });
  scene.add(light.mesh);

  // ----- measured orbits -----
  const orbits = S_STARS.map(([name, a, e, inc, node, peri, epoch, period, young]) => {
    const A = a * ARCSEC, ci = Math.cos(inc * DEG), si = Math.sin(inc * DEG), cO = Math.cos(node * DEG), sO = Math.sin(node * DEG), cw = Math.cos(peri * DEG), sw = Math.sin(peri * DEG);
    // Thiele-Innes constants, seen from Earth: x = west, y = north, z = towards us.
    const P = new THREE.Vector3(-(cw * sO + sw * cO * ci), cw * cO - sw * sO * ci, -sw * si).multiplyScalar(A);
    const Q = new THREE.Vector3(-(-sw * sO + cw * cO * ci), -sw * cO - cw * sO * ci, -cw * si).multiplyScalar(A * Math.sqrt(1 - e * e));
    return { name, e, P, Q, epoch, period, young, E: 0 };
  }).filter((o) => o.period < 130);
  const at = (o, E, out) => out.copy(o.P).multiplyScalar(Math.cos(E) - o.e).addScaledVector(o.Q, Math.sin(E));
  const kepler = (o, year) => {
    const M = ((((year - o.epoch) / o.period) % 1) + 1) % 1 * TAU;
    let E = o.e > 0.8 ? Math.PI : M;
    for (let i = 0; i < 12; i++) E -= (E - o.e * Math.sin(E) - M) / (1 - o.e * Math.cos(E));
    return E;
  };

  const N = orbits.length, SEG = 220;
  const line = { side: [], angle: [], index: [], P: [], Q: [], e: [], tint: [] };
  const tint = (o) => (o.name === 'S2' ? [1, 0.93, 0.8] : o.young ? [0.55, 0.7, 1] : [1, 0.62, 0.38]);
  orbits.forEach((o, k) => {
    for (let i = 0; i <= SEG; i++) for (const s of [-1, 1]) {
      line.side.push(s); line.angle.push((i / SEG) * TAU); line.P.push(...o.P); line.Q.push(...o.Q); line.e.push(o.e, k); line.tint.push(...tint(o));
      if (i < SEG && s === 1) { const v = (k * (SEG + 1) + i) * 2; line.index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); }
    }
  });
  const trails = new THREE.BufferGeometry();
  const attribute = (g, name, data, size) => g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(data), size));
  attribute(trails, 'position', line.P, 3); attribute(trails, 'aQ', line.Q, 3); attribute(trails, 'aE', line.e, 2);
  attribute(trails, 'aTint', line.tint, 3); attribute(trails, 'aLine', line.side.flatMap((s, i) => [s, line.angle[i]]), 2);
  trails.setIndex(line.index);
  const uHead = { value: new Float32Array(N) }, uOrbits = { value: 1 };
  const trailMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uHead, uOrbits, uView: ctx.uView, uPx: ctx.uPx }, defines: { N, S2: orbits.findIndex((o) => o.name === 'S2') },
    vertexShader: /* glsl */ `
      in vec3 aQ, aTint; in vec2 aE, aLine; uniform float uHead[N], uOrbits, uPx; uniform vec2 uView; out vec4 vColor; out float vSide;
      vec4 at(float E) { return projectionMatrix * modelViewMatrix * vec4(position * (cos(E) - aE.x) + aQ * sin(E), 1.0); }
      void main() {
        int k = int(aE.y + 0.5); bool star = k == S2;
        float E = aLine.y; vec4 a = at(E), b = at(E + 0.01);
        vec2 dir = normalize((b.xy / b.w - a.xy / a.w) * uView + 1e-6), n = vec2(-dir.y, dir.x);
        float w = (star ? 1.5 : 1.1) * uPx; vSide = aLine.x;
        a.xy += n * aLine.x * w / uView * 2.0 * a.w; gl_Position = a;
        float behind = fract((uHead[k] - E) / 6.2831853);
        float glow = star ? 0.26 + 1.1 * pow(1.0 - behind, 5.0) : 0.028 + 0.5 * pow(1.0 - behind, 9.0);
        vColor = vec4(aTint * glow * uOrbits, 1.0);
      }`,
    fragmentShader: 'precision highp float; in vec4 vColor; in float vSide; out vec4 o; void main() { o = vec4(vColor.rgb * (1.0 - vSide * vSide), 1.0); }',
  });
  const orbitMesh = new THREE.Mesh(trails, trailMaterial);
  orbitMesh.frustumCulled = false; orbitMesh.renderOrder = 2;
  scene.add(orbitMesh);
  ctx.own(trails, trailMaterial);

  // ----- stars: the measured ones first, then the crowd of the nuclear cluster -----
  const rnd = random(11), crowd = ctx.quality.count(9000), pos = new Float32Array((N + crowd) * 3), data = new Float32Array((N + crowd) * 4);
  orbits.forEach((o, i) => data.set([...tint(o), o.name === 'S2' ? 9 : o.young ? 2.2 : 1.3], i * 4));
  for (let i = N; i < N + crowd; i++) {
    const r = 1500 * (300000 / 1500) ** rnd() ** 0.42, z = rnd() * 2 - 1, a = rnd() * TAU, q = Math.sqrt(1 - z * z);
    pos.set([r * q * Math.cos(a), r * z, r * q * Math.sin(a)], i * 3);
    const T = rnd() < 0.8 ? rnd.range(2700, 5000) : rnd.range(9000, 24000);
    data.set([...blackbody(T, 1.35), 0.035 * (rnd() + 1e-4) ** -0.72], i * 4);
  }
  const cloud = new THREE.BufferGeometry();
  cloud.setAttribute('position', new THREE.BufferAttribute(pos, 3)); cloud.setAttribute('aData', new THREE.BufferAttribute(data, 4));
  const uScale = { value: 1 }, uCrowd = { value: 1 };
  const starMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uPx: ctx.uPx, uScale, uCrowd },
    vertexShader: /* glsl */ `
      in vec4 aData; uniform float uPx, uScale, uCrowd; out vec3 vColor; out float vCore; ${COMMON}${STAR}
      void main() {
        vec4 v = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * v;
        float k = uScale / max(length(v.xyz), 1.0), flux = min(aData.w * k * k, 40.0) * uCrowd;
        gl_PointSize = starSize(flux, uPx, vCore); vColor = aData.rgb;
      }`,
    fragmentShader: `precision highp float; in vec3 vColor; in float vCore; out vec4 o; ${STAR} void main() { o = vec4(vColor * starShape(gl_PointCoord, vCore), 1.0); }`,
  });
  const points = new THREE.Points(cloud, starMaterial);
  points.frustumCulled = false; points.renderOrder = 3;
  scene.add(points);
  ctx.own(cloud, starMaterial);

  const s2 = orbits.find((o) => o.name === 'S2'), far2 = at(s2, Math.PI, new THREE.Vector3()), aim = new THREE.Vector3(), tmp = new THREE.Vector3(), anchorS2 = new THREE.Vector3(), anchorHole = new THREE.Vector3(0, 0, 0);
  const look = { exposure: 1, bloom: 0.62, spread: 0.74, vignette: 0.3 };
  let progress = 0;

  return {
    scene, camera, target, look,
    shots: ['sgra'],
    update({ p, time, portrait, reduced, height }) {
      progress = p;
      // Distance: a crowd of stars at 50,000 radii, then a long fall down to a few radii.
      const far = Math.log(lerp(56000, 44000, smooth(seg(p, 0, 0.3)))), mid = Math.log(portrait ? 62 : 44), near = Math.log(portrait ? 24 : 16.5), end = Math.log(3.6);
      const k = p < 0.44 ? lerp(far, mid, smooth(seg(p, 0.25, 0.44))) : p < 0.88 ? lerp(mid, near, smooth(seg(p, 0.44, 0.88))) : lerp(near, end, smooth(seg(p, 0.88, 1)) ** 1.4);
      const d = Math.exp(k);
      const el = lerp(lerp(24, 13, smooth(seg(p, 0.2, 0.62))), 4.5, smooth(seg(p, 0.62, 0.95))) * DEG;
      const az = (lerp(96, 40, smooth(p)) + (reduced ? 0 : time * 0.25)) * DEG;
      camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(d);
      camera.up.set(Math.sin(-0.16 * smooth(seg(p, 0.3, 0.7))), 1, 0).normalize();
      camera.lookAt(aim.copy(far2).multiplyScalar(0.42 * (1 - smooth(seg(p, 0.24, 0.36))))); // first the whole orbit of S2, then the hole
      camera.near = d * 0.002; camera.far = 1e6;
      camera.userData.fov = lerp(42, 50, smooth(seg(p, 0.6, 0.9)));

      const year = 2018.38 + (reduced ? 6 : time * YEARS_PER_SECOND);
      orbits.forEach((o, i) => { o.E = kepler(o, year); uHead.value[i] = o.E; at(o, o.E, tmp).toArray(pos, i * 3); });
      cloud.attributes.position.addUpdateRange(0, N * 3); cloud.attributes.position.needsUpdate = true;
      at(s2, s2.E, anchorS2);

      const close = smooth(seg(Math.log(d), Math.log(1500), Math.log(90)));
      uOrbits.value = 1 - smooth(seg(p, 0.26, 0.34)); uScale.value = d; uCrowd.value = 1 - close;
      orbitMesh.visible = uOrbits.value > 0.002; points.visible = close < 0.999;
      u.uPixel.value = ((camera.userData.fov * DEG) / height) * 0.62;
      u.uSky.value = lerp(0.35, 1, close);
      // Seen from afar the disc is a spark: keep it from outshining the stars around it.
      u.uDisc.value = lerp(0.35, 1, close);
      u.uFade.value = 1 - 0.985 * smooth(seg(p, 0.93, 1));
      look.bloom = lerp(0.5, 0.6, close);
      look.exposure = lerp(1, 0.72, smooth(seg(p, 0.62, 0.86))); // the eye adapts as the light fills the frame
    },
    anchors: () => [
      { id: 's2', at: anchorS2, show: pulse(progress, 0.07, 0.11, 0.27, 0.31) },
      { id: 'horizon', at: anchorHole, show: pulse(progress, 0.6, 0.68, 0.86, 0.92) },
    ],
  };
}
