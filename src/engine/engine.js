import * as THREE from 'three';
import { Post, LOOK } from './post.js';
import { Pass, Volume, bake2D, bake3D, bakeNoise, fullscreenMesh, hdrTarget } from './passes.js';
import { createBackdrop, createSky } from './sky.js';
import { detectQuality } from './quality.js';
import { fetchJson, loadStars, loadTexture } from './assets.js';
import { clamp } from './math.js';

const UP = new THREE.Vector3(0, 1, 0), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Owns the canvas. Loads the scenes, draws one of them (or a mix of two), then applies the finish.
 * It knows nothing about scrolling or text.
 */
export class Engine {
  constructor({ canvas, scenes, tier, reduced = false }) {
    this.canvas = canvas; this.loaders = scenes; this.reduced = reduced;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.outputColorSpace = THREE.LinearSRGBColorSpace; // the finish pass encodes to sRGB
    r.toneMapping = THREE.NoToneMapping;
    r.autoClear = false; r.info.autoReset = false;
    r.setClearColor(0x000000, 1);
    this.quality = detectQuality(r.getContext(), tier); r.resetState();
    this.post = new Post(r);
    this.uPx = { value: 1 }; this.uTime = { value: 0 }; this.uView = { value: new THREE.Vector2(1, 1) };
    this.noise = bakeNoise(this.quality.tier === 'high' ? 128 : 64); // its content comes with load()
    this.entries = new Map();
    this.index = 0; this.scale = 1; this.times = [];
    this.moving = false; // the page says when the visitor is scrolling
    this.targets = {};
    this.resize();
  }

