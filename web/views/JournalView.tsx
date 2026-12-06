import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, FileText, FolderInput, Plus, Search, Trash, X } from 'lucide-react';
import { useStore } from '../lib/store.ts';
import { api } from '../lib/api.ts';
import { href, navigate } from '../lib/router.ts';
import { fmt, relativeDay } from '../lib/format.ts';
import { ICONS, Icon } from '../lib/icons.tsx';
import { addDays, isDateString } from '../../shared/dates.ts';
import type { IconName } from '../../shared/icons.ts';
import type { PageMeta } from '../../shared/types.ts';
import { SPRING } from '../components/Controls.tsx';

const DocEditor = lazy(() => import('../components/Editor.tsx').then((m) => ({ default: m.DocEditor })));

/** Wide enough to show the list and the open page side by side (matches the 900px breakpoint in styles.css). */
const WIDE = '(min-width: 901px)';
const subscribeWide = (cb: () => void) => {
  const m = matchMedia(WIDE);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};
const useWide = () => useSyncExternalStore(subscribeWide, () => matchMedia(WIDE).matches);

interface Hit {
  id: string;
  kind: 'daily' | 'page';
  date: string | null;
  title: string;
  snippet: string;
}

function linkFor(p: { id: string; kind: string; date: string | null }) {
  return href({ view: 'journal', pageId: p.kind === 'daily' && p.date ? p.date : p.id });
}

function TreeItems({ pages, parentId, depth, current }: { pages: PageMeta[]; parentId: string | null; depth: number; current: string | null }) {
  const level = pages.filter((p) => p.parentId === parentId).sort((a, b) => a.sortOrder - b.sortOrder);
  return (
    <>
      {level.map((p) => (
        <div key={p.id}>
          <a className="list-item" href={linkFor(p)} aria-current={current === p.id ? 'page' : undefined} style={{ paddingLeft: 12 + depth * 16 }}>
            <span className="t">
              {p.icon ? <Icon name={p.icon} /> : <FileText />}
              {p.title || 'Untitled'}
            </span>
            {p.preview && <span className="p">{p.preview}</span>}
          </a>
          {depth < 4 && <TreeItems pages={pages} parentId={p.id} depth={depth + 1} current={current} />}
        </div>
      ))}
    </>
  );
}

