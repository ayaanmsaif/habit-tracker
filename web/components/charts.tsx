import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { DayStat, HabitStats } from '../../shared/stats.ts';
import { addDays, diffDays, startOfWeek, weekday, WEEKDAY_SHORT } from '../../shared/dates.ts';
import { fmt } from '../lib/format.ts';
import { hue } from '../lib/icons.tsx';

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

interface Tip {
  x: number;
  y: number;
  value: string;
  label: string;
  extra?: string;
}

function Tooltip({ tip }: { tip: Tip | null }) {
  if (!tip) return null;
  return (
    <div className="tooltip" style={{ left: tip.x, top: tip.y }}>
      <div className="tv">{tip.value}</div>
      <div className="tl">{tip.label}</div>
      {tip.extra && <div className="tl">{tip.extra}</div>}
    </div>
  );
}

/** Column with a 4px rounded data end and a square baseline. */
function colPath(x: number, y: number, w: number, h: number, r = 4) {
  if (h <= 0) return '';
  const rr = Math.min(r, h, w / 2);
  return `M${x} ${y + h}V${y + rr}Q${x} ${y} ${x + rr} ${y}H${x + w - rr}Q${x + w} ${y} ${x + w} ${y + rr}V${y + h}Z`;
}

export interface SeriesPoint {
  key: string;
  label: string;
  value: number | null;
  extra?: string;
}

/** Bucket days by week when a range is too long to read day by day. */
export function completionSeries(days: DayStat[], weekStart: 0 | 1, today: string): SeriesPoint[] {
  // Today stays off the line until it's finished, so an unfinished morning doesn't read as a bad day.
  const open = (d: DayStat) => d.date === today && !d.perfect;
  if (days.length <= 92) {
    return days.map((d) => ({
      key: d.date,
      label: fmt.full(d.date),
      value: open(d) ? null : d.ratio,
      extra: open(d) ? `In progress: ${d.done} of ${d.due} so far` : d.due ? `${d.done} of ${d.due} done${d.perfect ? ' · perfect day' : ''}` : 'Nothing due',
    }));
  }
  const weeks = new Map<string, { due: number; done: number }>();
  for (const d of days) {
    if (open(d)) continue;
    const w = startOfWeek(d.date, weekStart);
    const b = weeks.get(w) ?? { due: 0, done: 0 };
    b.due += d.due;
    b.done += d.done;
    weeks.set(w, b);
  }
  return [...weeks].map(([w, b]) => ({
    key: w,
    label: `Week of ${fmt.full(w)}`,
    value: b.due ? b.done / b.due : null,
    extra: `${b.done} of ${b.due} done`,
  }));
}

