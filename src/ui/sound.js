// Ambient music made on the spot with Web Audio: no sound file. Silent until the visitor asks for it.
// A slow chord (pad), a bass, a few bells and some "air", all through one long reverb. Each chapter has its mood,
// and the big events (impact, supernova, first star) rise and fall with the scroll.
import { clamp, pulse, seg, smooth } from '../engine/math.js';

// root: MIDI note. chord: semitones above it. light: how bright the pad is (Hz). bells: per minute. air: level of the wind.
const MOODS = {
  intro: { root: 38, chord: [0, 7, 12, 16, 19, 23], light: 900, bells: 11, air: 0.05 },
  begin: { root: 33, chord: [0, 7, 12, 14, 19, 26], light: 520, bells: 3, air: 0.16 },
  dawn: { root: 36, chord: [0, 7, 12, 15, 19, 22], light: 420, bells: 5, air: 0.09 },
  enceladus: { root: 41, chord: [0, 7, 12, 15, 19, 26], light: 620, bells: 6, air: 0.07 },
  nebula: { root: 43, chord: [0, 7, 12, 16, 21, 26], light: 980, bells: 12, air: 0.08 },
  life: { root: 40, chord: [0, 7, 12, 14, 19, 23], light: 760, bells: 6, air: 0.07 },
  birth: { root: 38, chord: [0, 7, 12, 16, 21, 24], light: 700, bells: 7, air: 0.1 },
  theia: { root: 34, chord: [0, 7, 12, 13, 19], light: 480, bells: 1, air: 0.1 },
  worlds: { root: 41, chord: [0, 7, 12, 16, 19, 23, 26], light: 1050, bells: 9, air: 0.05 },
  orion: { root: 36, chord: [0, 7, 12, 16, 19, 23], light: 860, bells: 13, air: 0.04 },
  here: { root: 38, chord: [0, 7, 12, 16, 19, 26], light: 950, bells: 8, air: 0.05 },
  center: { root: 31, chord: [0, 7, 12, 15, 18], light: 360, bells: 2, air: 0.13 },
  andromeda: { root: 33, chord: [0, 7, 12, 15, 19, 22], light: 680, bells: 7, air: 0.07 },
  sunset: { root: 36, chord: [0, 7, 12, 15, 20, 22], light: 560, bells: 4, air: 0.1 },
  you: { root: 43, chord: [0, 7, 12, 16, 19, 23], light: 880, bells: 14, air: 0.03 },
};
MOODS.end = MOODS.intro;
MOODS.explore = { ...MOODS.worlds, bells: 7 };

// Rumble of the big events, as a function of the progress in the chapter.
const RUMBLE = {
  begin: (p) => 0.35 * (1 - smooth(seg(p, 0, 0.3))),
  dawn: (p) => 0.4 * pulse(p, 0.38, 0.5, 0.52, 0.75),
  life: (p, mass) => (mass >= 10 ? 1 : mass === 1 ? 0.3 : 0) * pulse(p, 0.66, 0.72, 0.74, 0.92),
  theia: (p) => pulse(p, 0.26, 0.36, 0.42, 0.8),
  center: (p) => 0.55 * smooth(seg(p, 0.2, 0.9)),
  sunset: (p) => 0.45 * pulse(p, 0.3, 0.66, 0.72, 0.95),
};

const hz = (note) => 440 * 2 ** ((note - 69) / 12);
const between = (a, b) => a + Math.random() * (b - a);

export class Sound {
  constructor() { this.on = false; this.id = null; this.wanted = { chapter: 'intro', p: 0 }; }

  toggle() {
    this.on = !this.on;
    if (this.on) {
      if (!this.ctx) this.build();
      this.ctx.resume();
      this.id = null;
      this.update(this.wanted);
      this.ring();
    } else clearTimeout(this.timer);
    this.fade(this.on ? 1.15 : 0, this.on ? 3 : 0.8);
    clearTimeout(this.sleep);
    if (!this.on) this.sleep = setTimeout(() => this.ctx.suspend(), 1400);
  }

  fade(to, seconds) {
    const g = this.master.gain, now = this.ctx.currentTime;
    g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(to, now + seconds);
  }

  build() {
    const c = this.ctx = new AudioContext({ latencyHint: 'playback' });
    this.master = c.createGain(); this.master.gain.value = 0;
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 5;
    this.master.connect(limit).connect(c.destination);
    this.dry = c.createGain(); this.dry.gain.value = 0.55; this.dry.connect(this.master);
    const hall = c.createConvolver(), wet = c.createGain(); hall.buffer = this.hall(6.5); wet.gain.value = 0.9;
    this.wet = c.createGain(); this.wet.connect(hall).connect(wet).connect(this.master);
    // Two choirs: one fades out while the other fades in with the next chord.
    this.choirs = [this.choir(), this.choir()];
    const noise = c.createBufferSource(); noise.buffer = this.noise(7); noise.loop = true; noise.start();
    this.air = this.wind(noise, 'bandpass', 640, 0.6); this.rumble = this.wind(noise, 'lowpass', 105, 0.9);
    const breath = c.createOscillator(), depth = c.createGain(); breath.frequency.value = 0.043; depth.gain.value = 260;
    breath.connect(depth).connect(this.air.filter.frequency); breath.start();
    // The tab in the background: no music.
    document.addEventListener('visibilitychange', () => { if (this.on) (document.hidden ? c.suspend() : c.resume()); });
  }

