// Restricted N-body worker for Lactée merger scenes.
// Integrates two moving galaxy potentials with Chandrasekhar-like dynamical friction
// and massless tracer stars, packing snapshots into IEEE-754 float16 RGBA arrays.

import { CONFIGS } from './configs.js';

const TAU = Math.PI * 2;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNormal(rnd) {
  return () => {
    const u = Math.max(1e-7, 1 - rnd());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * rnd());
  };
}

function smootherstep(x) {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * t * (t * (t * 6 - 15) + 10);
}

// Fast batched IEEE-754 float32 -> float16 converter using a single scratch buffer.
function packSnapshotHalf(px, py, pz, burst, N, outU16, offset, scratchF32, scratchU32) {
  for (let i = 0; i < N; i++) {
    const k = i * 4;
    scratchF32[k] = px[i];
    scratchF32[k + 1] = py[i];
    scratchF32[k + 2] = pz[i];
    scratchF32[k + 3] = burst[i];
  }
  const len = N * 4;
  for (let i = 0; i < len; i++) {
    const x = scratchU32[i];
    const sign = (x >>> 16) & 0x8000;
    const exp = ((x >>> 23) & 0xff) - 112;
    let mant = x & 0x7fffff;
    if (exp <= 0) {
      if (exp < -10) {
        outU16[offset + i] = sign;
      } else {
        mant = (mant | 0x800000) >>> (1 - exp);
        outU16[offset + i] = sign | ((mant + 0x1000) >>> 13);
      }
    } else if (exp >= 31) {
      outU16[offset + i] = sign | 0x7bff;
    } else {
      outU16[offset + i] = sign | (exp << 10) | ((mant + 0x1000) >>> 13);
    }
  }
}

function discBasis(nRaw) {
  const nl = Math.hypot(nRaw[0], nRaw[1], nRaw[2]) || 1;
  const nx = nRaw[0] / nl, ny = nRaw[1] / nl, nz = nRaw[2] / nl;
  const rx = Math.abs(ny) < 0.9 ? 0 : 1, ry = Math.abs(ny) < 0.9 ? 1 : 0, rz = 0;
  let ux = ry * nz - rz * ny, uy = rz * nx - rx * nz, uz = rx * ny - ry * nx;
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul; uy /= ul; uz /= ul;
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
  return { ux, uy, uz, vx, vy, vz, nx, ny, nz };
}

