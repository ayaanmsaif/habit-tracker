import type { DayLog, Entry, Habit } from './types.ts';
import { addDays, eachDay, maxDate, minDate, startOfWeek, weekday } from './dates.ts';

/** habitId -> date -> value */
export type EntryIndex = Map<string, Map<string, number>>;

export function indexEntries(entries: Entry[]): EntryIndex {
  const idx: EntryIndex = new Map();
  for (const e of entries) {
    let m = idx.get(e.habitId);
    if (!m) idx.set(e.habitId, (m = new Map()));
    m.set(e.date, e.value);
  }
  return idx;
}

export function valueOf(idx: EntryIndex, habitId: string, date: string): number {
  return idx.get(habitId)?.get(date) ?? 0;
}

export function isActiveOn(h: Habit, date: string): boolean {
  return date >= h.startDate && (h.endDate === null || date < h.endDate);
}

/** Shown in the day view: every active habit that is due, plus weekly habits on any day. */
export function showsOn(h: Habit, date: string): boolean {
  if (!isActiveOn(h, date)) return false;
  if (h.schedule === 'weekdays') return h.weekdays.includes(weekday(date));
  return true;
}

/** Counts toward the day's progress and a perfect day. Weekly habits are judged per week instead. */
export function isDueOn(h: Habit, date: string): boolean {
  if (!isActiveOn(h, date)) return false;
  if (h.schedule === 'daily') return true;
  if (h.schedule === 'weekdays') return h.weekdays.includes(weekday(date));
  return false;
}

export function isDone(h: Habit, value: number): boolean {
  return h.kind === 'check' ? value >= 1 : value >= h.target;
}

export function fillOf(h: Habit, value: number): number {
  const goal = h.kind === 'check' ? 1 : h.target;
  return goal <= 0 ? 0 : Math.max(0, Math.min(1, value / goal));
}

export function weekCount(h: Habit, idx: EntryIndex, date: string, weekStart: 0 | 1): number {
  const start = startOfWeek(date, weekStart);
  let n = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i);
    if (isActiveOn(h, d) && isDone(h, valueOf(idx, h.id, d))) n++;
  }
  return n;
}

export interface DayProgress {
  date: string;
  due: number;
  done: number;
  /** done / due, or null when nothing was due */
  ratio: number | null;
  /** Average fill with partial credit for count habits (0-1). */
  fill: number;
  perfect: boolean;
}

export function dayProgress(habits: Habit[], idx: EntryIndex, date: string): DayProgress {
  let due = 0;
  let done = 0;
  let fill = 0;
  for (const h of habits) {
    if (!isDueOn(h, date)) continue;
    due++;
    const v = valueOf(idx, h.id, date);
    if (isDone(h, v)) done++;
    fill += fillOf(h, v);
  }
  return {
    date,
    due,
    done,
    ratio: due ? done / due : null,
    fill: due ? fill / due : 0,
    perfect: due > 0 && done === due,
  };
}

function earliestStart(habits: Habit[]): string | null {
  let s: string | null = null;
  for (const h of habits) if (s === null || h.startDate < s) s = h.startDate;
  return s;
}

export interface Streak {
  current: number;
  best: number;
}

/** Perfect-day streaks. Days with nothing due neither extend nor break a streak. Today only counts once it is perfect. */
export function perfectStreak(habits: Habit[], idx: EntryIndex, upTo: string, today: string): Streak {
  const first = earliestStart(habits);
  if (!first || first > upTo) return { current: 0, best: 0 };
  let best = 0;
  let run = 0;
  for (const d of eachDay(first, upTo)) {
    const p = dayProgress(habits, idx, d);
    if (p.due === 0) continue;
    if (p.perfect) best = Math.max(best, ++run);
    else if (d !== today) run = 0;
  }
  return { current: run, best };
}

export function habitStreak(h: Habit, idx: EntryIndex, upTo: string, today: string, weekStart: 0 | 1): Streak {
  const last = h.endDate ? minDate(upTo, addDays(h.endDate, -1)) : upTo;
  if (last < h.startDate) return { current: 0, best: 0 };
  let best = 0;
  let run = 0;
  if (h.schedule === 'weekly') {
    const thisWeek = startOfWeek(today, weekStart);
    for (let w = startOfWeek(h.startDate, weekStart); w <= last; w = addDays(w, 7)) {
      if (weekCount(h, idx, w, weekStart) >= h.weeklyTarget) best = Math.max(best, ++run);
      else if (w !== thisWeek) run = 0;
    }
    return { current: run, best };
  }
  for (const d of eachDay(h.startDate, last)) {
    if (!isDueOn(h, d)) continue;
    if (isDone(h, valueOf(idx, h.id, d))) best = Math.max(best, ++run);
    else if (d !== today) run = 0;
  }
  return { current: run, best };
}

export interface HabitStats {
  id: string;
  name: string;
  icon: string;
  color: Habit['color'];
  kind: Habit['kind'];
  schedule: Habit['schedule'];
  unit: string | null;
  target: number;
  /** Scheduled days in range (daily / weekdays), or weeks in range (weekly). */
  due: number;
  done: number;
  rate: number | null;
  total: number;
  currentStreak: number;
  bestStreak: number;
  archived: boolean;
}

export interface DayStat extends DayProgress {
  sleep: number | null;
}