export function TrendChart({ points, format = fmt.pct, max = 1, height = 210 }: { points: SeriesPoint[]; format?: (v: number) => string; max?: number; height?: number }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 40, r: 46, t: 14, b: 28 };
  const n = points.length;
  const iw = Math.max(1, W - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const x = (i: number) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => pad.t + (1 - Math.min(v, max) / max) * ih;

  const { line, area } = useMemo(() => {
    let line = '';
    let area = '';
    let seg: [number, number][] = [];
    const close = () => {
      if (!seg.length) return;
      line += seg.map(([sx, sy], j) => `${j ? 'L' : 'M'}${sx.toFixed(1)} ${sy.toFixed(1)}`).join('');
      if (seg.length === 1) line += `h0.01`;
      area += `M${seg[0][0]} ${pad.t + ih}` + seg.map(([sx, sy]) => `L${sx.toFixed(1)} ${sy.toFixed(1)}`).join('') + `L${seg[seg.length - 1][0]} ${pad.t + ih}Z`;
      seg = [];
    };
    points.forEach((p, i) => {
      if (p.value == null) close();
      else seg.push([x(i), y(p.value)]);
    });
    close();
    return { line, area };
  }, [points, W]); // eslint-disable-line react-hooks/exhaustive-deps

  const lastIdx = [...points.keys()].reverse().find((i) => points[i].value != null);
  const ticks = [0, max / 2, max];
  const xTicks = n <= 1 ? [0] : Array.from(new Set([0, Math.round((n - 1) * 0.25), Math.round((n - 1) * 0.5), Math.round((n - 1) * 0.75), n - 1]));
  const key = points.map((p) => p.key).join('|');

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = n <= 1 ? 0 : Math.round(((px - 0) / r.width) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  const hp = hover != null ? points[hover] : null;

  return (
    <div className="chart" ref={ref}>
      {W > 0 && (
        <svg width={W} height={height} role="img" aria-label="Completion over time">
          <g className="grid">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
                <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">
                  {format(t)}
                </text>
              </g>
            ))}
          </g>
          {xTicks.map((i) => (
            <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>
              {points[i]?.key.length === 10 ? fmt.dayMonthShort(points[i].key) : ''}
            </text>
          ))}
          <motion.path key={`a${key}`} d={area} fill="var(--accent)" initial={{ opacity: 0 }} animate={{ opacity: 0.12 }} transition={{ duration: 0.6 }} />
          <motion.path
            key={`l${key}`}
            d={line}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          />
          {lastIdx != null && hover == null && (
            <>
              <circle cx={x(lastIdx)} cy={y(points[lastIdx].value!)} r={4} fill="var(--accent)" stroke="var(--glass-opaque)" strokeWidth={2} />
              <text className="label-strong" x={x(lastIdx) + 9} y={y(points[lastIdx].value!) + 4}>
                {format(points[lastIdx].value!)}
              </text>
            </>
          )}
          {hp && hover != null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--ink-3)" strokeWidth={1} />
              {hp.value != null && <circle cx={x(hover)} cy={y(hp.value)} r={4.5} fill="var(--accent)" stroke="var(--glass-opaque)" strokeWidth={2} />}
            </>
          )}
          <rect
            x={pad.l}
            y={0}
            width={iw}
            height={height}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
            style={{ touchAction: 'pan-y' }}
          />
        </svg>
      )}
      <Tooltip
        tip={
          hp && hover != null
            ? { x: x(hover), y: hp.value != null ? y(hp.value) : pad.t + ih / 2, value: hp.value != null ? format(hp.value) : '–', label: hp.label, extra: hp.extra }
            : null
        }
      />
    </div>
  );
}

function heatColor(d: DayStat | undefined): string {
  if (!d || d.ratio == null) return 'var(--fill)';
  if (d.perfect) return 'var(--accent)';
  // Solid steps of one hue (not see-through), so the glass behind can't tint them.
  const p = Math.round(14 + d.ratio * 62);
  return `color-mix(in oklab, var(--accent) ${p}%, var(--heat-base))`;
}

