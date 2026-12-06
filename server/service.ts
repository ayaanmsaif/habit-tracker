import crypto from 'node:crypto';
import type { Db, QueryFn } from './db.ts';
import { emitChange } from './events.ts';
import type { FocusCreate, HabitCreate, HabitUpdate, SettingsUpdate } from './schemas.ts';
import {
  DEFAULT_SETTINGS,
  HABIT_COLORS,
  type ChangeEvent,
  type DayLog,
  type Entry,
  type FocusSession,
  type Habit,
  type Page,
  type PageMeta,
  type Settings,
  type Snapshot,
} from '../shared/types.ts';
import { addDays, isDateString, todayIn, weekdayName } from '../shared/dates.ts';
import { computeRangeStats, dayProgress, indexEntries, isDone, showsOn, weekCount } from '../shared/stats.ts';

export interface Actor {
  source: 'user' | 'agent';
  clientId?: string;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
const notFound = (what: string) => new HttpError(404, `${what} not found`);
const badRequest = (msg: string) => new HttpError(400, msg);

const newId = () => crypto.randomBytes(6).toString('base64url');
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));

const maskToDays = (mask: number) => [0, 1, 2, 3, 4, 5, 6].filter((d) => mask & (1 << d));
const daysToMask = (days: number[]) => days.reduce((m, d) => m | (1 << d), 0);

interface HabitRow {
  id: string;
  name: string;
  icon: string;
  color: string;
  kind: string;
  target: number;
  unit: string | null;
  schedule: string;
  weekdays_mask: number;
  weekly_target: number;
  description: string;
  sort_order: number;
  start_date: string;
  end_date: string | null;
  created_at: unknown;
  updated_at: unknown;
}