export interface RangeStats {
  from: string;
  to: string;
  days: DayStat[];
  summary: {
    completionRate: number | null;
    perfectDays: number;
    trackedDays: number;
    completions: number;
    currentStreak: number;
    bestStreak: number;
    avgSleep: number | null;
    sleepDays: number;
  };
  habits: HabitStats[];
  weekdays: { weekday: number; due: number; done: number; rate: number | null }[];
  sleep: {
    avg: number | null;
    onPerfectDays: number | null;
    onOtherDays: number | null;
    /** Pearson correlation between sleep hours and the day's completion ratio. */
    correlation: number | null;
  };
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

function pearson(xs: number[], ys: number[]): number | null {
  if (xs.length < 5) return null;
  const mx = mean(xs)!;
  const my = mean(ys)!;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  return dx && dy ? num / Math.sqrt(dx * dy) : null;
}

export interface RangeInput {
  habits: Habit[];
  entries: Entry[] | EntryIndex;
  days: DayLog[];
  from: string;
  to: string;
  today: string;
  weekStart: 0 | 1;
  /** Restrict the per-day numbers to these habit ids. */
  habitIds?: string[];
}

export function computeRangeStats(input: RangeInput): RangeStats {
  const { from, today, weekStart } = input;
  const to = minDate(input.to, today);
  const idx = input.entries instanceof Map ? input.entries : indexEntries(input.entries);
  const habits = input.habitIds?.length ? input.habits.filter((h) => input.habitIds!.includes(h.id)) : input.habits;
  const sleepByDate = new Map(input.days.filter((d) => d.sleepHours != null).map((d) => [d.date, d.sleepHours!]));

  const days: DayStat[] = from <= to ? eachDay(from, to).map((d) => ({ ...dayProgress(habits, idx, d), sleep: sleepByDate.get(d) ?? null })) : [];

  const weekdays = Array.from({ length: 7 }, (_, wd) => ({ weekday: wd, due: 0, done: 0, rate: null as number | null }));
  let due = 0;
  let done = 0;
  let perfectDays = 0;
  let trackedDays = 0;
  for (const d of days) {
    if (!d.due) continue;
    // Today is still in progress: it only counts once it is perfect.
    if (d.date === today && !d.perfect) continue;
    trackedDays++;
    due += d.due;
    done += d.done;
    if (d.perfect) perfectDays++;
    const w = weekdays[weekday(d.date)];
    w.due += d.due;
    w.done += d.done;
  }
  for (const w of weekdays) w.rate = w.due ? w.done / w.due : null;

  const habitStats: HabitStats[] = habits.map((h) => {
    let hDue = 0;
    let hDone = 0;
    let total = 0;
    const a = maxDate(from, h.startDate);
    const b = h.endDate ? minDate(to, addDays(h.endDate, -1)) : to;
    if (a <= b) {
      for (const d of eachDay(a, b)) total += valueOf(idx, h.id, d);
      if (h.schedule === 'weekly') {
        const thisWeek = startOfWeek(today, weekStart);
        for (let w = startOfWeek(a, weekStart); w <= b; w = addDays(w, 7)) {
          const met = weekCount(h, idx, w, weekStart) >= h.weeklyTarget;
          if (w === thisWeek && !met) continue;
          hDue++;
          if (met) hDone++;
        }
      } else {
        for (const d of eachDay(a, b)) {
          if (!isDueOn(h, d)) continue;
          if (d === today && !isDone(h, valueOf(idx, h.id, d))) continue;
          hDue++;
          if (isDone(h, valueOf(idx, h.id, d))) hDone++;
        }
      }
    }
    const streak = habitStreak(h, idx, to, today, weekStart);
    return {
      id: h.id,
      name: h.name,
      icon: h.icon,
      color: h.color,
      kind: h.kind,
      schedule: h.schedule,
      unit: h.unit,
      target: h.target,
      due: hDue,
      done: hDone,
      rate: hDue ? hDone / hDue : null,
      total,
      currentStreak: streak.current,
      bestStreak: streak.best,
      archived: h.endDate !== null && h.endDate <= today,
    };
  });

  const streak = perfectStreak(habits, idx, to, today);
  // Sleep averages use every logged night; comparisons with habits skip today while it's in progress.
  const settled = (d: DayStat) => d.date !== today || d.perfect;
  const sleepVals = days.filter((d) => d.sleep != null).map((d) => d.sleep!);
  const withSleep = days.filter((d) => d.sleep != null && settled(d));
  const paired = withSleep.filter((d) => d.ratio != null);

  return {
    from,
    to,
    days,
    summary: {
      completionRate: due ? done / due : null,
      perfectDays,
      trackedDays,
      completions: done,
      currentStreak: streak.current,
      bestStreak: streak.best,
      avgSleep: mean(sleepVals),
      sleepDays: sleepVals.length,
    },
    habits: habitStats,
    weekdays,
    sleep: {
      avg: mean(sleepVals),
      onPerfectDays: mean(withSleep.filter((d) => d.perfect).map((d) => d.sleep!)),
      onOtherDays: mean(withSleep.filter((d) => d.due > 0 && !d.perfect).map((d) => d.sleep!)),
      correlation: pearson(
        paired.map((d) => d.sleep!),
        paired.map((d) => d.ratio!),
      ),
    },
  };
}
