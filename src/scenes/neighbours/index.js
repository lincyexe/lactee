// Neighbours scene: the 60,000 real stars around the Sun, Orion coming apart in 3D, and 'your star'.
import * as THREE from 'three';
import { COMMON, COLOR, STAR } from '../../engine/glsl.js';
import { EQUATORIAL_TO_SCENE } from '../../engine/sky.js';
import { clamp, lerp, pulse, seg, smooth, smoother, blackbody as blackbodyJS } from '../../engine/math.js';
import { createLineSet, createTickSet, createStarRing } from './lines.js';
import { createMilkyDome } from './skyDome.js';
import { createStar } from '../../shared/star.js';

const PC_TO_LY = 3.26156;
const TEN_PC_LY = 10 * PC_TO_LY;
const TEN_PC_LY_SQ = TEN_PC_LY * TEN_PC_LY;
const UP = new THREE.Vector3(0, 1, 0);
const ORIGIN = new THREE.Vector3(0, 0, 0);

const ORION_ANCHOR_NAMES = [
  ['betelgeuse', 'Betelgeuse'],
  ['rigel', 'Rigel'],
  ['bellatrix', 'Bellatrix'],
  ['alnilam', 'Alnilam'],
  ['alnitak', 'Alnitak'],
  ['mintaka', 'Mintaka'],
  ['saiph', 'Saiph'],
];

// Nearby constellations visible subtly around Orion when looking from the Sun.
const NEARBY_CONSTELLATIONS = new Set(['Lep', 'Mon', 'Tau', 'CMa', 'CMi', 'Gem', 'Col', 'Eri', 'Aur', 'Cae', 'Pup', 'Ari']);

function buildStarField(ctx, stars, scenePos, orionWeights) {
  const n = stars.count;
  const meta = new Float32Array(n * 3); // x: intrinsic lum factor, y: teff (K), z: orion emphasis weight

  for (let i = 0; i < n; i++) {
    // Apparent flux = 10^(-0.4 * (absMag - 2.6)) * (32.6156^2) / dist^2, matching engine/sky.js at the Sun.
    const lum = (10 ** (-0.4 * (stars.absMag[i] - 2.6))) * TEN_PC_LY_SQ;
    meta[i * 3] = lum;
    meta[i * 3 + 1] = stars.teff[i];
    meta[i * 3 + 2] = orionWeights[i];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(scenePos, 3));
  geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 3));

  const uniforms = {
    uPx: ctx.uPx,
    uGain: { value: 1 },
    uOrionBoost: { value: 0 },
    uChosenIdx: { value: -1 },
    uChosenBoost: { value: 0 },
    uChosenDim: { value: 0 },
    uMinFlux: { value: ctx.quality.tier === 'low' ? 0.0032 : 0.0012 },
  };

  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      in vec3 aMeta; // x: lum, y: teff, z: orionWeight
      uniform float uPx, uGain, uOrionBoost, uChosenIdx, uChosenBoost, uChosenDim, uMinFlux;
      out vec3 vColor;
      out float vCore;
      ${COMMON}${COLOR}${STAR}

      void main() {
        vec3 toStar = position - cameraPosition;
        float d2 = dot(toStar, toStar);
        float flux = (aMeta.x / max(d2, 1e-4)) * uGain;

        // Subtle emphasis on Orion's main stars while the constellation stretches across hundreds of light-years.
        flux *= 1.0 + uOrionBoost * aMeta.z;

        // Handle the chosen star in 'you': ensure faint red dwarfs remain visible inside the reticle from Earth,
        // and crossfade cleanly into the close-up photosphere when stopping right beside the star.
        bool isChosen = abs(float(gl_VertexID) - uChosenIdx) < 0.5;
        if (isChosen) {
          flux = max(flux, uChosenBoost);
          flux *= (1.0 - uChosenDim);
        }

        if (flux < uMinFlux) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }

        vec4 mv = viewMatrix * vec4(position, 1.0);
        if (mv.z > -0.02) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        gl_Position = projectionMatrix * mv;

        // Smooth dynamic-range compression: linear for ordinary stars, saturates size gently so close stars
        // become dazzling pinpoints that glow through HDR bloom rather than huge flat discs.
        float fSize = flux / (1.0 + flux * 0.062);
        gl_PointSize = starSize(fSize, uPx, vCore);
        float hdrLift = 1.0 + 1.15 * log(1.0 + max(flux - 8.0, 0.0) * 0.12);
        vCore *= hdrLift;

        // Rich, truthful blackbody star colours (Betelgeuse warm amber-orange, Rigel icy blue-white).
        vColor = blackbody(aMeta.y, 1.56);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vColor;
      in float vCore;
      out vec4 o;
      ${STAR}
      void main() {
        float s = starShape(gl_PointCoord, vCore);
        if (s < 1e-4) discard;
        o = vec4(vColor * s, 1.0);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 1;
  ctx.own(geo, mat);
  return { points, uniforms };
}