export function integrateOrbit(cfg) {
  const { duration, snapshots, substeps, galaxies, orbit } = cfg;
  const totalSteps = (snapshots - 1) * substeps;
  const dt = duration / totalSteps;
  const g0 = galaxies[0], g1 = galaxies[1];
  const m0 = g0.massTotal, m1 = g1.massTotal, mTot = m0 + m1;
  const f0 = m1 / mTot, f1 = m0 / mTot;

  let x0 = g0.pos0[0], y0 = g0.pos0[1], z0 = g0.pos0[2];
  let vx0 = g0.vel0[0], vy0 = g0.vel0[1], vz0 = g0.vel0[2];
  let x1 = g1.pos0[0], y1 = g1.pos0[1], z1 = g1.pos0[2];
  let vx1 = g1.vel0[0], vy1 = g1.vel0[1], vz1 = g1.vel0[2];

  const cmx = (m0 * x0 + m1 * x1) / mTot, cmy = (m0 * y0 + m1 * y1) / mTot, cmz = (m0 * z0 + m1 * z1) / mTot;
  const cvx = (m0 * vx0 + m1 * vx1) / mTot, cvy = (m0 * vy0 + m1 * vy1) / mTot, cvz = (m0 * vz0 + m1 * vz1) / mTot;
  x0 -= cmx; y0 -= cmy; z0 -= cmz; x1 -= cmx; y1 -= cmy; z1 -= cmz;
  vx0 -= cvx; vy0 -= cvy; vz0 -= cvz; vx1 -= cvx; vy1 -= cvy; vz1 -= cvz;

  const states = new Array(totalSteps + 1);
  let passedClose = 0;
  let mergedFactor = 0;
  const soft2 = orbit.softening * orbit.softening;
  const hr2 = orbit.haloR * orbit.haloR;
  const rd2 = orbit.dragRadius * orbit.dragRadius;
  const vd2 = orbit.dragVelScale * orbit.dragVelScale;

  function pairAccel(rx, ry, rz, rvx, rvy, rvz, bound1, mergedF) {
    const r2 = rx * rx + ry * ry + rz * rz;
    const rs = r2 + soft2;
    const grav = -(orbit.gPair * (0.4 + 0.6 * bound1) / (rs * Math.sqrt(rs)) + orbit.haloV2 / (r2 + hr2));
    const v2 = rvx * rvx + rvy * rvy + rvz * rvz;
    const vd = 1 + v2 / vd2;
    const coreDrag = orbit.morphToElliptical ? mergedF * 1.45 : 0;
    const drag = -(orbit.dragCoeff / ((r2 + rd2) * Math.sqrt(vd)) + coreDrag);
    return [grav * rx + drag * rvx, grav * ry + drag * rvy, grav * rz + drag * rvz];
  }

  for (let s = 0; s <= totalSteps; s++) {
    const t = s * dt;
    const rx = x1 - x0, ry = y1 - y0, rz = z1 - z0;
    const dist = Math.hypot(rx, ry, rz);

    const dc = dist / (orbit.mergeRadius * 1.65);
    const close = Math.exp(-(dc * dc));
    passedClose += close * dt * 0.45;

    let bound1 = 1.0;
    if (g1.stripRate > 0) {
      const strip = Math.max(0, passedClose - 0.18);
      bound1 = Math.exp(-strip * orbit.stripRate);
    }

    if (orbit.morphToElliptical) {
      const targetMerge = dist < orbit.mergeRadius * 1.4 && passedClose > 1.2 ? 1.0 : 0.0;
      mergedFactor += (targetMerge - mergedFactor) * Math.min(1, dt * 0.65);
    } else {
      mergedFactor = Math.min(1, Math.max(0, (passedClose - 1.1) * 0.45));
    }

    const spiralFade = Math.exp(-Math.max(0, passedClose - 0.05) * 1.9);

    states[s] = {
      t, dist, close, passedClose, bound1, mergedFactor, spiralFade,
      x0, y0, z0, vx0, vy0, vz0,
      x1, y1, z1, vx1, vy1, vz1,
    };

    if (s === totalSteps) break;

    const a = pairAccel(rx, ry, rz, vx1 - vx0, vy1 - vy0, vz1 - vz0, bound1, mergedFactor);
    const hdt = 0.5 * dt;
    vx0 -= f0 * a[0] * hdt; vy0 -= f0 * a[1] * hdt; vz0 -= f0 * a[2] * hdt;
    vx1 += f1 * a[0] * hdt; vy1 += f1 * a[1] * hdt; vz1 += f1 * a[2] * hdt;

    x0 += vx0 * dt; y0 += vy0 * dt; z0 += vz0 * dt;
    x1 += vx1 * dt; y1 += vy1 * dt; z1 += vz1 * dt;

    const a2 = pairAccel(x1 - x0, y1 - y0, z1 - z0, vx1 - vx0, vy1 - vy0, vz1 - vz0, bound1, mergedFactor);
    vx0 -= f0 * a2[0] * hdt; vy0 -= f0 * a2[1] * hdt; vz0 -= f0 * a2[2] * hdt;
    vx1 += f1 * a2[0] * hdt; vy1 += f1 * a2[1] * hdt; vz1 += f1 * a2[2] * hdt;
  }

  return states;
}

function circularKinematics(g, R) {
  const R2 = R * R;
  const ab = g.discA + g.discB;
  const sB = R2 + g.bulgeR * g.bulgeR;
  const sD = R2 + ab * ab;
  const kb = g.bulgeM / (sB * Math.sqrt(sB));
  const kd = g.discM / (sD * Math.sqrt(sD));
  const kh = (g.haloV * g.haloV) / (R2 + g.haloR * g.haloR);
  const vc = Math.sqrt(Math.max(0, R2 * (kb + kd + kh)));
  const nu = Math.sqrt(Math.max(1e-4, kb + (kd * ab) / g.discB + kh));
  return { vc, nu };
}

