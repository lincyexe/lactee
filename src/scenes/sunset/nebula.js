// The gas shed by the dying Sun: a tilted ring thrown out by the equator, fainter lobes above and below, older shells around.
// Everything is a function of direction and of distance / current size, so the cloud grows without ever being simulated.
export const NEBULA = /* glsl */ `
uniform vec3 uCenter; uniform float uSize, uHot, uPuff, uGlow; uniform mat3 uTilt;
vec4 gas(vec3 p, out vec3 tint) {
  vec3 q = uTilt * (p - uCenter) / uSize; float r = length(q); vec3 d = q / max(r, 1e-4);
  vec4 n = texture(uNoise, d * 0.30 + 0.21), m = texture(uNoise, d * 1.05 + n.rgb * 0.10 + r * 0.05), k = texture(uNoise, q * 1.1 + n.rgb * 0.25), f = texture(uNoise, q * 3.3 + m.rgb * 0.22), g = texture(uNoise, d * 3.4 + m.rgb * 0.08 + r * 0.22);
  float belt = 1.0 - d.y * d.y, ring_ = belt * belt * belt, lobe = 1.0 - belt;
  float wall = 0.62 + 0.34 * pow(abs(d.y), 1.8) + (n.r - 0.5) * 0.16 + (m.r - 0.5) * 0.10 + (f.r - 0.5) * 0.045, s = r / wall;
  float veins = smoothstep(0.24, 0.70, f.b * 0.55 + m.b * 0.45), knots = smoothstep(0.38, 0.80, f.g * 0.55 + k.g * 0.45), comb = smoothstep(0.20, 0.72, g.b);
  float inner = exp(-sq((s - 0.80) / 0.16)) * (0.10 + ring_) * (0.35 + 0.9 * k.g + 0.5 * veins);
  float rimmed = exp(-sq((s - 1.02) / 0.055)) * (0.03 + ring_) * (0.15 + 2.1 * veins) * 1.6 + exp(-sq((s - 1.15) / 0.10)) * ring_ * comb * knots * 0.9;
  float fill = smoothstep(1.0, 0.1, s) * (0.05 + 0.13 * n.g * k.g);
  float skin = exp(-sq((s - 1.0) / 0.05)) * lobe * (0.05 + 0.22 * veins); // thin caps of the two lobes, towards us and away
  float halo = 0.0;                                             // shells puffed out earlier, one after the other
  for (int i = 0; i < 3; i++) halo += exp(-sq((r - 1.10 - 0.18 * float(i) - (n.r - 0.5) * 0.16) / 0.022)) * (0.15 - 0.04 * float(i));
  halo = (halo + 0.035 * smoothstep(1.6, 0.9, r) * step(1.0, s)) * (0.15 + 1.5 * comb * smoothstep(0.35, 0.65, m.r * 0.6 + f.r * 0.4));
  vec3 oxygen = vec3(0.03, 0.60, 0.52), helium = vec3(0.10, 0.27, 0.85), hydrogen = vec3(1.0, 0.11, 0.08), nitrogen = vec3(1.0, 0.36, 0.09);
  vec3 lit = helium * fill * 1.5 + oxygen * (inner * 1.35 + skin) + mix(nitrogen, hydrogen, smoothstep(0.98, 1.12, s)) * rimmed * 1.25 + hydrogen * halo * 0.8;
  // Before the core is bare and hot, the gas is only warm dust reflecting the red giant.
  float shed = exp(-sq((s - 0.80) / 0.26)) * (0.10 + 1.3 * knots + 0.8 * veins) * 1.1;
  tint = mix(mix(vec3(1.0, 0.11, 0.02), vec3(1.0, 0.30, 0.08), veins) * shed * 1.3, lit, uHot);
  return vec4(mix(shed * 0.7, rimmed * 0.5 + inner * 0.12, uHot));
}
vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth) {
  if (uGlow <= 0.0) return vec4(0.0);
  vec2 hit = raySphere(ro, rd, uCenter, uSize * 1.7);
  if (hit.y < 0.0) return vec4(0.0);
  float t0 = max(hit.x, 0.0), dt = (hit.y - t0) / float(STEPS), t = t0 + dt * jitter, T = 1.0; vec3 sum = vec3(0.0);
  for (int i = 0; i < STEPS && T > 0.02; i++, t += dt) {
    vec3 tint; float a = gas(ro + rd * t, tint).x, len = dt / uSize;
    sum += T * tint * len * 2.1; T *= exp(-a * len * 0.55 * uPuff);
  }
  depth = length(uCenter - ro);
  return vec4(sum * uGlow, (1.0 - T) * saturate(uGlow));
}`;
