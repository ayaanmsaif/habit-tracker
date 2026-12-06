import { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarSearch, Flame, Moon, Minus, Plus, Sparkles } from 'lucide-react';
import { useStore, useEntryIndex } from '../lib/store.ts';
import { navigate } from '../lib/router.ts';
import { fmt, relativeDay } from '../lib/format.ts';
import { addDays, diffDays } from '../../shared/dates.ts';
import { dayProgress, isDone, perfectStreak, showsOn } from '../../shared/stats.ts';
import { CalorieChip } from '../components/CalorieChip.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { DayStrip } from '../components/DayStrip.tsx';
import { HabitRow } from '../components/HabitRow.tsx';
import { DayRing } from '../components/Rings.tsx';

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
}

function SleepChip({ date }: { date: string }) {
  const hours = useStore((s) => s.days.find((d) => d.date === date)?.sleepHours ?? null);
  const setSleep = useStore((s) => s.setSleep);
  const set = (h: number | null) => setSleep(date, h == null ? null : Math.max(0, Math.min(24, Math.round(h * 4) / 4)));
  return (
    <div className="chip glass lens">
      <Moon aria-hidden="true" />
      <span>Sleep</span>
      {hours != null && (
        <button className="icon-btn sm" aria-label="Less sleep" onClick={() => set(hours - 0.25)}>
          <Minus />
        </button>
      )}
      <span className="val" aria-live="polite" data-empty={hours == null}>
        {hours == null ? 'Not logged' : fmt.hours(hours)}
      </span>
      <button className="icon-btn sm" aria-label="More sleep" onClick={() => set(hours == null ? 7.5 : hours + 0.25)}>
        <Plus />
      </button>
    </div>
  );
}

export function DayView({ dateParam }: { dateParam: string | null }) {
  const today = useStore((s) => s.today);
  const date = dateParam ?? today;
  const habits = useStore((s) => s.habits);
  const settings = useStore((s) => s.settings);
  const setEntry = useStore((s) => s.setEntry);
  const startCelebration = useStore((s) => s.startCelebration);
  const idx = useEntryIndex();

  const visible = useMemo(() => habits.filter((h) => showsOn(h, date)), [habits, date]);
  const dueToday = visible.filter((h) => h.schedule !== 'weekly');
  const weekly = visible.filter((h) => h.schedule === 'weekly');
  const progress = useMemo(() => dayProgress(habits, idx, date), [habits, idx, date]);
  const doneCount = visible.filter((h) => isDone(h, idx.get(h.id)?.get(date) ?? 0)).length;
  const streak = useMemo(() => perfectStreak(habits, idx, minDate2(date, today), today).current, [habits, idx, date, today]);

  // Celebrate when this day turns perfect (by you or by an agent).
  const prev = useRef({ date, perfect: progress.perfect });
  useEffect(() => {
    const p = prev.current;
    if (p.date === date && !p.perfect && progress.perfect) startCelebration(date, streak);
    prev.current = { date, perfect: progress.perfect };
  }, [date, progress.perfect, streak, startCelebration]);

  const dir = useRef(0);
  const go = (d: string) => {
    dir.current = Math.sign(diffDays(d, date));
    navigate({ view: 'day', date: d === today ? null : d });
  };

  // Keyboard: ← → change day, T jumps to today, 1-9 toggle a habit.
  const goRef = useRef(go);
  goRef.current = go;
  const listRef = useRef(dueToday.concat(weekly));
  listRef.current = dueToday.concat(weekly);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft') goRef.current(addDays(date, -1));
      else if (e.key === 'ArrowRight') goRef.current(addDays(date, 1));
      else if (e.key.toLowerCase() === 't') goRef.current(today);
      else if (/^[1-9]$/.test(e.key)) {
        const h = listRef.current[Number(e.key) - 1];
        if (!h) return;
        const v = idx.get(h.id)?.get(date) ?? 0;
        void setEntry(h.id, date, isDone(h, v) ? 0 : h.kind === 'count' ? h.target : 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [date, today, idx, setEntry]);

  // Swipe sideways on touch screens to change day.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY });
  const onTouchEnd = (e: React.TouchEvent) => {
    const t = touch.current;
    touch.current = null;
    if (!t) return;
    const dx = e.changedTouches[0].clientX - t.x;
    const dy = e.changedTouches[0].clientY - t.y;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) go(addDays(date, dx < 0 ? 1 : -1));
  };

  const rel = relativeDay(date, today);
  const row = (h: (typeof visible)[number]) => (
    <HabitRow
      key={`${h.id}-${date}`}
      habit={h}
      date={date}
      today={today}
      idx={idx}
      weekStart={settings.weekStart}
      doneCount={doneCount}
      onSet={(v) => void setEntry(h.id, date, v)}
    />
  );

  return (
    <div className="page">
      <DayStrip selected={date} today={today} habits={habits} idx={idx} onSelect={go} />

      <div onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <AnimatePresence mode="popLayout" initial={false} custom={dir.current}>
          <motion.div
            key={date}
            custom={dir.current}
            variants={{
              enter: (d: number) => ({ opacity: 0, x: d * 36 }),
              center: { opacity: 1, x: 0 },
              exit: (d: number) => ({ opacity: 0, x: d * -36 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
          >
            <header className="day-head">
              <div>
                <h1 className="day-title">{rel ?? fmt.weekday(date)}</h1>
                <div className="day-sub">
                  <span>{rel ? `${fmt.weekday(date)}, ${fmt.dayMonth(date)}` : fmt.full(date)}</span>
                  {date !== today && (
                    <button className="today-link" onClick={() => go(today)}>
                      Back to today
                    </button>
                  )}
                  <DatePicker className="date-jump icon-btn sm" label="Jump to a date" value={date} onChange={go}>
                    <CalendarSearch aria-hidden="true" />
                  </DatePicker>
                </div>
              </div>
              <DayRing fill={progress.fill} done={progress.done} due={progress.due} perfect={progress.perfect} />
            </header>

            <div className="stack">
              <section className="habits glass" aria-label="Habits">
                {visible.length === 0 ? (
                  <div className="empty">
                    <Sparkles />
                    <div>{habits.length ? 'Nothing scheduled for this day.' : 'Add your first habit to start filling the day.'}</div>
                    <button className="btn primary" onClick={() => navigate({ view: 'habits' })}>
                      {habits.length ? 'Manage habits' : 'Add a habit'}
                    </button>
                  </div>
                ) : (
                  <>
                    {dueToday.map(row)}
                    {weekly.length > 0 && (
                      <>
                        <div className="section-label">This week</div>
                        {weekly.map(row)}
                      </>
                    )}
                  </>
                )}
              </section>

              <div className="chips">
                <SleepChip date={date} />
                <CalorieChip date={date} today={today} />
                {streak > 0 && (
                  <div className="chip glass lens static">
                    <Flame aria-hidden="true" />
                    <span>
                      {streak} perfect {streak === 1 ? 'day' : 'days'} in a row
                    </span>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

function minDate2(a: string, b: string) {
  return a < b ? a : b;
}
