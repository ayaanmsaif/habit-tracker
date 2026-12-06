export type HabitKind = 'check' | 'count';
export type Schedule = 'daily' | 'weekdays' | 'weekly';
// Fixed assignment order, validated for colour-vision deficiency in light and dark (see web/styles.css).
export const HABIT_COLORS = ['blue', 'orange', 'aqua', 'yellow', 'pink', 'green', 'cyan', 'red'] as const;
export type HabitColor = (typeof HABIT_COLORS)[number];

export interface Habit {
  id: string;
  name: string;
  icon: string;
  color: HabitColor;
  kind: HabitKind;
  /** Daily amount needed for a count habit (1 for a check habit). */
  target: number;
  unit: string | null;
  schedule: Schedule;
  /** Days the habit is due when schedule is 'weekdays'. 0 = Sunday ... 6 = Saturday. */
  weekdays: number[];
  /** Days per week needed when schedule is 'weekly'. */
  weeklyTarget: number;
  description: string;
  sortOrder: number;
  /** First local date the habit counts (YYYY-MM-DD). */
  startDate: string;
  /** Archived habits stop counting on this local date (exclusive). */
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Entry {
  habitId: string;
  date: string;
  value: number;
}

export interface DayLog {
  date: string;
  sleepHours: number | null;
}

export type PageKind = 'daily' | 'page';

export interface PageMeta {
  id: string;
  kind: PageKind;
  date: string | null;
  title: string;
  icon: string | null;
  parentId: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  preview: string;
}

export interface Page extends PageMeta {
  content: string;
}

export type ThemeMode = 'auto' | 'light' | 'dark';

export interface Settings {
  theme: ThemeMode;
  weekStart: 0 | 1;
  sound: boolean;
  volume: number;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  /** Zen: minutes of focus, of a short break, and of the long break after every fourth session. */
  zenFocus: number;
  zenBreak: number;
  zenLongBreak: number;
  /** Zen: the sounds that start with a focus session, and their levels (0-1). */
  zenQuran: boolean;
  zenRain: boolean;
  zenChimes: boolean;
  zenQuranVolume: number;
  zenRainVolume: number;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'auto',
  weekStart: 1,
  sound: true,
  volume: 0.7,
  latitude: null,
  longitude: null,
  timezone: 'UTC',
  zenFocus: 25,
  zenBreak: 5,
  zenLongBreak: 15,
  zenQuran: false,
  zenRain: false,
  zenChimes: true,
  zenQuranVolume: 0.8,
  zenRainVolume: 0.5,
};

/** A stretch of deep work from the Zen timer. */
export interface FocusSession {
  id: string;
  /** Local date the session started on. */
  date: string;
  startedAt: string;
  /** Minutes actually spent focusing (pauses excluded). */
  minutes: number;
  /** Minutes the session was set to last. */
  planned: number;
  /** Ran to the end rather than being stopped early. */
  completed: boolean;
}

export interface Snapshot {
  habits: Habit[];
  entries: Entry[];
  days: DayLog[];
  pages: PageMeta[];
  focus: FocusSession[];
  settings: Settings;
  today: string;
}

export interface ChangeEvent {
  source: 'user' | 'agent';
  clientId?: string;
  kind: 'habits' | 'entries' | 'days' | 'pages' | 'focus' | 'settings' | 'all';
  summary: string;
  pageId?: string;
  date?: string;
}