function computeAllAccel(N, px, py, pz, st, g0, g1, b0, b1, morphEllip, axArr, ayArr, azArr) {
  const x0 = st.x0, y0 = st.y0, z0 = st.z0;
  const x1 = st.x1, y1 = st.y1, z1 = st.z1;
  const bound1 = st.bound1;
  const ell = morphEllip ? st.mergedFactor : 0;

  const disc0 = g0.discM * (1 - ell * 0.85);
  const bulge0 = g0.bulgeM + ell * 0.85 * g0.discM;
  const rb0 = g0.bulgeR + ell * 0.75;
  const rb0_2 = rb0 * rb0;
  const hv0_2 = g0.haloV * g0.haloV;
  const hr0_2 = g0.haloR * g0.haloR;
  const da0 = g0.discA, db0_2 = g0.discB * g0.discB;
  const n0x = b0.nx, n0y = b0.ny, n0z = b0.nz;
  const u0x = b0.ux, u0y = b0.uy, u0z = b0.uz;
  const v0x = b0.vx, v0y = b0.vy, v0z = b0.vz;
  const doDisc0 = disc0 > 0.01;
  const spAmp0 = g0.spiralAmp * st.spiralFade * hv0_2;
  const doSp0 = doDisc0 && spAmp0 > 0.004;
  const spSpin0 = g0.spin, spPitch0 = g0.spiralPitch, spPhase0 = -2 * spSpin0 * g0.spiralOmega * st.t;

  const doG1 = bound1 > 0.01;
  const disc1 = g1.discM * (1 - ell * 0.85) * bound1;
  const bulge1 = (g1.bulgeM + ell * 0.85 * g1.discM) * bound1;
  const rb1 = g1.bulgeR + ell * 0.85;
  const rb1_2 = rb1 * rb1;
  const hv1_2 = g1.haloV * g1.haloV * bound1;
  const hr1_2 = g1.haloR * g1.haloR;
  const da1 = g1.discA, db1_2 = g1.discB * g1.discB;
  const n1x = b1.nx, n1y = b1.ny, n1z = b1.nz;
  const u1x = b1.ux, u1y = b1.uy, u1z = b1.uz;
  const v1x = b1.vx, v1y = b1.vy, v1z = b1.vz;
  const doDisc1 = doG1 && disc1 > 0.01;
  const spAmp1 = g1.spiralAmp * st.spiralFade * hv1_2;
  const doSp1 = doDisc1 && spAmp1 > 0.004;
  const spSpin1 = g1.spin, spPitch1 = g1.spiralPitch, spPhase1 = -2 * spSpin1 * g1.spiralOmega * st.t;

  for (let i = 0; i < N; i++) {
    const x = px[i], y = py[i], z = pz[i];
    let ax = 0, ay = 0, az = 0;

    // --- Galaxy 0 ---
    {
      const dx = x - x0, dy = y - y0, dz = z - z0;
      const r2 = dx * dx + dy * dy + dz * dz;
      const sb = r2 + rb0_2;
      const ks = -(bulge0 / (sb * Math.sqrt(sb)) + hv0_2 / (r2 + hr0_2));
      ax += ks * dx; ay += ks * dy; az += ks * dz;

      if (doDisc0) {
        const zLoc = dx * n0x + dy * n0y + dz * n0z;
        const z2 = zLoc * zLoc;
        const R2 = r2 - z2;
        const B = Math.sqrt(z2 + db0_2);
        const aB = da0 + B;
        const D = (R2 > 0 ? R2 : 0) + aB * aB;
        const kd = -disc0 / (D * Math.sqrt(D));
        const rx = dx - zLoc * n0x, ry = dy - zLoc * n0y, rz = dz - zLoc * n0z;
        const kz = kd * (aB / B) * zLoc;
        ax += kd * rx + kz * n0x;
        ay += kd * ry + kz * n0y;
        az += kd * rz + kz * n0z;

        if (doSp0 && R2 > 0.25 && z2 < 2.2) {
          const uLoc = dx * u0x + dy * u0y + dz * u0z;
          const vLoc = dx * v0x + dy * v0y + dz * v0z;
          const invR2 = 1 / R2;
          const R = Math.sqrt(R2);
          const c2t = (uLoc * uLoc - vLoc * vLoc) * invR2;
          const s2t = (2 * uLoc * vLoc) * invR2;
          const arg = spPhase0 + 2 * spSpin0 * spPitch0 * Math.log(R * 0.6667 + 0.25);
          const ca = Math.cos(arg), sa = Math.sin(arg);
          const cosP = c2t * ca - s2t * sa;
          const sinP = s2t * ca + c2t * sa;
          const dEnv = R2 + 2.2;
          const env = (R2 / (dEnv * Math.sqrt(dEnv))) / (1 + z2 * 1.5);
          const fMag = spAmp0 * env;
          const invR = 1 / R;
          const erx = rx * invR, ery = ry * invR, erz = rz * invR;
          const etx = n0y * erz - n0z * ery, ety = n0z * erx - n0x * erz, etz = n0x * ery - n0y * erx;
          const fR = fMag * cosP * 0.45, fT = fMag * sinP * 0.55;
          ax += fR * erx + fT * etx;
          ay += fR * ery + fT * ety;
          az += fR * erz + fT * etz;
        }
      }
    }

    // --- Galaxy 1 ---
    if (doG1) {
      const dx = x - x1, dy = y - y1, dz = z - z1;
      const r2 = dx * dx + dy * dy + dz * dz;
      const sb = r2 + rb1_2;
      const ks = -(bulge1 / (sb * Math.sqrt(sb)) + hv1_2 / (r2 + hr1_2));
      ax += ks * dx; ay += ks * dy; az += ks * dz;

      if (doDisc1) {
        const zLoc = dx * n1x + dy * n1y + dz * n1z;
        const z2 = zLoc * zLoc;
        const R2 = r2 - z2;
        const B = Math.sqrt(z2 + db1_2);
        const aB = da1 + B;
        const D = (R2 > 0 ? R2 : 0) + aB * aB;
        const kd = -disc1 / (D * Math.sqrt(D));
        const rx = dx - zLoc * n1x, ry = dy - zLoc * n1y, rz = dz - zLoc * n1z;
        const kz = kd * (aB / B) * zLoc;
        ax += kd * rx + kz * n1x;
        ay += kd * ry + kz * n1y;
        az += kd * rz + kz * n1z;

        if (doSp1 && R2 > 0.25 && z2 < 2.2) {
          const uLoc = dx * u1x + dy * u1y + dz * u1z;
          const vLoc = dx * v1x + dy * v1y + dz * v1z;
          const invR2 = 1 / R2;
          const R = Math.sqrt(R2);
          const c2t = (uLoc * uLoc - vLoc * vLoc) * invR2;
          const s2t = (2 * uLoc * vLoc) * invR2;
          const arg = spPhase1 + 2 * spSpin1 * spPitch1 * Math.log(R * 0.6667 + 0.25);
          const ca = Math.cos(arg), sa = Math.sin(arg);
          const cosP = c2t * ca - s2t * sa;
          const sinP = s2t * ca + c2t * sa;
          const dEnv = R2 + 2.6;
          const env = (R2 / (dEnv * Math.sqrt(dEnv))) / (1 + z2 * 1.5);
          const fMag = spAmp1 * env;
          const invR = 1 / R;
          const erx = rx * invR, ery = ry * invR, erz = rz * invR;
          const etx = n1y * erz - n1z * ery, ety = n1z * erx - n1x * erz, etz = n1x * ery - n1y * erx;
          const fR = fMag * cosP * 0.45, fT = fMag * sinP * 0.55;
          ax += fR * erx + fT * etx;
          ay += fR * ery + fT * ety;
          az += fR * erz + fT * etz;
        }
      }
    }

    axArr[i] = ax; ayArr[i] = ay; azArr[i] = az;
  }
}

