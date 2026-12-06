import { create } from 'zustand';
import { useMemo } from 'react';
import { api, ApiError, CLIENT_ID } from './api.ts';
import { configureSound } from './sound.ts';
import { localToday } from '../../shared/dates.ts';
import { indexEntries } from '../../shared/stats.ts';
import {
  DEFAULT_SETTINGS,
  type ChangeEvent,
  type DayLog,
  type Entry,
  type FocusSession,
  type Habit,
  type Page,
  type PageMeta,
  type Settings,
  type Snapshot,
} from '../../shared/types.ts';

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'agent' | 'error';
}

export type HabitInput = Partial<Omit<Habit, 'id' | 'sortOrder' | 'endDate' | 'createdAt' | 'updatedAt'>> & { name?: string };

interface State {
  status: 'loading' | 'signin' | 'ready' | 'error';
  error: string | null;
  passwordRequired: boolean;
  habits: Habit[];
  entries: Entry[];
  days: DayLog[];
  pages: PageMeta[];
  focus: FocusSession[];
  settings: Settings;
  today: string;
  celebrate: { date: string; streak: number; key: number } | null;
  toasts: Toast[];
  /** Bumped when a page is changed by someone else, so an open editor can reload. */
  remotePageEdits: Record<string, number>;

  boot(): Promise<void>;
  load(): Promise<void>;
  signIn(password: string): Promise<void>;
  signOut(): Promise<void>;
  setToday(d: string): void;
  setEntry(habitId: string, date: string, value: number): Promise<void>;
  setSleep(date: string, hours: number | null): Promise<void>;
  createHabit(input: HabitInput): Promise<Habit | null>;
  updateHabit(id: string, patch: HabitInput): Promise<void>;
  archiveHabit(id: string, archived: boolean): Promise<void>;
  deleteHabit(id: string): Promise<void>;
  reorderHabits(ids: string[]): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  createPage(input: { title?: string; parentId?: string | null; icon?: string | null }): Promise<Page | null>;
  patchPage(id: string, patch: { title?: string; content?: string; icon?: string | null; parentId?: string | null }): Promise<Page | null>;
  deletePage(id: string): Promise<void>;
  saveJournal(date: string, content: string): Promise<Page | null>;
  logFocus(input: Omit<FocusSession, 'id'>): Promise<void>;
  deleteFocus(id: string): Promise<void>;
  toast(text: string, tone?: Toast['tone']): void;
  dismissToast(id: number): void;
  startCelebration(date: string, streak: number): void;
  endCelebration(): void;
  onRemoteChange(e: ChangeEvent): void;
}

