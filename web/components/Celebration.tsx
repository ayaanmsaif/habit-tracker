import { useEffect, useMemo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useStore } from '../lib/store.ts';
import { sound } from '../lib/sound.ts';
import { HABIT_COLORS } from '../../shared/types.ts';
import { Ring } from './Rings.tsx';

function seeded(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** A perfect day: the ring closes, sparks fly off it in the habit colours, then it all fades away. */
export function Celebration() {
  const c = useStore((s) => s.celebrate);
  const end = useStore((s) => s.endCelebration);
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!c) return;
    sound.perfect();
    const t = setTimeout(end, reduce ? 2000 : 3000);
    return () => clearTimeout(t);
  }, [c, end, reduce]);

  const sparks = useMemo(() => {
    const r = seeded(c?.key ?? 1);
    const n = 24;
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.35;
      const d = 92 + r() * 70;
      return {
        x: Math.cos(a) * d,
        y: Math.sin(a) * d,
        size: 4 + r() * 5,
        color: HABIT_COLORS[i % HABIT_COLORS.length],
        delay: 0.42 + r() * 0.12,
      };
    });
  }, [c?.key]);

  return (
    <AnimatePresence>
      {c && (
        <motion.div
          key={c.key}
          className="celebrate"
          role="status"
          aria-live="polite"
          onClick={end}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.45 } }}
        >
          <motion.div
            className="celebrate-card glass glass-solid lens"
            initial={{ scale: 0.86, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: -6 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
          >
            <div className="celebrate-ring">
              {!reduce &&
                sparks.map((s, i) => (
                  <motion.span
                    key={i}
                    className="spark"
                    style={{
                      width: s.size,
                      height: s.size,
                      marginLeft: -s.size / 2,
                      marginTop: -s.size / 2,
                      background: `var(--c-${s.color})`,
                    }}
                    initial={{ x: 0, y: 0, scale: 0, opacity: 1 }}
                    animate={{ x: s.x, y: s.y, scale: [0, 1, 0.55], opacity: [1, 1, 0] }}
                    transition={{
                      default: { duration: 1, delay: s.delay, ease: [0.16, 1, 0.3, 1] },
                      // Full size and full strength for most of the flight, fading only as they slow down.
                      scale: { duration: 1, delay: s.delay, times: [0, 0.2, 1], ease: 'easeOut' },
                      opacity: { duration: 1, delay: s.delay, times: [0, 0.6, 1], ease: 'easeIn' },
                    }}
                  />
                ))}
              <Ring value={1} from={reduce ? 1 : 0.78} size={132} stroke={16} spring={{ stiffness: 70, damping: 15 }} />
              <svg className="celebrate-tick" viewBox="0 0 48 48" aria-hidden="true">
                <motion.path
                  d="M13 25 L21 33 L36 16"
                  initial={{ pathLength: reduce ? 1 : 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: reduce ? 0 : 0.45, duration: 0.35, ease: [0.4, 0, 0.2, 1] }}
                />
              </svg>
            </div>
            <h2>Perfect day</h2>
            <p>{c.streak > 1 ? `${c.streak} perfect days in a row` : 'Every habit done'}</p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