// Build smooth triaxial Hernquist elliptical + 5 alternating curved NGC 3923-like outer shells
// for phase-mixing Andromeda's final remnant (eliminating box-like caustics and straight edges).
function buildEllipticalTargets(N, rnd, gauss) {
  const tx = new Float32Array(N);
  const ty = new Float32Array(N);
  const tz = new Float32Array(N);
  const tw = new Float32Array(N); // slow angular orbital rate around elliptical spin axis
  const tDelay = new Float32Array(N); // slight per-tracer stagger for organic phase-mixing

  // Elliptical principal frame tilted gently (~22 deg) so the E2/E3 silhouette reads naturally
  const ca = Math.cos(0.38), sa = Math.sin(0.38);
  const cb = Math.cos(0.24), sb = Math.sin(0.24);

  // 5 alternating curved shell arcs at large radii (alternating sides along the merger axis, like NGC 3923 / NGC 474)
  const shellRadii = [4.9, 6.2, 7.6, 9.2, 11.0];
  const shellAngles = [0.68, 0.62, 0.56, 0.50, 0.44]; // half-opening angle of each curved spherical cap

  for (let i = 0; i < N; i++) {
    tDelay[i] = rnd();
    const isShell = rnd() < 0.13;
    let ex, ey, ez, rNorm;

    if (isShell) {
      // Thin curved spherical-cap caustic arc: sharp outer edge, gentle inward skirt
      const sIdx = Math.floor(rnd() * shellRadii.length);
      const R0 = shellRadii[sIdx];
      const side = (sIdx & 1) === 0 ? 1 : -1;
      // Sharp caustic pile-up at R0 with thin crisp outer rim and soft inward skirt (NGC 3923 / NGC 474)
      const dr = Math.pow(rnd(), 3.0) * (0.40 + sIdx * 0.07);
      const r = R0 - dr;
      const halfCone = shellAngles[sIdx];
      const alpha = Math.pow(rnd(), 0.70) * halfCone;
      const az = rnd() * TAU;
      const saA = Math.sin(alpha), caA = Math.cos(alpha);
      // Shell cap oriented along the elliptical's major axis (+/- x), slightly thinner perpendicular to orbital plane
      ex = side * r * caA * 1.08;
      ey = r * saA * Math.cos(az) * 0.78;
      ez = r * saA * Math.sin(az) * 0.62;
      rNorm = r;
      tw[i] = (0.045 + 0.03 * rnd()) * (rnd() < 0.5 ? 1 : -1);
    } else {
      // Smooth triaxial Hernquist / Sérsic profile: M(<r) = r^2 / (r + a)^2 -> r = a * sqrt(u) / (1 - sqrt(u))
      const u = 0.002 + 0.885 * rnd();
      const su = Math.sqrt(u);
      const aScale = 2.05;
      const r = Math.min(11.8, aScale * (su / (1 - su * 0.91)));
      const ct = rnd() * 2 - 1;
      const st = Math.sqrt(Math.max(0, 1 - ct * ct));
      const ph = rnd() * TAU;
      // Smooth E2/E3 triaxial ratios (a : b : c = 1.18 : 0.86 : 0.94)
      ex = r * st * Math.cos(ph) * 1.18;
      ey = r * ct * 0.86;
      ez = r * st * Math.sin(ph) * 0.94;
      rNorm = r;
      tw[i] = (0.16 / (0.65 + r * 0.35)) * (0.6 + 0.8 * rnd());
    }

    // Rotate from elliptical principal axes into world frame
    const x1 = ex * ca - ey * sa;
    const y1 = ex * sa + ey * ca;
    const y2 = y1 * cb - ez * sb;
    const z2 = y1 * sb + ez * cb;

    tx[i] = x1;
    ty[i] = y2;
    tz[i] = z2;
    // Slight radial jitter avoids any concentric shell aliasing
    if (!isShell && rNorm > 0.4) {
      const j = 1 + gauss() * 0.02;
      tx[i] *= j; ty[i] *= j; tz[i] *= j;
    }
  }

  return { tx, ty, tz, tw, tDelay };
}

