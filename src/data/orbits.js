/**
 * Keplerian elements and rates for the 8 major planets, J2000 mean ecliptic and equinox.
 * Source: E. M. Standish & J. G. Williams (1992), JPL "Approximate Positions of the Planets"
 * (https://ssd.jpl.nasa.gov/planets/approx_pos.html), Table 2a & Table 2b (valid 3000 BC to 3000 AD).
 * Units: a in AU, e dimensionless, I / L / wBar / Omega in degrees, rates per Julian century (36525 days).
 */

const DEG2RAD = Math.PI / 180;
const J2000_JD = 2451545.0;
const UNIX_EPOCH_JD = 2440587.5;
const MS_PER_DAY = 86400000;

export const PLANETS = Object.freeze({
  mercury: Object.freeze({
    a: 0.38709843, da: 0.00000000,
    e: 0.20563661, de: 0.00002123,
    I: 7.00559432, dI: -0.00590158,
    L: 252.25166724, dL: 149472.67486623,
    wBar: 77.45771895, dwBar: 0.15940013,
    Omega: 48.33961819, dOmega: -0.12214182,
  }),
  venus: Object.freeze({
    a: 0.72332102, da: -0.00000026,
    e: 0.00676399, de: -0.00005107,
    I: 3.39777545, dI: 0.00043494,
    L: 181.97970850, dL: 58517.81560260,
    wBar: 131.76755713, dwBar: 0.05679648,
    Omega: 76.67261496, dOmega: -0.27274174,
  }),
  earth: Object.freeze({
    // Earth-Moon Barycenter
    a: 1.00000018, da: -0.00000003,
    e: 0.01673163, de: -0.00003661,
    I: -0.00054346, dI: -0.01337178,
    L: 100.46691572, dL: 35999.37306329,
    wBar: 102.93005885, dwBar: 0.31795260,
    Omega: -5.11260389, dOmega: -0.24123856,
  }),
  mars: Object.freeze({
    a: 1.52371243, da: 0.00000097,
    e: 0.09336511, de: 0.00009149,
    I: 1.85181869, dI: -0.00724757,
    L: -4.56813164, dL: 19140.29934243,
    wBar: -23.91744784, dwBar: 0.45223625,
    Omega: 49.71320984, dOmega: -0.26852431,
  }),
  jupiter: Object.freeze({
    a: 5.20248019, da: -0.00002864,
    e: 0.04853590, de: 0.00018026,
    I: 1.29861416, dI: -0.00322699,
    L: 34.33479152, dL: 3034.90371757,
    wBar: 14.27495244, dwBar: 0.18199196,
    Omega: 100.29282654, dOmega: 0.13024619,
    b: -0.00012452, c: 0.06064060, s: -0.35635438, f: 38.35125000,
  }),
  saturn: Object.freeze({
    a: 9.54149883, da: -0.00003065,
    e: 0.05550825, de: -0.00032044,
    I: 2.49424102, dI: 0.00451969,
    L: 50.07571329, dL: 1222.11494724,
    wBar: 92.86136063, dwBar: 0.54179478,
    Omega: 113.63998702, dOmega: -0.25015002,
    b: 0.00025899, c: -0.13434469, s: 0.87320147, f: 38.35125000,
  }),
  uranus: Object.freeze({
    a: 19.18797948, da: -0.00020455,
    e: 0.04685740, de: -0.00001550,
    I: 0.77298127, dI: -0.00180155,
    L: 314.20276625, dL: 428.49512595,
    wBar: 172.43404441, dwBar: 0.09266985,
    Omega: 73.96250215, dOmega: 0.05739699,
    b: 0.00058331, c: -0.97731848, s: 0.17689245, f: 7.67025000,
  }),
  neptune: Object.freeze({
    a: 30.06952752, da: 0.00006447,
    e: 0.00895439, de: 0.00000818,
    I: 1.77005520, dI: 0.00022400,
    L: 304.22289287, dL: 218.46515314,
    wBar: 46.68158724, dwBar: 0.01009938,
    Omega: 131.78635853, dOmega: -0.00606302,
    b: -0.00041348, c: 0.68346318, s: -0.10162547, f: 7.67025000,
  }),
});

function toJulianDate(date) {
  const ms = date instanceof Date ? date.getTime() : typeof date === 'number' ? date : Date.parse(date);
  if (!Number.isFinite(ms)) throw new RangeError(`Invalid date: ${date}`);
  return ms / MS_PER_DAY + UNIX_EPOCH_JD;
}

function wrapDeg180(deg) {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  return d === -180 ? 180 : d;
}

function solveKepler(Mrad, e) {
  let E = Mrad + e * Math.sin(Mrad);
  for (let i = 0; i < 12; i++) {
    const dE = (E - e * Math.sin(E) - Mrad) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-12) break;
  }
  return E;
}

/**
 * Heliocentric J2000 ecliptic position [x, y, z] in AU for a planet at the given Date.
 * @param {string} planetId - One of mercury, venus, earth, mars, jupiter, saturn, uranus, neptune.
 * @param {Date|number|string} [date=new Date()] - UTC Date (or ms timestamp / ISO string).
 * @returns {[number, number, number]} [x, y, z] in AU, mean ecliptic and equinox of J2000.
 */
export function heliocentric(planetId, date = new Date()) {
  const p = PLANETS[String(planetId).toLowerCase()];
  if (!p) throw new RangeError(`Unknown planetId: ${planetId}`);

  const T = (toJulianDate(date) - J2000_JD) / 36525.0;

  const a = p.a + p.da * T;
  const e = p.e + p.de * T;
  const I = (p.I + p.dI * T) * DEG2RAD;
  const L = p.L + p.dL * T;
  const wBar = p.wBar + p.dwBar * T;
  const OmegaDeg = p.Omega + p.dOmega * T;

  const omega = (wBar - OmegaDeg) * DEG2RAD;
  const Omega = OmegaDeg * DEG2RAD;

  let Mdeg = L - wBar;
  if (p.f !== undefined) {
    const fT = p.f * T * DEG2RAD;
    Mdeg += p.b * T * T + p.c * Math.cos(fT) + p.s * Math.sin(fT);
  }
  const Mrad = wrapDeg180(Mdeg) * DEG2RAD;

  const E = solveKepler(Mrad, e);
  const xPrime = a * (Math.cos(E) - e);
  const yPrime = a * Math.sqrt(1 - e * e) * Math.sin(E);

  const cw = Math.cos(omega), sw = Math.sin(omega);
  const cO = Math.cos(Omega), sO = Math.sin(Omega);
  const cI = Math.cos(I), sI = Math.sin(I);

  const x = (cw * cO - sw * sO * cI) * xPrime + (-sw * cO - cw * sO * cI) * yPrime;
  const y = (cw * sO + sw * cO * cI) * xPrime + (-sw * sO + cw * cO * cI) * yPrime;
  const z = (sw * sI) * xPrime + (cw * sI) * yPrime;

  return [x, y, z];
}
