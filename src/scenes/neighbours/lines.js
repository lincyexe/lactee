// Antialiased screen-space quads for constellation lines, distance threads, 100-ly ticks, and star reticles.
import * as THREE from 'three';

function makeQuadBase() {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -1, 0, 0,
     1, 0, 0,
    -1, 1, 0,
     1, 1, 0,
  ]), 3));
  geo.setIndex([0, 2, 1, 1, 2, 3]);
  return geo;
}

/**
 * Instanced screen-space antialiased 3D line segments with view-space near clipping,
 * perspective-correct parametric progress (vT), endpoint star-gap fading, and an optional travelling light pulse.
 * segments: array of { a: [x,y,z], b: [x,y,z], color?: [r,g,b], width?: px, alpha?: 0..1, order?: 0..1 }
 */
export function createLineSet(ctx, segments, {
  width = 1.1,
  endGap = 8,
  revealSpan = 0.3,
  renderOrder = 5,
  depthTest = false,
} = {}) {
  const count = segments.length;
  const geo = makeQuadBase();
  const aStart = new Float32Array(count * 3);
  const aEnd = new Float32Array(count * 3);
  const aColor = new Float32Array(count * 3);
  const aStyle = new Float32Array(count * 4);

  const setSegment = (i, s) => {
    aStart.set(s.a, i * 3);
    aEnd.set(s.b, i * 3);
    aColor.set(s.color ?? [0.85, 0.90, 1.0], i * 3);
    aStyle.set([s.width ?? width, s.alpha ?? 1, s.order ?? 0, s.gapMask ?? 1], i * 4);
  };
  for (let i = 0; i < count; i++) setSegment(i, segments[i]);

  const startAttr = new THREE.InstancedBufferAttribute(aStart, 3);
  const endAttr = new THREE.InstancedBufferAttribute(aEnd, 3);
  const colorAttr = new THREE.InstancedBufferAttribute(aColor, 3);
  const styleAttr = new THREE.InstancedBufferAttribute(aStyle, 4);
  geo.setAttribute('aStart', startAttr);
  geo.setAttribute('aEnd', endAttr);
  geo.setAttribute('aColor', colorAttr);
  geo.setAttribute('aStyle', styleAttr);
  geo.instanceCount = count;

  const uniforms = {
    uRes: { value: new THREE.Vector2(1440, 900) },
    uPx: ctx.uPx,
    uNear: { value: 0.05 },
    uOpacity: { value: 1 },
    uReveal: { value: 1 },
    uRevealSpan: { value: revealSpan },
    uEndGap: { value: endGap },
    uPulse: { value: new THREE.Vector4(0, 0.08, 0, 0) }, // x: pos 0..1, y: half-width, z: boost, w: enabled
    uPulseColor: { value: new THREE.Vector3(1.0, 0.94, 0.84) },
  };

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    transparent: true,
    side: THREE.DoubleSide,
    depthTest,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      in vec3 aStart, aEnd, aColor;
      in vec4 aStyle;
      uniform vec2 uRes;
      uniform float uPx, uNear, uOpacity, uReveal, uRevealSpan;
      uniform vec4 uPulse;

      flat out vec2 vPxA, vPxB;
      flat out vec3 vColor;
      flat out vec4 vMeta; // x: coreHalfPx, y: alpha, z: localReveal, w: gapMask
      out float vT;

      void main() {
        float localReveal = uRevealSpan > 0.001
          ? clamp((uReveal - aStyle.z * (1.0 - uRevealSpan)) / uRevealSpan, 0.0, 1.0)
          : clamp(uReveal, 0.0, 1.0);
        if (uOpacity * aStyle.y <= 0.001 || localReveal <= 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        // Clip against camera near plane in view space so threads starting at/near the camera never invert.
        vec3 vA = (viewMatrix * vec4(aStart, 1.0)).xyz;
        vec3 vB = (viewMatrix * vec4(aEnd, 1.0)).xyz;
        float zClip = -uNear * 1.1;
        if (vA.z > zClip && vB.z > zClip) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        float tA = 0.0, tB = 1.0;
        if (vA.z > zClip) {
          float k = (zClip - vA.z) / (vB.z - vA.z);
          vA = mix(vA, vB, k);
          tA = k;
        } else if (vB.z > zClip) {
          float k = (zClip - vB.z) / (vA.z - vB.z);
          vB = mix(vB, vA, k);
          tB = 1.0 - k;
        }

        vec4 cA = projectionMatrix * vec4(vA, 1.0);
        vec4 cB = projectionMatrix * vec4(vB, 1.0);
        vec2 ndcA = cA.xy / cA.w;
        vec2 ndcB = cB.xy / cB.w;
        vec2 pxA = (ndcA * 0.5 + 0.5) * uRes;
        vec2 pxB = (ndcB * 0.5 + 0.5) * uRes;
        vec2 delta = pxB - pxA;
        float segLen = length(delta);
        if (segLen < 0.2) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec2 dir = delta / segLen;
        vec2 perp = vec2(-dir.y, dir.x);

        float coreHalf = aStyle.x * 0.5 * uPx;
        float aa = 1.35 * uPx;
        float pulsePad = uPulse.w > 0.5 ? 4.2 * uPx : 0.0;
        float halfW = coreHalf + aa + pulsePad;

        float along = position.y;
        vec4 clip = along < 0.5 ? cA : cB;
        vec2 baseNdc = along < 0.5 ? ndcA : ndcB;
        float capExt = (along * 2.0 - 1.0) * (1.25 * uPx);
        vec2 offsetPx = perp * (position.x * halfW) + dir * capExt;
        vec2 finalNdc = baseNdc + (offsetPx * 2.0) / uRes;
        gl_Position = vec4(finalNdc * clip.w, clip.z, clip.w);

        vPxA = pxA;
        vPxB = pxB;
        vColor = aColor;
        vMeta = vec4(coreHalf, aStyle.y * uOpacity, localReveal, aStyle.w);
        vT = along < 0.5 ? tA : tB;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uPx, uEndGap;
      uniform vec4 uPulse;
      uniform vec3 uPulseColor;

      flat in vec2 vPxA, vPxB;
      flat in vec3 vColor;
      flat in vec4 vMeta;
      in float vT;
      out vec4 o;

      void main() {
        float localReveal = vMeta.z;
        float revMask = 1.0 - smoothstep(max(localReveal - 0.04, 0.0), localReveal + 0.0001, vT);
        if (revMask <= 0.001) discard;

        vec2 ab = vPxB - vPxA;
        float segLen = max(length(ab), 1e-4);
        vec2 dir = ab / segLen;
        vec2 rel = gl_FragCoord.xy - vPxA;
        float proj = dot(rel, dir);
        float dAcross = abs(rel.x * dir.y - rel.y * dir.x);
        float dCap = max(0.0, max(-proj, proj - segLen));
        float dist = length(vec2(dAcross, dCap));

        float aa = 1.05 * uPx;
        float line = 1.0 - smoothstep(max(vMeta.x - aa * 0.4, 0.0), vMeta.x + aa, dist);

        // Soft fade right next to stars so lines meet starlight gracefully rather than stabbing through cores.
        float gap = min(uEndGap * uPx, segLen * 0.24) * vMeta.w;
        float endFade = gap > 0.5
          ? smoothstep(gap * 0.35, gap * 1.35, proj) * smoothstep(gap * 0.35, gap * 1.35, segLen - proj)
          : 1.0;

        vec3 col = vColor * (line * vMeta.y * revMask * endFade);

        // Optional travelling photon pulse (used on the Sun-to-star thread in 'you').
        if (uPulse.w > 0.5) {
          float dt = vT - uPulse.x;
          // Delicate optical light packet: crisp leading edge, soft tapering wake.
          float wLead = max(uPulse.y * 0.35, 0.004);
          float wTrail = max(uPulse.y * 1.15, 0.012);
          float alongEnv = dt > 0.0
            ? exp(-pow(dt / wLead, 2.0))
            : exp(-pow(-dt / wTrail, 1.6));
          float coreHalo = exp(-pow(dAcross / max(1.05 * uPx, 0.9), 2.0));
          float wideHalo = exp(-pow(dAcross / max(3.0 * uPx, 1.8), 2.0)) * 0.24;
          float pulseVal = alongEnv * (coreHalo + wideHalo) * uPulse.z * vMeta.y * revMask;
          // Suppress right at the caps if clipped
          pulseVal *= smoothstep(0.0, 2.0 * uPx, proj + 2.0 * uPx) * smoothstep(0.0, 2.0 * uPx, segLen - proj + 2.0 * uPx);
          col += uPulseColor * pulseVal;
        }

        if (max(col.r, max(col.g, col.b)) < 1e-4) discard;
        o = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  ctx.own(geo, material);

  return {
    mesh,
    uniforms,
    updateSegment(i, s) {
      setSegment(i, s);
      startAttr.needsUpdate = true;
      endAttr.needsUpdate = true;
      colorAttr.needsUpdate = true;
      styleAttr.needsUpdate = true;
    },
  };
}

/**
 * Instanced screen-space perpendicular tick marks along 3D threads (e.g. every 100 light-years).
 * ticks: array of { pos: [x,y,z], dir: [x,y,z], halfLen: cssPx, width?: cssPx, alpha?: 0..1, t: 0..1, major?: bool }
 */
export function createTickSet(ctx, ticks, { renderOrder = 6 } = {}) {
  const count = ticks.length;
  const geo = makeQuadBase();
  const aPos = new Float32Array(count * 3);
  const aDir = new Float32Array(count * 3);
  const aMeta = new Float32Array(count * 4);
  const aColor = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const tk = ticks[i];
    aPos.set(tk.pos, i * 3);
    aDir.set(tk.dir, i * 3);
    aMeta.set([tk.halfLen ?? 4.2, tk.width ?? 1.0, tk.alpha ?? 0.65, tk.t ?? 0], i * 4);
    aColor.set(tk.color ?? [0.85, 0.9, 1.0], i * 3);
  }

  geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(aPos, 3));
  geo.setAttribute('aDir', new THREE.InstancedBufferAttribute(aDir, 3));
  geo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(aMeta, 4));
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(aColor, 3));
  geo.instanceCount = count;

  const uniforms = {
    uRes: { value: new THREE.Vector2(1440, 900) },
    uPx: ctx.uPx,
    uNear: { value: 0.05 },
    uOpacity: { value: 0 },
    uReveal: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      in vec3 aPos, aDir, aColor;
      in vec4 aMeta; // x: halfLenCss, y: widthCss, z: alpha, w: t along thread
      uniform vec2 uRes;
      uniform float uPx, uNear, uOpacity, uReveal;

      out vec2 vLocal; // x: across tick (-halfW..+halfW), y: along tick (-halfL..+halfL)
      flat out vec3 vColor;
      flat out vec3 vDims; // x: coreHalfW, y: halfLen, z: alpha

      void main() {
        float rev = smoothstep(aMeta.w - 0.03, aMeta.w + 0.02, uReveal);
        float alpha = uOpacity * aMeta.z * rev;
        if (alpha <= 0.002) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        vec3 v0 = (viewMatrix * vec4(aPos, 1.0)).xyz;
        if (v0.z > -uNear * 1.2) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        // Project a nearby point along the thread to find the thread's 2D screen direction.
        float stepDist = max(abs(v0.z) * 0.02, 1.0);
        vec3 v1 = (viewMatrix * vec4(aPos + aDir * stepDist, 1.0)).xyz;
        vec4 c0 = projectionMatrix * vec4(v0, 1.0);
        vec4 c1 = projectionMatrix * vec4(v1, 1.0);
        vec2 p0 = (c0.xy / c0.w) * 0.5 * uRes;
        vec2 p1 = (c1.xy / c1.w) * 0.5 * uRes;
        vec2 d = p1 - p0;
        float dl = length(d);
        vec2 dir = dl > 1e-4 ? d / dl : vec2(1.0, 0.0);
        vec2 perp = vec2(-dir.y, dir.x);

        float halfLen = aMeta.x * uPx;
        float coreHalfW = aMeta.y * 0.5 * uPx;
        float pad = 1.3 * uPx;
        float qW = coreHalfW + pad;
        float qL = halfLen + pad;

        float sx = position.x;        // -1..1 across tick thickness
        float sy = position.y * 2.0 - 1.0; // -1..1 along tick length
        vec2 offsetPx = dir * (sx * qW) + perp * (sy * qL);
        vec2 ndc = (c0.xy / c0.w) + (offsetPx * 2.0) / uRes;
        gl_Position = vec4(ndc * c0.w, c0.z, c0.w);

        vLocal = vec2(sx * qW, sy * qL);
        vColor = aColor;
        vDims = vec3(coreHalfW, halfLen, alpha);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uPx;
      in vec2 vLocal;
      flat in vec3 vColor;
      flat in vec3 vDims;
      out vec4 o;

      void main() {
        float aa = 1.0 * uPx;
        float dx = abs(vLocal.x);
        float dy = max(0.0, abs(vLocal.y) - vDims.y);
        float dist = length(vec2(dx, dy));
        float shape = 1.0 - smoothstep(max(vDims.x - aa * 0.35, 0.0), vDims.x + aa, dist);
        // Slightly taper tick tips so they feel fine and etched.
        float tip = 1.0 - 0.35 * smoothstep(vDims.y * 0.55, vDims.y, abs(vLocal.y));
        float v = shape * tip * vDims.z;
        if (v < 1e-4) discard;
        o = vec4(vColor * v, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  ctx.own(geo, material);
  return { mesh, uniforms };
}

/**
 * Fine antialiased screen-space breathing ring that highlights a chosen star from afar.
 */
export function createStarRing(ctx, { renderOrder = 7 } = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -1, -1, 0,
     1, -1, 0,
    -1,  1, 0,
     1,  1, 0,
  ]), 3));
  geo.setIndex([0, 2, 1, 1, 2, 3]);

  const uniforms = {
    uCenter: { value: new THREE.Vector3() },
    uRes: { value: new THREE.Vector2(1440, 900) },
    uPx: ctx.uPx,
    uRadius: { value: 24 },
    uThickness: { value: 1.05 },
    uOpacity: { value: 0 },
    uColor: { value: new THREE.Vector3(1.0, 0.94, 0.86) },
  };

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform vec3 uCenter;
      uniform vec2 uRes;
      uniform float uPx, uRadius, uThickness, uOpacity;
      out vec2 vPx;
      flat out float vRadPx;

      void main() {
        if (uOpacity <= 0.002) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec4 c = projectionMatrix * viewMatrix * vec4(uCenter, 1.0);
        if (c.w <= 0.0) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        float radPx = uRadius * uPx;
        float quadHalf = radPx + (uThickness + 6.0) * uPx;
        vec2 ndc = (c.xy / c.w) + (position.xy * quadHalf * 2.0) / uRes;
        gl_Position = vec4(ndc * c.w, c.z, c.w);
        vPx = position.xy * quadHalf;
        vRadPx = radPx;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uPx, uThickness, uOpacity;
      uniform vec3 uColor;
      in vec2 vPx;
      flat in float vRadPx;
      out vec4 o;

      void main() {
        float r = length(vPx);
        float d = abs(r - vRadPx);
        float halfW = uThickness * 0.5 * uPx;
        float aa = 1.05 * uPx;
        float ring = 1.0 - smoothstep(max(halfW - aa * 0.35, 0.0), halfW + aa, d);
        float halo = exp(-pow(d / max(3.0 * uPx, 1.5), 2.0)) * 0.14;
        float a = (ring + halo) * uOpacity;
        if (a < 1e-4) discard;
        o = vec4(uColor * a, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  ctx.own(geo, material);
  return { mesh, uniforms };
}
