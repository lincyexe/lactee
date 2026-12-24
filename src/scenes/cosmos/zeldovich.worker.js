// Web Worker: generates a 64^3 CDM Gaussian random field (n = 0.96, BBKS transfer),
// computes Zel'dovich displacement psi and deformation tensor eigenvalues via a 3D FFT,
// selects the richest multi-filament hub supercluster knot, and builds crisp galaxy
// tracers placed strictly in high-density collapsing structures (none in voids).

const N = 64;
const N2 = N * N;
const N3 = N * N * N;
const TAU = Math.PI * 2;

// Float32 -> IEEE 754 half-float (Uint16)
const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
function toHalf(v) {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  let exp = ((x >>> 23) & 0xff) - 127 + 15;
  let mant = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x800000) >>> (1 - exp);
    return sign | ((mant + 0x1000) >>> 13);
  }
  if (exp >= 31) return sign | 0x7bff;
  return sign | (exp << 10) | ((mant + 0x1000) >>> 13);
}

// Seeded Mulberry32 PRNG + Box-Muller normal
function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let spare = null;
  next.normal = () => {
    if (spare !== null) { const v = spare; spare = null; return v; }
    const u1 = Math.max(1e-12, next()), u2 = next();
    const m = Math.sqrt(-2 * Math.log(u1)), th = TAU * u2;
    spare = m * Math.sin(th);
    return m * Math.cos(th);
  };
  return next;
}

// Precompute radix-2 FFT tables for length N = 64
const BITREV = new Uint16Array(N);
for (let i = 0; i < N; i++) {
  let r = 0, v = i;
  for (let b = 0; b < 6; b++) { r = (r << 1) | (v & 1); v >>= 1; }
  BITREV[i] = r;
}
const COS_FWD = new Float32Array(N / 2);
const SIN_FWD = new Float32Array(N / 2);
for (let i = 0; i < N / 2; i++) {
  const a = -TAU * i / N;
  COS_FWD[i] = Math.cos(a);
  SIN_FWD[i] = Math.sin(a);
}