  hall(seconds) {
    const c = this.ctx, n = Math.floor(seconds * c.sampleRate), buffer = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buffer.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < n; i++) { const t = i / n; low += (Math.random() * 2 - 1 - low) * (0.55 * (1 - t) ** 2 + 0.03); d[i] = low * (1 - t) ** 3.2 * Math.min(1, i / 900); }
    }
    return buffer;
  }

  noise(seconds) {
    const c = this.ctx, n = Math.floor(seconds * c.sampleRate), buffer = c.createBuffer(1, n, c.sampleRate), d = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const fade = Math.floor(0.5 * c.sampleRate); // no click where it loops
    for (let i = 0; i < fade; i++) { const k = i / fade; d[i] = d[i] * Math.sqrt(k) + d[n - fade + i] * Math.sqrt(1 - k); }
    return buffer;
  }

  wind(source, type, frequency, q) {
    const filter = this.ctx.createBiquadFilter(), gain = this.ctx.createGain();
    filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; gain.gain.value = 0;
    source.connect(filter).connect(gain); gain.connect(this.dry); gain.connect(this.wet);
    return { filter, gain };
  }

  choir() {
    const c = this.ctx, out = c.createGain(), filter = c.createBiquadFilter();
    out.gain.value = 0; filter.type = 'lowpass'; filter.Q.value = 0.4; filter.frequency.value = 700;
    filter.connect(out); out.connect(this.dry); out.connect(this.wet);
    const voices = Array.from({ length: 7 }, (_, k) => {
      const gain = c.createGain(), pan = c.createStereoPanner(); gain.gain.value = 0; pan.pan.value = k ? ((k % 2) * 2 - 1) * (0.2 + k * 0.09) : 0;
      gain.connect(pan).connect(filter);
      const oscillators = [-1, 1].map((side) => { const o = c.createOscillator(); o.type = k === 0 ? 'triangle' : 'sawtooth'; o.detune.value = side * (3 + k * 1.3); o.connect(gain); o.start(); return o; });
      // Each voice breathes at its own pace, so that the chord is never still.
      const lfo = c.createOscillator(), swell = c.createGain(); lfo.frequency.value = 0.05 + k * 0.017; swell.gain.value = 0; lfo.connect(swell).connect(gain.gain); lfo.start();
      return { oscillators, gain, swell };
    });
    return { out, filter, voices };
  }

  /** Called every frame. Cheap: only acts when the mood changes. */
  update(at) {
    this.wanted = at;
    if (!this.on) return;
    const now = this.ctx.currentTime, mood = MOODS[at.chapter] ?? MOODS.intro;
    this.rumble.gain.gain.setTargetAtTime(0.8 * clamp(RUMBLE[at.chapter]?.(at.p, at.mass) ?? 0), now, 0.25);
    if (at.chapter === this.id) return;
    const first = this.id === null;
    this.id = at.chapter; this.mood = mood;
    const [next, old] = this.choirs.reverse(), time = first ? 0.5 : 2.2;
    old.out.gain.cancelScheduledValues(now); old.out.gain.setTargetAtTime(0, now, time);
    next.out.gain.cancelScheduledValues(now); next.out.gain.setTargetAtTime(1, now + (first ? 0 : 0.4), time);
    next.filter.frequency.setTargetAtTime(mood.light * 1.7, now, 1.5);
    next.voices.forEach((v, k) => {
      // A quiet bass, a fifth, and the rest of the chord one octave higher: it has to live on the speakers of a laptop.
      const step = mood.chord[k] === undefined ? undefined : mood.chord[k] + (k > 1 ? 12 : 0), level = step === undefined ? 0 : k === 0 ? 0.075 : 0.066 / (1 + k * 0.13);
      if (step !== undefined) v.oscillators.forEach((o) => o.frequency.setTargetAtTime(hz(mood.root + step), now, 0.02));
      v.gain.gain.setTargetAtTime(level, now, 0.3); v.swell.gain.setTargetAtTime(level * 0.55, now, 0.3);
    });
    this.air.gain.gain.setTargetAtTime(mood.air * 0.5, now, 2);
  }

  /** One bell, then the next one a moment later. */
  ring() {
    this.timer = setTimeout(() => { if (this.on && !document.hidden) this.bell(); if (this.on) this.ring(); }, (60 / this.mood.bells) * between(0.4, 1.6) * 1000);
  }

  bell() {
    const c = this.ctx, now = c.currentTime + 0.05, { root, chord } = this.mood;
    const f = hz(root + chord[Math.floor(between(2, chord.length))] + (Math.random() < 0.5 ? 24 : 36)), long = between(3.5, 6.5), loud = between(0.05, 0.12);
    const tone = c.createOscillator(), shimmer = c.createOscillator(), bend = c.createGain(), gain = c.createGain(), pan = c.createStereoPanner();
    tone.frequency.value = f; shimmer.frequency.value = f * 2.756; pan.pan.value = between(-0.8, 0.8);
    bend.gain.setValueAtTime(f * 0.7, now); bend.gain.exponentialRampToValueAtTime(0.5, now + long * 0.35);
    gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(loud, now + 0.012); gain.gain.exponentialRampToValueAtTime(0.0001, now + long);
    shimmer.connect(bend).connect(tone.frequency); tone.connect(gain).connect(pan); pan.connect(this.wet);
    tone.start(now); shimmer.start(now); tone.stop(now + long); shimmer.stop(now + long);
  }
}
