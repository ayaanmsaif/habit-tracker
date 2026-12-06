import { create } from 'zustand';
import { api } from './api.ts';

export interface DayCalories {
  eaten: number;
  /** Daily goal from CalTrack, or null when none is set there. */
  target: number | null;
}

interface CalTrackStore {
  /** null until the server has said. */
  connected: boolean | null;
  connectedAt: string | null;
  appUrl: string;
  days: Record<string, DayCalories>;
  /** Days whose last fetch failed (CalTrack asleep or unreachable). */
  failed: Record<string, true>;
  loadStatus(): Promise<void>;
  loadDay(date: string): Promise<void>;
  disconnect(): Promise<void>;
}

/** Sends the browser through CalTrack's sign-in and back. */
export const CALTRACK_CONNECT_URL = '/api/caltrack/connect';

const inflight = new Map<string, Promise<void>>();

export const useCalTrack = create<CalTrackStore>((set, get) => ({
  connected: null,
  connectedAt: null,
  appUrl: 'https://caltrack-mcp.onrender.com/app',
  days: {},
  failed: {},

  async loadStatus() {
    try {
      const s = await api.get<{ connected: boolean; connectedAt: string | null; appUrl: string }>('/api/caltrack');
      set({ connected: s.connected, connectedAt: s.connectedAt, appUrl: s.appUrl });
    } catch {
      /* keep what we had */
    }
  },

  loadDay(date) {
    const running = inflight.get(date);
    if (running) return running;
    const job = (async () => {
      try {
        const r = await api.get<({ connected: true } & DayCalories) | { connected: false }>(
          `/api/caltrack/calories?date=${encodeURIComponent(date)}`,
        );
        if (!r.connected) {
          set({ connected: false });
          return;
        }
        const { [date]: _, ...failed } = get().failed;
        set((s) => ({ connected: true, days: { ...s.days, [date]: { eaten: r.eaten, target: r.target } }, failed }));
      } catch {
        set((s) => ({ failed: { ...s.failed, [date]: true } }));
      } finally {
        inflight.delete(date);
      }
    })();
    inflight.set(date, job);
    return job;
  },

  async disconnect() {
    await api.del('/api/caltrack');
    set({ connected: false, connectedAt: null, days: {}, failed: {} });
  },
}));
