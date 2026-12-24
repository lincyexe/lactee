// Where the spiral arms are.
// Galactocentric azimuth beta: 0 towards the Sun, growing in the direction the Galaxy turns (clockwise seen from the north, +y).
import * as THREE from 'three';
import { DEG, clamp, smooth } from '../../engine/math.js';

export const SUN_RADIUS = 26;
/** Reid et al. 2019 place the Sun 8.15 kpc from the centre. */
const KPC = SUN_RADIUS / 8.15;

/** Point of the disc at azimuth `beta` (degrees) and radius R (thousands of light-years). */
export const polar = (beta, R, y = 0) => new THREE.Vector3(-R * Math.sin(beta * DEG), y, R * Math.cos(beta * DEG));

/**
 * [azimuth in degrees, radius in kpc], from the root outwards.
 * Between the measured azimuths the points follow table 2 of Reid et al. 2019 (arXiv:1910.03357): kink radius and pitch on each side.
 * Beyond them (far side, outer disc) nobody has measured: the arms are carried on with a pitch of about 10 degrees, Norma becoming the
 * Outer arm and Scutum-Centaurus reaching the distant arm seen at 15 kpc. The last four are invented forks: real arms split.
 */
const ARMS = [
  { id: 'scutum', young: 1, dust: 1, old: 1, at: [[75, 3.95], [23, 4.91], [-40, 6.47], [-120, 8.9], [-200, 11.3], [-290, 14], [-340, 15.6], [-385, 17.4]] },
  { id: 'perseus', young: 1, dust: 0.95, old: 1, at: [[207, 4.7], [160, 5.9], [115, 7.26], [40, 8.87], [-30, 11.07], [-90, 13.3], [-150, 15.4], [-205, 17.2]] },
  { id: 'norma', young: 0.7, dust: 0.85, old: 0.35, at: [[54, 3.57], [18, 4.46], [0, 4.47], [-57, 4.5], [-110, 5.9], [-180, 7.7], [-270, 10.3], [-342, 12.24], [-375, 12.9], [-420, 14.2]] },
  { id: 'sagittarius', young: 0.8, dust: 0.9, old: 0.35, at: [[170, 4.9], [97, 5.9], [24, 6.04], [-20, 7.65], [-70, 9.6], [-130, 11.8], [-200, 14.2], [-255, 15.9]] },
  { id: 'local', young: 0.62, dust: 0.6, old: 0.12, at: [[62, 7.0], [34, 7.55], [9, 8.26], [-8, 8.77], [-32, 9.5]] },
  // The two "3 kpc arms", mostly gas, that skirt the bar on both sides.
  { young: 0.2, dust: 0.6, old: 0.2, at: [[40, 3.45], [-30, 3.7], [-120, 4.1]] },
  { young: 0.2, dust: 0.6, old: 0.2, at: [[222, 3.45], [150, 3.7], [60, 4.1]] },
  { young: 0.5, dust: 0.5, old: 0.15, at: [[34, 9.0], [-20, 9.75], [-70, 10.9], [-115, 11.9]] },
  { young: 0.5, dust: 0.55, old: 0.2, at: [[-88, 7.8], [-140, 10.1], [-180, 12.0], [-215, 13.6]] },
  { young: 0.45, dust: 0.5, old: 0.15, at: [[-240, 9.5], [-290, 11.7], [-335, 14.2]] },
  { young: 0.45, dust: 0.45, old: 0.15, at: [[98, 7.6], [62, 9.6], [30, 10.9], [-5, 12.2]] },
];

export const ARM_COUNT = ARMS.length, ARM_COLUMNS = 1024, BETA_MIN = -440, BETA_MAX = 240;

function radiusAt(at, beta) {
  let i = 0;
  while (i < at.length - 2 && beta < at[i + 1][0]) i++;
  const [b0, r0] = at[i], [b1, r1] = at[i + 1];
  return Math.log(r0 * KPC) + (Math.log(r1 / r0) * (beta - b0)) / (b1 - b0);
}

/** Centre line of a named arm. */
export function armPoint(id, beta, y = 0) { return polar(beta, Math.exp(radiusAt(ARMS.find((a) => a.id === id).at, beta)), y); }

/** One row per arm: ln(radius), then the strength of young stars, dust and old stars along it. */
export function armTexture() {
  const data = new Float32Array(ARM_COUNT * ARM_COLUMNS * 4);
  ARMS.forEach(({ at, young, dust, old }, row) => {
    const first = at[0][0], last = at[at.length - 1][0], end = Math.min(45, (first - last) * 0.35);
    for (let c = 0; c < ARM_COLUMNS; c++) {
      const beta = BETA_MIN + ((BETA_MAX - BETA_MIN) * c) / (ARM_COLUMNS - 1);
      let r = 0, w = 0;
      for (let k = -4; k <= 4; k++) { const g = Math.exp(-k * k * 0.18); r += g * radiusAt(at, beta + k * 4); w += g; } // rounds the kinks
      const on = smooth(clamp((first - beta) / Math.min(end, 22))) * smooth(clamp((beta - last) / end));
      data.set([r / w, on * young, on * dust, on * old], (row * ARM_COLUMNS + c) * 4);
    }
  });
  const t = new THREE.DataTexture(data, ARM_COLUMNS, ARM_COUNT, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}
