import { useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Minus, Plus } from 'lucide-react';
import type { Habit } from '../../shared/types.ts';
import { WEEKDAY_SHORT } from '../../shared/dates.ts';
import { fillOf, habitStreak, isDone, weekCount, type EntryIndex } from '../../shared/stats.ts';
import { CheckCircle } from './Rings.tsx';
import { Icon, hue } from '../lib/icons.tsx';
import { sound } from '../lib/sound.ts';
import { fmt } from '../lib/format.ts';

function stepFor(h: Habit) {
  if (h.target <= 12) return 1;
  if (h.target <= 60) return 5;
  return Math.max(1, Math.round(h.target / 10));
}

function scheduleText(h: Habit, weekStart: 0 | 1) {
  if (h.schedule === 'daily') return 'Every day';
  if (h.schedule === 'weekly') return `${h.weeklyTarget}× a week`;
  const order = weekStart === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  const days = order.filter((d) => h.weekdays.includes(d));
  if (days.length === 5 && !days.includes(0) && !days.includes(6)) return 'Weekdays';
  return days.map((d) => WEEKDAY_SHORT[d]).join(', ');
}

interface Props {
  habit: Habit;
  date: string;
  today: string;
  idx: EntryIndex;
  weekStart: 0 | 1;
  /** Habits done that day, used to pick the note this check plays. */
  doneCount: number;
  onSet: (value: number) => void;
}

export function HabitRow({ habit: h, date, today, idx, weekStart, doneCount, onSet }: Props) {
  const value = idx.get(h.id)?.get(date) ?? 0;
  const done = isDone(h, value);
  const fill = fillOf(h, value);
  const streak = useMemo(() => habitStreak(h, idx, date, today, weekStart).current, [h, idx, date, today, weekStart]);
  const week = h.schedule === 'weekly' ? weekCount(h, idx, date, weekStart) : 0;
  const [editing, setEditing] = useState(false);

  // Sounds follow the data, so changes made by an agent are heard too.
  const prev = useRef({ done, value });
  useEffect(() => {
    const p = prev.current;
    if (done && !p.done) sound.drop(Math.max(0, doneCount - 1));
    else if (!done && p.done) sound.undrop();
    else if (h.kind === 'count' && value > p.value) sound.tick(fill);
    prev.current = { done, value };
  }, [done, value]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => onSet(done ? 0 : h.kind === 'count' ? h.target : 1);
  const step = stepFor(h);

  let meta: React.ReactNode;
  if (h.kind === 'count') {
    meta = (
      <>
        {fmt.num(value, 2)} of {fmt.num(h.target, 2)}
        {h.unit ? ` ${h.unit}` : ''}
      </>
    );
  } else if (h.schedule === 'weekly') {
    meta = `${week} of ${h.weeklyTarget} this week`;
  } else if (streak > 1) {
    meta = (
      <>
        <Flame aria-hidden="true" /> {streak}-day streak
      </>
    );
  } else meta = scheduleText(h, weekStart);

  return (
    <div className="habit-row" data-done={done}>
      <CheckCircle
        fill={fill}
        done={done}
        color={h.color}
        label={h.kind === 'count' ? `Add ${step} to ${h.name}` : `${done ? 'Uncheck' : 'Check'} ${h.name}`}
        onClick={() => (h.kind === 'count' ? onSet(value + step) : toggle())}
      />
      <button type="button" className="habit-main" onClick={h.kind === 'count' ? () => setEditing(true) : toggle} tabIndex={-1}>
        <span className="habit-name">{h.name}</span>
        <span className="habit-meta">
          {meta}
          {h.kind === 'count' && h.schedule === 'weekly' ? ` · ${week}/${h.weeklyTarget} this week` : ''}
        </span>
      </button>
      {h.schedule === 'weekly' && (
        <div className="week-dots" style={{ ['--hue' as string]: hue(h.color) }} aria-label={`${week} of ${h.weeklyTarget} this week`}>
          {Array.from({ length: h.weeklyTarget }, (_, i) => (
            <i key={i} data-on={i < week} />
          ))}
        </div>
      )}
      {h.kind === 'count' ? (
        <div className="count-ctl">
          <button className="icon-btn sm" aria-label={`Remove ${step}`} onClick={() => onSet(Math.max(0, value - step))} disabled={value <= 0}>
            <Minus />
          </button>
          {editing ? (
            <input
              autoFocus
              inputMode="decimal"
              defaultValue={value || ''}
              aria-label={`${h.name} amount`}
              onBlur={(e) => {
                const v = Number(e.currentTarget.value.replace(',', '.'));
                if (Number.isFinite(v) && v >= 0) onSet(v);
                setEditing(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') setEditing(false);
              }}
            />
          ) : (
            <button className="value" onClick={() => setEditing(true)} aria-label={`Set ${h.name} amount`}>
              {fmt.num(value, 2)}
            </button>
          )}
          <button className="icon-btn sm" aria-label={`Add ${step}`} onClick={() => onSet(value + step)}>
            <Plus />
          </button>
        </div>
      ) : (
        <Icon name={h.icon} className="habit-icon" aria-hidden="true" />
      )}
    </div>
  );
}
