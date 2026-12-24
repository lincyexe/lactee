// What makes each world look like itself. Equatorial radius = 1.
// air: optical depths seen straight up at sea level (r, g, b) and scale heights. Heights are 2 to 4 times the real ones,
// so that an atmosphere stays visible as a thin line when the whole planet is in the picture.
const thin = { ray: [0, 0, 0], ozone: [0, 0, 0], mie: [0, 0, 0], tint: [1, 1, 1], g: 0.7, hr: 0.004, hm: 0.002 };
const air = (o) => ({ ...thin, ...o });

export const WORLDS = {
  mercury: { kind: 'ROCK', maps: { uMap: 'mercury' }, mean: [0.21, 0.195, 0.18], day: 1407.6, tilt: 0.03, relief: 1.2, craters: 0.5, lunar: 0.75, gain: 1.5 },
  venus: { kind: 'VENUS', maps: { uMap: 'venus-clouds' }, mean: [0.86, 0.78, 0.62], day: 5832.5, tilt: 177.4,
    air: air({ mie: [0.28, 0.30, 0.34], tint: [1, 0.93, 0.78], g: 0.76, hr: 0.005, hm: 0.0045 }) },
  earth: { kind: 'EARTH', maps: { uMap: 'earth-day', uClouds: 'earth-clouds', uNight: 'earth-night', uWater: 'earth-water', uNormals: 'earth-normal' },
    mean: [0.06, 0.09, 0.14], power: 2, saturation: 0.86, grade: [0.98, 1.0, 0.90], day: 23.934, tilt: 23.44, relief: 0.95, flat: 1 / 298,
    air: air({ ray: [0.036, 0.084, 0.195], ozone: [0.030, 0.055, 0.006], mie: [0.018, 0.018, 0.018], g: 0.78, hr: 0.0042, hm: 0.0018 }) },
  moon: { kind: 'ROCK', maps: { uMap: 'moon', uNormals: 'moon-normal' }, mean: [0.16, 0.155, 0.145], day: 655.7, tilt: 6.7, relief: 1.7, craters: 0.35, lunar: 0.85, gain: 1.35 },
  mars: { kind: 'ROCK', maps: { uMap: 'mars', uNormals: 'mars-normal' }, mean: [0.42, 0.20, 0.10], day: 24.623, tilt: 25.19, relief: 1.7, craters: 0.28, lunar: 0.35, flat: 1 / 170, gain: 1.15, saturation: 0.70, grade: [1.05, 1.04, 0.62],
    air: air({ ray: [0.008, 0.012, 0.020], mie: [0.075, 0.068, 0.060], tint: [1, 0.82, 0.64], g: 0.62, hr: 0.007, hm: 0.0055 }) },
  jupiter: { kind: 'GAS', maps: { uMap: 'jupiter' }, mean: [0.55, 0.46, 0.36], day: 9.925, tilt: 3.13, flat: 0.0649, minnaert: 0.88, jets: [1, 0.22, 0.5], gain: 0.92, saturation: 1.25, grade: [1.04, 1.0, 0.90],
    air: air({ ray: [0.022, 0.026, 0.034], hr: 0.0022 }) },
  saturn: { kind: 'GAS', rings: 1, maps: { uMap: 'saturn', uRing: 'saturn-ring' }, mean: [0.66, 0.55, 0.38], day: 10.656, tilt: 26.73, flat: 0.098, minnaert: 0.86, jets: [1, 0.45, 0.3], saturation: 0.85, grade: [1.06, 0.97, 0.90],
    air: air({ ray: [0.020, 0.028, 0.036], mie: [0.05, 0.05, 0.05], tint: [1, 0.86, 0.62], g: 0.6, hr: 0.0035, hm: 0.003 }) },
  uranus: { kind: 'ICE', rings: 2, maps: { uMap: 'uranus' }, mean: [0.46, 0.69, 0.72], day: 17.24, tilt: 97.77, flat: 0.0229, minnaert: 0.80, veil: 1, gain: 0.86,
    air: air({ ray: [0.030, 0.060, 0.075], hr: 0.0045 }) },
  // Irwin et al. 2024: the same greenish blue as Uranus, a touch bluer because its haze is thinner.
  neptune: { kind: 'ICE', maps: { uMap: 'neptune' }, mean: [0.34, 0.575, 0.735], day: 16.11, tilt: 28.32, flat: 0.0171, minnaert: 0.82, veil: 0,
    air: air({ ray: [0.022, 0.058, 0.090], hr: 0.004 }) },
  io: { kind: 'ROCK', maps: { uMap: 'io' }, mean: [0.55, 0.47, 0.22], day: 42.46, tilt: 0, relief: 0.6, craters: 0, lunar: 0.6, gain: 1.0, saturation: 0.9, grade: [1.08, 0.97, 0.88] },
  europa: { kind: 'ROCK', maps: { uMap: 'europa' }, mean: [0.60, 0.54, 0.45], day: 85.2, tilt: 0, relief: 0.6, craters: 0, lunar: 0.4, gain: 1.05 },
  ganymede: { kind: 'ROCK', maps: { uMap: 'ganymede' }, mean: [0.36, 0.32, 0.28], day: 171.7, tilt: 0, relief: 0.8, craters: 0.25, lunar: 0.5, gain: 1.1, saturation: 0.55 },
  callisto: { kind: 'ROCK', maps: { uMap: 'callisto' }, mean: [0.20, 0.175, 0.15], day: 400.5, tilt: 0, relief: 0.8, craters: 0.5, lunar: 0.7, gain: 0.55 },
  titan: { kind: 'ROCK', maps: { uMap: 'titan' }, mean: [0.55, 0.34, 0.12], day: 382.7, tilt: 26.7, relief: 0, craters: 0, lunar: 0, gain: 1,
    air: air({ ray: [0.008, 0.02, 0.06], mie: [1.4, 1.6, 2.2], tint: [1, 0.66, 0.26], g: 0.4, hr: 0.030, hm: 0.014 }) },
  pluto: { kind: 'ROCK', maps: { uMap: 'pluto' }, mean: [0.42, 0.34, 0.26], day: 153.3, tilt: 122.5, relief: 0.8, craters: 0.2, lunar: 0.5, gain: 1.1, saturation: 0.62,
    air: air({ ray: [0.002, 0.005, 0.012], hr: 0.014 }) },
};

/** Saturn's rings in planet radii: where the ring map starts and ends (first and last texel). */
export const RING_MAP = [1.2361, 2.2699];
