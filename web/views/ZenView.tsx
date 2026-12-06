import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Bell, BookOpenText, Check, CircleDashed, CloudRain, Minus, Pause, Play, Plus, SkipBack, SkipForward, Square, Volume1, Volume2, X } from 'lucide-react';
import { useStore } from '../lib/store.ts';
import { fmt } from '../lib/format.ts';
import { ambience, soundLevel, useAmbience } from '../lib/ambience.ts';
import { ALAFASY, JUZ_TABARAK, surahInfo } from '../lib/quran.ts';
import { ROUNDS, clock, phaseLabel, remainingMs, useZen, useZenNow, zen, type ZenTimer } from '../lib/zen.ts';
import { Slider, Switch } from '../components/Controls.tsx';

const R = 136;

/** Each changed digit slides up out of a soft blur, like a numeric text transition on iOS. */
function Digits({ text }: { text: string }) {
  const reduce = useReducedMotion();
  return (
    <span className="zen-digits" aria-hidden="true">
      {[...text].map((ch, i) => (
        <span key={i} className={ch === ':' ? 'colon' : 'slot'}>
          {/* Sizes the slot; the visible digits stack on top of it as they swap. */}
          <span className="sizer">{ch}</span>
          <AnimatePresence initial={false}>
            <motion.span
              key={ch}
              className="glyph"
              initial={reduce ? { opacity: 0 } : { y: '0.32em', opacity: 0, filter: 'blur(5px)' }}
              animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }}
              exit={reduce ? { opacity: 0 } : { y: '-0.32em', opacity: 0, filter: 'blur(5px)' }}
              transition={{ type: 'spring', stiffness: 260, damping: 26 }}
            >
              {ch}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

function Dial({ t, now }: { t: ZenTimer; now: number }) {
  const arc = useRef<SVGCircleElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const sweep = useRef(0);
  const phaseKey = `${t.phase}|${t.startedAt}|${t.round}`;
  const lastKey = useRef(phaseKey);
  const reduce = useReducedMotion();

  // A new focus session or break draws its ring in from nothing.
  if (lastKey.current !== phaseKey) {
    lastKey.current = phaseKey;
    if (t.running && !reduce) sweep.current = performance.now();
  }

  // The ring and the glow move every frame without re-rendering React.
  useEffect(() => {
    let raf = 0;
    let glow = 0;
    const frame = () => {
      const s = useZen.getState();
      const left = remainingMs(s);
      const p = s.phase === 'idle' ? 1 : s.length ? left / s.length : 0;
      const since = performance.now() - sweep.current;
      const grow = since < 1100 ? 1 - Math.pow(1 - since / 1100, 3) : 1;
      arc.current?.setAttribute('stroke-dashoffset', String(1 - Math.max(0, Math.min(1, p)) * grow));
      glow += (Math.min(1, soundLevel() * 6) - glow) * 0.08;
      face.current?.style.setProperty('--lvl', glow.toFixed(3));
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const label = phaseLabel(t);
  const sub =
    t.phase === 'focus'
      ? `Session ${(t.round % ROUNDS) + 1} of ${ROUNDS}`
      : t.phase === 'break'
        ? 'Rest your eyes'
        : t.ready
          ? 'Break over'
          : 'Ready when you are';

  return (
    <div ref={face} className="zen-dial" data-phase={t.phase} data-running={t.running}>
      <div className="zen-aura" />
      {t.pulse > 0 &&
        !reduce &&
        [0, 1, 2].map((i) => (
          <motion.span
            key={`${t.pulse}-${i}`}
            className="zen-ripple"
            initial={{ scale: 0.96, opacity: 0.7 - i * 0.12 }}
            animate={{ scale: 1.42 + i * 0.1, opacity: 0 }}
            transition={{ duration: 2.4, delay: i * 0.18, ease: [0.16, 1, 0.3, 1] }}
          />
        ))}
      <svg viewBox="0 0 300 300" aria-hidden="true">
        <defs>
          <linearGradient id="zen-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--zen-a)' }} />
            <stop offset="1" style={{ stopColor: 'var(--zen-b)' }} />
          </linearGradient>
        </defs>
        <circle className="zen-track" cx="150" cy="150" r={R} />
        <circle
          ref={arc}
          className="zen-arc"
          cx="150"
          cy="150"
          r={R}
          pathLength={1}
          strokeDasharray="1 1"
          strokeDashoffset={0}
          transform="rotate(-90 150 150)"
          stroke="url(#zen-grad)"
        />
      </svg>
      <div className="zen-face" role="timer" aria-live="off" aria-label={`${label}, ${clock(remainingMs(t, now))} left`}>
        <span className="zen-phase">{label}</span>
        <Digits text={clock(remainingMs(t, now))} />
        <span className="zen-sub">{sub}</span>
      </div>
    </div>
  );
}

function Stepper({ value, min, max, step, onChange, label }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="stepper zen-stepper" role="group" aria-label={label}>
      <button className="icon-btn" aria-label={`Shorter ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>
        <Minus />
      </button>
      <span className="v">{fmt.minutes(value)}</span>
      <button className="icon-btn" aria-label={`Longer ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>
        <Plus />
      </button>
    </div>
  );
}

const mmss = (s: number) => (Number.isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

function QuranRow() {
  const a = useAmbience();
  const settings = useStore((s) => s.settings);
  const update = useStore((s) => s.updateSettings);
  const [vol, setVol] = useState(settings.zenQuranVolume);
  useEffect(() => setVol(settings.zenQuranVolume), [settings.zenQuranVolume]);
  const s = surahInfo(a.surah);
  const pct = a.duration ? (a.time / a.duration) * 100 : 0;

  return (
    <>
      <div className="setting">
        <span className="badge-hue" style={{ ['--hue' as string]: 'var(--c-green)' }}>
          <BookOpenText />
        </span>
        <div className="text">
          <div>Quran</div>
          <div className="d">
            {ALAFASY.name} · {JUZ_TABARAK.name}
          </div>
        </div>
        <Switch
          checked={a.quran}
          label="Quran recitation"
          onChange={(on) => {
            ambience.prime();
            ambience.setQuranVolume(vol);
            ambience.setQuran(on);
            void update({ zenQuran: on });
          }}
        />
      </div>
      <div className="zen-now" data-on={a.quran}>
        <div className="zen-surah">
          <div className="zen-surah-head">
            <span className="name">{s.name}</span>
            <span className="ar" lang="ar" dir="rtl">
              {s.arabic}
            </span>
          </div>
          <div className="d">
            {s.meaning} · {s.ayahs} ayahs{a.loading && a.quranPlaying ? ' · loading…' : ''}
          </div>
          <div className="zen-progress" role="progressbar" aria-label="Recitation progress" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${pct}%` }} />
          </div>
          <div className="zen-times">
            <span>{mmss(a.time)}</span>
            <span>{a.duration ? mmss(a.duration) : '–:––'}</span>
          </div>
        </div>
        <div className="zen-transport">
          <button className="icon-btn" aria-label="Previous surah" onClick={() => ambience.step(-1)}>
            <SkipBack />
          </button>
          <select className="select" value={a.surah} onChange={(e) => ambience.select(Number(e.target.value))} aria-label="Surah">
            {JUZ_TABARAK.surahs.map((x) => (
              <option key={x.n} value={x.n}>
                {x.n}. {x.name}
              </option>
            ))}
          </select>
          <button className="icon-btn" aria-label="Next surah" onClick={() => ambience.step(1)}>
            <SkipForward />
          </button>
        </div>
        {a.error && <div className="error-text">{a.error}</div>}
        <div className="zen-vol">
          <Volume1 aria-hidden="true" />
          <Slider
            value={vol}
            min={0}
            max={1}
            step={0.01}
            label="Recitation volume"
            onChange={(v) => {
              setVol(v);
              ambience.setQuranVolume(v);
            }}
            onCommit={(v) => void update({ zenQuranVolume: v })}
          />
          <Volume2 aria-hidden="true" />
        </div>
        <div className="zen-credit">Audio from {ALAFASY.credit}</div>
      </div>
    </>
  );
}

function RainRow() {
  const rain = useAmbience((s) => s.rain);
  const settings = useStore((s) => s.settings);
  const update = useStore((s) => s.updateSettings);
  const [vol, setVol] = useState(settings.zenRainVolume);
  useEffect(() => setVol(settings.zenRainVolume), [settings.zenRainVolume]);
  return (
    <>
      <div className="setting">
        <span className="badge-hue" style={{ ['--hue' as string]: 'var(--c-blue)' }}>
          <CloudRain />
        </span>
        <div className="text">
          <div>Rain</div>
          <div className="d">Soft rain, falling on the wallpaper too</div>
        </div>
        <Switch
          checked={rain}
          label="Rain"
          onChange={(on) => {
            ambience.prime();
            ambience.setRain(on, vol);
            void update({ zenRain: on });
          }}
        />
      </div>
      <div className="zen-vol sub">
        <Volume1 aria-hidden="true" />
        <Slider
          value={vol}
          min={0}
          max={1}
          step={0.01}
          label="Rain volume"
          onChange={(v) => {
            setVol(v);
            ambience.setRainVolume(v);
          }}
          onCommit={(v) => void update({ zenRainVolume: v })}
        />
        <Volume2 aria-hidden="true" />
      </div>
    </>
  );
}

export function ZenView() {
  const t = useZen();
  const now = useZenNow();
  const settings = useStore((s) => s.settings);
  const update = useStore((s) => s.updateSettings);
  const focus = useStore((s) => s.focus);
  const today = useStore((s) => s.today);
  const deleteFocus = useStore((s) => s.deleteFocus);

  const todays = useMemo(() => focus.filter((f) => f.date === today).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)), [focus, today]);
  const total = todays.reduce((m, f) => m + f.minutes, 0);

  // Space starts and pauses, unless you're typing or on a button.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.code !== 'Space' || e.repeat || (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(el.tagName)))) return;
      e.preventDefault();
      zen.toggle();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const primary =
    t.phase === 'idle'
      ? { label: t.ready ? 'Next session' : 'Start', icon: Play, run: zen.start }
      : t.phase === 'break'
        ? t.running
          ? { label: 'Start focus', icon: Play, run: zen.start }
          : { label: 'Resume', icon: Play, run: zen.resume }
        : t.running
          ? { label: 'Pause', icon: Pause, run: zen.pause }
          : { label: 'Resume', icon: Play, run: zen.resume };
  const P = primary.icon;
  const cycleDone = t.phase === 'break' && t.longBreak ? ROUNDS : t.round % ROUNDS;

  return (
    <div className="page wide zen">
      <header className="view-head">
        <h1 className="view-title">Zen</h1>
        <span className="spacer" />
        {todays.length > 0 && (
          <span className="zen-today">
            {todays.length} {todays.length === 1 ? 'session' : 'sessions'} · {fmt.minutes(total)} today
          </span>
        )}
      </header>

      <div className="zen-layout">
        <div className="zen-col">
        <section className="zen-stage glass lens" aria-label="Timer">
          <Dial t={t} now={now} />

          <div className="zen-controls">
            <button className="zen-round-btn" aria-label="Stop" title="Stop" onClick={zen.stop} disabled={t.phase === 'idle' && !t.ready && t.round === 0}>
              <Square />
            </button>
            <motion.button className="zen-main" onClick={primary.run} whileTap={{ scale: 0.95 }} data-running={t.running && t.phase === 'focus'}>
              <P />
              <span>{primary.label}</span>
            </motion.button>
            <button
              className="zen-round-btn"
              aria-label={t.phase === 'break' ? 'End break' : 'Finish session early'}
              title={t.phase === 'break' ? 'End break' : 'Finish early'}
              onClick={zen.skip}
              disabled={t.phase === 'idle'}
            >
              <SkipForward />
            </button>
          </div>

          <div className="zen-rounds" aria-label={`${cycleDone} of ${ROUNDS} sessions done in this cycle`}>
            {Array.from({ length: ROUNDS }, (_, i) => (
              <span key={i} data-done={i < cycleDone} data-now={t.phase === 'focus' && i === t.round % ROUNDS} />
            ))}
          </div>
        </section>

          <section className="glass" aria-label="Today's sessions">
            <div className="panel-head">
              <span className="panel-title">Today</span>
              <span className="spacer" />
              {todays.length > 0 && <span className="small muted">{fmt.minutes(total)} of deep work</span>}
            </div>
            <div className="zen-sessions">
              {todays.length === 0 && <div className="faint small zen-empty">Sessions you finish show up here.</div>}
              <AnimatePresence initial={false}>
                {todays.map((f) => (
                  <motion.div
                    key={f.id}
                    className="zen-session"
                    layout
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0 }}
                  >
                    {f.completed ? <Check className="ok" aria-label="Completed" /> : <CircleDashed aria-label="Ended early" />}
                    <span>{fmt.time(new Date(f.startedAt))}</span>
                    <span className="muted">{fmt.minutes(f.minutes)}</span>
                    <span className="spacer" />
                    <button className="icon-btn sm" aria-label="Remove session" onClick={() => void deleteFocus(f.id)}>
                      <X />
                    </button>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </section>
        </div>

        <div className="zen-side">
          <section className="glass zen-sounds" aria-label="Sounds">
            <QuranRow />
            <RainRow />
            <div className="setting">
              <span className="badge-hue" style={{ ['--hue' as string]: 'var(--c-orange)' }}>
                <Bell />
              </span>
              <div className="text">
                <div>Chimes</div>
                <div className="d">A soft synth as a session starts, a bowl as it ends</div>
              </div>
              <Switch checked={settings.zenChimes} label="Chimes" onChange={(on) => void update({ zenChimes: on })} />
            </div>
          </section>

          <section className="glass zen-lengths" aria-label="Lengths">
            <div className="setting">
              <div className="text">
                <div>Focus</div>
              </div>
              <Stepper label="Focus" value={settings.zenFocus} min={5} max={180} step={5} onChange={(v) => void update({ zenFocus: v })} />
            </div>
            <div className="setting">
              <div className="text">
                <div>Break</div>
              </div>
              <Stepper label="Break" value={settings.zenBreak} min={1} max={30} step={1} onChange={(v) => void update({ zenBreak: v })} />
            </div>
            <div className="setting">
              <div className="text">
                <div>Long break</div>
                <div className="d">After every {ROUNDS}th session</div>
              </div>
              <Stepper label="Long break" value={settings.zenLongBreak} min={5} max={60} step={5} onChange={(v) => void update({ zenLongBreak: v })} />
            </div>
          </section>

        </div>
      </div>
    </div>
  );
}