function IconPicker({ value, onPick, onClose }: { value: string | null; onPick: (v: IconName | null) => void; onClose: () => void }) {
  return (
    <motion.div
      className="glass glass-solid"
      style={{ position: 'absolute', zIndex: 30, top: 48, left: 0, width: 320, padding: 10, borderRadius: 20 }}
      initial={{ opacity: 0, y: -6, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.97 }}
      transition={SPRING}
    >
      <div className="row" style={{ marginBottom: 6 }}>
        <span className="small muted">Icon</span>
        <span className="spacer" />
        {value && (
          <button className="btn" style={{ height: 30 }} onClick={() => onPick(null)}>
            Remove
          </button>
        )}
        <button className="icon-btn sm" aria-label="Close" onClick={onClose}>
          <X />
        </button>
      </div>
      <div className="icon-grid">
        {(Object.keys(ICONS) as IconName[]).map((name) => {
          const I = ICONS[name];
          return (
            <button key={name} type="button" aria-label={name} aria-pressed={value === name} onClick={() => onPick(name)}>
              <I />
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}

function PageDoc({ page }: { page: PageMeta }) {
  const pages = useStore((s) => s.pages);
  const patchPage = useStore((s) => s.patchPage);
  const deletePage = useStore((s) => s.deletePage);
  const createPage = useStore((s) => s.createPage);
  const [title, setTitle] = useState(page.title);
  const [picker, setPicker] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [moving, setMoving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editingTitle = useRef(false);

  useEffect(() => {
    if (!editingTitle.current) setTitle(page.title);
  }, [page.title]);

  const saveTitle = (t: string) => {
    setTitle(t);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void patchPage(page.id, { title: t }), 500);
  };

  // Pages it can move under: anything except itself and its descendants.
  const blocked = new Set<string>([page.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of pages) if (p.parentId && blocked.has(p.parentId) && !blocked.has(p.id)) (blocked.add(p.id), (grew = true));
  }
  const parents = pages.filter((p) => p.kind === 'page' && !blocked.has(p.id));
  const children = pages.filter((p) => p.parentId === page.id);
  const parent = pages.find((p) => p.id === page.parentId);

  return (
    <article className="page-doc glass">
      <div className="row" style={{ padding: '0 8px', position: 'relative', flexWrap: 'wrap' }}>
        {parent && (
          <a className="btn" style={{ height: 32 }} href={linkFor(parent)}>
            <ArrowLeft /> {parent.title || 'Untitled'}
          </a>
        )}
        <button className="icon-btn" aria-label="Change icon" onClick={() => setPicker((v) => !v)}>
          {page.icon ? <Icon name={page.icon} /> : <FileText />}
        </button>
        <AnimatePresence>
          {picker && (
            <IconPicker
              value={page.icon}
              onClose={() => setPicker(false)}
              onPick={(icon) => {
                void patchPage(page.id, { icon });
                setPicker(false);
              }}
            />
          )}
        </AnimatePresence>
        <span className="spacer" />
        {moving ? (
          <select
            className="select"
            autoFocus
            value={page.parentId ?? ''}
            onChange={(e) => {
              void patchPage(page.id, { parentId: e.target.value || null });
              setMoving(false);
            }}
            onBlur={() => setMoving(false)}
            aria-label="Move under"
          >
            <option value="">Top level</option>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title || 'Untitled'}
              </option>
            ))}
          </select>
        ) : (
          <button className="icon-btn" aria-label="Move page" onClick={() => setMoving(true)}>
            <FolderInput />
          </button>
        )}
        {confirm ? (
          <>
            <button
              className="btn danger"
              style={{ height: 34 }}
              onClick={async () => {
                await deletePage(page.id);
                navigate({ view: 'journal', pageId: null });
              }}
            >
              Delete page
            </button>
            <button className="btn" style={{ height: 34 }} onClick={() => setConfirm(false)}>
              Keep
            </button>
          </>
        ) : (
          <button className="icon-btn" aria-label="Delete page" onClick={() => setConfirm(true)}>
            <Trash />
          </button>
        )}
      </div>
      <input
        className="page-title"
        value={title}
        placeholder="Untitled"
        aria-label="Page title"
        onFocus={() => (editingTitle.current = true)}
        onBlur={() => (editingTitle.current = false)}
        onChange={(e) => saveTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            document.querySelector<HTMLElement>('.page-doc .tiptap')?.focus();
          }
        }}
      />
      <Suspense fallback={<div className="editor" style={{ minHeight: 200 }} />}>
        <DocEditor target={{ kind: 'page', id: page.id }} placeholder="Start writing. Type / for headings, lists and to-dos." autofocus={!page.title && !page.preview} />
      </Suspense>
      <div style={{ padding: '10px 14px 0' }}>
        {children.length > 0 && (
          <div className="small faint" style={{ marginBottom: 6 }}>
            Inside this page
          </div>
        )}
        {children.map((c) => (
          <a key={c.id} className="list-item" href={linkFor(c)}>
            <span className="t">
              {c.icon ? <Icon name={c.icon} /> : <FileText />}
              {c.title || 'Untitled'}
            </span>
          </a>
        ))}
        <button
          className="btn"
          style={{ marginTop: 8, height: 34 }}
          onClick={async () => {
            const p = await createPage({ parentId: page.id });
            if (p) navigate({ view: 'journal', pageId: p.id });
          }}
        >
          <Plus /> Page inside
        </button>
      </div>
    </article>
  );
}

function DailyDoc({ date }: { date: string }) {
  const today = useStore((s) => s.today);
  const rel = relativeDay(date, today);
  return (
    <article className="page-doc glass">
      <div className="row" style={{ padding: '0 8px' }}>
        <a className="icon-btn" href={href({ view: 'journal', pageId: addDays(date, -1) })} aria-label="Previous day">
          <ChevronLeft />
        </a>
        {date < today ? (
          <a className="icon-btn" href={href({ view: 'journal', pageId: addDays(date, 1) })} aria-label="Next day">
            <ChevronRight />
          </a>
        ) : (
          <button className="icon-btn" disabled aria-label="Next day">
            <ChevronRight />
          </button>
        )}
        <span className="spacer" />
        <a className="btn" style={{ height: 32 }} href={href({ view: 'day', date: date === today ? null : date })}>
          <CalendarDays /> Open the day
        </a>
      </div>
      <h1 className="page-title" style={{ margin: '14px 0 2px' }}>
        {rel ?? fmt.weekday(date)}
      </h1>
      <div className="muted" style={{ padding: '0 14px 16px' }}>
        {fmt.full(date)}
      </div>
      <Suspense fallback={<div className="editor" style={{ minHeight: 200 }} />}>
        <DocEditor target={{ kind: 'daily', date }} placeholder="How did the day go? Type / for headings, lists and to-dos." />
      </Suspense>
    </article>
  );
}

