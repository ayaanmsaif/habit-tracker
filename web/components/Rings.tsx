import { useEffect, useId, useRef, useState } from 'react';
import { motion, useAnimate, useReducedMotion } from 'motion/react';

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

// ---------- habit check ----------

interface CheckProps {
  /** 0-1: how far an amount habit is towards its target. */
  fill: number;
  done: boolean;
  color: string;
  label: string;
  onClick: () => void;
}

/**
 * A check circle, as in Reminders: an outline that fills with the habit's colour and draws a tick.
 * Amount habits show their progress as an arc round the outline until the target is met.
 */
export function CheckCircle({ fill, done, color, label, onClick }: CheckProps) {
  const hue = `var(--c-${color})`;
  const [scope, animate] = useAnimate();
  const [ping, setPing] = useState(0);
  const prev = useRef({ done, fill });
  const reduce = useReducedMotion();
  const f = clamp01(fill);

  useEffect(() => {
    const p = prev.current;
    if (!reduce && scope.current) {
      if (done && !p.done) {
        setPing((n) => n + 1);
        animate(scope.current, { scale: [1, 0.82, 1.1, 1] }, { duration: 0.45, ease: [0.3, 0, 0.2, 1] });
      } else if (!done && fill > p.fill) {
        animate(scope.current, { scale: [1, 0.9, 1.05, 1] }, { duration: 0.32 });
      }
    }
    prev.current = { done, fill };
  }, [done, fill, animate, scope, reduce]);

  return (
    <motion.button
      ref={scope}
      type="button"
      className="check-circle"
      style={{ ['--hue' as string]: hue }}
      onClick={onClick}
      aria-label={label}
      aria-pressed={done}
      whileTap={{ scale: 0.86 }}
      transition={{ type: 'spring', stiffness: 600, damping: 30 }}
    >
      {ping > 0 && (
        <motion.span
          key={ping}
          className="cc-ping"
          initial={{ scale: 0.95, opacity: 0.5 }}
          animate={{ scale: 1.85, opacity: 0 }}
          transition={{ duration: 0.6, ease: [0.2, 0.7, 0.3, 1] }}
        />
      )}
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <circle className="cc-ring" cx="16" cy="16" r="13.2" />
        <motion.circle
          className="cc-arc"
          cx="16"
          cy="16"
          r="13.2"
          transform="rotate(-90 16 16)"
          initial={false}
          animate={{ pathLength: done ? 1 : f, opacity: !done && f > 0 ? 1 : 0 }}
          transition={{ type: 'spring', stiffness: 160, damping: 22 }}
        />
        <motion.circle
          className="cc-fill"
          cx="16"
          cy="16"
          r="14.4"
          initial={false}
          animate={{ scale: done ? 1 : 0.4, opacity: done ? 1 : 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 26 }}
        />
        <motion.path
          className="cc-tick"
          d="M10.4 16.6 L14.2 20.2 L21.8 12.2"
          initial={false}
          animate={{ pathLength: done ? 1 : 0, opacity: done ? 1 : 0 }}
          transition={{ duration: 0.26, delay: done ? 0.1 : 0, ease: [0.4, 0, 0.2, 1] }}
        />
      </svg>
    </motion.button>
  );
}

// ---------- progress rings ----------

interface RingProps {
  value: number;
  size: number;
  stroke: number;
  /** Where the arc starts its first animation from (0-1). */
  from?: number;
  spring?: { stiffness: number; damping: number };
}

/** An Activity-style ring: a dim track with a gradient arc and round ends. */
export function Ring({ value, size, stroke, from, spring = { stiffness: 80, damping: 17 } }: RingProps) {
  const id = useId().replace(/:/g, '');
  const c = size / 2;
  const r = c - stroke / 2;
  const v = clamp01(value);
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <defs>
        <linearGradient id={`ring${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--ring-a)" />
          <stop offset="1" stopColor="var(--ring-b)" />
        </linearGradient>
      </defs>
      <circle className="ring-track" cx={c} cy={c} r={r} strokeWidth={stroke} />
      <motion.circle
        cx={c}
        cy={c}
        r={r}
        fill="none"
        stroke={`url(#ring${id})`}
        strokeWidth={stroke}
        strokeLinecap="round"
        transform={`rotate(-90 ${c} ${c})`}
        initial={from == null ? false : { pathLength: from, opacity: from > 0 ? 1 : 0 }}
        animate={{ pathLength: v, opacity: v > 0 ? 1 : 0 }}
        transition={{ type: 'spring', ...spring }}
      />
    </svg>
  );
}

/** The day's progress ring, with the count in the middle. */
export function DayRing({ fill, done, due, perfect }: { fill: number; done: number; due: number; perfect: boolean }) {
  return (
    <div className="day-ring" data-perfect={perfect} role="img" aria-label={due ? `${done} of ${due} habits done` : 'Nothing due'}>
      <Ring value={due ? fill : 0} size={104} stroke={13} />
      <div className="day-ring-label">
        {due ? (
          <>
            <span>
              {done}
              <i>/{due}</i>
            </span>
            <small>{perfect ? 'Perfect' : 'Done'}</small>
          </>
        ) : (
          <small>Rest day</small>
        )}
      </div>
    </div>
  );
}

/** A small ring for one day in the day strip. Plain SVG: there are dozens of them. */
export function MiniRing({ fill, perfect, empty }: { fill: number; perfect: boolean; empty: boolean }) {
  const v = clamp01(fill);
  return (
    <svg className="mini-ring" data-perfect={perfect} data-empty={empty} width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <circle className="mr-track" cx="9" cy="9" r="7" />
      {v > 0 && <circle className="mr-arc" cx="9" cy="9" r="7" pathLength="1" strokeDasharray={`${v} 1`} transform="rotate(-90 9 9)" />}
    </svg>
  );
}

/** The app's mark: a drop on a blue tile, like an app icon. */
export function AppMark({ size = 28 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className="app-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={`am${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5ccbff" />
          <stop offset="1" stopColor="#0a6cff" />
        </linearGradient>
        <linearGradient id={`ams${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#am${id})`} />
      <rect width="64" height="64" rx="15" fill={`url(#ams${id})`} />
      <path d="M32 12.5c7.6 9.6 14 17 14 24.5a14 14 0 0 1-28 0c0-7.5 6.4-14.9 14-24.5Z" fill="#fff" />
    </svg>
  );
}
