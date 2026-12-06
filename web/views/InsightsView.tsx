import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Table } from 'lucide-react';
import { useStore, useEntryIndex } from '../lib/store.ts';
import { fmt } from '../lib/format.ts';
import { addDays, addMonths, endOfMonth, startOfMonth, startOfWeek } from '../../shared/dates.ts';
import { computeRangeStats } from '../../shared/stats.ts';
import { Segmented } from '../components/Controls.tsx';
import { completionSeries, HabitBars, Heatmap, SleepColumns, SleepScatter, TrendChart, WeekdayColumns } from '../components/charts.tsx';

type Period = 'week' | 'month' | 'quarter' | 'year' | 'all';

function rangeFor(period: Period, offset: number, today: string, weekStart: 0 | 1, earliest: string) {
  switch (period) {
    case 'week': {
      const from = addDays(startOfWeek(today, weekStart), offset * 7);
      return { from, to: addDays(from, 6), label: offset === 0 ? 'This week' : `${fmt.dayMonthShort(from)} – ${fmt.dayMonthShort(addDays(from, 6))}` };
    }
    case 'month': {
      const from = addMonths(startOfMonth(today), offset);
      return { from, to: endOfMonth(from), label: fmt.monthYear(from) };
    }
    case 'quarter': {
      const end = endOfMonth(addMonths(startOfMonth(today), offset * 3));
      const from = addMonths(startOfMonth(end), -2);
      return { from, to: end, label: `${fmt.monthShort(from)} – ${fmt.monthYear(end)}` };
    }
    case 'year': {
      const y = Number(today.slice(0, 4)) + offset;
      return { from: `${y}-01-01`, to: `${y}-12-31`, label: String(y) };
    }
    default:
      return { from: earliest, to: today, label: `Since ${fmt.full(earliest)}` };
  }
}

