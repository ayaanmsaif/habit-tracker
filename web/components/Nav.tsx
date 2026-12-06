import { motion } from 'motion/react';
import { CalendarDays, ChartColumn, FileText, Hourglass, ListChecks, NotebookPen, Plus, Settings } from 'lucide-react';
import { useStore } from '../lib/store.ts';
import { href, navigate, type Route } from '../lib/router.ts';
import { Icon } from '../lib/icons.tsx';
import { AppMark } from './Rings.tsx';
import { SPRING } from './Controls.tsx';
import { sound } from '../lib/sound.ts';
import { clock, remainingMs, useZen, useZenNow } from '../lib/zen.ts';
import type { PageMeta } from '../../shared/types.ts';

const ITEMS: { view: Route['view']; label: string; icon: typeof CalendarDays; route: Route }[] = [
  { view: 'day', label: 'Today', icon: CalendarDays, route: { view: 'day', date: null } },
  { view: 'zen', label: 'Zen', icon: Hourglass, route: { view: 'zen' } },
  { view: 'insights', label: 'Insights', icon: ChartColumn, route: { view: 'insights' } },
  { view: 'journal', label: 'Journal', icon: NotebookPen, route: { view: 'journal', pageId: null } },
  { view: 'habits', label: 'Habits', icon: ListChecks, route: { view: 'habits' } },
];

const SETTINGS = { view: 'settings' as const, label: 'Settings', icon: Settings, route: { view: 'settings' } as Route };

/** While a Zen session is on, its tab shows the time left. */
function ZenTime({ dock }: { dock: boolean }) {
  const t = useZen();
  const now = useZenNow();
  if (t.phase === 'idle') return dock ? <span>Zen</span> : null;
  return (
    <span className="nav-time" data-phase={t.phase} data-paused={!t.running}>
      {clock(remainingMs(t, now))}
    </span>
  );
}

function NavLink({
  item,
  active,
  pillId,
  showLabel,
  dock = false,
}: {
  item: (typeof ITEMS)[number];
  active: boolean;
  pillId: string;
  showLabel: boolean;
  dock?: boolean;
}) {
  const I = item.icon;
  const zenItem = item.view === 'zen';
  return (
    <a
      className="nav-item"
      href={href(item.route)}
      aria-current={active ? 'page' : undefined}
      aria-label={item.label}
      onClick={() => !active && sound.tap()}
    >
      {active && <motion.span layoutId={pillId} className="nav-pill" transition={SPRING} />}
      <I />
      {showLabel && !(zenItem && dock) && <span>{item.label}</span>}
      {zenItem && <ZenTime dock={dock} />}
    </a>
  );
}

function PageTree({ pages, parentId, depth, current }: { pages: PageMeta[]; parentId: string | null; depth: number; current: string | null }) {
  const level = pages.filter((p) => p.parentId === parentId).sort((a, b) => a.sortOrder - b.sortOrder);
  return (
    <>
      {level.map((p) => (
        <div key={p.id}>
          <a
            className="rail-page"
            href={href({ view: 'journal', pageId: p.id })}
            aria-current={current === p.id ? 'page' : undefined}
            style={{ paddingLeft: 12 + depth * 14 }}
          >
            {p.icon ? <Icon name={p.icon} /> : <FileText />}
            <span className="label">{p.title || 'Untitled'}</span>
          </a>
          {depth < 4 && <PageTree pages={pages} parentId={p.id} depth={depth + 1} current={current} />}
        </div>
      ))}
    </>
  );
}

export function Nav({ route }: { route: Route }) {
  const pages = useStore((s) => s.pages);
  const createPage = useStore((s) => s.createPage);
  const freePages = pages.filter((p) => p.kind === 'page');
  const currentPage = route.view === 'journal' ? route.pageId : null;

  const newPage = async () => {
    const p = await createPage({});
    if (p) navigate({ view: 'journal', pageId: p.id });
  };

  return (
    <>
      <nav className="rail glass lens" aria-label="Main">
        <div className="brand">
          <AppMark />
          <span>Dew</span>
        </div>
        {ITEMS.map((it) => (
          <NavLink key={it.view} item={it} active={route.view === it.view} pillId="rail-pill" showLabel />
        ))}
        <div className="rail-section">
          <span>Pages</span>
          <button className="icon-btn sm" aria-label="New page" onClick={newPage}>
            <Plus />
          </button>
        </div>
        <div className="rail-pages">
          <PageTree pages={freePages} parentId={null} depth={0} current={currentPage} />
          {freePages.length === 0 && <div className="faint small" style={{ padding: '4px 12px' }}>No pages yet</div>}
        </div>
        <NavLink item={SETTINGS} active={route.view === 'settings'} pillId="rail-pill" showLabel />
      </nav>
      <nav className="dock glass lens" aria-label="Main">
        {[...ITEMS, SETTINGS].map((it) => (
          <NavLink key={it.view} item={it} active={route.view === it.view} pillId="dock-pill" showLabel dock />
        ))}
      </nav>
    </>
  );
}
