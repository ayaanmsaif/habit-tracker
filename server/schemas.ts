import * as z from 'zod';
import { HABIT_COLORS } from '../shared/types.ts';
import { ICON_NAMES } from '../shared/icons.ts';
import { isDateString } from '../shared/dates.ts';

export const dateStr = z.string().refine(isDateString, 'Use a calendar date as YYYY-MM-DD');

export const habitFields = {
  name: z.string().trim().min(1).max(80).describe('Habit name, e.g. "Meditate"'),
  icon: z.enum(ICON_NAMES).optional().describe('Icon name'),
  color: z.enum(HABIT_COLORS).optional().describe('Colour'),
  kind: z.enum(['check', 'count']).optional().describe("'check' = done / not done; 'count' = an amount per day toward `target`"),
  target: z.number().positive().max(100000).optional().describe('Daily amount needed for a count habit, e.g. 8 (glasses)'),
  unit: z.string().trim().max(24).nullable().optional().describe('Unit for a count habit, e.g. "glasses", "min", "pages"'),
  schedule: z
    .enum(['daily', 'weekdays', 'weekly'])
    .optional()
    .describe("'daily' = every day; 'weekdays' = only on `weekdays`; 'weekly' = any days, `weeklyTarget` times per week"),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional().describe('Days for schedule "weekdays": 0 = Sunday ... 6 = Saturday'),
  weeklyTarget: z.number().int().min(1).max(7).optional().describe('Times per week for schedule "weekly"'),
  description: z.string().max(2000).optional(),
  startDate: dateStr.optional().describe('First day the habit counts (default: today)'),
};

export const habitCreate = z.object(habitFields);
export const habitUpdate = z.object({ ...habitFields, name: habitFields.name.optional() });
export type HabitCreate = z.infer<typeof habitCreate>;
export type HabitUpdate = z.infer<typeof habitUpdate>;

export const settingsUpdate = z.object({
  theme: z.enum(['auto', 'light', 'dark']).optional(),
  weekStart: z.union([z.literal(0), z.literal(1)]).optional(),
  sound: z.boolean().optional(),
  volume: z.number().min(0).max(1).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  timezone: z.string().max(64).optional(),
  zenFocus: z.number().int().min(1).max(240).optional().describe('Zen focus session length in minutes'),
  zenBreak: z.number().int().min(1).max(60).optional().describe('Zen short break in minutes'),
  zenLongBreak: z.number().int().min(1).max(120).optional().describe('Zen long break (after every 4th session) in minutes'),
  zenQuran: z.boolean().optional().describe('Play Quran recitation during Zen focus sessions'),
  zenRain: z.boolean().optional().describe('Play rain during Zen focus sessions'),
  zenChimes: z.boolean().optional().describe('Chimes when a Zen session starts and ends'),
  zenQuranVolume: z.number().min(0).max(1).optional(),
  zenRainVolume: z.number().min(0).max(1).optional(),
});
export type SettingsUpdate = z.infer<typeof settingsUpdate>;

export const focusCreate = z.object({
  minutes: z.number().min(0.1).max(600).describe('Minutes of focused work'),
  planned: z.number().min(0.1).max(600).optional().describe('Minutes the session was set for (default: same as minutes)'),
  completed: z.boolean().optional().describe('Whether it ran to the end (default true)'),
  date: dateStr.optional(),
  startedAt: z.iso.datetime({ offset: true }).optional().describe('When it started, ISO 8601'),
});
export type FocusCreate = z.infer<typeof focusCreate>;

export const pageCreate = z.object({
  title: z.string().max(200).default(''),
  content: z.string().max(500_000).default(''),
  icon: z.enum(ICON_NAMES).nullable().optional(),
  parentId: z.string().nullable().optional(),
});

export const pageUpdate = z.object({
  title: z.string().max(200).optional(),
  content: z.string().max(500_000).optional(),
  icon: z.enum(ICON_NAMES).nullable().optional(),
  parentId: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
});