export function JournalView({ pageId }: { pageId: string | null }) {
  const pages = useStore((s) => s.pages);
  const today = useStore((s) => s.today);
  const createPage = useStore((s) => s.createPage);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const wide = useWide();

  useEffect(() => {
    const q = query.trim();
    if (!q) return setHits(null);
    const t = setTimeout(() => {
      api
        .get<Hit[]>(`/api/search?q=${encodeURIComponent(q)}`)
        .then(setHits)
        .catch(() => setHits([]));
    }, 220);
    return () => clearTimeout(t);
  }, [query]);

  const free = pages.filter((p) => p.kind === 'page');
  const daily = useMemo(
    () => pages.filter((p) => p.kind === 'daily' && p.date && p.preview).sort((a, b) => (b.date! > a.date! ? 1 : -1)),
    [pages],
  );
  // With room for both columns and nothing picked, today's entry is open and ready to write in.
  const dailyDate = pageId && isDateString(pageId) ? pageId : !pageId && wide ? today : null;
  const page = pageId && !dailyDate ? pages.find((p) => p.id === pageId) : undefined;
  const currentId = page?.id ?? (dailyDate ? daily.find((d) => d.date === dailyDate)?.id ?? null : null);
  const open = Boolean(pageId);

  const newPage = async () => {
    const p = await createPage({});
    if (p) navigate({ view: 'journal', pageId: p.id });
  };

  return (
    <div className="page wide">
      <header className="view-head">
        {open && (
          <a className="icon-btn" href={href({ view: 'journal', pageId: null })} aria-label="All pages" style={{ alignSelf: 'center' }}>
            <ArrowLeft />
          </a>
        )}
        <h1 className="view-title">Journal</h1>
        <span className="spacer" />
        <div className="view-actions">
          <a className="btn" href={href({ view: 'journal', pageId: today })}>
            <CalendarDays /> Today's entry
          </a>
          <button className="btn primary" onClick={newPage}>
            <Plus /> New page
          </button>
        </div>
      </header>

      <div className="journal-layout" data-open={open}>
        <aside className="journal-list glass">
          <div className="row" style={{ position: 'relative', marginBottom: 8 }}>
            <Search size={16} style={{ position: 'absolute', left: 13, color: 'var(--ink-3)' }} aria-hidden="true" />
            <input className="input" style={{ paddingLeft: 36 }} placeholder="Search everything" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search journal and pages" />
          </div>
          <div className="scroll">
            {hits ? (
              hits.length ? (
                hits.map((h) => (
                  <a key={h.id} className="list-item" href={linkFor(h)}>
                    <span className="t">
                      {h.kind === 'daily' ? <CalendarDays /> : <FileText />}
                      {h.kind === 'daily' && h.date ? fmt.full(h.date) : h.title || 'Untitled'}
                    </span>
                    <span className="p">{h.snippet}</span>
                  </a>
                ))
              ) : (
                <div className="faint small" style={{ padding: 12 }}>
                  Nothing matches “{query}”.
                </div>
              )
            ) : (
              <>
                <div className="section-label">Pages</div>
                <TreeItems pages={free} parentId={null} depth={0} current={currentId} />
                {free.length === 0 && (
                  <div className="faint small" style={{ padding: '4px 12px' }}>
                    Notes, goals and reviews live here.
                  </div>
                )}
                <div className="section-label">Daily entries</div>
                {daily.map((d) => (
                  <a key={d.id} className="list-item" href={linkFor(d)} aria-current={d.id === currentId ? 'page' : undefined}>
                    <span className="t">
                      <CalendarDays />
                      {relativeDay(d.date!, today) ?? fmt.full(d.date!)}
                    </span>
                    <span className="p">{d.preview}</span>
                  </a>
                ))}
                {daily.length === 0 && (
                  <div className="faint small" style={{ padding: '4px 12px' }}>
                    Entries you write on a day show up here.
                  </div>
                )}
              </>
            )}
          </div>
        </aside>

        <div className="page-doc-wrap">
          {dailyDate ? (
            <DailyDoc key={dailyDate} date={dailyDate} />
          ) : page ? (
            <PageDoc key={page.id} page={page} />
          ) : pageId ? (
            <div className="glass empty">This page doesn't exist any more.</div>
          ) : (
            <div className="glass empty">
              <FileText />
              <div>Pick a page or a day on the left, or start a new page.</div>
              <button className="btn primary" onClick={newPage}>
                <Plus /> New page
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
