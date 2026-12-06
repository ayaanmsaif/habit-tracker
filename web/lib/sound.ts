// Synthesised sound effects: every sound is built from oscillators at play time, so nothing is downloaded.

let ctx: AudioContext | null = null;
let master: GainNode;
let wet: GainNode;
let echo: GainNode;
let enabled = true;
let volume = 0.7;
/** Set while the Quran recitation is playing: the app's own effects keep quiet over it. */
let quiet = false;

export function setEffectsQuiet(q: boolean) {
  quiet = q;
}

export function configureSound(opts: { enabled: boolean; volume: number }) {
  enabled = opts.enabled;
  volume = opts.volume;
  if (ctx) master.gain.setTargetAtTime(volume * 0.9, ctx.currentTime, 0.05);
}

function impulse(c: AudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

/** The shared audio context, created on first use (Zen's sounds need it even with effects turned off). */
export function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    master = ctx.createGain();
    master.gain.value = volume * 0.9;
    master.connect(comp).connect(ctx.destination);

    const reverb = ctx.createConvolver();
    reverb.buffer = impulse(ctx, 2.6, 3.2);
    wet = ctx.createGain();
    wet.gain.value = 0.9;
    wet.connect(reverb).connect(master);

    // Ping-pong-ish feedback delay for the synth tail.
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.23;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 3200;
    echo = ctx.createGain();
    echo.gain.value = 0.6;
    echo.connect(delay);
    delay.connect(tone).connect(fb).connect(delay);
    tone.connect(master);
    tone.connect(wet);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** True once the browser lets the page make sound (after a tap or click). */
export const audioRunning = () => ctx?.state === 'running';

function audio(): AudioContext | null {
  return enabled && !quiet ? audioContext() : null;
}

interface Voice {
  freq: number;
  type?: OscillatorType;
  at?: number;
  attack?: number;
  decay?: number;
  gain?: number;
  glideFrom?: number;
  glideTime?: number;
  reverb?: number;
  delay?: number;
  pan?: number;
  cutoff?: number;
  cutoffTo?: number;
  detune?: number;
  /** Where the voice goes instead of the shared outputs (so a scheduled cue can be silenced). */
  bus?: Bus;
}

interface Bus {
  dry: AudioNode;
  wet: AudioNode;
  echo: AudioNode;
}

function voice(c: AudioContext, v: Voice): AudioScheduledSourceNode {
  const t = c.currentTime + (v.at ?? 0);
  const attack = v.attack ?? 0.005;
  const decay = v.decay ?? 0.3;
  const osc = c.createOscillator();
  osc.type = v.type ?? 'sine';
  osc.detune.value = v.detune ?? 0;
  if (v.glideFrom) {
    osc.frequency.setValueAtTime(v.glideFrom, t);
    osc.frequency.exponentialRampToValueAtTime(v.freq, t + (v.glideTime ?? 0.06));
  } else osc.frequency.setValueAtTime(v.freq, t);

  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(v.gain ?? 0.2, t + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);

  let node: AudioNode = osc;
  if (v.cutoff) {
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 6;
    f.frequency.setValueAtTime(v.cutoff, t);
    if (v.cutoffTo) f.frequency.exponentialRampToValueAtTime(v.cutoffTo, t + attack + decay * 0.6);
    node.connect(f);
    node = f;
  }
  node.connect(env);
  const pan = c.createStereoPanner();
  pan.pan.value = v.pan ?? 0;
  env.connect(pan);
  pan.connect(v.bus?.dry ?? master);
  if (v.reverb) {
    const s = c.createGain();
    s.gain.value = v.reverb;
    pan.connect(s).connect(v.bus?.wet ?? wet);
  }
  if (v.delay) {
    const s = c.createGain();
    s.gain.value = v.delay;
    pan.connect(s).connect(v.bus?.echo ?? echo);
  }
  osc.start(t);
  osc.stop(t + attack + decay + 0.05);
  osc.onended = () => {
    osc.disconnect();
    env.disconnect();
    pan.disconnect();
  };
  return osc;
}

let breathBuf: AudioBuffer | null = null;

/** A soft rush of filtered noise sweeping up (or down), like a breath. */
function breath(c: AudioContext, o: { at?: number; dur: number; from: number; to: number; gain: number; reverb?: number; bus?: Bus }): void {
  const t = c.currentTime + (o.at ?? 0);
  if (!breathBuf) {
    const len = c.sampleRate * 3;
    breathBuf = c.createBuffer(1, len, c.sampleRate);
    const d = breathBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource();
  src.buffer = breathBuf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.4;
  bp.frequency.setValueAtTime(o.from, t);
  bp.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(o.gain, t + o.dur * 0.55);
  env.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(bp).connect(env).connect(o.bus?.dry ?? master);
  if (o.reverb) {
    const s = c.createGain();
    s.gain.value = o.reverb;
    env.connect(s).connect(o.bus?.wet ?? wet);
  }
  src.start(t, Math.random() * 1.5);
  src.stop(t + o.dur + 0.05);
  src.onended = () => {
    src.disconnect();
    env.disconnect();
  };
}

/** A struck singing bowl: inharmonic partials that ring and beat slowly against a detuned twin. */
function bowl(c: AudioContext, f: number, o: { at?: number; gain?: number; length?: number; bus?: Bus } = {}) {
  const g = o.gain ?? 1;
  const len = o.length ?? 1;
  const partials: [ratio: number, gain: number, decay: number][] = [
    [1, 0.1, 5.5],
    [2.76, 0.045, 4],
    [5.4, 0.02, 2.6],
    [8.9, 0.009, 1.6],
  ];
  for (const [r, pg, d] of partials) {
    voice(c, { freq: f * r, at: o.at, attack: 0.006, decay: d * len, gain: pg * g, reverb: 0.55, bus: o.bus });
    voice(c, { freq: f * r + 0.9, at: o.at, attack: 0.008, decay: d * len * 0.9, gain: pg * g * 0.5, reverb: 0.55, pan: 0.2, bus: o.bus });
  }
}

// Zen cues are pitched in D: muted (low-passed) synths, a breath of air, singing bowls.
const D2 = 73.42;
const D3 = 146.83;
const A3 = 220;
const D4 = 293.66;
const E4 = 329.63;
const A4 = 440;
const E5 = 659.25;
const A5 = 880;

export type ZenCue = 'start' | 'pause' | 'resume' | 'focusEnd' | 'breakEnd' | 'stop';

/**
 * Play a Zen cue, now or `delay` seconds ahead. Scheduling ahead keeps the end-of-session bowl on time in a
 * background tab, where timers are throttled. Returns a function that cancels it.
 */
export function zenCue(cue: ZenCue, delay = 0): () => void {
  const c = audioContext();
  if (!c) return () => {};
  const at = Math.max(0, delay);
  const gains = [c.createGain(), c.createGain(), c.createGain()];
  gains[0].connect(master);
  gains[1].connect(wet);
  gains[2].connect(echo);
  const bus: Bus = { dry: gains[0], wet: gains[1], echo: gains[2] };
  const v = (x: Voice) => voice(c, { ...x, at: at + (x.at ?? 0), bus });
  switch (cue) {
    case 'start':
      v({ freq: D2, attack: 0.5, decay: 2.6, gain: 0.12 });
      for (const [f, d] of [
        [D3, -6],
        [D3, 6],
        [A3, -5],
        [A3, 7],
      ] as const)
        v({ freq: f, type: 'triangle', detune: d, attack: 0.8, decay: 3, gain: 0.045, cutoff: 420, cutoffTo: 1200, reverb: 0.9 });
      [D4, A4, E5, A5].forEach((f, i) =>
        v({ freq: f, type: 'triangle', at: i * 0.18, attack: 0.012, decay: 1.5, gain: 0.06 - i * 0.008, cutoff: 1700, cutoffTo: 560, reverb: 0.7, delay: 0.3, pan: i % 2 ? 0.3 : -0.3 }),
      );
      breath(c, { at, dur: 1.5, from: 320, to: 1900, gain: 0.035, reverb: 0.6, bus });
      break;
    case 'resume':
      v({ freq: E4, type: 'triangle', attack: 0.012, decay: 0.7, gain: 0.05, cutoff: 1400, cutoffTo: 520, reverb: 0.6 });
      v({ freq: A4, type: 'triangle', at: 0.14, attack: 0.012, decay: 1, gain: 0.05, cutoff: 1400, cutoffTo: 520, reverb: 0.6, delay: 0.25 });
      breath(c, { at, dur: 0.9, from: 400, to: 1500, gain: 0.02, reverb: 0.5, bus });
      break;
    case 'pause':
      v({ freq: A4, type: 'triangle', attack: 0.012, decay: 0.6, gain: 0.05, cutoff: 1300, cutoffTo: 480, reverb: 0.6 });
      v({ freq: E4, type: 'triangle', at: 0.14, attack: 0.012, decay: 0.9, gain: 0.05, cutoff: 1300, cutoffTo: 480, reverb: 0.6 });
      break;
    case 'stop':
      v({ freq: D2, attack: 0.05, decay: 1.4, gain: 0.08 });
      v({ freq: D3, type: 'triangle', attack: 0.02, decay: 1.2, gain: 0.06, cutoff: 700, cutoffTo: 300, reverb: 0.7 });
      breath(c, { at, dur: 1, from: 1500, to: 300, gain: 0.02, reverb: 0.5, bus });
      break;
    case 'focusEnd':
      bowl(c, A3, { at, bus });
      bowl(c, D4, { at: at + 1.1, gain: 0.7, bus });
      v({ freq: D2, at: 0.02, attack: 0.3, decay: 3, gain: 0.07 });
      break;
    case 'breakEnd':
      bowl(c, D4, { at, gain: 0.8, length: 0.6, bus });
      bowl(c, A4, { at: at + 0.5, gain: 0.7, length: 0.6, bus });
      break;
  }
  // Free the bus once the cue has rung out.
  const done = setTimeout(() => gains.forEach((g) => g.disconnect()), (at + 12) * 1000);
  return () => {
    clearTimeout(done);
    for (const g of gains) g.gain.setTargetAtTime(0, c.currentTime, 0.04);
    setTimeout(() => gains.forEach((g) => g.disconnect()), 400);
  };
}

function noiseTick(c: AudioContext, at = 0, gain = 0.05, freq = 5200) {
  const t = c.currentTime + at;
  const len = Math.floor(c.sampleRate * 0.02);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = 3;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(master);
  src.start(t);
}

// D major pentatonic, rising: each completed habit of the day plays the next note.
const SCALE = [587.33, 659.25, 739.99, 880, 987.77, 1174.66, 1318.51, 1479.98, 1760, 1975.53];
const note = (i: number) => SCALE[Math.max(0, Math.min(SCALE.length - 1, i))];

export const sound = {
  /** A water-drop "plip" whose pitch rises with each habit done today. */
  drop(step: number) {
    const c = audio();
    if (!c) return;
    const f = note(step);
    voice(c, { freq: f, glideFrom: f * 0.52, glideTime: 0.07, decay: 0.42, gain: 0.32, reverb: 0.45, delay: 0.18 });
    voice(c, { freq: f * 2, type: 'triangle', glideFrom: f, glideTime: 0.05, decay: 0.16, gain: 0.05, reverb: 0.3, pan: 0.2 });
    voice(c, { freq: f * 1.5, type: 'sine', at: 0.06, decay: 0.5, gain: 0.04, reverb: 0.6, delay: 0.3, pan: -0.25 });
    noiseTick(c, 0, 0.04, 6400);
  },

  /** Reverse drop for un-checking. */
  undrop() {
    const c = audio();
    if (!c) return;
    voice(c, { freq: 330, glideFrom: 660, glideTime: 0.12, decay: 0.22, gain: 0.14, reverb: 0.25 });
  },

  /** Short pluck for a count step; pitch follows how full the habit is. */
  tick(fill: number) {
    const c = audio();
    if (!c) return;
    const f = note(Math.round(fill * 6));
    voice(c, { freq: f, type: 'triangle', glideFrom: f * 0.8, glideTime: 0.03, decay: 0.14, gain: 0.12, reverb: 0.3, delay: 0.12 });
    noiseTick(c, 0, 0.02, 7000);
  },

  /** The perfect-day chord: a rising synth arpeggio over a warm pad, then a shimmer. */
  perfect() {
    const c = audio();
    if (!c) return;
    const arp = [293.66, 369.99, 440, 554.37, 659.25, 880, 1108.73, 1318.51];
    arp.forEach((f, i) => {
      const pan = (i % 2 ? 0.35 : -0.35) * (i / arp.length);
      voice(c, { freq: f, type: 'sawtooth', at: i * 0.075, attack: 0.01, decay: 0.55, gain: 0.07, cutoff: 900 + i * 380, cutoffTo: 5200, reverb: 0.5, delay: 0.35, pan });
      voice(c, { freq: f * 2, type: 'sine', at: i * 0.075 + 0.01, decay: 0.3, gain: 0.03, reverb: 0.6, pan: -pan });
    });
    for (const [f, d] of [
      [146.83, -7],
      [220, 6],
      [369.99, -5],
      [554.37, 7],
    ] as const) {
      voice(c, { freq: f, type: 'sawtooth', attack: 0.35, decay: 2.6, gain: 0.035, detune: d, cutoff: 700, cutoffTo: 2400, reverb: 0.8 });
      voice(c, { freq: f, type: 'sawtooth', attack: 0.4, decay: 2.6, gain: 0.03, detune: -d, cutoff: 700, cutoffTo: 2200, reverb: 0.8 });
    }
    voice(c, { freq: 73.42, attack: 0.25, decay: 2.2, gain: 0.16 });
    voice(c, { freq: 1760, at: 0.7, attack: 0.02, decay: 1.6, gain: 0.05, reverb: 0.9, delay: 0.5, pan: 0.4 });
    voice(c, { freq: 2349.32, at: 0.82, attack: 0.02, decay: 1.6, gain: 0.04, reverb: 0.9, delay: 0.5, pan: -0.4 });
    voice(c, { freq: 2959.96, at: 0.95, attack: 0.02, decay: 1.8, gain: 0.03, reverb: 1, delay: 0.5 });
  },

  /** Barely-there tap for navigation and toggles. */
  tap() {
    const c = audio();
    if (!c) return;
    voice(c, { freq: 1900, glideFrom: 2400, glideTime: 0.02, decay: 0.05, gain: 0.025 });
  },
};
