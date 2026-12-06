import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, addMonths, startOfMonth, startOfWeek } from '../../shared/dates.ts';
import { fmt } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { sound } from '../lib/sound.ts';
import { SPRING } from './Controls.tsx';

const GAP = 8;
const EDGE = 10;

interface Props {
  value: string | null;
  onChange: (date: string) => void;
  /** Names the trigger and the calendar for assistive tech. */
  label: string;
  className?: string;
  /** What the trigger shows: an icon, or the date as text. */
  children: ReactNode;
}

/** A button that opens a glass month calendar, in place of the browser's own date picker. */
export function DatePicker({ value, onChange, label, className, children }: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-label={value ? `${label}, ${fmt.full(value)}` : label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {children}
      </button>
      {createPortal(
        <AnimatePresence>
          {open && (
            <Calendar
              anchor={trigger}
              value={value}
              label={label}
              onPick={(d) => {
                setOpen(false);
                sound.tap();
                if (d !== value) onChange(d);
              }}
              onClose={(refocus) => {
                setOpen(false);
                if (refocus) trigger.current?.focus();
              }}
            />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

type Mode = 'days' | 'months';

function Calendar({
  anchor,
  value,
  label,
  onPick,
  onClose,
}: {
  anchor: React.RefObject<HTMLButtonElement | null>;
  value: string | null;
  label: string;
  onPick: (date: string) => void;
  onClose: (refocus: boolean) => void;
}) {
  const today = useStore((s) => s.today);
  const weekStart = useStore((s) => s.settings.weekStart);
  const ref = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(value ?? today);
  const [mode, setMode] = useState<Mode>('days');
  const [pos, setPos] = useState<{ left: number; top: number; origin: string } | null>(null);
  const month = startOfMonth(cursor);

  // Which way the month slides in.
  const shown = useRef(month);
  const dir = month === shown.current ? 0 : month > shown.current ? 1 : -1;
  useEffect(() => {
    shown.current = month;
  }, [month]);

  // Sit under the trigger (or over it, when there's more room there), inside the window.
  useLayoutEffect(() => {
    const place = () => {
      const t = anchor.current?.getBoundingClientRect();
      const el = ref.current;
      if (!t || !el) return;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const left = Math.max(EDGE, Math.min(t.left, vw - w - EDGE));
      const below = vh - t.bottom - GAP - EDGE;
      const above = below < h && t.top - GAP - EDGE > below;
      const top = above ? Math.max(EDGE, t.top - GAP - h) : Math.max(EDGE, Math.min(t.bottom + GAP, vh - h - EDGE));
      setPos({ left, top, origin: `${t.left + t.width / 2 - left}px ${above ? '100%' : '0'}` });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor]);

  // Close on a press anywhere else. The trigger toggles itself.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [anchor, onClose]);

  // Keyboard focus follows the cursor; start on the chosen day.
  const moveFocus = useRef(true);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    ref.current?.querySelector<HTMLElement>('[data-cursor="true"]')?.focus({ preventScroll: true });
  }, [cursor, mode]);

  const step = (n: number) => setCursor((c) => (mode === 'days' ? addDays(c, n) : addMonths(c, n)));
  const page = (n: number) => setCursor((c) => addMonths(c, mode === 'days' ? n : n * 12));

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Keys pressed in here are the calendar's: keep them from the day view's shortcuts and the sheet's Escape.
    e.stopPropagation();
    const inGrid = (e.target as HTMLElement).closest('[data-grid]');
    const cols = mode === 'days' ? 7 : 3;
    let handled = true;
    if (e.key === 'Escape') {
      if (mode === 'months') {
        moveFocus.current = true;
        setMode('days');
      } else onClose(true);
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      moveFocus.current = !!inGrid;
      page((e.key === 'PageUp' ? -1 : 1) * (e.shiftKey ? 12 : 1));
    } else if (!inGrid) handled = false;
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowUp') step(-cols);
    else if (e.key === 'ArrowDown') step(cols);
    else if (e.key === 'Home' && mode === 'days') setCursor((c) => startOfWeek(c, weekStart));
    else if (e.key === 'End' && mode === 'days') setCursor((c) => addDays(startOfWeek(c, weekStart), 6));
    else handled = false;
    if (handled) {
      e.preventDefault();
      if (inGrid) moveFocus.current = true;
    }
  };

  // Swipe sideways to change month. Touches stay here, so the day view underneath doesn't change day.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    const t = touch.current;
    touch.current = null;
    if (!t) return;
    const dx = e.changedTouches[0].clientX - t.x;
    const dy = e.changedTouches[0].clientY - t.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) page(dx < 0 ? 1 : -1);
  };

  const titleId = useId();
  const first = startOfWeek(month, weekStart);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const weeks = Array.from({ length: 6 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  const year = cursor.slice(0, 4);
  const months = Array.from({ length: 12 }, (_, i) => addMonths(`${year}-01-01`, i));

  return (
    <motion.div
      ref={ref}
      className="datepicker glass glass-solid lens"
      role="dialog"
      aria-label={label}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, transformOrigin: pos?.origin }}
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.14 } }}
      transition={SPRING}
      onKeyDown={onKeyDown}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onBlur={(e) => {
        // Tabbing out closes it. A click on its padding moves focus to nothing, which doesn't count.
        const to = e.relatedTarget as Node | null;
        if (to && !ref.current?.contains(to) && !anchor.current?.contains(to)) onClose(false);
      }}
    >
      <div className="dp-head">
        <button
          type="button"
          className="dp-title"
          id={titleId}
          aria-expanded={mode === 'months'}
          aria-label={mode === 'days' ? `${fmt.monthYear(month)}, choose month and year` : `${year}, back to days`}
          onClick={() => {
            moveFocus.current = true;
            setMode((m) => (m === 'days' ? 'months' : 'days'));
          }}
        >
          <span>{mode === 'days' ? fmt.monthYear(month) : year}</span>
          <ChevronRight className="dp-caret" aria-hidden="true" />
        </button>
        <div className="dp-nav">
          <button type="button" className="icon-btn" aria-label={mode === 'days' ? 'Previous month' : 'Previous year'} onClick={() => page(-1)}>
            <ChevronLeft />
          </button>
          <button type="button" className="icon-btn" aria-label={mode === 'days' ? 'Next month' : 'Next year'} onClick={() => page(1)}>
            <ChevronRight />
          </button>
        </div>
      </div>

      <div className="dp-body">
        {mode === 'days' ? (
          <div role="grid" aria-labelledby={titleId} data-grid>
            <div role="row" className="dp-week dp-wd">
              {weeks[0].map((d) => (
                <span key={d} role="columnheader" aria-label={fmt.weekday(d)}>
                  {fmt.weekdayShort(d)}
                </span>
              ))}
            </div>
            <motion.div
              key={month}
              initial={dir ? { opacity: 0, x: dir * 18 } : false}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
            >
              {weeks.map((week) => (
                <div role="row" className="dp-week" key={week[0]}>
                  {week.map((d) =>
                    d.slice(0, 7) !== month.slice(0, 7) ? (
                      <span key={d} role="gridcell" />
                    ) : (
                      <span key={d} role="gridcell" aria-selected={d === value}>
                        <button
                          type="button"
                          className="dp-day"
                          tabIndex={d === cursor ? 0 : -1}
                          data-cursor={d === cursor}
                          data-selected={d === value}
                          data-today={d === today}
                          aria-current={d === today ? 'date' : undefined}
                          aria-label={`${fmt.weekday(d)}, ${fmt.full(d)}`}
                          onClick={() => onPick(d)}
                        >
                          {Number(d.slice(8))}
                        </button>
                      </span>
                    ),
                  )}
                </div>
              ))}
            </motion.div>
          </div>
        ) : (
          <motion.div
            className="dp-months"
            role="grid"
            aria-label={`Months of ${year}`}
            data-grid
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.18 }}
          >
            {[0, 3, 6, 9].map((r) => (
              <div role="row" key={r}>
                {months.slice(r, r + 3).map((m) => {
                  const here = m.slice(0, 7) === cursor.slice(0, 7);
                  return (
                    <span role="gridcell" key={m} aria-selected={here}>
                      <button
                        type="button"
                        className="dp-month"
                        tabIndex={here ? 0 : -1}
                        data-cursor={here}
                        data-selected={here}
                        data-today={m.slice(0, 7) === today.slice(0, 7)}
                        aria-label={fmt.monthYear(m)}
                        onClick={() => {
                          moveFocus.current = true;
                          setCursor((c) => addMonths(c, monthsBetween(c, m)));
                          setMode('days');
                        }}
                      >
                        {fmt.monthShort(m)}
                      </button>
                    </span>
                  );
                })}
              </div>
            ))}
          </motion.div>
        )}
      </div>

      <div className="dp-foot">
        <button type="button" className="dp-today" onClick={() => onPick(today)}>
          Today
        </button>
      </div>
    </motion.div>
  );
}

/** Whole months from a's month to b's. */
function monthsBetween(a: string, b: string): number {
  return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
}
