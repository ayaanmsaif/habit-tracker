/**
 * Zen's ambient sound: synthesised rain and the Quran recitation.
 *
 * Both play through one bus that the Zen dial listens to. The recitation is never mixed with the app's synth
 * sounds: while it plays, those effects stay quiet, and the timer pauses it around its own cues.
 */
import { create } from 'zustand';
import { audioContext, setEffectsQuiet } from './sound.ts';
import { ALAFASY, JUZ_TABARAK, surahInfo } from './quran.ts';

interface AmbienceState {
  rain: boolean;
  /** The recitation is switched on. */
  quran: boolean;
  /** It is audible right now (the timer holds it back during breaks and pauses). */
  quranPlaying: boolean;
  surah: number;
  time: number;
  duration: number;
  loading: boolean;
  error: string | null;
}

const SAVE_KEY = 'dew.quran';

function savedPosition(): { surah: number; time: number } {
  try {
    const v = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
    if (v && JUZ_TABARAK.surahs.some((s) => s.n === v.surah)) return { surah: v.surah, time: Math.max(0, Number(v.time) || 0) };
  } catch {
    /* fall through */
  }
  return { surah: JUZ_TABARAK.surahs[0].n, time: 0 };
}

const start = savedPosition();
export const useAmbience = create<AmbienceState>(() => ({
  rain: false,
  quran: false,
  quranPlaying: false,
  surah: start.surah,
  time: start.time,
  duration: 0,
  loading: false,
  error: null,
}));
const set = useAmbience.setState;
const get = useAmbience.getState;

// ---------- output bus ----------

let out: GainNode | null = null;
let analyser: AnalyserNode | null = null;
const levelBuf = new Float32Array(1024);

function bus(): { c: AudioContext; out: GainNode } | null {
  const c = audioContext();
  if (!c) return null;
  if (!out) {
    out = c.createGain();
    analyser = c.createAnalyser();
    analyser.fftSize = 1024;
    out.connect(c.destination);
    out.connect(analyser);
  }
  return { c, out };
}

/** Loudness of what Zen is playing right now (RMS, roughly 0-0.3). */
export function soundLevel(): number {
  if (!analyser) return 0;
  analyser.getFloatTimeDomainData(levelBuf);
  let sum = 0;
  for (let i = 0; i < levelBuf.length; i++) sum += levelBuf[i] * levelBuf[i];
  return Math.sqrt(sum / levelBuf.length);
}

const ramp = (c: AudioContext, p: AudioParam, to: number, seconds: number) => {
  p.cancelScheduledValues(c.currentTime);
  p.setValueAtTime(p.value, c.currentTime);
  p.linearRampToValueAtTime(to, c.currentTime + seconds);
};

// ---------- rain ----------

type Colour = 'white' | 'pink' | 'brown';
const noiseCache = new Map<Colour, AudioBuffer>();

/** Eight seconds of stereo noise that loops without a seam (the end is crossfaded into the start). */
function loopNoise(c: AudioContext, colour: Colour): AudioBuffer {
  const hit = noiseCache.get(colour);
  if (hit) return hit;
  const len = Math.floor(c.sampleRate * 8);
  const fade = 4096;
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(len + fade);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let last = 0;
    for (let i = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      if (colour === 'white') raw[i] = w * 0.5;
      else if (colour === 'pink') {
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        raw[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16;
      } else {
        last = (last + 0.02 * w) / 1.02;
        raw[i] = last * 3.5;
      }
    }
    const d = buf.getChannelData(ch);
    d.set(raw.subarray(0, len));
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      d[i] = raw[i] * t + raw[len + i] * (1 - t);
    }
  }
  noiseCache.set(colour, buf);
  return buf;
}

interface RainRig {
  gain: GainNode;
  stop(): void;
}