function fft1d(re, im, dir) {
  for (let i = 0; i < N; i++) {
    const j = BITREV[i];
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sgn = dir > 0 ? -1 : 1;
  for (let len = 2, step = N >> 1; len <= N; len <<= 1, step >>= 1) {
    const half = len >> 1;
    for (let i = 0; i < N; i += len) {
      for (let j = 0, tw = 0; j < half; j++, tw += step) {
        const wr = COS_FWD[tw];
        const wi = sgn * SIN_FWD[tw];
        const k = i + j + half;
        const tr = wr * re[k] - wi * im[k];
        const ti = wr * im[k] + wi * re[k];
        const idx = i + j;
        re[k] = re[idx] - tr;
        im[k] = im[idx] - ti;
        re[idx] += tr;
        im[idx] += ti;
      }
    }
  }
  if (dir > 0) {
    const inv = 1 / N;
    for (let i = 0; i < N; i++) { re[i] *= inv; im[i] *= inv; }
  }
}

const lineRe = new Float32Array(N);
const lineIm = new Float32Array(N);

function fft3d(re, im, dir) {
  for (let z = 0; z < N; z++) {
    const zb = z * N2;
    for (let y = 0; y < N; y++) {
      const off = zb + y * N;
      for (let x = 0; x < N; x++) { lineRe[x] = re[off + x]; lineIm[x] = im[off + x]; }
      fft1d(lineRe, lineIm, dir);
      for (let x = 0; x < N; x++) { re[off + x] = lineRe[x]; im[off + x] = lineIm[x]; }
    }
  }
  for (let z = 0; z < N; z++) {
    const zb = z * N2;
    for (let x = 0; x < N; x++) {
      for (let y = 0; y < N; y++) { const idx = zb + y * N + x; lineRe[y] = re[idx]; lineIm[y] = im[idx]; }
      fft1d(lineRe, lineIm, dir);
      for (let y = 0; y < N; y++) { const idx = zb + y * N + x; re[idx] = lineRe[y]; im[idx] = lineIm[y]; }
    }
  }
  for (let y = 0; y < N; y++) {
    const yb = y * N;
    for (let x = 0; x < N; x++) {
      const base = yb + x;
      for (let z = 0; z < N; z++) { const idx = z * N2 + base; lineRe[z] = re[idx]; lineIm[z] = im[idx]; }
      fft1d(lineRe, lineIm, dir);
      for (let z = 0; z < N; z++) { const idx = z * N2 + base; re[idx] = lineRe[z]; im[idx] = lineIm[z]; }
    }
  }
}

// Closed-form eigenvalues of a 3x3 symmetric matrix: [lam1 >= lam2 >= lam3]
function symEig3(a, b, c, d, e, f, out) {
  const p1 = d * d + e * e + f * f;
  if (p1 < 1e-16) {
    let x = a, y = b, z = c;
    if (x < y) { const t = x; x = y; y = t; }
    if (y < z) { const t = y; y = z; z = t; }
    if (x < y) { const t = x; x = y; y = t; }
    out[0] = x; out[1] = y; out[2] = z;
    return;
  }
  const q = (a + b + c) / 3;
  const aq = a - q, bq = b - q, cq = c - q;
  const p2 = aq * aq + bq * bq + cq * cq + 2 * p1;
  const p = Math.sqrt(p2 / 6);
  const ip = 1 / p;
  const b00 = aq * ip, b11 = bq * ip, b22 = cq * ip;
  const b01 = d * ip, b02 = e * ip, b12 = f * ip;
  const det =
    b00 * (b11 * b22 - b12 * b12) -
    b01 * (b01 * b22 - b12 * b02) +
    b02 * (b01 * b12 - b11 * b02);
  const r = Math.max(-1, Math.min(1, det * 0.5));
  const phi = Math.acos(r) / 3;
  const l1 = q + 2 * p * Math.cos(phi);
  const l3 = q + 2 * p * Math.cos(phi + TAU / 3);
  out[0] = l1;
  out[1] = 3 * q - l1 - l3;
  out[2] = l3;
}

self.onmessage = ({ data }) => {
  const { seed = 137, galaxyCount = 280000 } = data;
  const rng = makeRng(seed);

  // 1. Real-space white noise -> forward 3D FFT for exact Hermitian symmetry
  const dkRe = new Float32Array(N3);
  const dkIm = new Float32Array(N3);
  for (let i = 0; i < N3; i++) dkRe[i] = rng.normal();
  fft3d(dkRe, dkIm, -1);

  // 2. Millennium-scale CDM power spectrum (~450 h^-1 Mpc box):
  // n = 0.96, BBKS transfer (Gamma = 0.21), Truncated Zel'dovich cutoff KS = 11.5
  // Produces dozens of supercluster hubs connected by hundreds of fine multi-scale threads.
  const K_FUND = 0.014;
  const GAMMA = 0.21;
  const KS = 11.5;
  const INV_2KS2 = 0.5 / (KS * KS);

  for (let iz = 0; iz < N; iz++) {
    const kz = iz <= 32 ? iz : iz - N;
    const nyqZ = iz === 32;
    for (let iy = 0; iy < N; iy++) {
      const ky = iy <= 32 ? iy : iy - N;
      const nyqY = iy === 32;
      const base = iz * N2 + iy * N;
      for (let ix = 0; ix < N; ix++) {
        const idx = base + ix;
        const kx = ix <= 32 ? ix : ix - N;
        const k2 = kx * kx + ky * ky + kz * kz;
        if (k2 === 0 || nyqZ || nyqY || ix === 32) {
          dkRe[idx] = 0;
          dkIm[idx] = 0;
          continue;
        }
        const k = Math.sqrt(k2);
        const kPhys = k * K_FUND;
        const q = kPhys / GAMMA;
        const t1 = Math.log(1 + 2.34 * q) / (2.34 * q);
        const t2 = 1 + 3.89 * q + (16.1 * q) ** 2 + (5.46 * q) ** 3 + (6.71 * q) ** 4;
        const T = t1 * Math.pow(t2, -0.25);
        const pk = Math.pow(kPhys, 0.96) * T * T;
        // Softly damp k=1 dipole so the network stays rich and even across the periodic box
        const lowCut = k < 2.2 ? 0.35 + 0.65 * (k / 2.2) : 1.0;
        const amp = Math.sqrt(pk) * Math.exp(-k2 * INV_2KS2) * lowCut;
        dkRe[idx] *= amp;
        dkIm[idx] *= amp;
      }
    }
  }

  // Paired inverse FFTs: (psiX, psiY) and (psiZ, delta)
  const aRe = new Float32Array(N3), aIm = new Float32Array(N3);
  const bRe = new Float32Array(N3), bIm = new Float32Array(N3);

  for (let iz = 0; iz < N; iz++) {
    const kz = iz <= 32 ? iz : iz - N;
    for (let iy = 0; iy < N; iy++) {
      const ky = iy <= 32 ? iy : iy - N;
      const base = iz * N2 + iy * N;
      for (let ix = 0; ix < N; ix++) {
        const idx = base + ix;
        const kx = ix <= 32 ? ix : ix - N;
        const k2 = kx * kx + ky * ky + kz * kz;
        if (k2 === 0) continue;
        const dr = dkRe[idx], di = dkIm[idx];
        const inv = 1 / (TAU * k2);
        aRe[idx] = (-kx * di - ky * dr) * inv;
        aIm[idx] = (kx * dr - ky * di) * inv;
        bRe[idx] = -kz * di * inv - di;
        bIm[idx] = kz * dr * inv + dr;
      }
    }
  }
  fft3d(aRe, aIm, 1);
  fft3d(bRe, bIm, 1);

  // Normalize so RMS(delta) = 1.0
  let sumSq = 0;
  for (let i = 0; i < N3; i++) { const v = bIm[i]; sumSq += v * v; }
  const norm = 1 / Math.sqrt(sumSq / N3);

  const psiX = aRe, psiY = aIm, psiZ = bRe, delta = bIm;
  for (let i = 0; i < N3; i++) {
    psiX[i] *= norm;
    psiY[i] *= norm;
    psiZ[i] *= norm;
    delta[i] *= norm;
  }

  // Deformation tensor T_ij(k) = (k_i k_j / k^2) * delta(k) * norm
  const txx = new Float32Array(N3), tyy = new Float32Array(N3);
  const tzz = new Float32Array(N3), txy = new Float32Array(N3);
  const txz = new Float32Array(N3), tyz = new Float32Array(N3);

  for (let iz = 0; iz < N; iz++) {
    const kz = iz <= 32 ? iz : iz - N;
    for (let iy = 0; iy < N; iy++) {
      const ky = iy <= 32 ? iy : iy - N;
      const base = iz * N2 + iy * N;
      for (let ix = 0; ix < N; ix++) {
        const idx = base + ix;
        const kx = ix <= 32 ? ix : ix - N;
        const k2 = kx * kx + ky * ky + kz * kz;
        if (k2 === 0) continue;
        const s = norm / k2;
        const dr = dkRe[idx] * s, di = dkIm[idx] * s;
        const fxx = kx * kx, fyy = ky * ky, fzz = kz * kz;
        const fxy = kx * ky, fxz = kx * kz, fyz = ky * kz;
        txx[idx] = fxx * dr - fyy * di;
        tyy[idx] = fxx * di + fyy * dr;
        tzz[idx] = fzz * dr - fxy * di;
        txy[idx] = fzz * di + fxy * dr;
        txz[idx] = fxz * dr - fyz * di;
        tyz[idx] = fxz * di + fyz * dr;
      }
    }
  }
  fft3d(txx, tyy, 1);
  fft3d(tzz, txy, 1);
  fft3d(txz, tyz, 1);

  // 3. Pack RGBA16F 3D textures + collect candidate supercluster knots
  const psiHalf = new Uint16Array(N3 * 4);
  const infoHalf = new Uint16Array(N3 * 4);
  const lam1Arr = new Float32Array(N3);
  const lam2Arr = new Float32Array(N3);
  const lam3Arr = new Float32Array(N3);
  const eig = new Float32Array(3);

  const candidates = [];

  for (let iz = 0; iz < N; iz++) {
    for (let iy = 0; iy < N; iy++) {
      const base = iz * N2 + iy * N;
      for (let ix = 0; ix < N; ix++) {
        const idx = base + ix;
        const px = psiX[idx], py = psiY[idx], pz = psiZ[idx];
        const o = idx * 4;
        psiHalf[o] = toHalf(px);
        psiHalf[o + 1] = toHalf(py);
        psiHalf[o + 2] = toHalf(pz);
        psiHalf[o + 3] = toHalf(Math.hypot(px, py, pz));

        symEig3(txx[idx], tyy[idx], tzz[idx], txy[idx], txz[idx], tyz[idx], eig);
        const l1 = eig[0], l2 = eig[1], l3 = eig[2], d = delta[idx];
        lam1Arr[idx] = l1;
        lam2Arr[idx] = l2;
        lam3Arr[idx] = l3;
        infoHalf[o] = toHalf(l1);
        infoHalf[o + 1] = toHalf(l2);
        infoHalf[o + 2] = toHalf(l3);
        infoHalf[o + 3] = toHalf(d);

        if (l3 > 0.48 && d > 2.3) {
          candidates.push({ ix, iy, iz, coreScore: l1 * 0.35 + l2 * 0.75 + l3 * 1.8 + d * 0.35 });
        }
      }
    }
  }

  // Pick the hub supercluster knot with the strongest converging filament network around it
  candidates.sort((a, b) => b.coreScore - a.coreScore);
  const topK = candidates.slice(0, 60);
  let bestHubScore = -1e9;
  let bestI = [32, 32, 32];

  // Sample 26 radial directions at r = 4 and r = 7 grid cells to measure converging filaments
  for (const c of topK) {
    let filArms = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0 && dz === 0) continue;
          const invL = 1 / Math.hypot(dx, dy, dz);
          let arm = 0;
          for (const rad of [4, 7]) {
            const x = (c.ix + Math.round(dx * invL * rad) + N) & 63;
            const y = (c.iy + Math.round(dy * invL * rad) + N) & 63;
            const z = (c.iz + Math.round(dz * invL * rad) + N) & 63;
            const id = z * N2 + y * N + x;
            if (lam2Arr[id] > 0.08 && lam1Arr[id] > 0.35) arm += lam2Arr[id];
          }
          if (arm > 0.35) filArms += arm;
        }
      }
    }
    const hubScore = c.coreScore * 1.1 + filArms * 0.55;
    if (hubScore > bestHubScore) {
      bestHubScore = hubScore;
      bestI = [c.ix, c.iy, c.iz];
    }
  }

  // Average Eulerian position of collapsing voxels around the winning hub knot at late growth D_END = 2.45
  const D_END = 2.45;
  const refQ = [(bestI[0] + 0.5) / N, (bestI[1] + 0.5) / N, (bestI[2] + 0.5) / N];
  let wx = 0, wy = 0, wz = 0, wSum = 0;
  for (let dz = -3; dz <= 3; dz++) {
    const iz = (bestI[2] + dz + N) & 63;
    for (let dy = -3; dy <= 3; dy++) {
      const iy = (bestI[1] + dy + N) & 63;
      for (let dx = -3; dx <= 3; dx++) {
        const ix = (bestI[0] + dx + N) & 63;
        const idx = iz * N2 + iy * N + ix;
        const l3 = lam3Arr[idx];
        if (l3 <= 0.15) continue;
        const l1 = lam1Arr[idx];
        const u = D_END * Math.max(l1, 0);
        const sat = u > 0.62 ? (0.62 + 0.44 * Math.tanh((u - 0.62) / 0.44)) / u : 1;
        const dEff = D_END * sat;
        const ex = dx / N + dEff * psiX[idx];
        const ey = dy / N + dEff * psiY[idx];
        const ez = dz / N + dEff * psiZ[idx];
        const w = l3 * l3;
        wx += ex * w; wy += ey * w; wz += ez * w; wSum += w;
      }
    }
  }
  const knot = wSum > 0
    ? [
        ((refQ[0] + wx / wSum) % 1 + 1) % 1,
        ((refQ[1] + wy / wSum) % 1 + 1) % 1,
        ((refQ[2] + wz / wSum) % 1 + 1) % 1,
      ]
    : refQ;

  // 4. Crisp galaxy tracers placed strictly in high-density collapsing filaments & knots (none in voids)
  // Build cumulative weight table over voxels where lam1 > 0.25 and (lam2 > 0.02 or delta > 0.6)
  const weights = new Float32Array(N3);
  let totalW = 0;
  for (let i = 0; i < N3; i++) {
    const l1 = lam1Arr[i], l2 = lam2Arr[i], l3 = lam3Arr[i], d = delta[i];
    if (l1 > 0.24 && (l2 > 0.0 || d > 0.75)) {
      const filW = Math.max(0, l2 + 0.10) * Math.max(0, l1);
      const knotW = l3 > 0.05 ? l3 * l3 * 5.0 : 0;
      const w = 0.08 * Math.max(0, d) + filW * 1.4 + knotW;
      totalW += w;
    }
    weights[i] = totalW;
  }

  const tracers = new Uint16Array(galaxyCount * 4);
  const prng = makeRng(seed + 7919);
  const invN = 1 / N;
  let ptr = 0;

  for (let i = 0; i < galaxyCount; i++) {
    // Binary search voxel weighted by physical collapse density
    const target = prng() * totalW;
    let lo = 0, hi = N3 - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (weights[mid] < target) lo = mid + 1; else hi = mid;
    }
    const iz = (lo >>> 12) & 63;
    const iy = (lo >>> 6) & 63;
    const ix = lo & 63;
    let qx = (ix + prng()) * invN;
    let qy = (iy + prng()) * invN;
    let qz = (iz + prng()) * invN;
    qx -= Math.floor(qx);
    qy -= Math.floor(qy);
    qz -= Math.floor(qz);
    tracers[ptr++] = Math.min(65535, (qx * 65535) | 0);
    tracers[ptr++] = Math.min(65535, (qy * 65535) | 0);
    tracers[ptr++] = Math.min(65535, (qz * 65535) | 0);
    tracers[ptr++] = (prng() * 65535) | 0;
  }

  self.postMessage(
    { size: N, psiHalf, infoHalf, tracers, count: galaxyCount, knot },
    [psiHalf.buffer, infoHalf.buffer, tracers.buffer],
  );
};
