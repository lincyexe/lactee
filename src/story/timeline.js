// From the scroll position to what is on screen.
import { clamp, lerp, seg, smooth } from '../engine/math.js';

export class Timeline {
  constructor(chapters) { this.chapters = chapters; this.measure(800); }

  measure(vh) {
    this.vh = vh; let y = 0;
    this.spans = this.chapters.map((c) => ({ top: y, size: c.screens * vh, end: (y += c.screens * vh) }));
    this.total = y;
  }

  /** The playhead goes from 0 (page at the top) to total (page at the bottom). */
  playhead(scroll) { return clamp(scroll / Math.max(1, this.total - this.vh)) * this.total; }
  scrollAt(i, p) { return ((this.spans[i].top + this.spans[i].size * p) / this.total) * (this.total - this.vh); }

  locate(y) {
    y = clamp(y, 0, this.total - 0.001);
    const i = this.spans.findIndex((s) => y < s.end);
    return { i, p: (y - this.spans[i].top) / this.spans[i].size };
  }

  shot(i, p) {
    const c = this.chapters[i], [a, b] = c.range ?? [0, 1];
    return { scene: c.scene, shot: c.shot, p: lerp(a, b, clamp(p)) };
  }

  /** What the engine must draw: one shot, or two during a cross-fade, and a veil of dark or light. */
  picture(y) {
    const { i, p } = this.locate(y), span = this.spans[i], state = { i, p, a: this.shot(i, p), b: null, mix: 0, veil: null, shift: this.chapters[i].shift ?? 1 };
    const near = y - span.top < span.end - y ? i - 1 : i; // index of the chapter before the closest boundary
    if (near < 0 || near >= this.chapters.length - 1) return state;
    const from = this.chapters[near], to = this.chapters[near + 1], edge = this.spans[near].end, d = (y - edge) / this.vh;
    if (from.veil === 'mix' && from.scene !== to.scene) {
      const k = smooth(seg(d, -0.24, 0.24));
      if (k > 0 && k < 1) Object.assign(state, { a: this.shot(near, 1 - Math.max(0, -d * this.vh) / this.spans[near].size), b: this.shot(near + 1, Math.max(0, d * this.vh) / this.spans[near + 1].size), mix: k, shift: lerp(from.shift ?? 1, to.shift ?? 1, k) });
      return state;
    }
    const light = Array.isArray(from.veil), w = !light ? 0.2 : d < 0 ? 0.34 : 0.24, k = 1 - smooth(Math.abs(d) / w);
    if (k > 0) state.veil = [...(light ? from.veil : [0, 0, 0]), k];
    return state;
  }

  /** How visible a beat is (0..1) and how far it has moved. */
  beat(i, beat, here) {
    const n = this.chapters[i].screens, [a, b] = beat.at;
    // Distance in screens, so that neighbours of the current chapter fade out properly too.
    const p = here.i === i ? here.p : here.i < i ? -1 : 2;
    const into = smooth(seg((p - a) * n, 0, 0.16)), out = smooth(seg((b - p) * n, 0, 0.14));
    const first = i === 0 && a === 0;
    return { show: (first ? 1 : into) * out, move: (first ? 0 : 1 - into) * 22 - (1 - out) * 16 };
  }

  /** The next (or previous) stop for the keyboard. */
  step(here, direction) {
    const stops = this.chapters.flatMap((c, i) => c.beats.map((b) => ({ i, p: Math.min(0.96, (b.at[0] + Math.min(1, b.at[1])) / 2) })));
    const now = here.i + here.p;
    return direction > 0 ? stops.find((s) => s.i + s.p > now + 0.02) : stops.reverse().find((s) => s.i + s.p < now - 0.02);
  }
}
