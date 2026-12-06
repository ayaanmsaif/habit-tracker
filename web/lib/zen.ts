/**
 * The Zen timer: focus sessions, a short break after each and a long one after every fourth.
 *
 * It lives outside any screen so it keeps running while you move around the app, and it is saved to the
 * device so a reload carries on where it was. Finished sessions are logged to the server. The bowl that ends
 * a session is scheduled on the audio clock in advance, so it rings on time even in a background tab.
 */
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useStore } from './store.ts';
import { audioRunning, zenCue, type ZenCue } from './sound.ts';
import { ambience, useAmbience } from './ambience.ts';
import { localToday } from '../../shared/dates.ts';

export type ZenPhase = 'idle' | 'focus' | 'break';
export const ROUNDS = 4;

export interface ZenTimer {
  phase: ZenPhase;
  running: boolean;
  endsAt: number | null;
  /** Time left while paused (ms). */
  remaining: number;
  /** Full length of the current phase (ms). */
  length: number;
  /** Focus sessions finished in this cycle of four. */
  round: number;
  longBreak: boolean;
  /** Focus time banked before the current stretch (ms); pauses don't count. */
  focused: number;
  stretchFrom: number | null;
  startedAt: string | null;
  startedOn: string | null;
  /** A break has just ended and the next session is waiting. */
  ready: boolean;
  /** Bumped when a session starts or resumes, or the phase changes, so the dial can ripple. */
  pulse: number;
}

const KEY = 'dew.zen';

const IDLE: ZenTimer = {
  phase: 'idle',
  running: false,
  endsAt: null,
  remaining: 0,
  length: 0,
  round: 0,
  longBreak: false,
  focused: 0,
  stretchFrom: null,
  startedAt: null,
  startedOn: null,
  ready: false,
  pulse: 0,
};

function restore(): ZenTimer {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && ['idle', 'focus', 'break'].includes(v.phase)) return { ...IDLE, ...v, pulse: 0 };
  } catch {
    /* start fresh */
  }
  return IDLE;
}

export const useZen = create<ZenTimer>(() => restore());
useZen.subscribe((s) => {
  try {
    const { pulse: _pulse, ...rest } = s;
    localStorage.setItem(KEY, JSON.stringify(rest));
  } catch {
    /* private mode */
  }
});

const get = useZen.getState;
const set = useZen.setState;
const prefs = () => useStore.getState().settings;
const ms = (minutes: number) => Math.round(minutes * 60_000);

// ---------- the end cue, scheduled ahead ----------

let armed: (() => void) | null = null;
let armedFor: number | null = null;

function arm(endsAt: number, cue: 'focusEnd' | 'breakEnd') {
  disarm();
  if (!prefs().zenChimes || !audioRunning()) return;
  armed = zenCue(cue, (endsAt - Date.now()) / 1000);
  armedFor = endsAt;
}

function disarm() {
  armed?.();
  armed = null;
  armedFor = null;
}

/** Ring a cue now unless it was scheduled for exactly this moment (or the moment passed long ago). */
function ringUnlessArmed(cue: ZenCue, at: number) {
  const wasArmed = armedFor === at;
  armed = null;
  armedFor = null;
  if (!wasArmed && prefs().zenChimes && Date.now() - at < 60_000) zenCue(cue);
}

const cue = (c: ZenCue) => prefs().zenChimes && zenCue(c);

// ---------- logging ----------

const focusedSoFar = (t: ZenTimer, now: number) => t.focused + (t.running && t.stretchFrom != null ? now - t.stretchFrom : 0);

function log(t: ZenTimer, focusedMs: number, completed: boolean) {
  const minutes = Math.round(focusedMs / 6000) / 10;
  if (minutes < 1) return;
  void useStore.getState().logFocus({
    startedAt: t.startedAt ?? new Date(Date.now() - focusedMs).toISOString(),
    date: t.startedOn ?? localToday(),
    minutes,
    planned: Math.round(t.length / 6000) / 10,
    completed,
  });
}

// ---------- phases ----------

let preFaded = false;

function beginFocus(now: number) {
  const length = ms(prefs().zenFocus);
  set((t) => ({
    phase: 'focus',
    running: true,
    endsAt: now + length,
    remaining: length,
    length,
    longBreak: false,
    focused: 0,
    stretchFrom: now,
    startedAt: new Date(now).toISOString(),
    startedOn: localToday(),
    ready: false,
    pulse: t.pulse + 1,
  }));
  preFaded = false;
  arm(now + length, 'focusEnd');
}

/** `at` is when the focus ended, so a late timer doesn't shorten the break. */
function beginBreak(t: ZenTimer, at: number) {
  const round = t.round + 1;
  const long = round % ROUNDS === 0;
  const length = ms(long ? prefs().zenLongBreak : prefs().zenBreak);
  set({
    phase: 'break',
    running: true,
    endsAt: at + length,
    remaining: length,
    length,
    round,
    longBreak: long,
    focused: 0,
    stretchFrom: null,
    pulse: t.pulse + 1,
  });
  arm(at + length, 'breakEnd');
}

function endBreak() {
  const t = get();
  set({ phase: 'idle', running: false, endsAt: null, remaining: 0, length: 0, ready: true, round: t.longBreak ? 0 : t.round, longBreak: false });
}

