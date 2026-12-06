import { useEffect } from 'react';
import { ArrowUpRight, Link2 } from 'lucide-react';
import { CALTRACK_CONNECT_URL, useCalTrack } from '../lib/caltrack.ts';
import { fmt } from '../lib/format.ts';
import { MiniRing } from './Rings.tsx';

/** Calories eaten on the day, from CalTrack. Opens CalTrack; offers to link it when it isn't yet. */
export function CalorieChip({ date, today }: { date: string; today: string }) {
  const connected = useCalTrack((s) => s.connected);
  const appUrl = useCalTrack((s) => s.appUrl);
  const day = useCalTrack((s) => s.days[date]);
  const failed = useCalTrack((s) => !!s.failed[date]);
  const loadStatus = useCalTrack((s) => s.loadStatus);
  const loadDay = useCalTrack((s) => s.loadDay);
  const future = date > today;

  useEffect(() => {
    if (connected === null) void loadStatus();
  }, [connected, loadStatus]);

  // Fetch the day, and again whenever the app comes back into view (you may have just logged a meal) and every few minutes.
  useEffect(() => {
    if (!connected || future) return;
    void loadDay(date);
    const onVis = () => document.visibilityState === 'visible' && void loadDay(date);
    const id = setInterval(onVis, 5 * 60_000);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [connected, future, date, loadDay]);

  if (connected === null || future) return null;

  if (!connected) {
    return (
      <a className="chip glass lens cal-chip" href={CALTRACK_CONNECT_URL}>
        <Link2 aria-hidden="true" />
        <span>Connect CalTrack</span>
      </a>
    );
  }

  const target = day?.target ?? null;
  const label = day
    ? `Calories: ${fmt.num(day.eaten, 0)}${target ? ` of ${fmt.num(target, 0)}` : ''} eaten. Open CalTrack`
    : 'Calories. Open CalTrack';

  return (
    <a className="chip glass lens cal-chip" href={appUrl} target="_blank" rel="noopener noreferrer" aria-label={label} title="Open CalTrack">
      <span className="cal-ring">
        <MiniRing fill={day && target ? day.eaten / target : 0} perfect={false} empty={!day || !target} />
      </span>
      <span>Calories</span>
      {day ? (
        <span className="val">
          {fmt.num(day.eaten, 0)}
          <span className="of">{target ? ` / ${fmt.num(target, 0)}` : ''} kcal</span>
        </span>
      ) : (
        <span className="val" data-empty="true">
          {failed ? 'Unavailable' : '…'}
        </span>
      )}
      <ArrowUpRight className="cal-open" aria-hidden="true" />
    </a>
  );
}