export function InsightsView() {
  const habits = useStore((s) => s.habits);
  const days = useStore((s) => s.days);
  const focus = useStore((s) => s.focus);
  const today = useStore((s) => s.today);
  const weekStart = useStore((s) => s.settings.weekStart);
  const idx = useEntryIndex();
  const [period, setPeriod] = useState<Period>('month');
  const [offset, setOffset] = useState(0);
  const [habitId, setHabitId] = useState('');
  const [table, setTable] = useState(false);

  const earliest = habits.reduce((m, h) => (h.startDate < m ? h.startDate : m), today);
  const range = rangeFor(period, offset, today, weekStart, earliest);
  const stats = useMemo(
    () =>
      computeRangeStats({
        habits,
        entries: idx,
        days,
        from: range.from,
        to: range.to,
        today,
        weekStart,
        habitIds: habitId ? [habitId] : undefined,
      }),
    [habits, idx, days, range.from, range.to, today, weekStart, habitId],
  );
  const series = useMemo(() => completionSeries(stats.days, weekStart, today), [stats.days, weekStart, today]);
  const s = stats.summary;
  const future = range.from > today;
  const corr = stats.sleep.correlation;
  const deep = useMemo(() => {
    const inRange = focus.filter((f) => f.date >= range.from && f.date <= range.to);
    return { minutes: inRange.reduce((m, f) => m + f.minutes, 0), sessions: inRange.length };
  }, [focus, range.from, range.to]);

  return (
    <div className="page wide">
      <header className="view-head">
        <h1 className="view-title">Insights</h1>
      </header>

      <div className="filters">
        <Segmented
          label="Period"
          value={period}
          onChange={(p) => {
            setPeriod(p);
            setOffset(0);
          }}
          options={[
            { value: 'week', label: 'Week' },
            { value: 'month', label: 'Month' },
            { value: 'quarter', label: '3 months' },
            { value: 'year', label: 'Year' },
            { value: 'all', label: 'All' },
          ]}
        />
        {period !== 'all' && (
          <div className="period-nav">
            <button className="icon-btn" aria-label="Previous period" onClick={() => setOffset((o) => o - 1)}>
              <ChevronLeft />
            </button>
            <span className="period-label">{range.label}</span>
            <button className="icon-btn" aria-label="Next period" onClick={() => setOffset((o) => Math.min(0, o + 1))} disabled={offset >= 0}>
              <ChevronRight />
            </button>
          </div>
        )}
        {period === 'all' && <span className="period-label">{range.label}</span>}
        <select className="select" value={habitId} onChange={(e) => setHabitId(e.target.value)} aria-label="Habit">
          <option value="">All habits</option>
          {habits.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
        <span className="spacer" />
        <button className="btn" aria-pressed={table} onClick={() => setTable((t) => !t)}>
          <Table /> {table ? 'Charts' : 'Table'}
        </button>
      </div>

      {future ? (
        <div className="glass empty">This period hasn't started yet.</div>
      ) : (
        <>
          <div className="kpis" data-count={focus.length ? 6 : 5}>
            <div className="kpi glass hero">
              <span className="k-label">Completion rate</span>
              <span className="k-value">{fmt.pct(s.completionRate)}</span>
              <span className="k-sub">
                {s.completions} habits done over {s.trackedDays} {s.trackedDays === 1 ? 'day' : 'days'}
              </span>
            </div>
            <div className="kpi glass">
              <span className="k-label">Perfect days</span>
              <span className="k-value">{s.perfectDays}</span>
              <span className="k-sub">{s.trackedDays ? `${fmt.pct(s.perfectDays / s.trackedDays)} of days` : '–'}</span>
            </div>
            <div className="kpi glass">
              <span className="k-label">Current streak</span>
              <span className="k-value">{s.currentStreak}</span>
              <span className="k-sub">perfect days in a row</span>
            </div>
            <div className="kpi glass">
              <span className="k-label">Best streak</span>
              <span className="k-value">{s.bestStreak}</span>
              <span className="k-sub">up to {fmt.dayMonthShort(stats.to)}</span>
            </div>
            <div className="kpi glass">
              <span className="k-label">Average sleep</span>
              <span className="k-value">{s.avgSleep == null ? '–' : fmt.hours(Math.round(s.avgSleep * 10) / 10)}</span>
              <span className="k-sub">{s.sleepDays ? `over ${s.sleepDays} nights` : 'none logged'}</span>
            </div>
            {focus.length > 0 && (
              <div className="kpi glass">
                <span className="k-label">Deep work</span>
                <span className="k-value">{deep.minutes ? fmt.minutes(deep.minutes) : '–'}</span>
                <span className="k-sub">
                  {deep.sessions ? `${deep.sessions} Zen ${deep.sessions === 1 ? 'session' : 'sessions'}` : 'no Zen sessions'}
                </span>
              </div>
            )}
          </div>

          {table ? (
            <section className="card glass">
              <div className="card-head">
                <span className="card-title">Day by day</span>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Done</th>
                      <th>Completion</th>
                      <th>Perfect</th>
                      <th>Sleep</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...stats.days].reverse().map((d) => (
                      <tr key={d.date}>
                        <td>{fmt.full(d.date)}</td>
                        <td>{d.due ? `${d.done} / ${d.due}` : '–'}</td>
                        <td>{fmt.pct(d.ratio)}</td>
                        <td>{d.perfect ? 'Yes' : ''}</td>
                        <td>{fmt.hours(d.sleep)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <div className="cards">
              <section className="card glass full">
                <div className="card-head">
                  <span className="card-title">Daily completion</span>
                  <span className="card-sub">{stats.days.length > 92 ? 'Weekly average' : 'Share of due habits done each day'}</span>
                </div>
                <TrendChart points={series} />
              </section>

              <section className="card glass full">
                <div className="card-head">
                  <span className="card-title">Calendar</span>
                  <span className="card-sub">Darker means more done</span>
                </div>
                <Heatmap days={stats.days} weekStart={weekStart} />
              </section>

              <section className="card glass">
                <div className="card-head">
                  <span className="card-title">By habit</span>
                  <span className="card-sub">Completion rate</span>
                </div>
                <HabitBars habits={stats.habits} />
              </section>

              <section className="card glass">
                <div className="card-head">
                  <span className="card-title">By weekday</span>
                  <span className="card-sub">Which days you show up</span>
                </div>
                <WeekdayColumns weekdays={stats.weekdays} weekStart={weekStart} />
              </section>

              <section className="card glass">
                <div className="card-head">
                  <span className="card-title">Sleep</span>
                  <span className="card-sub">Hours per night</span>
                </div>
                <SleepColumns days={stats.days} />
              </section>

              <section className="card glass">
                <div className="card-head">
                  <span className="card-title">Sleep and habits</span>
                  <span className="card-sub">Each dot is a day</span>
                </div>
                <SleepScatter days={stats.days} />
                <div className="stat-pair">
                  <div>
                    <b>{fmt.hours(stats.sleep.onPerfectDays == null ? null : Math.round(stats.sleep.onPerfectDays * 10) / 10)}</b>
                    <span>before perfect days</span>
                  </div>
                  <div>
                    <b>{fmt.hours(stats.sleep.onOtherDays == null ? null : Math.round(stats.sleep.onOtherDays * 10) / 10)}</b>
                    <span>before other days</span>
                  </div>
                  {corr != null && (
                    <div>
                      <b>{corr > 0.3 ? 'More sleep, more done' : corr < -0.3 ? 'More sleep, less done' : 'No clear link'}</b>
                      <span>correlation {corr.toFixed(2)}</span>
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
