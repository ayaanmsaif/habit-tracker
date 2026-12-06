import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import * as z from 'zod';
import { focusCreate, habitFields, settingsUpdate } from './schemas.ts';
import { HttpError, type Actor, type Service } from './service.ts';
import { ICON_NAMES } from '../shared/icons.ts';
import { addDays, addMonths, isDateString, startOfMonth, startOfWeek } from '../shared/dates.ts';
import { isDone } from '../shared/stats.ts';

const INSTRUCTIONS = `This is the user's personal habit tracker and journal. You can read and change everything the user can.

Model:
- Habits are 'check' (done / not done) or 'count' (an amount per day toward a target, e.g. 8 glasses of water).
- Schedules: 'daily'; 'weekdays' (only on chosen days); 'weekly' (any days, N times per week).
- A day's progress counts its daily and weekday habits. A "perfect day" is one where all of them are done. Weekly habits are judged per week.
- Each day has an optional sleep figure (hours) and a journal page in Markdown. There are also free-standing pages (notes, goals, reviews) that can nest.
- Zen is a pomodoro-style deep work timer (focus sessions, then short breaks and a long break every fourth session), with optional Quran recitation and rain. Each focus session is logged with its minutes; read them with get_focus_sessions. The timer itself runs in the user's app; its lengths and sounds are in the settings.
- Dates are the user's local calendar dates, YYYY-MM-DD. Most date arguments also accept "today", "yesterday" or "tomorrow". Call get_today first if you need the user's current date.
- Habits and pages can be referred to by id or by name/title.

Changes appear live in the user's app. Prefer appending to a journal over replacing it unless asked to rewrite.`;

type Json = object;

function ok(data: Json | string) {
  return { content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] };
}

function fail(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return { isError: true, content: [{ type: 'text' as const, text: msg }] };
}

const dateArg = z.string().optional().describe('YYYY-MM-DD, "today", "yesterday" or "tomorrow". Default: today');