export function Heatmap({ days, weekStart }: { days: DayStat[]; weekStart: 0 | 1 }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  if (!days.length) return <div className="faint small">No days in this range.</div>;
  const first = startOfWeek(days[0].date, weekStart);
  const last = days[days.length - 1].date;
  const weeks = Math.floor(diffDays(last, first) / 7) + 1;
  const left = 26;
  const top = 18;
  const gap = 3;
  const cell = Math.max(8, Math.min(22, Math.floor((W - left) / weeks) - gap));
  const byDate = new Map(days.map((d) => [d.date, d]));

  // A week or a month reads best as a calendar: weekdays across, weeks down, dates in the cells.
  if (days.length <= 42) {
    const g = 6;
    const cw = Math.max(28, Math.min(72, Math.floor((W - g * 6) / 7)));
    const ch = Math.min(46, cw);
    const head = 22;
    const gridW = cw * 7 + g * 6;
    return (
      <div className="chart" ref={ref}>
        {W > 0 && (
          <svg width={gridW} height={head + weeks * (ch + g)} role="img" aria-label="Calendar of daily completion">
            {Array.from({ length: 7 }, (_, c) => (
              <text key={c} x={c * (cw + g) + cw / 2} y={13} textAnchor="middle">
                {WEEKDAY_SHORT[(c + weekStart) % 7]}
              </text>
            ))}
            {Array.from({ length: weeks * 7 }, (_, i) => {
              const date = addDays(first, i);
              const d = byDate.get(date);
              if (!d) return null;
              const cx = (i % 7) * (cw + g);
              const cy = head + Math.floor(i / 7) * (ch + g);
              const strong = d.perfect;
              return (
                <g
                  key={date}
                  onPointerEnter={() =>
                    setTip({
                      x: cx + cw / 2,
                      y: cy,
                      value: d.ratio == null ? 'Nothing due' : fmt.pct(d.ratio),
                      label: fmt.full(date),
                      extra: d.due ? `${d.done} of ${d.due} done${d.perfect ? ' · perfect day' : ''}` : undefined,
                    })
                  }
                  onPointerLeave={() => setTip(null)}
                >
                  <motion.rect
                    x={cx}
                    y={cy}
                    width={cw}
                    height={ch}
                    rx={10}
                    fill={heatColor(d)}
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    style={{ transformOrigin: `${cx + cw / 2}px ${cy + ch / 2}px` }}
                    transition={{ delay: Math.min(0.3, i * 0.01), duration: 0.25 }}
                  />
                  <text x={cx + 9} y={cy + 17} style={{ fill: strong ? 'var(--on-accent)' : 'var(--ink-2)', fontWeight: 600 }}>
                    {Number(date.slice(8))}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
        <Tooltip tip={tip} />
        <div className="legend" aria-hidden="true">
          <span>Less</span>
          {[null, 0, 0.35, 0.7, 1].map((r, i) => (
            <i key={i} style={{ background: heatColor(r == null ? undefined : ({ ratio: r, perfect: r === 1 } as DayStat)) }} />
          ))}
          <span>More · full = perfect day</span>
        </div>
      </div>
    );
  }

  const h = top + 7 * (cell + gap);
  const width = left + weeks * (cell + gap);
  const rowOf = (d: string) => (weekday(d) - weekStart + 7) % 7;

  const months: { x: number; label: string }[] = [];
  for (let w = 0; w < weeks; w++) {
    const d = addDays(first, w * 7);
    const prev = w === 0 ? null : addDays(first, (w - 1) * 7);
    if (w === 0 || d.slice(5, 7) !== prev!.slice(5, 7)) months.push({ x: left + w * (cell + gap), label: fmt.monthShort(d) });
  }

  return (
    <div className="chart" ref={ref} style={{ overflowX: width > W ? 'auto' : undefined }}>
      {W > 0 && (
        <svg width={Math.max(width, 10)} height={h} role="img" aria-label="Calendar of daily completion">
          {months.map((m, i) =>
            i > 0 && m.x - months[i - 1].x < 28 ? null : (
              <text key={m.x} x={m.x} y={11}>
                {m.label}
              </text>
            ),
          )}
          {[1, 3, 5].map((r) => (
            <text key={r} x={0} y={top + r * (cell + gap) + cell / 2 + 4}>
              {WEEKDAY_SHORT[(r + weekStart) % 7].slice(0, 2)}
            </text>
          ))}
          {Array.from({ length: weeks * 7 }, (_, i) => {
            const date = addDays(first, i);
            const d = byDate.get(date);
            if (!d) return null;
            const w = Math.floor(i / 7);
            const cx = left + w * (cell + gap);
            const cy = top + rowOf(date) * (cell + gap);
            return (
              <motion.rect
                key={date}
                x={cx}
                y={cy}
                width={cell}
                height={cell}
                rx={Math.min(4, cell / 3)}
                fill={heatColor(d)}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: Math.min(0.35, w * 0.008), duration: 0.25 }}
                onPointerEnter={() =>
                  setTip({
                    x: cx + cell / 2,
                    y: cy,
                    value: d.ratio == null ? 'Nothing due' : fmt.pct(d.ratio),
                    label: fmt.full(date),
                    extra: d.due ? `${d.done} of ${d.due} done${d.perfect ? ' · perfect day' : ''}` : undefined,
                  })
                }
                onPointerLeave={() => setTip(null)}
              />
            );
          })}
        </svg>
      )}
      <Tooltip tip={tip} />
      <div className="legend" aria-hidden="true">
        <span>Less</span>
        {[null, 0, 0.35, 0.7, 1].map((r, i) => (
          <i key={i} style={{ background: heatColor(r == null ? undefined : ({ ratio: r, perfect: r === 1 } as DayStat)) }} />
        ))}
        <span>More · full = perfect day</span>
      </div>
    </div>
  );
}

export function HabitBars({ habits }: { habits: HabitStats[] }) {
  const rows = [...habits].sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
  if (!rows.length) return <div className="faint small">No habits in this range.</div>;
  return (
    <div>
      {rows.map((h, i) => (
        <div key={h.id} className="hbar-row" style={{ ['--hue' as string]: hue(h.color) }}>
          <div className="hbar-name">
            <i aria-hidden="true" />
            <span>{h.name}</span>
          </div>
          <div className="hbar-track" role="img" aria-label={`${h.name}: ${fmt.pct(h.rate)}`}>
            <motion.div
              className="hbar-fill"
              initial={{ scaleX: 0 }}
              animate={{ scaleX: h.rate ?? 0 }}
              transition={{ type: 'spring', stiffness: 180, damping: 26, delay: i * 0.03 }}
            />
          </div>
          <div className="hbar-val">{fmt.pct(h.rate)}</div>
          <div className="hbar-sub">
            {h.due ? `${h.done} of ${h.due} ${h.schedule === 'weekly' ? 'weeks' : 'days'}` : 'Not due yet'}
            {h.kind === 'count' ? ` · ${fmt.num(h.total)}${h.unit ? ' ' + h.unit : ''} in total` : ''}
            {h.bestStreak > 1 ? ` · best streak ${h.bestStreak}` : ''}
            {h.archived ? ' · archived' : ''}
          </div>
        </div>
      ))}
    </div>
  );
}

export function WeekdayColumns({ weekdays, weekStart }: { weekdays: { weekday: number; rate: number | null; due: number; done: number }[]; weekStart: 0 | 1 }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const H = 190;
  const pad = { l: 8, r: 8, t: 22, b: 26 };
  const order = Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7);
  const band = (W - pad.l - pad.r) / 7;
  const bw = Math.min(24, band * 0.5);
  const ih = H - pad.t - pad.b;
  return (
    <div className="chart" ref={ref}>
      {W > 0 && (
        <svg width={W} height={H} role="img" aria-label="Completion by weekday">
          <line x1={pad.l} x2={W - pad.r} y1={pad.t + ih} y2={pad.t + ih} stroke="var(--hair)" />
          {order.map((wd, i) => {
            const s = weekdays.find((w) => w.weekday === wd)!;
            const r = s.rate ?? 0;
            const h = r * ih;
            const cx = pad.l + band * i + band / 2;
            return (
              <g key={wd}>
                <motion.path
                  d={colPath(cx - bw / 2, pad.t + ih - h, bw, h)}
                  fill="var(--accent)"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04, duration: 0.4 }}
                />
                {s.rate != null && (
                  <text className="label-strong" x={cx} y={pad.t + ih - h - 6} textAnchor="middle">
                    {fmt.pct(s.rate)}
                  </text>
                )}
                <text x={cx} y={H - 6} textAnchor="middle">
                  {WEEKDAY_SHORT[wd]}
                </text>
                <rect
                  x={pad.l + band * i}
                  y={0}
                  width={band}
                  height={H}
                  fill="transparent"
                  onPointerEnter={() =>
                    setTip({ x: cx, y: pad.t + ih - h, value: fmt.pct(s.rate), label: `${WEEKDAY_SHORT[wd]}s`, extra: s.due ? `${s.done} of ${s.due} done` : 'Nothing due' })
                  }
                  onPointerLeave={() => setTip(null)}
                />
              </g>
            );
          })}
        </svg>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}

export function SleepColumns({ days }: { days: DayStat[] }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const logged = days.filter((d) => d.sleep != null);
  if (!logged.length) return <div className="faint small">No sleep logged in this range yet. Use the sleep control on a day to add it.</div>;
  const H = 180;
  const pad = { l: 34, r: 8, t: 12, b: 24 };
  const max = Math.max(10, Math.ceil(Math.max(...logged.map((d) => d.sleep!))));
  const ih = H - pad.t - pad.b;
  const band = (W - pad.l - pad.r) / days.length;
  const bw = Math.max(2, Math.min(24, band - 2));
  const y = (v: number) => pad.t + (1 - v / max) * ih;
  const avg = logged.reduce((a, d) => a + d.sleep!, 0) / logged.length;
  return (
    <div className="chart" ref={ref}>
      {W > 0 && (
        <svg width={W} height={H} role="img" aria-label="Hours of sleep per night">
          <g className="grid">
            {[0, max / 2, max].map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
                <text x={pad.l - 6} y={y(t) + 4} textAnchor="end">
                  {t}h
                </text>
              </g>
            ))}
          </g>
          {days.map((d, i) => {
            if (d.sleep == null) return null;
            const h = (d.sleep / max) * ih;
            const x = pad.l + band * i + (band - bw) / 2;
            return (
              <path
                key={d.date}
                d={colPath(x, pad.t + ih - h, bw, h, bw < 8 ? 1 : 4)}
                fill="var(--accent)"
                onPointerEnter={() => setTip({ x: x + bw / 2, y: pad.t + ih - h, value: fmt.hours(d.sleep), label: fmt.full(d.date) })}
                onPointerLeave={() => setTip(null)}
              />
            );
          })}
          <line x1={pad.l} x2={W - pad.r} y1={y(avg)} y2={y(avg)} stroke="var(--ink-2)" strokeWidth={1} />
          <text className="label-strong" x={W - pad.r} y={y(avg) - 6} textAnchor="end">
            avg {fmt.hours(Math.round(avg * 10) / 10)}
          </text>
          <text x={pad.l} y={H - 6}>
            {fmt.dayMonthShort(days[0].date)}
          </text>
          <text x={W - pad.r} y={H - 6} textAnchor="end">
            {fmt.dayMonthShort(days[days.length - 1].date)}
          </text>
        </svg>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}

export function SleepScatter({ days }: { days: DayStat[] }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const pts = days.filter((d) => d.sleep != null && d.ratio != null);
  if (pts.length < 5) return <div className="faint small">Log sleep on at least five days with habits to see how the two relate.</div>;
  const H = 200;
  const pad = { l: 40, r: 12, t: 12, b: 30 };
  const lo = Math.floor(Math.min(...pts.map((d) => d.sleep!)) - 0.5);
  const hi = Math.ceil(Math.max(...pts.map((d) => d.sleep!)) + 0.5);
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const x = (v: number) => pad.l + ((v - lo) / (hi - lo || 1)) * iw;
  const y = (v: number) => pad.t + (1 - v) * ih;
  const xt = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter((v, _, a) => a.length <= 8 || v % 2 === 0);
  return (
    <div className="chart" ref={ref}>
      {W > 0 && (
        <svg width={W} height={H} role="img" aria-label="Sleep against habit completion">
          <g className="grid">
            {[0, 0.5, 1].map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
                <text x={pad.l - 6} y={y(t) + 4} textAnchor="end">
                  {fmt.pct(t)}
                </text>
              </g>
            ))}
          </g>
          {xt.map((v) => (
            <text key={v} x={x(v)} y={H - 10} textAnchor="middle">
              {v}h
            </text>
          ))}
          {pts.map((d) => (
            <g key={d.date}>
              <circle cx={x(d.sleep!)} cy={y(d.ratio!)} r={4.5} fill="var(--accent)" stroke="var(--glass-opaque)" strokeWidth={2} />
              <circle
                cx={x(d.sleep!)}
                cy={y(d.ratio!)}
                r={12}
                fill="transparent"
                onPointerEnter={() => setTip({ x: x(d.sleep!), y: y(d.ratio!), value: `${fmt.hours(d.sleep)} · ${fmt.pct(d.ratio)}`, label: fmt.full(d.date) })}
                onPointerLeave={() => setTip(null)}
              />
            </g>
          ))}
        </svg>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}
