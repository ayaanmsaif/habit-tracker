import { parseDate } from '../../shared/dates.ts';

const dm = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', timeZone: 'UTC' });
const dmShort = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dmy = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const wdLong = new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' });
const wdNarrow = new Intl.DateTimeFormat(undefined, { weekday: 'narrow', timeZone: 'UTC' });
const wdShort = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' });
const monthYear = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthShort = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' });
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export const fmt = {
  dayMonth: (d: string) => dm.format(parseDate(d)),
  dayMonthShort: (d: string) => dmShort.format(parseDate(d)),
  full: (d: string) => dmy.format(parseDate(d)),
  weekday: (d: string) => wdLong.format(parseDate(d)),
  weekdayNarrow: (d: string) => wdNarrow.format(parseDate(d)),
  weekdayShort: (d: string) => wdShort.format(parseDate(d)),
  monthYear: (d: string) => monthYear.format(parseDate(d)),
  monthShort: (d: string) => monthShort.format(parseDate(d)),
  time: (d: Date) => time.format(d),
  pct: (r: number | null | undefined) => (r == null ? '–' : `${Math.round(r * 100)}%`),
  num: (n: number, max = 1) => n.toLocaleString(undefined, { maximumFractionDigits: max }),
  hours: (h: number | null | undefined) => (h == null ? '–' : `${h.toLocaleString(undefined, { maximumFractionDigits: 2 })}h`),
  /** 25 min, 1h 40m */
  minutes: (m: number) => {
    const r = Math.round(m);
    return r >= 60 ? `${Math.floor(r / 60)}h${r % 60 ? ` ${r % 60}m` : ''}` : `${r} min`;
  },
};

export function relativeDay(d: string, today: string): string | null {
  const diff = Math.round((parseDate(d).getTime() - parseDate(today).getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  return null;
}