  // ---------- size ----------

  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(this.quality.maxPixels / (w * h))) * this.scale;
    const W = Math.max(2, Math.round(w * dpr)), H = Math.max(2, Math.round(h * dpr));
    this.width = w; this.height = h; this.aspect = w / h;
    if (W === this.W && H === this.H) return;
    this.W = W; this.H = H; this.uPx.value = H / h; this.uView.value.set(W, H);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(W, H, false);
    Object.values(this.targets).forEach((t) => t.dispose());
    this.targets = {};
    this.post.setSize(W, H);
    for (const e of this.entries.values()) e.ctx?.volumes.forEach((v) => v.now && v.setSize(W, H));
  }

  target(slot, samples) {
    const key = `${slot}${samples}`;
    return (this.targets[key] ??= hdrTarget(this.W, this.H, { depthBuffer: true, samples }));
  }

  /** Lowers the resolution when the device cannot keep up. */
  watch(dt) {
    if (dt > 0.12) { this.times.length = 0; return; }
    this.times.push(dt);
    if (this.times.length < 50) return;
    const median = this.times.sort((a, b) => a - b)[25];
    this.times.length = 0;
    const { before } = this;
    this.before = null;
    if (before && median > before.median * 0.92) { this.capped = true; this.scale = before.scale; this.resize(); return; } // fewer pixels did not help: the device limits the rate, to save its battery
    if (median > 1 / (this.capped ? 25 : 42) && this.scale > 0.5) { this.before = { median, scale: this.scale }; this.scale = Math.max(0.5, this.scale * (median > 1 / 25 ? 0.7 : 0.84)); this.resize(); }
  }

  // ---------- scenes ----------

  context(id) {
    const engine = this, r = this.renderer, owned = [];
    let gone = false; // a map may arrive after the scene was freed
    const ctx = {
      id, renderer: r, quality: this.quality, noise: this.noise.target.texture, uPx: this.uPx, uTime: this.uTime, uView: this.uView, reduced: this.reduced,
      volumes: [], materials: [], bakes: [],
      own: (...items) => { if (gone) items.forEach((x) => x?.dispose?.()); else owned.push(...items); return items[0]; },
      volume(options) { const v = new Volume(ctx, options); ctx.volumes.push(v); ctx.materials.push(...v.materials); return ctx.own(v); },
      pass(options) { const p = new Pass(options); ctx.materials.push(p.material); return ctx.own(p); },
      target: (w, h, options) => ctx.own(hdrTarget(w, h, options)),
      // The content is drawn at the end of load(): it cannot be read inside create().
      bake2D: (options) => { const b = bake2D(options); ctx.bakes.push(b); return ctx.own(b.target).texture; },
      bake3D: (options) => { const b = bake3D(options); ctx.bakes.push(b); return ctx.own(b.target).texture; },
      texture: async (name, options) => ctx.own(await loadTexture(r, name, engine.quality, options)),
      // The night sky is the same everywhere: one map for all the scenes, never freed.
      nightSky: () => (engine.nightSky ??= loadTexture(r, 'sky', engine.quality, { size: engine.quality.tier === 'high' ? 4096 : 2048 }).catch((e) => { engine.nightSky = null; throw e; })),
      stars: loadStars, json: fetchJson,
      sky: (options) => createSky(ctx, options),
      backdrop: (options) => createBackdrop(ctx, options),
      dispose: () => { gone = true; owned.splice(0).forEach((x) => x?.dispose?.()); },
    };
    return ctx;
  }

  /** Loads a scene, then prepares everything it needs little by little, so that the picture on screen keeps moving. */
  load(id) {
    let e = this.entries.get(id);
    if (e) return e.promise;
    e = { id, ready: false, patience: 5000 };
    this.entries.set(id, e);
    e.promise = (async () => {
      const r = this.renderer, module = await this.loaders[id](), noise = (this.noise.done ??= this.noise.run(r));
      e.ctx = this.context(id);
      e.scene = await module.create(e.ctx);
      const { scene, camera } = e.scene, parts = [], seen = new Set();
      for (const m of e.ctx.materials) { const bag = new THREE.Scene(); bag.add(fullscreenMesh(m)); parts.push([bag]); }
      scene.traverse((o) => { if (!o.material || seen.has(o.material)) return; seen.add(o.material); parts.push([o, scene]); });
      if (this.front) {
        await noise;
        for (const b of e.ctx.bakes) { await this.calm(e); await b.compile(r); } // bakes that share a shader compile it once
        for (const b of e.ctx.bakes) { await this.calm(e); await b.draw(r); }
        for (const [part, whole] of parts) { await this.calm(e); await r.compileAsync(part, camera, whole); }
        await this.calm(e);
        await this.rehearse(e);
      } else await Promise.all([noise, ...e.ctx.bakes.map((b) => b.run(r)), ...parts.map(([part, whole]) => r.compileAsync(part, camera, whole)), this.post.compile()]); // nothing on screen yet: all at once
      e.ready = true;
      return e;
    })();
    e.promise.catch(() => this.entries.delete(id));
    return e.promise;
  }

  /** A breath between two steps of a preparation. While the visitor moves, it waits for a calmer moment, five seconds in all for a scene. */
  async calm(e) { do await sleep(this.moving ? 40 : 4); while (this.moving && (e.patience -= 40) > 0); }

  /**
   * Draws every object once, out of sight: maps, shapes and shaders are ready on the graphics card now and not in the middle of the story.
   * A driver finishes a shader when it first draws with it, once with and once without multisampling: a scene that changes `msaa`
   * on the way lists in `moments` the points of its progress to rehearse.
   */
  async rehearse(e) {
    const { scene, ctx } = e, rest = () => this.calm(e), r = this.renderer, cam = scene.camera, away = {}, sent = new Set(), done = new Set();
    const draw = (samples) => {
      const was = r.getRenderTarget();
      r.setRenderTarget((away[samples] ??= hdrTarget(32, 20, { depthBuffer: true, samples }))); r.clear(true, true, false); r.render(scene.scene, cam); r.setRenderTarget(was);
    };
    const alone = async (o, samples) => { // layer 31 holds the only object to draw
      const key = `${o.geometry.uuid} ${o.material.uuid} ${samples}`, { mask } = o.layers, culled = o.frustumCulled;
      if (done.has(key)) return;
      done.add(key);
      for (const { value: map } of Object.values(o.material.uniforms ?? {})) {
        if (!map?.isTexture || map.isRenderTargetTexture || !map.image || !map.version || sent.has(map)) continue;
        sent.add(map); r.initTexture(map); await rest();
      }
      cam.layers.set(31); o.layers.set(31); o.frustumCulled = false;
      draw(samples);
      cam.layers.set(0); o.layers.mask = mask; o.frustumCulled = culled;
      await rest();
    };
    const visit = async (samples, all) => { // `all`: even what is hidden for now
      const seen = [], hidden = [];
      const walk = (o) => { if (!o.visible) { if (!all) return; hidden.push(o); o.visible = true; } if (o.material) seen.push(o); o.children.forEach(walk); };
      walk(scene.scene);
      for (const o of seen) await alone(o, samples);
      hidden.forEach((o) => { o.visible = false; });
    };
    let frame, usual;
    for (const shot of scene.shots ?? ['']) {
      for (const p of scene.moments ?? [0.5]) {
        frame = { ...this.frame({ cut: true }, 0, 0), shot, p };
        scene.update(frame); this.aim(scene, frame);
        const samples = scene.msaa ? this.quality.samples : 0;
        usual ??= samples;
        for (const slot of ['a', 'b']) r.initRenderTarget(this.target(slot, samples));
        await visit(samples, false);
        scene.prerender?.(r, frame);
        draw(samples);
        await rest();
      }
    }
    await visit(usual, true);
    for (const v of ctx.volumes) { v.setSize(this.W, this.H); v.render(r, cam, frame); v.fresh = true; await rest(); }
    Object.values(away).forEach((t) => t.dispose());
  }

  isReady(id) { return !!this.entries.get(id)?.ready; }
  get(id) { return this.entries.get(id)?.scene; }

  /** Frees everything a scene holds on the graphics card. */
  release(id) {
    const e = this.entries.get(id);
    if (!e?.ready) return;
    e.scene.dispose?.(); e.ctx.dispose();
    this.entries.delete(id);
  }

  // ---------- drawing ----------

  frame(state, time, dt) {
    return {
      time, dt, index: this.index, cut: !!state.cut, shift: state.shift ?? [0, 0], orbit: state.orbit ?? [0, 0], pointer: state.pointer ?? [0, 0],
      aspect: this.aspect, portrait: this.aspect < 0.9, width: this.width, height: this.height, reduced: this.reduced,
    };
  }

  aim(scene, frame) {
    const cam = scene.camera, base = cam.userData.fov ?? cam.fov;
    // In portrait, open the lens so that the subject keeps some room on the sides.
    const k = clamp(1.05 / this.aspect, 1, 1.75), half = Math.tan((base * Math.PI) / 360) * k;
    cam.aspect = this.aspect;
    cam.fov = (Math.atan(half) * 360) / Math.PI;
    cam.updateProjectionMatrix();
    const [yaw, pitch] = frame.orbit;
    if ((yaw || pitch) && scene.target) {
      cam.updateMatrixWorld();
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(new THREE.Quaternion().setFromAxisAngle(right, pitch));
      cam.position.sub(scene.target).applyQuaternion(q).add(scene.target);
      cam.quaternion.premultiply(q);
    }
    cam.projectionMatrix.elements[8] -= frame.shift[0];
    cam.projectionMatrix.elements[9] -= frame.shift[1];
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.updateMatrixWorld();
  }

  draw(slot, state, frame) {
    const e = this.entries.get(state.scene), { scene, ctx } = e, r = this.renderer;
    const f = { ...frame, shot: state.shot, p: state.p, cut: frame.cut || e.lastIndex !== this.index - 1 };
    e.lastIndex = this.index;
    e.frame = f;
    scene.update(f);
    this.aim(scene, f);
    for (const v of ctx.volumes) {
      if (!v.enabled || !v.mesh.visible) { v.fresh = true; continue; }
      v.setSize(this.W, this.H);
      v.render(r, scene.camera, f);
    }
    scene.prerender?.(r, f);
    const target = this.target(slot, scene.msaa ? this.quality.samples : 0);
    r.setRenderTarget(target);
    r.clear(true, true, false);
    r.render(scene.scene, scene.camera);
    return target;
  }

  /**
   * state: { a: { scene, shot, p }, b?: { scene, shot, p }, mix?, veil?: [r, g, b, k], shift?: [x, y], orbit?: [yaw, pitch], pointer?: [x, y], cut? }
   * shift moves the subject on screen (-1..1), to leave room for the text.
   */
  render(state, time, dt) {
    this.index++;
    this.uTime.value = time;
    const frame = this.frame(state, time, dt);
    let picture = this.draw('a', state.a, frame);
    const lookA = { ...LOOK, ...this.get(state.a.scene).look };
    let look = lookA;
    this.front = this.get(state.a.scene); this.frontId = state.a.scene;
    if (state.b && state.mix > 0) {
      const second = this.draw('b', state.b, frame), lookB = { ...LOOK, ...this.get(state.b.scene).look };
      picture = this.post.combine(picture, second, state.mix);
      look = Object.fromEntries(Object.keys(LOOK).map((k) => [k, lookA[k] + (lookB[k] - lookA[k]) * state.mix]));
      if (state.mix > 0.5) { this.front = this.get(state.b.scene); this.frontId = state.b.scene; }
    }
    this.post.render(picture, look, { veil: state.veil, shift: state.shift, seed: this.index });
    this.renderer.info.reset();
  }

  /** Points of the front scene that the page may label. */
  anchors() {
    const e = this.entries.get(this.frontId);
    return e?.scene.anchors?.(e.frame) ?? [];
  }

  /** Position of a 3D point on the page, in CSS pixels. `front` is false when it is behind the camera. */
  project(point, out = {}) {
    const v = new THREE.Vector3().copy(point).applyMatrix4(this.front.camera.matrixWorldInverse), front = v.z < 0;
    v.applyMatrix4(this.front.camera.projectionMatrix);
    out.x = (v.x * 0.5 + 0.5) * this.width; out.y = (0.5 - v.y * 0.5) * this.height; out.front = front;
    return out;
  }
}