/** Rain from noise: a wash, a high hiss, a low rumble, slow gusts, and single drops scattered across the stereo field. */
function buildRain(c: AudioContext, dest: AudioNode): RainRig {
  const gain = c.createGain();
  gain.gain.value = 0;
  const tone = c.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 7000;
  tone.Q.value = 0.5;
  const mix = c.createGain();
  mix.connect(tone).connect(gain).connect(dest);

  const sources: AudioScheduledSourceNode[] = [];
  const filter = (type: BiquadFilterType, f: number, q = 0.7) => {
    const b = c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  };
  const layer = (colour: Colour, chain: AudioNode[], level: number) => {
    const src = c.createBufferSource();
    src.buffer = loopNoise(c, colour);
    src.loop = true;
    const g = c.createGain();
    g.gain.value = level;
    let n: AudioNode = src;
    for (const x of chain) n = n.connect(x);
    n.connect(g).connect(mix);
    src.start(c.currentTime, Math.random() * 7);
    sources.push(src);
    return g;
  };
  const lfo = (hz: number, depth: number, target: AudioParam) => {
    const o = c.createOscillator();
    o.frequency.value = hz;
    const g = c.createGain();
    g.gain.value = depth;
    o.connect(g).connect(target);
    o.start();
    sources.push(o);
  };

  const wash = layer('pink', [filter('highpass', 450), filter('lowpass', 3200)], 0.5);
  const hiss = layer('white', [filter('bandpass', 6200, 0.6)], 0.09);
  layer('brown', [filter('lowpass', 240)], 0.45);
  lfo(0.06, 0.16, wash.gain);
  lfo(0.11, 0.03, hiss.gain);

  const dropLen = Math.floor(c.sampleRate * 0.03);
  const dropBuf = c.createBuffer(1, dropLen, c.sampleRate);
  const dd = dropBuf.getChannelData(0);
  for (let i = 0; i < dropLen; i++) dd[i] = (Math.random() * 2 - 1) * Math.exp(-i / (dropLen * 0.18));

  const drop = (t: number) => {
    const s = c.createBufferSource();
    s.buffer = dropBuf;
    s.playbackRate.value = 0.6 + Math.random() * 0.9;
    const f = filter('bandpass', 1400 * Math.pow(4, Math.random()), 0.8 + Math.random() * 1.5);
    const p = c.createStereoPanner();
    p.pan.value = Math.random() * 1.6 - 0.8;
    const g = c.createGain();
    g.gain.value = 0.015 + Math.pow(Math.random(), 3) * 0.11;
    s.connect(f).connect(p).connect(g).connect(mix);
    s.start(t);
    s.onended = () => {
      s.disconnect();
      g.disconnect();
    };
    // Now and then a drop lands on something that rings.
    if (Math.random() < 0.06) {
      const o = c.createOscillator();
      const fr = 900 + Math.random() * 1700;
      o.frequency.setValueAtTime(fr, t);
      o.frequency.exponentialRampToValueAtTime(fr * 0.7, t + 0.08);
      const e = c.createGain();
      e.gain.setValueAtTime(0.0001, t);
      e.gain.exponentialRampToValueAtTime(0.012 + Math.random() * 0.014, t + 0.003);
      e.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(e).connect(p);
      o.start(t);
      o.stop(t + 0.1);
      o.onended = () => o.disconnect();
    }
  };

  // Drops are scheduled 1.2 s ahead, so throttled timers in a background tab don't leave gaps.
  const RATE = 26;
  let next = c.currentTime + 0.05;
  const schedule = () => {
    const horizon = c.currentTime + 1.2;
    if (next < c.currentTime) next = c.currentTime + 0.02;
    while (next < horizon) {
      drop(next);
      next += -Math.log(1 - Math.random()) / RATE;
    }
  };
  schedule();
  const timer = setInterval(schedule, 250);

  return {
    gain,
    stop() {
      clearInterval(timer);
      for (const s of sources) s.stop();
      setTimeout(() => {
        mix.disconnect();
        gain.disconnect();
      }, 100);
    },
  };
}