/** Crisp HDR pinpoint for the Sun at the origin (not in stars.bin), with a gentle visibility floor when far away. */
function buildSunPoint(ctx) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0]), 3));
  const sunLum = (10 ** (-0.4 * (4.83 - 2.6))) * TEN_PC_LY_SQ;

  const uniforms = {
    uPx: ctx.uPx,
    uGain: { value: 1 },
    uFloor: { value: 0 },
    uOpacity: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uPx, uGain, uFloor, uOpacity;
      out vec3 vColor;
      out float vCore;
      ${COMMON}${COLOR}${STAR}
      void main() {
        float d2 = dot(cameraPosition, cameraPosition);
        if (uOpacity <= 0.002 || d2 < 0.02) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        vec4 mv = viewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        if (mv.z > -0.02) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        gl_Position = projectionMatrix * mv;
        float flux = max((${sunLum.toFixed(4)} / max(d2, 0.05)) * uGain, uFloor);
        float fSize = flux / (1.0 + flux * 0.05);
        gl_PointSize = starSize(fSize, uPx, vCore);
        vCore *= uOpacity * (1.0 + 1.1 * log(1.0 + max(flux - 8.0, 0.0) * 0.12));
        vColor = blackbody(5778.0, 1.45);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vColor;
      in float vCore;
      out vec4 o;
      ${STAR}
      void main() {
        float s = starShape(gl_PointCoord, vCore);
        if (s < 1e-4) discard;
        o = vec4(vColor * s, 1.0);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  ctx.own(geo, mat);
  return { points, uniforms };
}

export async function create(ctx) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(44, 1, 0.05, 16000);
  const target = new THREE.Vector3();

  const stars = await ctx.stars();
  const n = stars.count;

  // Convert all 60,000 star positions once from equatorial J2000 into scene coordinates (light-years).
  const scenePos = new Float32Array(n * 3);
  const e = EQUATORIAL_TO_SCENE.elements;
  for (let i = 0; i < n; i++) {
    const x = stars.x[i], y = stars.y[i], z = stars.z[i];
    scenePos[i * 3] = e[0] * x + e[4] * y + e[8] * z;
    scenePos[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z;
    scenePos[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z;
  }
  const starPosAt = (i, out = new THREE.Vector3()) => out.set(scenePos[i * 3], scenePos[i * 3 + 1], scenePos[i * 3 + 2]);

  // Index named and near lists by star catalogue index.
  const namedByIdx = new Map(stars.named.map((entry) => [entry.i, entry]));
  const nearByIdx = new Map(stars.near.map((entry) => [entry.i, entry]));
  const namedByName = new Map(stars.named.map((entry) => [entry.n, entry]));

  // Locate Orion's 7 main anchor stars from the catalogue (never hard-coded positions).
  const orionMain = ORION_ANCHOR_NAMES.map(([id, name]) => {
    const entry = namedByName.get(name);
    const idx = entry.i;
    const pos = starPosAt(idx);
    return { id, name, idx, pos, dist: pos.length(), teff: stars.teff[idx] };
  });
  const orionMainById = Object.fromEntries(orionMain.map((s) => [s.id, s]));

  // Mark Orion stars for gentle luminosity emphasis when viewed from the side.
  const orionWeights = new Float32Array(n);
  const oriLines = stars.constellations.Ori.lines;
  for (const [a, b] of oriLines) {
    orionWeights[a] = Math.max(orionWeights[a], 0.45);
    orionWeights[b] = Math.max(orionWeights[b], 0.45);
  }
  for (const s of orionMain) orionWeights[s.idx] = 1.0;

  // Compute Orion's local orthonormal frame dynamically from the catalogue.
  const oriFwd = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  for (const s of orionMain) oriFwd.add(tmp.copy(s.pos).normalize());
  oriFwd.normalize();
  const oriRight = new THREE.Vector3().crossVectors(oriFwd, UP).normalize();
  const oriUp = new THREE.Vector3().crossVectors(oriRight, oriFwd).normalize();

  // Compute angular center of Orion's hourglass + figure so Orion fills ~60% of frame height upright.
  let mainMinY = Infinity, mainMaxY = -Infinity, mainMinX = Infinity, mainMaxX = -Infinity;
  for (const s of orionMain) {
    tmp.copy(s.pos).normalize();
    const dz = tmp.dot(oriFwd);
    const tx = tmp.dot(oriRight) / dz;
    const ty = tmp.dot(oriUp) / dz;
    mainMinX = Math.min(mainMinX, tx); mainMaxX = Math.max(mainMaxX, tx);
    mainMinY = Math.min(mainMinY, ty); mainMaxY = Math.max(mainMaxY, ty);
  }
  const figCenterTanX = (mainMinX + mainMaxX) * 0.45;
  const figCenterTanY = (mainMinY + mainMaxY) * 0.5 + 0.062; // includes Meissa & raised club with clean top margin
  const oriAimDir = new THREE.Vector3()
    .copy(oriFwd)
    .addScaledVector(oriRight, figCenterTanX)
    .addScaledVector(oriUp, figCenterTanY)
    .normalize();
  // Frame Orion upright so the full figure sits cleanly inside ~62% of frame height with headroom.
  const bodySpanY = mainMaxY - mainMinY;
  const oriFov = clamp((2 * Math.atan((bodySpanY * 1.62) / 1.15)) * (180 / Math.PI), 41, 46);

  // Measure actual 3D extent of Orion's 7 main stars along oriFwd (adapts automatically to updated catalogue distances).
  let maxOrionFwd = 0;
  for (const s of orionMain) maxOrionFwd = Math.max(maxOrionFwd, s.pos.dot(oriFwd));
  const orionMidFwd = maxOrionFwd * 0.50;
  const orionMidPoint = new THREE.Vector3().copy(oriFwd).multiplyScalar(orionMidFwd).addScaledVector(oriUp, -10);

  // Diffuse Milky Way dome using the real sky map (falls back cleanly if manifest is absent).
  const milkyDome = await createMilkyDome(ctx, { useMap: true, milky: 0.9 });
  scene.add(milkyDome.mesh);

  // One Points object with all 60,000 real stars.
  const starField = buildStarField(ctx, stars, scenePos, orionWeights);
  scene.add(starField.points);

  // The Sun at the origin.
  const sunPoint = buildSunPoint(ctx);
  scene.add(sunPoint.points);

  // Shared real-disc star (surface granulation, limb darkening, corona) for 'you' close-up at p = 0.8..1.
  const closeStar = createStar(ctx, { radius: 0.02, teff: 3600, activity: 0.4, giant: 0, gain: 2.6, corona: 0.85, seed: 11 });
  closeStar.group.visible = false;
  scene.add(closeStar.group);

  // --- Constellation lines: Orion (drawn progressively from Belt -> Hourglass -> Arms/Shield) ---
  const mainSet = new Set(orionMain.map((s) => s.idx));
  const beltSet = new Set([orionMainById.alnitak.idx, orionMainById.alnilam.idx, orionMainById.mintaka.idx]);
  const orionMainLines = [];
  const orionLimbLines = [];
  oriLines.forEach(([a, b], idx) => {
    const bothBelt = beltSet.has(a) && beltSet.has(b);
    const bothMain = mainSet.has(a) && mainSet.has(b);
    const oneMain = mainSet.has(a) || mainSet.has(b);
    // Progressive draw order: Belt first, main hourglass next, limbs/bow last.
    const order = bothBelt ? 0.02 + (idx % 3) * 0.04
      : bothMain ? 0.16 + (idx / oriLines.length) * 0.28
      : oneMain ? 0.45 + (idx / oriLines.length) * 0.28
      : 0.64 + (idx / oriLines.length) * 0.34;
    const segObj = {
      a: [scenePos[a * 3], scenePos[a * 3 + 1], scenePos[a * 3 + 2]],
      b: [scenePos[b * 3], scenePos[b * 3 + 1], scenePos[b * 3 + 2]],
      color: bothMain ? [0.80, 0.87, 1.0] : [0.68, 0.77, 0.94],
      width: bothMain ? 1.05 : 0.78,
      alpha: bothMain ? 0.52 : 0.28,
      order: clamp(order, 0, 1),
    };
    if (bothMain) orionMainLines.push(segObj);
    else orionLimbLines.push(segObj);
  });
  const orionFigure = createLineSet(ctx, orionMainLines, { width: 1.05, endGap: 10, revealSpan: 0.28, renderOrder: 5 });
  const orionLimbs = createLineSet(ctx, orionLimbLines, { width: 0.78, endGap: 9, revealSpan: 0.28, renderOrder: 4 });
  scene.add(orionFigure.mesh, orionLimbs.mesh);

  // --- Faint nearby constellations around Orion ---
  const otherSegments = [];
  for (const [code, data] of Object.entries(stars.constellations)) {
    if (code === 'Ori' || !NEARBY_CONSTELLATIONS.has(code)) continue;
    for (const [a, b] of data.lines) {
      otherSegments.push({
        a: [scenePos[a * 3], scenePos[a * 3 + 1], scenePos[a * 3 + 2]],
        b: [scenePos[b * 3], scenePos[b * 3 + 1], scenePos[b * 3 + 2]],
        color: [0.64, 0.74, 0.92],
        width: 0.72,
        alpha: 0.085,
        order: 0,
      });
    }
  }
  const nearbyFigures = createLineSet(ctx, otherSegments, { width: 0.72, endGap: 10, revealSpan: 0, renderOrder: 4 });
  scene.add(nearbyFigures.mesh);

  // --- Sun-to-Orion distance threads + 100 light-year perpendicular ticks ---
  const threadSegments = orionMain.map((s) => {
    const col = blackbodyJS(s.teff, 1.0);
    return {
      a: [0, 0, 0],
      b: [s.pos.x, s.pos.y, s.pos.z],
      // Warm champagne-gold tint so Sun-to-star distance rays read distinctly from cool-white constellation lines.
      color: [lerp(1.0, col[0], 0.26), lerp(0.84, col[1], 0.26), lerp(0.58, col[2], 0.26)],
      width: 0.85,
      alpha: 0.34,
      order: 0,
      gapMask: 0.7,
    };
  });
  const orionThreads = createLineSet(ctx, threadSegments, { width: 0.85, endGap: 8, revealSpan: 0, renderOrder: 5 });
  scene.add(orionThreads.mesh);

  const tickItems = [];
  for (const s of orionMain) {
    const dir = s.pos.clone().normalize();
    const col = blackbodyJS(s.teff, 0.9);
    const tint = [lerp(1.0, col[0], 0.2), lerp(0.86, col[1], 0.2), lerp(0.62, col[2], 0.2)];
    for (let d = 100; d < s.dist - 22; d += 100) {
      const major = d % 500 === 0;
      tickItems.push({
        pos: [dir.x * d, dir.y * d, dir.z * d],
        dir: [dir.x, dir.y, dir.z],
        halfLen: major ? 9.0 : 5.2,
        width: major ? 1.4 : 1.05,
        alpha: major ? 0.95 : 0.62,
        t: d / s.dist,
        color: tint,
      });
    }
  }
  const orionTicks = createTickSet(ctx, tickItems, { renderOrder: 6 });
  scene.add(orionTicks.mesh);

  // --- 'you' shot: single glowing thread from Sun to chosen star + breathing reticle ring ---
  const youThread = createLineSet(ctx, [{
    a: [0, 0, 0],
    b: [0, 0, -19],
    color: [0.95, 0.90, 0.80],
    width: 1.15,
    alpha: 0.46,
    order: 0,
    gapMask: 0.4,
  }], { width: 1.15, endGap: 6, revealSpan: 0, renderOrder: 6 });
  scene.add(youThread.mesh);

  const starRing = createStarRing(ctx, { renderOrder: 7 });
  scene.add(starRing.mesh);

  // --- Choose default star for 'you': star nearest to 19 light-years in stars.near ---
  let defaultStarIdx = stars.near[0]?.i ?? 0;
  let bestDelta = Infinity;
  for (const s of stars.near) {
    const delta = Math.abs(s.ly - 19);
    if (delta < bestDelta) { bestDelta = delta; defaultStarIdx = s.i; }
  }

  let targetStarIdx = defaultStarIdx;
  const fromDir = starPosAt(defaultStarIdx).normalize();
  const toDir = fromDir.clone();
  const curDir = fromDir.clone();
  let fromDist = starPosAt(defaultStarIdx).length();
  let toDist = fromDist;
  let curDist = fromDist;
  let fromTeff = stars.teff[defaultStarIdx];
  let toTeff = fromTeff;
  let curTeff = fromTeff;
  let starAnim = 1; // 0 -> 1 smooth spherical transition on setStar()
  const curStarPos = new THREE.Vector3().copy(curDir).multiplyScalar(curDist);

  // Precomputed smooth camera arc waypoints for 'orion' (all scaled to real catalogue maxOrionFwd).
  // Swinging toward +oriRight places the Sun on the left and Orion stretching rightwards (250 -> 1,260 ly).
  const pt = (f, r, u) => new THREE.Vector3()
    .addScaledVector(oriFwd, f)
    .addScaledVector(oriRight, r)
    .addScaledVector(oriUp, u);

  const sideDist = maxOrionFwd * 1.24;
  const sideUp = maxOrionFwd * 0.14;
  const sidePos = pt(orionMidFwd * 0.64, sideDist, sideUp);
  const cloudPos = pt(-750, 2720, 1180); // ~3,060 ly from Sun: frames the 60,000-star cloud generously

  const orionPosCurve = new THREE.CatmullRomCurve3([
    pt(0, 0, 0),
    pt(-orionMidFwd * 0.16, sideDist * 0.78, sideUp * 0.52),
    sidePos,
    pt(orionMidFwd * 0.12, sideDist * 1.48, sideUp * 2.4),
    cloudPos,
  ], false, 'centripetal');

  // Helper vectors reused every frame (zero per-frame allocations).
  const vLook = new THREE.Vector3();
  const vU = new THREE.Vector3();
  const vR = new THREE.Vector3();
  const vV = new THREE.Vector3();
  const qSlerpA = new THREE.Quaternion();
  const qSlerpB = new THREE.Quaternion();
  const Z_AXIS = new THREE.Vector3(0, 0, 1);

  const look = { exposure: 1.05, bloom: 0.62, spread: 0.74, vignette: 0.24, saturation: 1.08, grain: 0.014 };

  function syncYouThread() {
    const col = blackbodyJS(curTeff, 1.2);
    youThread.updateSegment(0, {
      a: [0, 0, 0],
      b: [curStarPos.x, curStarPos.y, curStarPos.z],
      color: [lerp(0.86, col[0], 0.45), lerp(0.88, col[1], 0.45), lerp(0.92, col[2], 0.45)],
      width: 1.15,
      alpha: 0.48,
      order: 0,
      gapMask: 0.35,
    });
    youThread.uniforms.uPulseColor.value.set(
      lerp(1.0, col[0], 0.35),
      lerp(0.96, col[1], 0.35),
      lerp(0.88, col[2], 0.35),
    );
    starRing.uniforms.uCenter.value.copy(curStarPos);
    starRing.uniforms.uColor.value.set(
      lerp(0.95, col[0], 0.45),
      lerp(0.94, col[1], 0.45),
      lerp(0.90, col[2], 0.45),
    );
  }
  syncYouThread();

  function setStar(index) {
    const idx = clamp(Math.round(Number(index)), 0, n - 1);
    if (Number.isNaN(idx) || idx === targetStarIdx) return;
    // Start smoothly from the current animated state so rapid changes never snap.
    fromDir.copy(curDir);
    fromDist = curDist;
    fromTeff = curTeff;
    targetStarIdx = idx;
    starPosAt(idx, toDir);
    toDist = Math.max(toDir.length(), 1e-3);
    toDir.divideScalar(toDist);
    toTeff = stars.teff[idx];
    starAnim = 0;
  }

  function starInfo(index = targetStarIdx) {
    const idx = clamp(Math.round(Number(index)), 0, n - 1);
    const named = namedByIdx.get(idx);
    const near = nearByIdx.get(idx);
    const dist = Math.hypot(stars.x[idx], stars.y[idx], stars.z[idx]);
    const appMag = stars.absMag[idx] + 5 * Math.log10(Math.max(dist, 0.01) / TEN_PC_LY);
    return {
      label: named?.n ?? near?.l ?? `HIP/HYG #${idx}`,
      constellation: named?.c ?? near?.c ?? '',
      ly: Math.round(dist * 100) / 100,
      mag: Math.round(appMag * 100) / 100,
      teff: Math.round(stars.teff[idx]),
    };
  }

  function updateRes(frame) {
    const rw = frame.width * ctx.uPx.value;
    const rh = frame.height * ctx.uPx.value;
    orionFigure.uniforms.uRes.value.set(rw, rh);
    orionLimbs.uniforms.uRes.value.set(rw, rh);
    nearbyFigures.uniforms.uRes.value.set(rw, rh);
    orionThreads.uniforms.uRes.value.set(rw, rh);
    orionTicks.uniforms.uRes.value.set(rw, rh);
    youThread.uniforms.uRes.value.set(rw, rh);
    starRing.uniforms.uRes.value.set(rw, rh);
  }

  function updateOrion(frame) {
    const { p } = frame;
    camera.near = p < 0.28 ? 0.1 : 1.0;
    camera.far = 16000;

    // Hide 'you' elements cleanly.
    youThread.mesh.visible = false;
    starRing.mesh.visible = false;
    closeStar.group.visible = false;
    orionFigure.mesh.visible = true;
    orionLimbs.mesh.visible = true;
    nearbyFigures.mesh.visible = true;
    orionThreads.mesh.visible = true;
    orionTicks.mesh.visible = true;

    // 0 -> 0.25: camera rests at the Sun facing Orion upright.
    // 0.25 -> 0.80: wide sideways arc around Orion (spline u: 0 -> 0.50).
    // 0.80 -> 1.00: pull back into the 60,000-star cloud around the Sun (spline u: 0.50 -> 1.0).
    const leaveT = smoother(seg(p, 0.25, 0.80));
    const pullT = smoother(seg(p, 0.80, 1.0));
    const splineU = leaveT * 0.5 + pullT * 0.5;
    orionPosCurve.getPoint(splineU, camera.position);

    // Look point: Orion's upright angular center from Earth -> Orion's 3D centroid -> Sun at the heart of the cloud.
    // Bias slightly back toward the Sun mid-arc so the Sun never clips off the left edge at p = 0.45.
    const aimFromSun = tmp.copy(oriAimDir).multiplyScalar(orionMidFwd * 0.86);
    vLook.copy(aimFromSun).lerp(orionMidPoint, smooth(seg(p, 0.30, 0.72))).lerp(ORIGIN, pullT);

    // In portrait, step back slightly during the wide side view so Sun (left) and Belt (right) both fit cleanly.
    const portraitScale = frame.portrait ? 1 + 0.95 * smooth(seg(p, 0.26, 0.5)) * (1 - pullT) : 1;
    if (portraitScale > 1.001) {
      camera.position.sub(vLook).multiplyScalar(portraitScale).add(vLook);
    }

    // Orbit target: Sun while standing at the Sun (rotates panorama in place), then Orion's middle, then Sun for the cloud.
    const tgtToOrion = smooth(seg(p, 0.26, 0.48));
    target.copy(ORIGIN).lerp(orionMidPoint, tgtToOrion).lerp(ORIGIN, pullT);

    camera.up.copy(UP);
    camera.lookAt(vLook);
    camera.userData.fov = lerp(oriFov, 44, leaveT) + pullT * 4;

    // Progressive Orion constellation lines (draw cleanly over 0.02 -> 0.22, stay attached as it breaks, fade at 0.82 -> 0.94).
    const figReveal = smooth(seg(p, 0.015, 0.22));
    const figFadeOut = 1 - smooth(seg(p, 0.82, 0.94));
    orionFigure.uniforms.uReveal.value = figReveal;
    orionFigure.uniforms.uOpacity.value = figFadeOut * lerp(0.95, 0.72, leaveT);
    orionFigure.uniforms.uNear.value = camera.near;

    // Keep Orion's outer arms/bow subtle once viewed sideways so they don't compete with the distance threads & ticks.
    orionLimbs.uniforms.uReveal.value = figReveal;
    orionLimbs.uniforms.uOpacity.value = figFadeOut * lerp(0.92, 0.10, smooth(seg(p, 0.30, 0.58)));
    orionLimbs.uniforms.uNear.value = camera.near;

    // Nearby constellations very faint while at the Sun, fading smoothly as we step sideways.
    const nearAlpha = smooth(seg(p, 0.08, 0.24)) * (1 - smooth(seg(p, 0.26, 0.42)));
    nearbyFigures.uniforms.uOpacity.value = nearAlpha;
    nearbyFigures.uniforms.uNear.value = camera.near;

    // Distance threads from Sun to Orion's 7 main stars + 100-ly perpendicular ticks.
    const threadRev = smoother(seg(p, 0.30, 0.56));
    const threadFade = smooth(seg(p, 0.28, 0.36)) * (1 - smooth(seg(p, 0.81, 0.92)));
    orionThreads.uniforms.uReveal.value = threadRev;
    orionThreads.uniforms.uOpacity.value = threadFade;
    orionThreads.uniforms.uNear.value = camera.near;

    orionTicks.uniforms.uReveal.value = threadRev;
    orionTicks.uniforms.uOpacity.value = threadFade * smooth(seg(p, 0.34, 0.48));
    orionTicks.uniforms.uNear.value = camera.near;

    // Camera photographic exposure adapts smoothly as we pull 3,060 ly back so the 60,000-star cloud shines richly.
    const camDist = camera.position.length();
    const distScale = 2.5 + 52.0 * ((camDist / 3060) ** 1.72);
    starField.uniforms.uGain.value = distScale;
    starField.uniforms.uOrionBoost.value = smooth(seg(p, 0.28, 0.48)) * (1 - smooth(seg(p, 0.82, 0.94))) * 2.2;
    starField.uniforms.uChosenIdx.value = -1;
    starField.uniforms.uChosenBoost.value = 0;
    starField.uniforms.uChosenDim.value = 0;

    // Sun golden pinpoint fades in cleanly once we leave the origin.
    sunPoint.uniforms.uOpacity.value = smooth(seg(p, 0.26, 0.34));
    sunPoint.uniforms.uGain.value = distScale;
    sunPoint.uniforms.uFloor.value = lerp(2.2, 4.5, smooth(seg(p, 0.35, 0.95)));

    milkyDome.uniforms.uMilky.value = lerp(1.0, 0.72, pullT);
    look.exposure = lerp(1.06, 1.05, pullT);
    look.bloom = lerp(0.62, 0.58, pullT);
  }

  function updateYou(frame) {
    const { p, time, dt, reduced } = frame;

    // Smooth spherical animation when setStar(index) changes the target star.
    if (starAnim < 1) {
      if (reduced || dt <= 0) {
        starAnim = 1;
      } else {
        starAnim = Math.min(1, starAnim + dt / 0.42);
      }
      const k = smoother(starAnim);
      qSlerpA.setFromUnitVectors(Z_AXIS, fromDir);
      qSlerpB.setFromUnitVectors(Z_AXIS, toDir);
      qSlerpA.slerp(qSlerpB, k);
      curDir.copy(Z_AXIS).applyQuaternion(qSlerpA).normalize();
      curDist = lerp(fromDist, toDist, k);
      curTeff = lerp(fromTeff, toTeff, k);
      curStarPos.copy(curDir).multiplyScalar(curDist);
      syncYouThread();
    }

    // Hide Orion overlays.
    orionFigure.mesh.visible = false;
    orionLimbs.mesh.visible = false;
    nearbyFigures.mesh.visible = false;
    orionThreads.mesh.visible = false;
    orionTicks.mesh.visible = false;
    youThread.mesh.visible = true;
    starRing.mesh.visible = true;

    // Local orthonormal basis along the ray from Sun to chosen star.
    vU.copy(curDir);
    const refUp = Math.abs(vU.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : UP;
    vR.crossVectors(vU, refUp).normalize();
    vV.crossVectors(vR, vU).normalize();

    // Close-approach orbit radius around the star: scales sensibly from 4 ly to 100+ ly.
    const stopR = clamp(curDist * 0.055, 0.24, 1.4);
    camera.near = Math.min(0.02, stopR * 0.015);
    camera.far = 16000;

    // Camera flight:
    // p = 0: at the Sun looking straight at the chosen star.
    // 0 -> 0.80: follow the bright pulse of light along the thread to the star, neighbours passing with true parallax.
    // 0.62 -> 0.95: curve smoothly around and slightly past the star, looking back past it toward the distant Sun.
    const travel = smooth(seg(p, 0.0, 0.80));
    const swing = smoother(seg(p, 0.62, 0.95));
    const settle = smooth(seg(p, 0.80, 1.0));

    // Along-ray coordinate: 0 at Sun -> curDist + 1.15 * stopR (just past the star so the Sun lies behind it!).
    const along = lerp(0, curDist - stopR * 0.35, travel) + swing * (stopR * 1.50);
    // Lateral arc: gentle parallax curve mid-flight, settling to 0.32 * stopR so Sun & star sit ~13 deg apart on screen.
    const midSide = Math.sin(travel * Math.PI) * clamp(curDist * 0.055, 0.35, 3.2);
    const endSide = stopR * 0.32;
    const endUp = stopR * 0.11;
    // On the way, the camera keeps the line away from the words: it comes from the lower right, or from the left on a phone.
    // It then goes round the star at a distance, not through it.
    const around = 0.6 * stopR * Math.exp(-(((along - curDist) / (0.45 * stopR)) ** 2)) * swing;
    const side = lerp(midSide * (frame.portrait ? 1 : -0.3), endSide, swing) + around;
    const vert = lerp(midSide * (frame.portrait ? 0.22 : 0.9), endUp, swing);

    camera.position
      .copy(vU).multiplyScalar(along)
      .addScaledVector(vR, side)
      .addScaledVector(vV, vert);

    // Look point: straight at the star during approach, then subtly biased between the star and the distant Sun so both frame cleanly.
    const lookBackShift = swing * stopR * 0.16;
    vLook.copy(curStarPos).addScaledVector(vU, -lookBackShift);
    camera.up.copy(UP);
    camera.lookAt(vLook);
    camera.userData.fov = lerp(42, 46, Math.sin(travel * Math.PI) * 0.55) - settle * 2;

    // Orbit target: Sun at p = 0, glides to the chosen star so dragging at arrival orbits smoothly around your star.
    target.copy(ORIGIN).lerp(curStarPos, smooth(seg(p, 0.12, 0.78)));

    // Fine breathing ring around the chosen star at p = 0 (fades out gently as travel begins).
    const breath = reduced ? 0 : Math.sin(time * 1.35);
    starRing.uniforms.uRadius.value = 21 + breath * 2.2;
    starRing.uniforms.uThickness.value = 0.92;
    starRing.uniforms.uOpacity.value = (1 - smooth(seg(p, 0.02, 0.16))) * (0.56 + 0.12 * breath);

    // Light thread + bright pulse of light leading the camera ahead along 0 -> 0.8.
    const threadAlpha = smooth(seg(p, 0.0, 0.05)) * lerp(0.88, 0.36, settle);
    youThread.uniforms.uOpacity.value = threadAlpha;
    youThread.uniforms.uReveal.value = smooth(seg(p, 0.0, 0.10));
    youThread.uniforms.uEndGap.value = lerp(6, 20, settle);
    youThread.uniforms.uNear.value = camera.near;

    const camFrac = clamp(along / Math.max(curDist, 1e-3), 0, 1);
    const pulseT = clamp(Math.max(travel * 0.90 + 0.09, camFrac + 0.07), 0.04, 0.99);
    const pulseFade = smooth(seg(p, 0.0, 0.04)) * (1 - smooth(seg(p, 0.72, 0.84)));
    youThread.uniforms.uPulse.value.set(pulseT, 0.042, 5.2 * pulseFade, pulseFade > 0.005 ? 1 : 0);

    // Small real photosphere disc via shared/star.js when stopping near the star (0.74 -> 1.0).
    const closeFade = smooth(seg(p, 0.74, 0.88));
    closeStar.group.visible = closeFade > 0.002;
    if (closeStar.group.visible) {
      closeStar.group.position.copy(curStarPos);
      // Small luminous real star disc (~18-24 px diameter) with true blackbody colour & soft corona.
      const discR = stopR * 0.0155 * (0.45 + 0.55 * closeFade);
      closeStar.set({
        radius: discR,
        teff: curTeff,
        activity: curTeff < 7500 ? 0.45 : 0.1,
        giant: 0,
        gain: 2.9 * closeFade,
        corona: 0.95 * closeFade,
      });
      closeStar.update({ time: reduced ? 0 : time });
    }

    // Starfield settings: guarantee chosen star (often a faint M-dwarf) sparkles inside the reticle from Earth,
    // and crossfade cleanly into the close-up disc on arrival.
    starField.uniforms.uGain.value = 2.5;
    starField.uniforms.uOrionBoost.value = 0;
    starField.uniforms.uChosenIdx.value = targetStarIdx;
    starField.uniforms.uChosenBoost.value = lerp(2.2, 10.0, travel);
    starField.uniforms.uChosenDim.value = closeFade * 0.85;

    // Sun stays visible as a crisp golden dot far behind at p = 0.8..1.
    sunPoint.uniforms.uOpacity.value = smooth(seg(p, 0.08, 0.20));
    sunPoint.uniforms.uGain.value = 2.5;
    sunPoint.uniforms.uFloor.value = lerp(0.6, 2.2, swing);

    milkyDome.uniforms.uMilky.value = 0.88;
    look.exposure = 1.05;
    look.bloom = 0.64;
  }

  return {
    scene,
    camera,
    target,
    shots: ['orion', 'you'],
    msaa: false,
    look,
    setStar,
    starInfo,
    update(frame) {
      updateRes(frame);
      if (frame.shot === 'you') updateYou(frame);
      else updateOrion(frame);
    },
    dispose() {
      closeStar.dispose();
    },
    anchors(frame) {
      const { shot, p, portrait } = frame;
      if (shot === 'you') {
        return [
          { id: 'sun', at: ORIGIN, show: smooth(seg(p, 0.74, 0.90)) },
          { id: 'star', at: curStarPos, show: 1 - pulse(p, 0.71, 0.74, 0.79, 0.84) }, // the view turns too fast for words there
        ];
      }
      const fadeEnd = 1 - smooth(seg(p, 0.83, 0.93));
      const heroShow = smooth(seg(p, 0.04, 0.14)) * fadeEnd;
      const detailShow = smooth(seg(p, 0.18, 0.34)) * fadeEnd;
      const tight = portrait ? smooth(seg(p, 0.42, 0.47)) : 0; // on a phone, once the figure is torn: only the names the text speaks of, and the Belt from below
      return [
        { id: 'sun', at: ORIGIN, show: smooth(seg(p, 0.28, 0.42)) },
        { id: 'betelgeuse', at: orionMainById.betelgeuse.pos, show: heroShow },
        { id: 'rigel', at: orionMainById.rigel.pos, show: heroShow },
        { id: 'bellatrix', at: orionMainById.bellatrix.pos, show: detailShow },
        { id: 'alnilam', at: orionMainById.alnilam.pos, show: detailShow * (1 - tight) }, { id: 'belt', at: orionMainById.alnilam.pos, show: detailShow * tight },
        { id: 'alnitak', at: orionMainById.alnitak.pos, show: detailShow },
        { id: 'mintaka', at: orionMainById.mintaka.pos, show: detailShow },
        { id: 'saiph', at: orionMainById.saiph.pos, show: detailShow * (1 - tight) },
      ];
    },
  };
}