function toHabit(r: HabitRow): Habit {
  return {
    id: r.id,
    name: r.name,
    icon: r.icon,
    color: (HABIT_COLORS as readonly string[]).includes(r.color) ? (r.color as Habit['color']) : 'blue',
    kind: r.kind === 'count' ? 'count' : 'check',
    target: Number(r.target),
    unit: r.unit,
    schedule: r.schedule as Habit['schedule'],
    weekdays: maskToDays(Number(r.weekdays_mask)),
    weeklyTarget: Number(r.weekly_target),
    description: r.description,
    sortOrder: Number(r.sort_order),
    startDate: r.start_date,
    endDate: r.end_date,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

interface PageRow {
  id: string;
  kind: string;
  date: string | null;
  title: string;
  icon: string | null;
  content?: string;
  preview?: string;
  parent_id: string | null;
  sort_order: number;
  created_at: unknown;
  updated_at: unknown;
}

export function markdownPreview(md: string, max = 160): string {
  const text = md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
}

function toPage(r: PageRow): Page {
  const content = r.content ?? '';
  return {
    id: r.id,
    kind: r.kind === 'daily' ? 'daily' : 'page',
    date: r.date,
    title: r.title,
    icon: r.icon,
    parentId: r.parent_id,
    sortOrder: Number(r.sort_order),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    preview: r.preview !== undefined ? markdownPreview(r.preview) : markdownPreview(content),
    content,
  };
}

function toMeta(p: Page): PageMeta {
  const { content: _content, ...meta } = p;
  return meta;
}

interface FocusRow {
  id: string;
  date: string;
  started_at: unknown;
  minutes: number;
  planned: number;
  completed: boolean;
}

const toFocus = (r: FocusRow): FocusSession => ({
  id: r.id,
  date: r.date,
  startedAt: iso(r.started_at),
  minutes: Number(r.minutes),
  planned: Number(r.planned),
  completed: Boolean(r.completed),
});

const fmtMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m` : `${Math.round(m)} min`);

export interface ExportData {
  app: 'habit-tracker';
  version: 1;
  exportedAt: string;
  settings: Settings;
  habits: Habit[];
  entries: Entry[];
  days: DayLog[];
  pages: Page[];
  /** Missing from exports made before Zen existed. */
  focus?: FocusSession[];
}

export class Service {
  db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  private emit(actor: Actor, e: Omit<ChangeEvent, 'source' | 'clientId'>) {
    emitChange({ ...e, source: actor.source, clientId: actor.clientId });
  }

  // ---------- settings & secrets ----------

  async getSettings(): Promise<Settings> {
    const rows = await this.db.query<{ value: string }>(`select value from settings where key = 'prefs'`);
    let stored: Partial<Settings> = {};
    try {
      if (rows[0]) stored = JSON.parse(rows[0].value);
    } catch {
      /* keep defaults */
    }
    return { ...DEFAULT_SETTINGS, ...stored };
  }

  async updateSettings(patch: SettingsUpdate, actor: Actor): Promise<Settings> {
    const next = { ...(await this.getSettings()), ...patch };
    await this.db.query(
      `insert into settings (key, value) values ('prefs', $1) on conflict (key) do update set value = excluded.value`,
      [JSON.stringify(next)],
    );
    this.emit(actor, { kind: 'settings', summary: 'updated settings' });
    return next;
  }

  /** A random secret kept in the database, created on first use. */
  async getSecret(name: 'agent_token' | 'session_secret', rotate = false): Promise<string> {
    const key = `secret:${name}`;
    if (!rotate) {
      const rows = await this.db.query<{ value: string }>(`select value from settings where key = $1`, [key]);
      if (rows[0]) return rows[0].value;
    }
    const value = crypto.randomBytes(24).toString('base64url');
    await this.db.query(
      `insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`,
      [key, value],
    );
    return value;
  }

  async today(): Promise<string> {
    return todayIn((await this.getSettings()).timezone);
  }

  /** YYYY-MM-DD, or "today", "yesterday" or "tomorrow" in the user's timezone. Empty means today. */
  async resolveDate(input?: string): Promise<string> {
    const s = (input ?? '').trim().toLowerCase();
    if (isDateString(s)) return s;
    const today = await this.today();
    if (s === 'today' || s === '') return today;
    if (s === 'yesterday') return addDays(today, -1);
    if (s === 'tomorrow') return addDays(today, 1);
    throw badRequest(`"${input}" is not a date. Use YYYY-MM-DD, today, yesterday or tomorrow.`);
  }

  // ---------- habits ----------

  async listHabits(includeArchived = true): Promise<Habit[]> {
    const rows = await this.db.query<HabitRow>(`select * from habits order by sort_order, created_at`);
    const habits = rows.map(toHabit);
    if (includeArchived) return habits;
    const today = await this.today();
    return habits.filter((h) => !h.endDate || h.endDate > today);
  }

  async getHabit(id: string): Promise<Habit> {
    const rows = await this.db.query<HabitRow>(`select * from habits where id = $1`, [id]);
    if (!rows[0]) throw notFound('Habit');
    return toHabit(rows[0]);
  }

  /** Find a habit by id or by (part of) its name. */
  async resolveHabit(ref: string): Promise<Habit> {
    const habits = await this.listHabits(true);
    const q = ref.trim().toLowerCase();
    const byId = habits.find((h) => h.id === ref.trim());
    if (byId) return byId;
    const active = habits.filter((h) => !h.endDate);
    for (const pool of [active, habits]) {
      const exact = pool.filter((h) => h.name.toLowerCase() === q);
      if (exact.length === 1) return exact[0];
      const starts = pool.filter((h) => h.name.toLowerCase().startsWith(q));
      if (starts.length === 1) return starts[0];
      const contains = pool.filter((h) => h.name.toLowerCase().includes(q));
      if (contains.length === 1) return contains[0];
      if (contains.length > 1) throw badRequest(`"${ref}" matches several habits: ${contains.map((h) => `${h.name} (${h.id})`).join(', ')}`);
    }
    throw badRequest(`No habit matches "${ref}". Habits: ${habits.map((h) => `${h.name} (${h.id})`).join(', ') || 'none yet'}`);
  }

  private normalizeHabit(base: Partial<Habit>, input: HabitUpdate) {
    const kind = input.kind ?? base.kind ?? 'check';
    const schedule = input.schedule ?? base.schedule ?? 'daily';
    let weekdays = input.weekdays ?? base.weekdays ?? [1, 2, 3, 4, 5];
    weekdays = [...new Set(weekdays)].sort();
    if (schedule === 'weekdays' && weekdays.length === 0) throw badRequest('Pick at least one weekday');
    const target = kind === 'check' ? 1 : (input.target ?? (base.kind === 'count' ? base.target : undefined) ?? 1);
    return {
      name: input.name ?? base.name ?? '',
      icon: input.icon ?? base.icon ?? 'circle',
      color: input.color ?? base.color ?? 'sky',
      kind,
      target,
      unit: kind === 'count' ? (input.unit !== undefined ? input.unit || null : (base.unit ?? null)) : null,
      schedule,
      weekdays,
      weeklyTarget: input.weeklyTarget ?? base.weeklyTarget ?? 3,
      description: input.description ?? base.description ?? '',
      startDate: input.startDate ?? base.startDate,
    };
  }

  async createHabit(input: HabitCreate, actor: Actor): Promise<Habit> {
    const existing = await this.listHabits(true);
    const color = input.color ?? HABIT_COLORS[existing.length % HABIT_COLORS.length];
    const h = this.normalizeHabit({ color, startDate: await this.today() }, input);
    const id = newId();
    const sort = existing.reduce((m, x) => Math.max(m, x.sortOrder), -1) + 1;
    await this.db.query(
      `insert into habits (id, name, icon, color, kind, target, unit, schedule, weekdays_mask, weekly_target, description, sort_order, start_date)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [id, h.name, h.icon, h.color, h.kind, h.target, h.unit, h.schedule, daysToMask(h.weekdays), h.weeklyTarget, h.description, sort, h.startDate],
    );
    this.emit(actor, { kind: 'habits', summary: `added habit “${h.name}”` });
    return this.getHabit(id);
  }

  async updateHabit(id: string, input: HabitUpdate, actor: Actor): Promise<Habit> {
    const cur = await this.getHabit(id);
    const h = this.normalizeHabit(cur, input);
    await this.db.query(
      `update habits set name=$2, icon=$3, color=$4, kind=$5, target=$6, unit=$7, schedule=$8, weekdays_mask=$9,
        weekly_target=$10, description=$11, start_date=$12, updated_at=now() where id=$1`,
      [id, h.name, h.icon, h.color, h.kind, h.target, h.unit, h.schedule, daysToMask(h.weekdays), h.weeklyTarget, h.description, h.startDate],
    );
    this.emit(actor, { kind: 'habits', summary: `edited habit “${h.name}”` });
    return this.getHabit(id);
  }

  async archiveHabit(id: string, archived: boolean, actor: Actor): Promise<Habit> {
    const h = await this.getHabit(id);
    const end = archived ? await this.today() : null;
    await this.db.query(`update habits set end_date=$2, updated_at=now() where id=$1`, [id, end]);
    this.emit(actor, { kind: 'habits', summary: `${archived ? 'archived' : 'restored'} “${h.name}”` });
    return this.getHabit(id);
  }

  async deleteHabit(id: string, actor: Actor): Promise<void> {
    const h = await this.getHabit(id);
    await this.db.query(`delete from habits where id=$1`, [id]);
    this.emit(actor, { kind: 'all', summary: `deleted habit “${h.name}”` });
  }

  async reorderHabits(ids: string[], actor: Actor): Promise<Habit[]> {
    await this.db.tx(async (q) => {
      for (let i = 0; i < ids.length; i++) await q(`update habits set sort_order=$2 where id=$1`, [ids[i], i]);
    });
    this.emit(actor, { kind: 'habits', summary: 'reordered habits' });
    return this.listHabits(true);
  }

  // ---------- entries ----------

  async listEntries(from?: string, to?: string): Promise<Entry[]> {
    const rows = await this.db.query<{ habit_id: string; date: string; value: number }>(
      `select habit_id, date, value from entries where ($1::text is null or date >= $1) and ($2::text is null or date <= $2) order by date`,
      [from ?? null, to ?? null],
    );
    return rows.map((r) => ({ habitId: r.habit_id, date: r.date, value: Number(r.value) }));
  }

  async setEntry(habitId: string, date: string, value: number, actor: Actor) {
    if (!isDateString(date)) throw badRequest('Use a calendar date as YYYY-MM-DD');
    if (!Number.isFinite(value) || value < 0) throw badRequest('Value must be zero or more');
    const h = await this.getHabit(habitId);
    const v = h.kind === 'check' ? (value > 0 ? 1 : 0) : Math.round(value * 1000) / 1000;
    if (v === 0) await this.db.query(`delete from entries where habit_id=$1 and date=$2`, [habitId, date]);
    else
      await this.db.query(
        `insert into entries (habit_id, date, value) values ($1,$2,$3)
         on conflict (habit_id, date) do update set value=excluded.value, updated_at=now()`,
        [habitId, date, v],
      );
    const done = isDone(h, v);
    const what = h.kind === 'check' ? (done ? 'checked' : 'unchecked') : `logged ${v}${h.unit ? ' ' + h.unit : ''} of`;
    this.emit(actor, { kind: 'entries', summary: `${what} “${h.name}”`, date });
    return { habit: h, date, value: v, done };
  }

  async addToEntry(habitId: string, date: string, delta: number, actor: Actor) {
    const rows = await this.db.query<{ value: number }>(`select value from entries where habit_id=$1 and date=$2`, [habitId, date]);
    const cur = rows[0] ? Number(rows[0].value) : 0;
    return this.setEntry(habitId, date, Math.max(0, cur + delta), actor);
  }

  // ---------- days ----------

  async listDays(from?: string, to?: string): Promise<DayLog[]> {
    const rows = await this.db.query<{ date: string; sleep_hours: number | null }>(
      `select date, sleep_hours from days where ($1::text is null or date >= $1) and ($2::text is null or date <= $2) order by date`,
      [from ?? null, to ?? null],
    );
    return rows.map((r) => ({ date: r.date, sleepHours: r.sleep_hours == null ? null : Number(r.sleep_hours) }));
  }

  async setSleep(date: string, hours: number | null, actor: Actor): Promise<DayLog> {
    if (!isDateString(date)) throw badRequest('Use a calendar date as YYYY-MM-DD');
    if (hours != null && (!Number.isFinite(hours) || hours < 0 || hours > 24)) throw badRequest('Sleep must be between 0 and 24 hours');
    const v = hours == null ? null : Math.round(hours * 100) / 100;
    await this.db.query(
      `insert into days (date, sleep_hours) values ($1,$2) on conflict (date) do update set sleep_hours=excluded.sleep_hours, updated_at=now()`,
      [date, v],
    );
    this.emit(actor, { kind: 'days', summary: v == null ? 'cleared sleep' : `logged ${v}h sleep`, date });
    return { date, sleepHours: v };
  }

  // ---------- focus sessions (Zen) ----------

  async listFocus(from?: string, to?: string): Promise<FocusSession[]> {
    const rows = await this.db.query<FocusRow>(
      `select * from focus_sessions where ($1::text is null or date >= $1) and ($2::text is null or date <= $2) order by started_at`,
      [from ?? null, to ?? null],
    );
    return rows.map(toFocus);
  }

  async logFocus(input: FocusCreate, actor: Actor): Promise<FocusSession> {
    const minutes = Math.round(input.minutes * 10) / 10;
    const planned = Math.round((input.planned ?? input.minutes) * 10) / 10;
    const date = input.date ?? (await this.today());
    // Without a start time, assume it ended just now (or at the end of a past day).
    const startedAt =
      input.startedAt ?? new Date((input.date && input.date !== (await this.today()) ? Date.parse(`${date}T12:00:00Z`) : Date.now()) - minutes * 60_000).toISOString();
    const id = newId();
    await this.db.query(
      `insert into focus_sessions (id, date, started_at, minutes, planned, completed) values ($1,$2,$3,$4,$5,$6)`,
      [id, date, startedAt, minutes, planned, input.completed ?? true],
    );
    this.emit(actor, { kind: 'focus', summary: `logged ${fmtMinutes(minutes)} of deep work`, date });
    const rows = await this.db.query<FocusRow>(`select * from focus_sessions where id=$1`, [id]);
    return toFocus(rows[0]);
  }

  async deleteFocus(id: string, actor: Actor): Promise<void> {
    const rows = await this.db.query<FocusRow>(`delete from focus_sessions where id=$1 returning *`, [id]);
    if (!rows[0]) throw notFound('Focus session');
    this.emit(actor, { kind: 'focus', summary: `removed a ${fmtMinutes(Number(rows[0].minutes))} focus session`, date: rows[0].date });
  }

  /** Totals per day for a range, for agents. */
  async focusSummary(from: string, to: string) {
    const sessions = await this.listFocus(from, to);
    const byDay = new Map<string, { date: string; minutes: number; sessions: number }>();
    for (const s of sessions) {
      const d = byDay.get(s.date) ?? { date: s.date, minutes: 0, sessions: 0 };
      d.minutes = Math.round((d.minutes + s.minutes) * 10) / 10;
      d.sessions += 1;
      byDay.set(s.date, d);
    }
    const total = sessions.reduce((m, s) => m + s.minutes, 0);
    return {
      from,
      to,
      totalMinutes: Math.round(total * 10) / 10,
      sessions: sessions.length,
      completedSessions: sessions.filter((s) => s.completed).length,
      byDay: [...byDay.values()],
      list: sessions,
    };
  }

  // ---------- pages & journal ----------

  async listPages(opts: { kind?: 'daily' | 'page'; limit?: number } = {}): Promise<PageMeta[]> {
    const rows = await this.db.query<PageRow>(
      `select id, kind, date, title, icon, parent_id, sort_order, created_at, updated_at, left(content, 600) as preview
       from pages where ($1::text is null or kind = $1)
       order by case when kind = 'daily' then date end desc nulls last, sort_order, created_at
       limit $2`,
      [opts.kind ?? null, opts.limit ?? 5000],
    );
    return rows.map((r) => toMeta(toPage(r)));
  }

  async getPage(id: string): Promise<Page> {
    const rows = await this.db.query<PageRow>(`select * from pages where id=$1`, [id]);
    if (!rows[0]) throw notFound('Page');
    return toPage(rows[0]);
  }

  async getDailyPage(date: string): Promise<Page | null> {
    const rows = await this.db.query<PageRow>(`select * from pages where kind='daily' and date=$1`, [date]);
    return rows[0] ? toPage(rows[0]) : null;
  }

  async writeDailyPage(date: string, input: { content?: string; append?: string }, actor: Actor): Promise<Page> {
    if (!isDateString(date)) throw badRequest('Use a calendar date as YYYY-MM-DD');
    const cur = await this.getDailyPage(date);
    let content = input.content ?? cur?.content ?? '';
    if (input.append) content = content.trimEnd() ? `${content.trimEnd()}\n\n${input.append.trim()}\n` : `${input.append.trim()}\n`;
    let id = cur?.id;
    if (cur) await this.db.query(`update pages set content=$2, updated_at=now() where id=$1`, [cur.id, content]);
    else {
      id = newId();
      await this.db.query(`insert into pages (id, kind, date, title, content) values ($1,'daily',$2,'',$3)`, [id, date, content]);
    }
    this.emit(actor, { kind: 'pages', summary: `wrote in the journal for ${date}`, pageId: id, date });
    return (await this.getDailyPage(date))!;
  }

  async createPage(input: { title: string; content: string; icon?: string | null; parentId?: string | null }, actor: Actor): Promise<Page> {
    if (input.parentId) await this.getPage(input.parentId);
    const id = newId();
    const sort = (await this.db.query<{ m: number | null }>(`select max(sort_order) as m from pages where kind='page'`))[0]?.m ?? -1;
    await this.db.query(`insert into pages (id, kind, title, icon, content, parent_id, sort_order) values ($1,'page',$2,$3,$4,$5,$6)`, [
      id,
      input.title,
      input.icon ?? null,
      input.content,
      input.parentId ?? null,
      Number(sort) + 1,
    ]);
    this.emit(actor, { kind: 'pages', summary: `created page “${input.title || 'Untitled'}”`, pageId: id });
    return this.getPage(id);
  }

  async updatePage(
    id: string,
    patch: { title?: string; content?: string; append?: string; icon?: string | null; parentId?: string | null; sortOrder?: number },
    actor: Actor,
  ): Promise<Page> {
    const cur = await this.getPage(id);
    if (patch.parentId) {
      // Refuse cycles: the new parent may not be this page or one of its descendants.
      let p: string | null = patch.parentId;
      while (p) {
        if (p === id) throw badRequest('A page cannot be nested inside itself');
        p = (await this.getPage(p)).parentId;
      }
    }
    let content = patch.content ?? cur.content;
    if (patch.append) content = content.trimEnd() ? `${content.trimEnd()}\n\n${patch.append.trim()}\n` : `${patch.append.trim()}\n`;
    await this.db.query(
      `update pages set title=$2, content=$3, icon=$4, parent_id=$5, sort_order=$6, updated_at=now() where id=$1`,
      [
        id,
        patch.title ?? cur.title,
        content,
        patch.icon !== undefined ? patch.icon : cur.icon,
        patch.parentId !== undefined ? patch.parentId : cur.parentId,
        patch.sortOrder ?? cur.sortOrder,
      ],
    );
    const label = cur.kind === 'daily' ? `the journal for ${cur.date}` : `“${patch.title ?? cur.title ?? 'Untitled'}”`;
    this.emit(actor, { kind: 'pages', summary: `edited ${label}`, pageId: id, date: cur.date ?? undefined });
    return this.getPage(id);
  }

  async deletePage(id: string, actor: Actor): Promise<void> {
    const cur = await this.getPage(id);
    await this.db.query(`delete from pages where id=$1`, [id]);
    this.emit(actor, { kind: 'pages', summary: `deleted “${cur.title || cur.date || 'Untitled'}”`, pageId: id });
  }

  async searchPages(query: string, limit = 20) {
    const q = query.trim();
    if (!q) return [];
    const rows = await this.db.query<PageRow>(
      `select * from pages where title ilike $1 or content ilike $1 order by updated_at desc limit $2`,
      [`%${q.replace(/[%_\\]/g, (c) => '\\' + c)}%`, limit],
    );
    return rows.map((r) => {
      const p = toPage(r);
      const plain = markdownPreview(p.content, 100_000);
      const at = plain.toLowerCase().indexOf(q.toLowerCase());
      const snippet = at < 0 ? p.preview : (at > 60 ? '…' : '') + plain.slice(Math.max(0, at - 60), at + q.length + 100) + '…';
      return { id: p.id, kind: p.kind, date: p.date, title: p.title, snippet };
    });
  }

  // ---------- views for the app and for agents ----------

  async snapshot(): Promise<Snapshot> {
    const [habits, entries, days, pages, focus, settings] = await Promise.all([
      this.listHabits(true),
      this.listEntries(),
      this.listDays(),
      this.listPages(),
      this.listFocus(),
      this.getSettings(),
    ]);
    return { habits, entries, days, pages, focus, settings, today: todayIn(settings.timezone) };
  }

  /** Everything about one day, shaped for an agent to read. */
  async describeDay(date: string) {
    if (!isDateString(date)) throw badRequest('Use a calendar date as YYYY-MM-DD');
    const settings = await this.getSettings();
    const today = todayIn(settings.timezone);
    const from = addDays(date, -7);
    const to = addDays(date, 7);
    const [habits, entries, days, journal, focus] = await Promise.all([
      this.listHabits(true),
      this.listEntries(from, to),
      this.listDays(date, date),
      this.getDailyPage(date),
      this.listFocus(date, date),
    ]);
    const idx = indexEntries(entries);
    const p = dayProgress(habits, idx, date);
    return {
      date,
      weekday: weekdayName(date),
      isToday: date === today,
      today,
      progress: { due: p.due, done: p.done, perfectDay: p.perfect },
      habits: habits
        .filter((h) => showsOn(h, date))
        .map((h) => {
          const value = idx.get(h.id)?.get(date) ?? 0;
          return {
            id: h.id,
            name: h.name,
            kind: h.kind,
            schedule: h.schedule,
            value,
            target: h.kind === 'count' ? h.target : 1,
            unit: h.unit,
            done: isDone(h, value),
            ...(h.schedule === 'weekly'
              ? { thisWeek: `${weekCount(h, idx, date, settings.weekStart)}/${h.weeklyTarget}`, countsTowardPerfectDay: false }
              : {}),
          };
        }),
      sleepHours: days[0]?.sleepHours ?? null,
      deepWork: {
        minutes: Math.round(focus.reduce((m, s) => m + s.minutes, 0) * 10) / 10,
        sessions: focus.map((s) => ({ id: s.id, startedAt: s.startedAt, minutes: s.minutes, completed: s.completed })),
      },
      journal: journal ? { pageId: journal.id, content: journal.content, updatedAt: journal.updatedAt } : null,
    };
  }

  async stats(from: string, to: string, habitIds?: string[]) {
    const [snapshot] = await Promise.all([this.snapshot()]);
    return computeRangeStats({
      habits: snapshot.habits,
      entries: snapshot.entries,
      days: snapshot.days,
      from,
      to,
      today: snapshot.today,
      weekStart: snapshot.settings.weekStart,
      habitIds,
    });
  }

  // ---------- export / import ----------

  async exportAll(): Promise<ExportData> {
    const [settings, habits, entries, days, pageRows, focus] = await Promise.all([
      this.getSettings(),
      this.listHabits(true),
      this.listEntries(),
      this.listDays(),
      this.db.query<PageRow>(`select * from pages order by created_at`),
      this.listFocus(),
    ]);
    return {
      app: 'habit-tracker',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings,
      habits,
      entries,
      days,
      pages: pageRows.map(toPage),
      focus,
    };
  }

  async importAll(data: ExportData, actor: Actor): Promise<void> {
    if (data?.app !== 'habit-tracker' || data.version !== 1) throw badRequest('This file is not a habit tracker export');
    await this.db.tx(async (q: QueryFn) => {
      await q(`delete from entries`);
      await q(`delete from habits`);
      await q(`delete from days`);
      await q(`delete from focus_sessions`);
      await q(`update pages set parent_id = null`);
      await q(`delete from pages`);
      for (const h of data.habits)
        await q(
          `insert into habits (id, name, icon, color, kind, target, unit, schedule, weekdays_mask, weekly_target, description, sort_order, start_date, end_date, created_at, updated_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
          [h.id, h.name, h.icon, h.color, h.kind, h.target, h.unit, h.schedule, daysToMask(h.weekdays), h.weeklyTarget, h.description, h.sortOrder, h.startDate, h.endDate, h.createdAt, h.updatedAt],
        );
      for (const e of data.entries) await q(`insert into entries (habit_id, date, value) values ($1,$2,$3)`, [e.habitId, e.date, e.value]);
      for (const d of data.days) await q(`insert into days (date, sleep_hours) values ($1,$2)`, [d.date, d.sleepHours]);
      for (const p of data.pages)
        await q(
          `insert into pages (id, kind, date, title, icon, content, parent_id, sort_order, created_at, updated_at) values ($1,$2,$3,$4,$5,$6,null,$7,$8,$9)`,
          [p.id, p.kind, p.date, p.title, p.icon, p.content, p.sortOrder, p.createdAt, p.updatedAt],
        );
      for (const p of data.pages) if (p.parentId) await q(`update pages set parent_id=$2 where id=$1`, [p.id, p.parentId]);
      for (const f of data.focus ?? [])
        await q(`insert into focus_sessions (id, date, started_at, minutes, planned, completed) values ($1,$2,$3,$4,$5,$6)`, [
          f.id,
          f.date,
          f.startedAt,
          f.minutes,
          f.planned,
          f.completed,
        ]);
      await q(`insert into settings (key, value) values ('prefs', $1) on conflict (key) do update set value = excluded.value`, [
        JSON.stringify({ ...DEFAULT_SETTINGS, ...data.settings }),
      ]);
    });
    this.emit(actor, { kind: 'all', summary: 'imported a backup' });
  }
}