let rig: RainRig | null = null;
let rigStop: ReturnType<typeof setTimeout> | null = null;
let rainVolume = 0.5;
const rainGain = (v: number) => v * v * 1.6;

function setRain(on: boolean, volume?: number) {
  if (volume != null) rainVolume = volume;
  if (on) {
    const b = bus();
    if (!b) return;
    if (rigStop) clearTimeout(rigStop);
    rigStop = null;
    rig ??= buildRain(b.c, b.out);
    ramp(b.c, rig.gain.gain, rainGain(rainVolume), 2.5);
  } else if (rig) {
    const c = audioContext()!;
    const r = rig;
    ramp(c, r.gain.gain, 0, 1.6);
    if (rigStop) clearTimeout(rigStop);
    rigStop = setTimeout(() => {
      r.stop();
      if (rig === r) rig = null;
      rigStop = null;
    }, 1800);
  }
  set({ rain: on });
}

function setRainVolume(v: number) {
  rainVolume = v;
  const c = audioContext();
  if (rig && c && get().rain) rig.gain.gain.setTargetAtTime(rainGain(v), c.currentTime, 0.08);
}

// ---------- Quran ----------

let el: HTMLAudioElement | null = null;
let qGain: GainNode | null = null;
let source = 0;
let pendingSeek: number | null = null;
let playTimer: ReturnType<typeof setTimeout> | null = null;
let pauseTimer: ReturnType<typeof setTimeout> | null = null;
let lastSave = 0;
/** Bumped by every play request, so a stale one can tell it has been overtaken. */
let playToken = 0;
let quranVolume = 0.8;
const quranGain = (v: number) => v * v;

function save() {
  const time = Math.floor(el?.currentTime ?? get().time);
  lastSave = time;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ surah: get().surah, time }));
  } catch {
    /* private mode */
  }
}

function load(n: number, at: number) {
  if (!el) return;
  source = 0;
  pendingSeek = at > 1 ? at : null;
  set({ surah: n, time: at, duration: 0, error: null });
  el.src = ALAFASY.sources[0](n);
  save();
}

function player(): HTMLAudioElement | null {
  if (el) return el;
  const b = bus();
  if (!b) return null;
  const a = new Audio();
  a.crossOrigin = 'anonymous';
  a.preload = 'auto';
  qGain = b.c.createGain();
  qGain.gain.value = 0;
  b.c.createMediaElementSource(a).connect(qGain).connect(b.out);
  a.addEventListener('loadedmetadata', () => {
    set({ duration: a.duration });
    if (pendingSeek != null) {
      a.currentTime = Math.min(pendingSeek, Math.max(0, a.duration - 2));
      pendingSeek = null;
    }
  });
  a.addEventListener('timeupdate', () => {
    set({ time: a.currentTime });
    if (Math.abs(a.currentTime - lastSave) > 4) save();
  });
  a.addEventListener('waiting', () => set({ loading: true }));
  a.addEventListener('playing', () => set({ loading: false, error: null }));
  a.addEventListener('ended', () => {
    load(neighbour(1), 0);
    void a.play().catch(() => {});
  });
  a.addEventListener('error', () => {
    if (!a.getAttribute('src')) return;
    if (source + 1 < ALAFASY.sources.length) {
      source += 1;
      pendingSeek = get().time > 1 ? get().time : pendingSeek;
      a.src = ALAFASY.sources[source](get().surah);
      if (get().quranPlaying) void a.play().catch(() => {});
      return;
    }
    stopPlayback(0);
    set({ quran: false, loading: false, error: "Couldn't load the recitation. Check your connection and try again." });
  });
  el = a;
  load(get().surah, get().time);
  return a;
}

function neighbour(step: number): number {
  const list = JUZ_TABARAK.surahs;
  const i = list.findIndex((s) => s.n === get().surah);
  return list[(i + step + list.length) % list.length].n;
}

