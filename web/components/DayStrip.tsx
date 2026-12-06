import { useLayoutEffect, useMemo, useRef } from 'react';
import { motion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Habit } from '../../shared/types.ts';
import { addDays, eachDay, maxDate, minDate } from '../../shared/dates.ts';
import { dayProgress, type EntryIndex } from '../../shared/stats.ts';
import { fmt } from '../lib/format.ts';
import { SPRING } from './Controls.tsx';
import { MiniRing } from './Rings.tsx';

interface Props {
  selected: string;
  today: string;
  habits: Habit[];
  idx: EntryIndex;
  onSelect: (date: string) => void;
}

export function DayStrip({ selected, today, habits, idx, onSelect }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const from = minDate(addDays(today, -60), addDays(selected, -14));
  const to = maxDate(addDays(today, 14), addDays(selected, 14));
  const days = useMemo(
    () => eachDay(from, to).map((d) => ({ date: d, p: d <= today ? dayProgress(habits, idx, d) : null })),
    [from, to, habits, idx, today],
  );

  useLayoutEffect(() => {
    const t = track.current;
    const el = t?.querySelector<HTMLElement>(`[data-date="${selected}"]`);
    if (!t || !el) return;
    t.scrollTo({ left: el.offsetLeft - t.clientWidth / 2 + el.clientWidth / 2, behavior: first.current ? 'auto' : 'smooth' });
    first.current = false;
  }, [selected, from]);

  return (
    <div className="strip glass lens">
      <button className="icon-btn" aria-label="Previous day" onClick={() => onSelect(addDays(selected, -1))}>
        <ChevronLeft />
      </button>
      <div className="strip-track" ref={track} role="listbox" aria-label="Days">
        {days.map(({ date, p }) => (
          <button
            key={date}
            type="button"
            role="option"
            aria-selected={date === selected}
            aria-label={`${fmt.weekday(date)} ${fmt.dayMonth(date)}${p?.due ? `, ${p.done} of ${p.due} done` : ''}`}
            className="strip-day"
            data-date={date}
            data-selected={date === selected}
            data-today={date === today}
            data-future={date > today}
            onClick={() => onSelect(date)}
          >
            {date === selected && <motion.span layoutId="strip-pill" className="strip-pill" transition={SPRING} />}
            <span className="wd">{fmt.weekdayNarrow(date)}</span>
            <span className="num">{Number(date.slice(8))}</span>
            <MiniRing fill={p?.fill ?? 0} perfect={p?.perfect ?? false} empty={!p?.due} />
          </button>
        ))}
      </div>
      <button className="icon-btn" aria-label="Next day" onClick={() => onSelect(addDays(selected, 1))}>
        <ChevronRight />
      </button>
    </div>
  );
}
