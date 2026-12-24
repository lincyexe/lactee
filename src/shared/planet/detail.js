// A tile of craters and rubble, baked once per scene, that takes over where the maps run out of texels.
// rg: slope, b: reflectance change, a: height.
const cache = new WeakMap();

export function rockTile(ctx) {
  if (!cache.has(ctx)) {
    cache.set(ctx, ctx.bake2D({
      size: ctx.quality.tier === 'high' ? 1024 : 512,
      glsl: /* glsl */ `
        vec3 cell(ivec2 c, int per, int s) { return hash33i(ivec3(((c % per) + per) % per, s)); }
        vec2 craters(vec2 uv, int per) {
          vec2 x = uv * float(per), fl = floor(x), f = x - fl, sum = vec2(0.0); ivec2 i = ivec2(fl);
          for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++) {
            ivec2 o = ivec2(a, b); vec3 r = cell(i + o, per, per), q = cell(i + o, per, per + 500);
            float R = mix(0.07, 0.55, pow(r.z, 5.0)), age = q.x, d = length(vec2(o) + 0.5 + (r.xy - 0.5) * 0.8 - f) / R;
            float bowl = d < 1.0 ? max(d * d - 1.0, -0.72) : 0.0, rim = exp(-sq((d - 1.0) / mix(0.16, 0.34, age)));
            sum += vec2((bowl * 0.42 + rim * 0.11) * R * mix(1.0, 0.25, age), (rim * 0.3 + exp(-d * 1.2) * 0.5) * step(age, 0.12)) / vec2(float(per), 1.0);
          }
          return sum;
        }
        float rubble(vec2 uv) {
          float s = 0.0, a = 0.10;
          for (int k = 0; k < 6; k++) {
            int per = 5 << k; vec2 x = uv * float(per), fl = floor(x), f = x - fl, u = f * f * (3.0 - 2.0 * f); ivec2 i = ivec2(fl), e = ivec2(0, 1);
            s += a * (mix(mix(cell(i, per, 9).x, cell(i + e.yx, per, 9).x, u.x), mix(cell(i + e.xy, per, 9).x, cell(i + e.yy, per, 9).x, u.x), u.y) - 0.5) / float(per) * 5.0;
            a *= 1.05;
          }
          return s * 0.35;
        }
        vec2 field(vec2 uv) { vec2 s = vec2(rubble(uv), 0.0); for (int k = 0; k < 4; k++) s += craters(uv + float(k) * 0.37, 9 << k); return s; }
        vec4 bake(vec2 uv) {
          const float e = 1.0 / 1500.0; vec2 c = field(uv);
          return vec4((field(uv + vec2(e, 0.0)).x - c.x) / e, (field(uv + vec2(0.0, e)).x - c.x) / e, c.y, c.x);
        }`,
    }));
  }
  return cache.get(ctx);
}