export function runSimulation(shotId, texW, texH) {
  const cfg = CONFIGS[shotId];
  const N = texW * texH;
  const S = cfg.snapshots;
  const substeps = cfg.substeps;
  const totalSteps = (S - 1) * substeps;
  const dt = cfg.duration / totalSteps;

  const rnd = mulberry32(cfg.seed);
  const gauss = makeNormal(rnd);
  const g0 = cfg.galaxies[0], g1 = cfg.galaxies[1];
  const b0 = discBasis(g0.normal), b1 = discBasis(g1.normal);
  const orbitStates = integrateOrbit(cfg);

  const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N);
  const vx = new Float32Array(N), vy = new Float32Array(N), vz = new Float32Array(N);
  const burst = new Float32Array(N);
  const gasReservoir = new Float32Array(N);

  const meta0 = new Float32Array(N * 4);
  const meta1 = new Float32Array(N * 4);

  const n0Total = Math.round(N * g0.fraction);
  const n1Total = N - n0Total;
  const n0Gas = Math.round(n0Total * g0.gasFrac);
  const n1Gas = Math.round(n1Total * g1.gasFrac);
  const gasCount = n0Gas + n1Gas;

  const n0Bulge = Math.round(n0Total * g0.bulgeFrac);
  const n1Bulge = Math.round(n1Total * g1.bulgeFrac);
  const n0Halo = Math.round(n0Total * g0.haloFrac);
  const n1Halo = Math.round(n1Total * g1.haloFrac);
  const n0Disc = n0Total - n0Gas - n0Bulge - n0Halo;
  const n1Disc = n1Total - n1Gas - n1Bulge - n1Halo;

  const st0 = orbitStates[0];

  // Pre-seed discrete star-forming arm fragment hubs for flocculent young discs (eliminates uniform pink confetti)
  const clumpHubs = [0, 1].map((gi) => {
    const g = gi === 0 ? g0 : g1;
    const hubs = [];
    const count = g.flocculent ? 9 : 14;
    for (let h = 0; h < count; h++) {
      const rNorm = 0.22 + 0.62 * rnd();
      const R = rNorm * g.discRadius;
      const armIdx = g.flocculent ? Math.floor(rnd() * 3) * (2 / 3) : (rnd() < 0.5 ? 0 : 1);
      const baseAngle = armIdx * Math.PI - g.spin * g.spiralPitch * Math.log(R * 0.6667 + 0.25);
      hubs.push({
        R,
        theta: baseAngle + (rnd() - 0.5) * 0.25,
        radW: 0.10 + 0.08 * rnd(),
        angW: 0.24 + 0.22 * rnd(),
        power: 0.55 + 0.45 * Math.pow(rnd(), 1.6),
      });
    }
    return hubs;
  });

  function seedParticle(idx, gi, comp) {
    const g = gi === 0 ? g0 : g1;
    const b = gi === 0 ? b0 : b1;
    const cx = gi === 0 ? st0.x0 : st0.x1;
    const cy = gi === 0 ? st0.y0 : st0.y1;
    const cz = gi === 0 ? st0.z0 : st0.z1;
    const cvx = gi === 0 ? st0.vx0 : st0.vx1;
    const cvy = gi === 0 ? st0.vy0 : st0.vy1;
    const cvz = gi === 0 ? st0.vz0 : st0.vz1;

    let lx = 0, ly = 0, lz = 0;
    let lvx = 0, lvy = 0, lvz = 0;
    let initR = 0, armStr = 0, temp = 0.5, flux = 1.0, dustW = 0.0;

    if (comp === 1) {
      const u = Math.pow(rnd(), 0.72);
      const rc = Math.min(g.bulgeR * 1.45 * (u / (1 - u * 0.72)), g.bulgeR * 3.4);
      const ct = rnd() * 2 - 1, st = Math.sqrt(Math.max(0, 1 - ct * ct)), ph = rnd() * TAU;
      lx = rc * st * Math.cos(ph);
      ly = rc * st * Math.sin(ph);
      lz = rc * ct * 0.72;
      const { vc } = circularKinematics(g, Math.max(0.18, Math.hypot(lx, ly)));
      const sig = vc * 0.52;
      const rxy = Math.hypot(lx, ly) || 1;
      const vrot = vc * 0.28 * g.spin;
      lvx = -vrot * (ly / rxy) + gauss() * sig;
      lvy = vrot * (lx / rxy) + gauss() * sig;
      lvz = gauss() * sig * 0.85;
      initR = Math.min(1, rc / g.discRadius);
      temp = 0.16 + rnd() * 0.24;
      flux = 0.75 + Math.pow(1 - Math.min(1, rc / (g.bulgeR * 2.5)), 1.5) * 1.05;
    } else if (comp === 3) {
      const r = g.discRadius * (0.28 + 0.95 * Math.pow(rnd(), 0.65));
      const ct = rnd() * 2 - 1, st = Math.sqrt(Math.max(0, 1 - ct * ct)), ph = rnd() * TAU;
      lx = r * st * Math.cos(ph);
      ly = r * st * Math.sin(ph);
      lz = r * ct * 0.62;
      const { vc } = circularKinematics(g, Math.max(0.4, Math.hypot(lx, ly)));
      const sig = vc * 0.56;
      const rxy = Math.hypot(lx, ly) || 1;
      const vrot = vc * 0.32 * g.spin;
      lvx = -vrot * (ly / rxy) + gauss() * sig;
      lvy = vrot * (lx / rxy) + gauss() * sig;
      lvz = gauss() * sig * 0.85;
      initR = Math.min(1, r / g.discRadius);
      temp = 0.22 + rnd() * 0.3;
      flux = 0.35 + rnd() * 0.45;
    } else {
      const isFloc = !!g.flocculent;
      let R = 0;
      let theta = 0;

      // For gas/HII tracers in flocculent discs (and some in spirals), cluster tightly around discrete arm fragments
      const hubs = clumpHubs[gi];
      const useHub = comp === 0 && rnd() < (isFloc ? 0.62 : 0.32);

      if (useHub) {
        const hub = hubs[Math.floor(rnd() * hubs.length)];
        R = Math.min(Math.max(hub.R + gauss() * hub.radW * g.discRadius, g.bulgeR * 0.35), g.discRadius * 0.96);
        initR = Math.min(1, R / g.discRadius);
        // Curve along the local spiral arm fragment
        const dPitch = -g.spin * g.spiralPitch * (Math.log(R * 0.6667 + 0.25) - Math.log(hub.R * 0.6667 + 0.25));
        theta = hub.theta + dPitch + gauss() * hub.angW;
        armStr = 0.68 + 0.32 * hub.power;
      } else {
        for (let tries = 0; tries < 6; tries++) {
          const u1 = Math.max(1e-5, rnd()), u2 = Math.max(1e-5, rnd());
          R = -g.scaleR * Math.log(u1 * u2) * (comp === 0 ? 0.96 : 0.92);
          if (R > g.bulgeR * 0.32 && R < g.discRadius * 1.18) break;
        }
        R = Math.min(Math.max(R, g.bulgeR * 0.25), g.discRadius * 1.18);
        initR = Math.min(1, R / g.discRadius);

        const isMainArm = rnd() < (isFloc ? (comp === 0 ? 0.64 : 0.36) : (comp === 0 ? 0.88 : 0.54));
        if (isMainArm) {
          const armCount = isFloc ? 3 : 2;
          const armIdx = isFloc
            ? Math.floor(rnd() * armCount) * (2 / armCount)
            : (rnd() < 0.72 ? (rnd() < 0.5 ? 0 : 1) : (rnd() < 0.5 ? 0.46 : 1.46));
          const baseAngle = armIdx * Math.PI - g.spin * g.spiralPitch * Math.log(R * 0.6667 + 0.25);
          const dustShift = comp === 0 ? -g.spin * 0.14 : 0.0;
          const spread = (isFloc ? 0.34 : (comp === 0 ? 0.15 : 0.36)) * (0.65 + 0.55 * initR);
          theta = baseAngle + dustShift + gauss() * spread;
          const da = (theta - baseAngle) / (isFloc ? 0.40 : 0.34);
          armStr = Math.exp(-(da * da)) * (isFloc ? 0.62 : 1.0);
        } else {
          theta = rnd() * TAU;
          const phase2 = 2 * (theta + g.spin * g.spiralPitch * Math.log(R * 0.6667 + 0.25));
          armStr = isFloc ? (0.18 + 0.22 * rnd()) : (0.24 + 0.32 * (0.5 + 0.5 * Math.cos(phase2)));
        }
      }

      const hz = g.scaleZ * (comp === 0 ? 0.40 : (0.75 + 0.45 * initR));
      lz = gauss() * hz;
      lx = R * Math.cos(theta);
      ly = R * Math.sin(theta);

      const { vc, nu } = circularKinematics(g, R);
      const disp = g.velDisp * (comp === 0 ? 0.42 : (0.75 + 0.65 * Math.exp(-initR * 2.0)));
      const vCirc = vc * (1 - 0.35 * disp * disp);
      const vr = gauss() * vc * disp;
      const vt = g.spin * vCirc + gauss() * vc * disp * 0.7;
      lvx = vr * Math.cos(theta) - vt * Math.sin(theta);
      lvy = vr * Math.sin(theta) + vt * Math.cos(theta);
      lvz = gauss() * Math.min(vc * 0.32, hz * nu * 0.85);

      if (comp === 0) {
        temp = 0.72 + rnd() * 0.28;
        flux = 0.55 + armStr * 0.95;
        dustW = (0.48 + 0.52 * armStr) * (1 - 0.32 * initR);
      } else {
        const young = armStr * (0.35 + 0.65 * initR);
        temp = Math.min(1, Math.max(0.12, 0.24 + young * 0.68 + (rnd() - 0.5) * 0.28));
        flux = (0.4 + 0.6 * armStr) * (0.55 + 0.45 * (1 - initR));
      }
    }

    px[idx] = cx + lx * b.ux + ly * b.vx + lz * b.nx;
    py[idx] = cy + lx * b.uy + ly * b.vy + lz * b.ny;
    pz[idx] = cz + lx * b.uz + ly * b.vz + lz * b.nz;
    vx[idx] = cvx + lvx * b.ux + lvy * b.vx + lvz * b.nx;
    vy[idx] = cvy + lvx * b.uy + lvy * b.vy + lvz * b.ny;
    vz[idx] = cvz + lvx * b.uz + lvy * b.vz + lvz * b.nz;

    gasReservoir[idx] = comp === 0 ? 1.0 : (comp === 2 ? armStr * 0.32 : 0.0);
    burst[idx] = comp === 0 ? armStr * 0.16 : 0.0;

    const uFlux = Math.max(0.015, rnd());
    const powerLaw = Math.min(6.5, 0.26 * Math.pow(uFlux, -0.58));

    const k4 = idx * 4;
    meta0[k4] = gi;
    meta0[k4 + 1] = comp;
    meta0[k4 + 2] = temp;
    meta0[k4 + 3] = flux * powerLaw;

    meta1[k4] = rnd();
    meta1[k4 + 1] = initR;
    meta1[k4 + 2] = armStr;
    meta1[k4 + 3] = dustW;
  }

  let cursor = 0;
  for (let i = 0; i < n0Gas; i++) seedParticle(cursor++, 0, 0);
  for (let i = 0; i < n1Gas; i++) seedParticle(cursor++, 1, 0);

  const rest = [];
  for (let i = 0; i < n0Bulge; i++) rest.push([0, 1]);
  for (let i = 0; i < n1Bulge; i++) rest.push([1, 1]);
  for (let i = 0; i < n0Disc; i++) rest.push([0, 2]);
  for (let i = 0; i < n1Disc; i++) rest.push([1, 2]);
  for (let i = 0; i < n0Halo; i++) rest.push([0, 3]);
  for (let i = 0; i < n1Halo; i++) rest.push([1, 3]);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = rest[i]; rest[i] = rest[j]; rest[j] = tmp;
  }
  for (let i = 0; i < rest.length; i++) seedParticle(cursor++, rest[i][0], rest[i][1]);

  const morphEllip = !!cfg.orbit.morphToElliptical;
  // Precompute triaxial Hernquist + 5 alternating thin curved shells for Andromeda's final relaxation
  const ellipTargets = morphEllip ? buildEllipticalTargets(N, rnd, gauss) : null;
  const rxOut = morphEllip ? new Float32Array(N) : null;
  const ryOut = morphEllip ? new Float32Array(N) : null;
  const rzOut = morphEllip ? new Float32Array(N) : null;

  const snapData = new Uint16Array(S * N * 4);
  const scratchF32 = new Float32Array(N * 4);
  const scratchU32 = new Uint32Array(scratchF32.buffer);
  const centers = new Float32Array(S * 8);
  const diagnostics = new Float32Array(S * 4);
  const swarm = new Float32Array(S * 3); // middle of the stars of galaxy 1 thrown out on the left: its name points there once it is dissolved

  const hdt = 0.5 * dt;
  const axArr = new Float32Array(N), ayArr = new Float32Array(N), azArr = new Float32Array(N);
  const decayActive = Math.exp(-dt * 0.42);
  const decayIdle = Math.exp(-dt * 0.55);

  computeAllAccel(N, px, py, pz, orbitStates[0], g0, g1, b0, b1, morphEllip, axArr, ayArr, azArr);

  function recordSnapshot(snapIdx, st) {
    const pSnap = snapIdx / (S - 1);

    if (morphEllip && pSnap > 0.66) {
      // Phase-mix tracers smoothly into the relaxed triaxial Hernquist elliptical + 5 thin curved shells
      const { tx, ty, tz, tw, tDelay } = ellipTargets;
      const tRel = st.t;
      const cxM = 0.5 * (st.x0 + st.x1), cyM = 0.5 * (st.y0 + st.y1), czM = 0.5 * (st.z0 + st.z1);
      for (let i = 0; i < N; i++) {
        // Stagger onset slightly per tracer so violent relaxation feels organic and fluid
        const startP = 0.66 + tDelay[i] * 0.05;
        const endP = 0.90 + tDelay[i] * 0.05;
        const k = smootherstep((pSnap - startP) / (endP - startP));
        if (k <= 0.0001) {
          rxOut[i] = px[i]; ryOut[i] = py[i]; rzOut[i] = pz[i];
        } else {
          // Gentle slow orbital motion around the elliptical's spin axis so stars keep living motion
          const ang = tw[i] * (tRel - 18.0);
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const gx = tx[i] * ca - tz[i] * sa + cxM;
          const gy = ty[i] + cyM;
          const gz = tx[i] * sa + tz[i] * ca + czM;
          rxOut[i] = px[i] + (gx - px[i]) * k;
          ryOut[i] = py[i] + (gy - py[i]) * k;
          rzOut[i] = pz[i] + (gz - pz[i]) * k;
        }
      }
      packSnapshotHalf(rxOut, ryOut, rzOut, burst, N, snapData, snapIdx * N * 4, scratchF32, scratchU32);
    } else {
      packSnapshotHalf(px, py, pz, burst, N, snapData, snapIdx * N * 4, scratchF32, scratchU32);
    }

    const c = snapIdx * 8;
    centers[c] = st.x0; centers[c + 1] = st.y0; centers[c + 2] = st.z0; centers[c + 3] = 1.0;
    centers[c + 4] = st.x1; centers[c + 5] = st.y1; centers[c + 6] = st.z1; centers[c + 7] = st.bound1;
    const d = snapIdx * 4;
    diagnostics[d] = st.dist; diagnostics[d + 1] = st.close;
    diagnostics[d + 2] = st.mergedFactor; diagnostics[d + 3] = st.passedClose;

    let n = 0, sx = 0, sy = 0, sz = 0;
    for (let i = 0; i < N; i++) {
      const dx = px[i] - st.x0;
      if (meta0[i * 4] !== 1 || dx > -2 || dx < -7) continue;
      n++; sx += px[i]; sy += py[i]; sz += pz[i];
    }
    swarm.set(n ? [sx / n, sy / n, sz / n] : [st.x1, st.y1, st.z1], snapIdx * 3);
  }

  recordSnapshot(0, orbitStates[0]);

  for (let s = 1; s <= totalSteps; s++) {
    const st = orbitStates[s];
    const x0 = st.x0, y0 = st.y0, z0 = st.z0;
    const x1 = st.x1, y1 = st.y1, z1 = st.z1;
    const mx = 0.5 * (x0 + x1), my = 0.5 * (y0 + y1), mz = 0.5 * (z0 + z1);
    const pairClose = st.close;
    const mergedF = st.mergedFactor;
    const shockWeight = 0.25 + 0.75 * pairClose;

    for (let i = 0; i < N; i++) {
      const nvx = vx[i] + axArr[i] * hdt;
      const nvy = vy[i] + ayArr[i] * hdt;
      const nvz = vz[i] + azArr[i] * hdt;
      vx[i] = nvx; vy[i] = nvy; vz[i] = nvz;
      px[i] += nvx * dt; py[i] += nvy * dt; pz[i] += nvz * dt;
    }

    computeAllAccel(N, px, py, pz, st, g0, g1, b0, b1, morphEllip, axArr, ayArr, azArr);

    for (let i = 0; i < N; i++) {
      vx[i] += axArr[i] * hdt;
      vy[i] += ayArr[i] * hdt;
      vz[i] += azArr[i] * hdt;

      const fuel = gasReservoir[i];
      if (fuel > 0.005) {
        const gi = meta0[i * 4];
        const npx = px[i], npy = py[i], npz = pz[i];
        const ox = gi === 0 ? x1 : x0, oy = gi === 0 ? y1 : y0, oz = gi === 0 ? z1 : z0;
        const dOther2 = (npx - ox) * (npx - ox) + (npy - oy) * (npy - oy) + (npz - oz) * (npz - oz);
        const dMid2 = (npx - mx) * (npx - mx) + (npy - my) * (npy - my) + (npz - mz) * (npz - mz);
        const shock = (1.30 / (1 + dOther2 * 0.14) + 0.92 * pairClose / (1 + dMid2 * 0.12)) * shockWeight;
        const ignite = (shock < 1.55 ? shock : 1.55) * fuel;
        const nb = burst[i] * decayActive + ignite * dt * 1.25;
        burst[i] = nb < 1.6 ? nb : 1.6;
        const nf = fuel - (ignite * 0.20 + mergedF * 0.28) * dt;
        gasReservoir[i] = nf > 0 ? nf : 0;
      } else if (burst[i] > 0.001) {
        burst[i] *= decayIdle;
      }
    }

    if ((s % substeps) === 0) {
      recordSnapshot(s / substeps, st);
    }
  }

  return {
    shotId,
    texW,
    texH,
    snapshots: S,
    gasCount,
    snapData,
    meta0,
    meta1,
    centers,
    diagnostics,
    swarm,
  };
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = (e) => {
    const { shotId, texW, texH } = e.data;
    const res = runSimulation(shotId, texW, texH);
    self.postMessage(res, [
      res.snapData.buffer,
      res.meta0.buffer,
      res.meta1.buffer,
      res.centers.buffer,
      res.diagnostics.buffer,
      res.swarm.buffer,
    ]);
  };
}