function startPlayback(delay = 0) {
  if (playTimer) clearTimeout(playTimer);
  playTimer = null;
  const go = () => {
    playTimer = null;
    const a = player();
    if (!a || !qGain) return;
    if (pauseTimer) clearTimeout(pauseTimer);
    pauseTimer = null;
    playToken += 1;
    set({ loading: a.readyState < 3, error: null });
    a.play()
      .then(() => {
        const c = audioContext()!;
        ramp(c, qGain!.gain, quranGain(quranVolume), 1.6);
        set({ quranPlaying: true });
        setEffectsQuiet(true);
        mediaSession();
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError') return;
        set({ quranPlaying: false, loading: false, error: err.name === 'NotAllowedError' ? 'Tap the switch again to start the recitation.' : "Couldn't play the recitation." });
      });
  };
  if (delay > 0) playTimer = setTimeout(go, delay * 1000);
  else go();
}

function stopPlayback(fade = 0.8) {
  if (playTimer) clearTimeout(playTimer);
  playTimer = null;
  setEffectsQuiet(false);
  set({ quranPlaying: false });
  if (!el || el.paused || !qGain) return;
  const c = audioContext()!;
  ramp(c, qGain.gain, 0, fade);
  if (pauseTimer) clearTimeout(pauseTimer);
  const a = el;
  pauseTimer = setTimeout(() => {
    pauseTimer = null;
    a.pause();
    save();
  }, fade * 1000 + 60);
}

let sessionReady = false;

function mediaSession() {
  if (!('mediaSession' in navigator)) return;
  const s = surahInfo(get().surah);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: `${s.name} · ${s.meaning}`,
    artist: ALAFASY.name,
    album: JUZ_TABARAK.name,
    artwork: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
  });
  if (sessionReady) return;
  sessionReady = true;
  navigator.mediaSession.setActionHandler('play', () => ambience.setQuran(true));
  navigator.mediaSession.setActionHandler('pause', () => ambience.setQuran(false));
  navigator.mediaSession.setActionHandler('nexttrack', () => ambience.step(1));
  navigator.mediaSession.setActionHandler('previoustrack', () => ambience.step(-1));
}

let primed = false;

export const ambience = {
  /**
   * Call from inside a tap or click. Starts audio and unlocks the player, so it can begin later from a timer
   * (Safari on iPhone only lets media start during a tap).
   */
  prime() {
    bus();
    if (primed) return;
    const a = player();
    if (!a) return;
    primed = true;
    const token = ++playToken;
    if (a.paused)
      void a
        .play()
        .then(() => {
          if (token === playToken) a.pause();
        })
        .catch(() => {
          primed = false;
        });
  },

  setRain,
  setRainVolume,

  /** Switch the recitation on (after `delay` seconds) or off. */
  setQuran(on: boolean, delay = 0) {
    set({ quran: on });
    if (on) startPlayback(delay);
    else stopPlayback(0.8);
  },

  setQuranVolume(v: number) {
    quranVolume = v;
    const c = audioContext();
    if (qGain && c && get().quranPlaying) qGain.gain.setTargetAtTime(quranGain(v), c.currentTime, 0.08);
  },

  /** Fade the recitation out but leave it switched on, e.g. for a break. */
  hold(fade = 0.8) {
    if (get().quran) stopPlayback(fade);
  },

  /** Bring a held recitation back. */
  release(delay = 0) {
    if (get().quran && !get().quranPlaying) startPlayback(delay);
  },

  select(n: number) {
    const a = player();
    if (!a) return set({ surah: n, time: 0 });
    load(n, 0);
    if (get().quranPlaying) void a.play().catch(() => {});
    mediaSession();
  },

  step(dir: 1 | -1) {
    // Back from more than a few seconds in restarts the surah, as on a music player.
    if (dir === -1 && el && el.currentTime > 5) {
      el.currentTime = 0;
      return;
    }
    ambience.select(neighbour(dir));
  },

  seek(seconds: number) {
    if (el && Number.isFinite(el.duration)) el.currentTime = Math.max(0, Math.min(seconds, el.duration - 0.5));
  },
};