export const zen = {
  /** Start a focus session (from a break, this cuts the break short). */
  start() {
    const t = get();
    if (t.phase === 'focus') return t.running ? undefined : zen.resume();
    ambience.prime();
    if (t.phase === 'break') {
      disarm();
      // Starting straight out of the long break begins a new cycle.
      if (t.longBreak) set({ round: 0 });
    }
    const p = prefs();
    if (p.zenChimes) {
      ambience.hold(0.35);
      zenCue('start');
    }
    beginFocus(Date.now());
    if (p.zenRain && !useAmbience.getState().rain) ambience.setRain(true, p.zenRainVolume);
    if (p.zenQuran || useAmbience.getState().quran) ambience.setQuran(true, p.zenChimes ? 2.4 : 0);
  },

  pause() {
    const t = get();
    if (!t.running || t.phase === 'idle' || t.endsAt == null) return;
    const now = Date.now();
    set({
      running: false,
      remaining: Math.max(0, t.endsAt - now),
      endsAt: null,
      focused: t.phase === 'focus' ? focusedSoFar(t, now) : t.focused,
      stretchFrom: null,
    });
    disarm();
    if (t.phase === 'focus') ambience.hold(0.6);
    cue('pause');
  },

  resume() {
    const t = get();
    if (t.running || t.phase === 'idle') return;
    ambience.prime();
    const now = Date.now();
    set({ running: true, endsAt: now + t.remaining, stretchFrom: t.phase === 'focus' ? now : null, pulse: t.pulse + 1 });
    preFaded = false;
    arm(now + t.remaining, t.phase === 'focus' ? 'focusEnd' : 'breakEnd');
    cue('resume');
    if (t.phase === 'focus') ambience.release(prefs().zenChimes ? 1.1 : 0);
  },

  toggle() {
    const t = get();
    if (t.phase === 'idle') zen.start();
    else if (t.running) zen.pause();
    else zen.resume();
  },

  /** End the cycle. A focus session that's under way is logged for the time spent. */
  stop() {
    const t = get();
    if (t.phase === 'idle' && !t.ready && t.round === 0) return;
    if (t.phase === 'focus') log(t, focusedSoFar(t, Date.now()), false);
    disarm();
    set({ ...IDLE, pulse: t.pulse });
    ambience.hold(1.2);
    if (t.phase !== 'idle') cue('stop');
  },

  /** Finish the focus session early and take the break, or cut the break short. */
  skip() {
    const t = get();
    const now = Date.now();
    if (t.phase === 'focus') {
      log(t, focusedSoFar(t, now), false);
      disarm();
      ambience.hold(0.4);
      cue('focusEnd');
      beginBreak(t, now);
    } else if (t.phase === 'break') {
      disarm();
      endBreak();
    }
  },
};

// ---------- the clock ----------

function tick() {
  const now = Date.now();
  let t = get();
  const title = titleFor(t, now);
  if (document.title !== title) document.title = title;
  if (!t.running || t.endsAt == null) return;

  // Pick up the end cue once sound is allowed (after a reload it has to wait for a tap), and drop it if chimes go off.
  if (armedFor !== t.endsAt && prefs().zenChimes && audioRunning() && t.endsAt - now > 1500) arm(t.endsAt, t.phase === 'focus' ? 'focusEnd' : 'breakEnd');
  if (armed && !prefs().zenChimes) disarm();

  if (t.phase === 'focus') {
    // Let the recitation fade out before the bowl rings.
    if (!preFaded && t.endsAt - now < 1700) {
      preFaded = true;
      ambience.hold(Math.max(0.3, (t.endsAt - now) / 1000 - 0.1));
    }
    if (now >= t.endsAt) {
      const end = t.endsAt;
      log(t, t.focused + (end - (t.stretchFrom ?? end)), true);
      ringUnlessArmed('focusEnd', end);
      ambience.hold(0.3);
      beginBreak(t, end);
      t = get();
    }
  }
  if (t.phase === 'break' && t.running && t.endsAt != null && now >= t.endsAt) {
    ringUnlessArmed('breakEnd', t.endsAt);
    endBreak();
  }
}

let started = false;

export function startZenEngine() {
  if (started) return;
  started = true;
  tick();
  setInterval(tick, 250);
  document.addEventListener('visibilitychange', tick);
}

// ---------- reading the clock ----------

export function remainingMs(t: ZenTimer, now = Date.now()): number {
  if (t.phase === 'idle') return ms(prefs().zenFocus);
  return t.running && t.endsAt != null ? Math.max(0, t.endsAt - now) : t.remaining;
}

export function clock(msLeft: number): string {
  const s = Math.ceil(msLeft / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

export function phaseLabel(t: ZenTimer): string {
  if (t.phase === 'focus') return t.running ? 'Focus' : 'Paused';
  if (t.phase === 'break') return t.running ? (t.longBreak ? 'Long break' : 'Break') : 'Paused';
  return t.ready ? 'Ready' : 'Focus';
}

function titleFor(t: ZenTimer, now: number) {
  if (t.phase === 'idle') return 'Dew';
  const left = clock(remainingMs(t, now));
  return t.running ? `${left} · ${t.phase === 'focus' ? 'Focus' : 'Break'}` : `Paused · ${left}`;
}

/** Re-renders a few times a second while the timer runs. */
export function useZenNow(): number {
  const running = useZen((s) => s.running);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);
  return now;
}