let toastId = 0;
let reloadTimer: ReturnType<typeof setTimeout> | null = null;

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export const useStore = create<State>((set, get) => {
  const fail = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      set({ status: 'signin' });
      return;
    }
    get().toast(err instanceof Error ? err.message : 'Something went wrong', 'error');
  };

  const upsertPageMeta = (p: Page) => {
    const { content: _c, ...meta } = p;
    const pages = get().pages;
    set({ pages: pages.some((x) => x.id === p.id) ? pages.map((x) => (x.id === p.id ? meta : x)) : [meta, ...pages] });
  };

  return {
    status: 'loading',
    error: null,
    passwordRequired: false,
    habits: [],
    entries: [],
    days: [],
    pages: [],
    focus: [],
    settings: DEFAULT_SETTINGS,
    today: localToday(),
    celebrate: null,
    toasts: [],
    remotePageEdits: {},

    async boot() {
      try {
        const s = await api.get<{ signedIn: boolean; passwordRequired: boolean }>('/api/session');
        set({ passwordRequired: s.passwordRequired });
        if (!s.signedIn) return set({ status: 'signin' });
        await get().load();
      } catch (err) {
        set({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      }
    },

    async load() {
      try {
        const snap = await api.get<Snapshot>('/api/snapshot');
        configureSound({ enabled: snap.settings.sound, volume: snap.settings.volume });
        set({ ...snap, today: localToday(), status: 'ready', error: null });
        if (snap.settings.timezone !== tz()) void get().updateSettings({ timezone: tz() });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return set({ status: 'signin' });
        set({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      }
    },

    async signIn(password) {
      await api.post('/api/login', { password });
      await get().load();
    },

    async signOut() {
      await api.post('/api/logout');
      set({ status: 'signin' });
    },

    setToday(d) {
      if (d !== get().today) set({ today: d });
    },

    async setEntry(habitId, date, value) {
      const before = get().entries;
      const rest = before.filter((e) => !(e.habitId === habitId && e.date === date));
      set({ entries: value > 0 ? [...rest, { habitId, date, value }] : rest });
      try {
        await api.put('/api/entries', { habitId, date, value });
      } catch (err) {
        set({ entries: before });
        fail(err);
      }
    },

    async setSleep(date, hours) {
      const before = get().days;
      set({ days: [...before.filter((d) => d.date !== date), { date, sleepHours: hours }] });
      try {
        await api.put(`/api/days/${date}`, { sleepHours: hours });
      } catch (err) {
        set({ days: before });
        fail(err);
      }
    },

    async createHabit(input) {
      try {
        const h = await api.post<Habit>('/api/habits', input);
        set({ habits: [...get().habits, h] });
        return h;
      } catch (err) {
        fail(err);
        return null;
      }
    },

    async updateHabit(id, patch) {
      try {
        const h = await api.patch<Habit>(`/api/habits/${id}`, patch);
        set({ habits: get().habits.map((x) => (x.id === id ? h : x)) });
      } catch (err) {
        fail(err);
      }
    },

    async archiveHabit(id, archived) {
      try {
        const h = await api.post<Habit>(`/api/habits/${id}/archive`, { archived });
        set({ habits: get().habits.map((x) => (x.id === id ? h : x)) });
      } catch (err) {
        fail(err);
      }
    },

    async deleteHabit(id) {
      try {
        await api.del(`/api/habits/${id}`);
        set({ habits: get().habits.filter((x) => x.id !== id), entries: get().entries.filter((e) => e.habitId !== id) });
      } catch (err) {
        fail(err);
      }
    },

    async reorderHabits(ids) {
      const before = get().habits;
      const pos = new Map(ids.map((id, i) => [id, i]));
      set({ habits: [...before].sort((a, b) => (pos.get(a.id) ?? 999) - (pos.get(b.id) ?? 999)).map((h, i) => ({ ...h, sortOrder: i })) });
      try {
        await api.post('/api/habits/reorder', { ids });
      } catch (err) {
        set({ habits: before });
        fail(err);
      }
    },

    async updateSettings(patch) {
      const before = get().settings;
      const next = { ...before, ...patch };
      set({ settings: next });
      configureSound({ enabled: next.sound, volume: next.volume });
      try {
        await api.put('/api/settings', patch);
      } catch (err) {
        set({ settings: before });
        fail(err);
      }
    },

    async createPage(input) {
      try {
        const p = await api.post<Page>('/api/pages', { title: input.title ?? '', icon: input.icon ?? null, parentId: input.parentId ?? null });
        upsertPageMeta(p);
        return p;
      } catch (err) {
        fail(err);
        return null;
      }
    },

    async patchPage(id, patch) {
      try {
        const p = await api.patch<Page>(`/api/pages/${id}`, patch);
        upsertPageMeta(p);
        return p;
      } catch (err) {
        fail(err);
        return null;
      }
    },

    async deletePage(id) {
      try {
        await api.del(`/api/pages/${id}`);
        set({ pages: get().pages.filter((p) => p.id !== id).map((p) => (p.parentId === id ? { ...p, parentId: null } : p)) });
      } catch (err) {
        fail(err);
      }
    },

    async saveJournal(date, content) {
      try {
        const p = await api.put<Page>(`/api/journal/${date}`, { content });
        upsertPageMeta(p);
        return p;
      } catch (err) {
        fail(err);
        return null;
      }
    },

    async logFocus(input) {
      try {
        const f = await api.post<FocusSession>('/api/focus', input);
        set({ focus: [...get().focus, f] });
      } catch (err) {
        fail(err);
      }
    },

    async deleteFocus(id) {
      const before = get().focus;
      set({ focus: before.filter((f) => f.id !== id) });
      try {
        await api.del(`/api/focus/${id}`);
      } catch (err) {
        set({ focus: before });
        fail(err);
      }
    },

    toast(text, tone = 'info') {
      const id = ++toastId;
      set({ toasts: [...get().toasts.slice(-3), { id, text, tone }] });
      setTimeout(() => get().dismissToast(id), tone === 'error' ? 6000 : 4200);
    },

    dismissToast(id) {
      set({ toasts: get().toasts.filter((t) => t.id !== id) });
    },

    startCelebration(date, streak) {
      set({ celebrate: { date, streak, key: Date.now() } });
    },

    endCelebration() {
      set({ celebrate: null });
    },

    onRemoteChange(e) {
      if (e.clientId && e.clientId === CLIENT_ID) return;
      if (e.source === 'agent') get().toast(`Agent ${e.summary}`, 'agent');
      if (e.kind === 'pages' || e.kind === 'all') {
        const edits = { ...get().remotePageEdits };
        if (e.pageId) edits[e.pageId] = Date.now();
        if (e.date) edits[`daily:${e.date}`] = Date.now();
        if (e.kind === 'all') edits['*'] = Date.now();
        set({ remotePageEdits: edits });
      }
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => void get().load(), 250);
    },
  };
});

export function useEntryIndex() {
  const entries = useStore((s) => s.entries);
  return useMemo(() => indexEntries(entries), [entries]);
}

export function useActiveHabits() {
  const habits = useStore((s) => s.habits);
  const today = useStore((s) => s.today);
  return useMemo(() => habits.filter((h) => !h.endDate || h.endDate > today), [habits, today]);
}