export function buildMcpServer(svc: Service): McpServer {
  const actor: Actor = { source: 'agent' };
  const server = new McpServer({ name: 'habit-tracker', version: '0.1.0' }, { instructions: INSTRUCTIONS });

  const day = (input?: string) => svc.resolveDate(input);

  async function resolvePage(ref: string) {
    const r = ref.trim();
    if (isDateString(r) || ['today', 'yesterday', 'tomorrow'].includes(r.toLowerCase())) {
      const d = await day(r);
      return (await svc.getDailyPage(d)) ?? (await svc.writeDailyPage(d, {}, actor));
    }
    try {
      return await svc.getPage(r);
    } catch {
      const pages = await svc.listPages({ kind: 'page' });
      const q = r.toLowerCase();
      const exact = pages.filter((p) => p.title.toLowerCase() === q);
      const hits = exact.length ? exact : pages.filter((p) => p.title.toLowerCase().includes(q));
      if (hits.length === 1) return svc.getPage(hits[0].id);
      if (hits.length > 1) throw new HttpError(400, `"${ref}" matches several pages: ${hits.map((p) => `${p.title} (${p.id})`).join(', ')}`);
      throw new HttpError(404, `No page matches "${ref}"`);
    }
  }

  const tool = <S extends z.ZodRawShape>(
    name: string,
    description: string,
    shape: S,
    run: (args: z.infer<z.ZodObject<S>>) => Promise<Json | string>,
    annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean } = {},
  ) => {
    server.registerTool(name, { description, inputSchema: shape, annotations }, (async (args: z.infer<z.ZodObject<S>>) => {
      try {
        return ok(await run(args));
      } catch (err) {
        return fail(err);
      }
    }) as never);
  };

  // ---------- reading ----------

  tool('get_today', "Today's date, habits with their status, sleep, journal, and the current perfect-day streak.", {}, async () => {
    const today = await svc.today();
    const [d, st] = await Promise.all([svc.describeDay(today), svc.stats(startOfWeek(today, (await svc.getSettings()).weekStart), today)]);
    return { ...d, perfectDayStreak: st.summary.currentStreak, bestPerfectDayStreak: st.summary.bestStreak, thisWeekCompletionRate: st.summary.completionRate };
  }, { readOnlyHint: true });

  tool('get_day', 'One day in full: each habit and whether it is done, sleep, and the journal entry.', { date: dateArg }, async ({ date }) =>
    svc.describeDay(await day(date)), { readOnlyHint: true });

  tool(
    'get_days',
    'A compact day-by-day table for a date range (up to 400 days): due, done, perfect day, sleep and which habits were completed.',
    { from: z.string().describe('Start date (YYYY-MM-DD or today/yesterday)'), to: dateArg },
    async ({ from, to }) => {
      const a = await day(from);
      const b = await day(to);
      if (b < a) throw new HttpError(400, '`to` is before `from`');
      if (b > addDays(a, 400)) throw new HttpError(400, 'Ask for 400 days or fewer at a time, or use get_stats for long periods');
      const st = await svc.stats(a, b);
      const habits = await svc.listHabits(true);
      const entries = await svc.listEntries(a, b);
      const doneBy = new Map<string, string[]>();
      for (const e of entries) {
        const h = habits.find((x) => x.id === e.habitId);
        if (!h) continue;
        const label = h.kind === 'count' ? `${h.name} ${e.value}/${h.target}${h.unit ? ' ' + h.unit : ''}` : h.name;
        if (h.kind === 'count' || isDone(h, e.value)) doneBy.set(e.date, [...(doneBy.get(e.date) ?? []), label]);
      }
      const focus = new Map((await svc.focusSummary(a, b)).byDay.map((f) => [f.date, f.minutes]));
      return st.days.map((d) => ({
        date: d.date,
        due: d.due,
        done: d.done,
        perfect: d.perfect,
        sleep: d.sleep,
        deepWorkMinutes: focus.get(d.date) ?? 0,
        logged: doneBy.get(d.date) ?? [],
      }));
    },
    { readOnlyHint: true },
  );

  tool(
    'get_stats',
    'Statistics for a period: completion rate, perfect days, streaks, per-habit rates and totals, weekday pattern, and sleep vs. completion. Give `period` or `from`/`to`.',
    {
      period: z.enum(['week', 'month', 'quarter', 'year', 'last7', 'last30', 'last90', 'last365', 'all']).optional().describe('"week"/"month"/"year" = the current calendar period; "lastN" = the last N days'),
      from: z.string().optional(),
      to: dateArg,
      habit: z.string().optional().describe('Limit to one habit (id or name)'),
      includeDays: z.boolean().optional().describe('Also return the per-day series'),
    },
    async ({ period, from, to, habit, includeDays }) => {
      const today = await svc.today();
      const settings = await svc.getSettings();
      let a: string;
      let b = await day(to);
      if (from) a = await day(from);
      else {
        switch (period ?? 'last30') {
          case 'week': a = startOfWeek(today, settings.weekStart); b = today; break;
          case 'month': a = startOfMonth(today); b = today; break;
          case 'quarter': a = addMonths(startOfMonth(today), -2); b = today; break;
          case 'year': a = today.slice(0, 4) + '-01-01'; b = today; break;
          case 'last7': a = addDays(b, -6); break;
          case 'last90': a = addDays(b, -89); break;
          case 'last365': a = addDays(b, -364); break;
          case 'all': {
            const hs = await svc.listHabits(true);
            a = hs.reduce((m, h) => (h.startDate < m ? h.startDate : m), today);
            break;
          }
          default: a = addDays(b, -29);
        }
      }
      const ids = habit ? [(await svc.resolveHabit(habit)).id] : undefined;
      const st = await svc.stats(a, b, ids);
      const { days, ...rest } = st;
      return includeDays ? st : { ...rest, dayCount: days.length };
    },
    { readOnlyHint: true },
  );

  tool('list_habits', 'All habits with their settings and ids.', { includeArchived: z.boolean().optional() }, async ({ includeArchived }) =>
    svc.listHabits(includeArchived ?? false), { readOnlyHint: true });

  // ---------- habits ----------

  tool(
    'create_habit',
    `Add a habit. Icons: ${ICON_NAMES.join(', ')}.`,
    habitFields,
    async (input) => svc.createHabit(input, actor),
  );

  tool(
    'update_habit',
    'Change any setting of a habit. Only the fields you pass change.',
    { habit: z.string().describe('Habit id or name'), ...habitFields, name: habitFields.name.optional() },
    async ({ habit, ...patch }) => svc.updateHabit((await svc.resolveHabit(habit)).id, patch, actor),
  );

  tool(
    'archive_habit',
    'Archive a habit (it stops appearing and counting from today; history is kept) or restore it.',
    { habit: z.string(), archived: z.boolean().optional().describe('false restores it. Default true') },
    async ({ habit, archived }) => svc.archiveHabit((await svc.resolveHabit(habit)).id, archived ?? true, actor),
  );

  tool(
    'delete_habit',
    'Permanently delete a habit and all its history. Prefer archive_habit unless the user asked to delete.',
    { habit: z.string(), confirm: z.literal(true).describe('Must be true') },
    async ({ habit }) => {
      const h = await svc.resolveHabit(habit);
      await svc.deleteHabit(h.id, actor);
      return `Deleted ${h.name}`;
    },
    { destructiveHint: true },
  );

  tool(
    'reorder_habits',
    'Set the display order of habits. Pass every habit id (or name) in the new order.',
    { habits: z.array(z.string()).min(1) },
    async ({ habits }) => {
      const ids = [];
      for (const ref of habits) ids.push((await svc.resolveHabit(ref)).id);
      return (await svc.reorderHabits(ids, actor)).map((h) => h.name);
    },
  );

  // ---------- logging ----------

  tool(
    'check_habit',
    'Mark a habit done or not done on a day. For a count habit, done sets it to its target and not done clears it.',
    { habit: z.string().describe('Habit id or name'), date: dateArg, done: z.boolean().optional().describe('Default true') },
    async ({ habit, date, done }) => {
      const h = await svc.resolveHabit(habit);
      const d = await day(date);
      const r = await svc.setEntry(h.id, d, (done ?? true) ? (h.kind === 'count' ? h.target : 1) : 0, actor);
      const dayNow = await svc.describeDay(d);
      return { habit: h.name, date: d, done: r.done, dayProgress: dayNow.progress };
    },
    { idempotentHint: true },
  );

  tool(
    'log_amount',
    'Log an amount for a count habit, e.g. 2 glasses of water. mode "add" (default) adds to the day; "set" replaces it.',
    { habit: z.string(), amount: z.number().min(0), date: dateArg, mode: z.enum(['add', 'set']).optional() },
    async ({ habit, amount, date, mode }) => {
      const h = await svc.resolveHabit(habit);
      const d = await day(date);
      const r = mode === 'set' ? await svc.setEntry(h.id, d, amount, actor) : await svc.addToEntry(h.id, d, amount, actor);
      return { habit: h.name, date: d, value: r.value, target: h.target, unit: h.unit, done: r.done };
    },
  );

  tool(
    'set_sleep',
    'Record hours slept for a day (the night before that day). Pass null to clear.',
    { hours: z.number().min(0).max(24).nullable(), date: dateArg },
    async ({ hours, date }) => svc.setSleep(await day(date), hours, actor),
    { idempotentHint: true },
  );

  // ---------- journal & pages ----------

  tool('read_journal', "Read a day's journal entry (Markdown).", { date: dateArg }, async ({ date }) => {
    const d = await day(date);
    const p = await svc.getDailyPage(d);
    return p ? { date: d, pageId: p.id, content: p.content, updatedAt: p.updatedAt } : { date: d, content: '', note: 'No entry yet' };
  }, { readOnlyHint: true });

  tool(
    'write_journal',
    "Write a day's journal entry in Markdown. Use `append` to add to the end (preferred) or `content` to replace the whole entry.",
    { date: dateArg, append: z.string().optional(), content: z.string().optional() },
    async ({ date, append, content }) => {
      if (append === undefined && content === undefined) throw new HttpError(400, 'Pass `append` or `content`');
      const p = await svc.writeDailyPage(await day(date), { content, append }, actor);
      return { date: p.date, pageId: p.id, content: p.content };
    },
  );

  tool(
    'list_pages',
    'List pages: free-standing pages ("page"), daily journal pages ("daily") or both, with a short preview. Content is not included; use read_page.',
    { kind: z.enum(['page', 'daily', 'all']).optional().describe('Default "page"'), limit: z.number().int().min(1).max(1000).optional() },
    async ({ kind, limit }) => svc.listPages({ kind: kind === 'all' ? undefined : (kind ?? 'page'), limit: limit ?? 200 }),
    { readOnlyHint: true },
  );

  tool('read_page', 'Read a page by id or title (or a date for that day\'s journal).', { page: z.string() }, async ({ page }) =>
    resolvePage(page), { readOnlyHint: true });

  tool(
    'create_page',
    'Create a free-standing page (notes, goals, a weekly review...). Content is Markdown.',
    {
      title: z.string().max(200),
      content: z.string().optional(),
      icon: z.enum(ICON_NAMES).optional(),
      parent: z.string().optional().describe('Id or title of a page to nest it under'),
    },
    async ({ title, content, icon, parent }) => {
      const parentId = parent ? (await resolvePage(parent)).id : null;
      return svc.createPage({ title, content: content ?? '', icon: icon ?? null, parentId }, actor);
    },
  );

  tool(
    'update_page',
    'Edit a page: rename it, replace or append Markdown, change its icon or move it under another page (parent: "" for top level).',
    {
      page: z.string().describe('Page id, title, or a date for a journal page'),
      title: z.string().max(200).optional(),
      content: z.string().optional().describe('Replaces the whole body'),
      append: z.string().optional().describe('Added to the end'),
      icon: z.enum(ICON_NAMES).nullable().optional(),
      parent: z.string().optional(),
    },
    async ({ page, title, content, append, icon, parent }) => {
      const p = await resolvePage(page);
      const parentId = parent === undefined ? undefined : parent === '' ? null : (await resolvePage(parent)).id;
      return svc.updatePage(p.id, { title, content, append, icon, parentId }, actor);
    },
  );

  tool(
    'delete_page',
    'Permanently delete a page (pages nested under it move to the top level).',
    { page: z.string(), confirm: z.literal(true) },
    async ({ page }) => {
      const p = await resolvePage(page);
      await svc.deletePage(p.id, actor);
      return `Deleted ${p.title || p.date || p.id}`;
    },
    { destructiveHint: true },
  );

  tool('search_journal', 'Search every journal entry and page for text.', { query: z.string().min(1), limit: z.number().int().max(100).optional() }, async ({ query, limit }) =>
    svc.searchPages(query, limit ?? 20), { readOnlyHint: true });

  // ---------- deep work (Zen) ----------

  tool(
    'get_focus_sessions',
    'Deep work logged with the Zen timer: total minutes, sessions per day and each session. Default range: the last 7 days.',
    { from: z.string().optional().describe('Start date (YYYY-MM-DD or today/yesterday). Default: 6 days before `to`'), to: dateArg },
    async ({ from, to }) => {
      const b = await day(to);
      const a = from ? await day(from) : addDays(b, -6);
      if (b < a) throw new HttpError(400, '`to` is before `from`');
      return svc.focusSummary(a, b);
    },
    { readOnlyHint: true },
  );

  tool(
    'log_focus_session',
    'Record a stretch of deep work the user did away from the timer, e.g. 50 minutes this morning.',
    { ...focusCreate.shape, date: dateArg },
    async ({ date, ...rest }) => svc.logFocus({ ...rest, date: await day(date) }, actor),
  );

  tool(
    'delete_focus_session',
    'Remove a logged focus session by id (ids come from get_focus_sessions).',
    { id: z.string(), confirm: z.literal(true).describe('Must be true') },
    async ({ id }) => {
      await svc.deleteFocus(id, actor);
      return 'Removed';
    },
    { destructiveHint: true },
  );

  // ---------- settings ----------

  tool('get_settings', 'App settings: theme, week start, sounds, location used for the sky theme, time zone, and the Zen timer (lengths and sounds).', {}, async () => svc.getSettings(), { readOnlyHint: true });

  tool(
    'update_settings',
    'Change app settings. theme "auto" follows the sun (sunrise, day, sunset, night).',
    settingsUpdate.shape,
    async (patch) => svc.updateSettings(patch, actor),
  );

  return server;
}

/** Stateless Streamable HTTP: a fresh server per request. */
export async function handleMcp(svc: Service, req: Request, res: Response) {
  const server = buildMcpServer(svc);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
