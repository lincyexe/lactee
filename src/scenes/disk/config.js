// Shared parameters for the protoplanetary disc and its 8 growing worlds.
// Units: 1 ≈ 10 AU compressed; disc radius ~ 5, Sun radius ~ 0.105.

export const R_MIN = 0.24;
export const R_MAX = 5.85;

// 8 planets on nearly circular orbits.
// phi0 is tuned so that:
// - During the hero reveal (p 0.60..0.78), Jupiter (index 4, `gap` anchor) sits cleanly in the front-right
//   quadrant of its wide dark gap, far from the lower-left text area.
// - At p = 1.00 (camera near [4.5, 1.45, -4.3]), every visible planet sits comfortably inside the frame.
export const PLANETS = [
  { r: 0.62, omega: 0.22,  phi0: 1.95, size: 0.019, gapW: 0.052, gapD: 0.34, grow: 0.46, color: [0.62, 0.50, 0.42], mini: 0.0,  wake: 0.0  },
  { r: 0.92, omega: 0.15,  phi0: 3.45, size: 0.027, gapW: 0.072, gapD: 0.58, grow: 0.44, color: [0.82, 0.64, 0.40], mini: 0.0,  wake: 0.0  },
  { r: 1.26, omega: 0.108, phi0: 5.95, size: 0.034, gapW: 0.102, gapD: 0.82, grow: 0.42, color: [0.46, 0.60, 0.72], mini: 0.0,  wake: 0.18 },
  { r: 1.62, omega: 0.080, phi0: 1.65, size: 0.026, gapW: 0.088, gapD: 0.74, grow: 0.44, color: [0.78, 0.40, 0.24], mini: 0.0,  wake: 0.14 },
  { r: 2.22, omega: 0.052, phi0: 5.18, size: 0.072, gapW: 0.240, gapD: 0.97, grow: 0.39, color: [0.84, 0.65, 0.44], mini: 1.0,  wake: 1.0  },
  { r: 2.98, omega: 0.035, phi0: 2.35, size: 0.062, gapW: 0.225, gapD: 0.95, grow: 0.41, color: [0.90, 0.78, 0.54], mini: 0.88, wake: 0.92 },
  { r: 3.72, omega: 0.025, phi0: 3.55, size: 0.045, gapW: 0.178, gapD: 0.88, grow: 0.44, color: [0.56, 0.78, 0.86], mini: 0.25, wake: 0.62 },
  { r: 4.42, omega: 0.018, phi0: 1.15, size: 0.043, gapW: 0.188, gapD: 0.84, grow: 0.46, color: [0.42, 0.62, 0.88], mini: 0.12, wake: 0.48 },
];

export const GAP_ANCHOR_INDEX = 4;

// Orbital angle at scroll p and ambient time (pure function of p and time).
export function planetAngle(planet, p, time, reduced) {
  const drift = reduced ? 0 : time * planet.omega;
  return planet.phi0 + drift + p * planet.omega * 4.5;
}
