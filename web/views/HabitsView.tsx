import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'motion/react';
import { Archive, ArchiveArrowUp, CalendarDays, GripVertical, Minus, Pencil, Plus, Trash } from 'lucide-react';
import { useStore, type HabitInput } from '../lib/store.ts';
import { ICONS, Icon, hue } from '../lib/icons.tsx';
import { Segmented, SPRING } from '../components/Controls.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { fmt } from '../lib/format.ts';
import { HABIT_COLORS, type Habit } from '../../shared/types.ts';
import { WEEKDAY_SHORT } from '../../shared/dates.ts';
import type { IconName } from '../../shared/icons.ts';
import { sound } from '../lib/sound.ts';

function describe(h: Habit) {
  const what = h.kind === 'count' ? `${h.target}${h.unit ? ' ' + h.unit : ''} a day` : 'Check off';
  const when =
    h.schedule === 'daily'
      ? 'every day'
      : h.schedule === 'weekly'
        ? `${h.weeklyTarget}× a week`
        : h.weekdays.map((d) => WEEKDAY_SHORT[d]).join(', ');
  return `${what} · ${when}`;
}

function Row({ h, onEdit, onDrop }: { h: Habit; onEdit: () => void; onDrop: () => void }) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      value={h.id}
      dragListener={false}
      dragControls={controls}
      className="manage-row"
      transition={SPRING}
      whileDrag={{ scale: 1.02 }}
      onDragEnd={onDrop}
    >
      <span className="grip" onPointerDown={(e) => controls.start(e)} aria-hidden="true">
        <GripVertical size={18} />
      </span>
      <span className="badge-hue" style={{ ['--hue' as string]: hue(h.color) }}>
        <Icon name={h.icon} />
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 560 }}>{h.name}</div>
        <div className="small faint">{describe(h)}</div>
      </div>
      <button className="icon-btn" aria-label={`Edit ${h.name}`} onClick={onEdit}>
        <Pencil />
      </button>
    </Reorder.Item>
  );
}

export function HabitsView() {
  const habits = useStore((s) => s.habits);
  const today = useStore((s) => s.today);
  const reorder = useStore((s) => s.reorderHabits);
  const archive = useStore((s) => s.archiveHabit);
  const active = habits.filter((h) => !h.endDate || h.endDate > today);
  const archived = habits.filter((h) => h.endDate && h.endDate <= today);
  const [order, setOrder] = useState(active.map((h) => h.id));
  const [editing, setEditing] = useState<Habit | 'new' | null>(null);

  const activeKey = active.map((h) => h.id).join(',');
  useEffect(() => setOrder(activeKey ? activeKey.split(',') : []), [activeKey]);
  const orderRef = useRef(order);
  orderRef.current = order;
  const commitOrder = () => {
    // Wait a tick so the final swap from the drag has landed in state.
    setTimeout(() => {
      const ids = orderRef.current;
      if (ids.join(',') !== activeKey) void reorder([...ids, ...archived.map((h) => h.id)]);
    }, 0);
  };

  const byId = new Map(habits.map((h) => [h.id, h]));

  return (
    <div className="page">
      <header className="view-head">
        <h1 className="view-title">Habits</h1>
        <span className="spacer" />
        <button className="btn primary" onClick={() => setEditing('new')}>
          <Plus /> New habit
        </button>
      </header>

      <section className="glass panel">
        {active.length === 0 ? (
          <div className="empty">
            <div>No habits yet. Start with one you can do even on a busy day.</div>
            <button className="btn primary" onClick={() => setEditing('new')}>
              <Plus /> New habit
            </button>
          </div>
        ) : (
          <Reorder.Group
            axis="y"
            values={order}
            onReorder={setOrder}
            style={{ margin: 0, padding: 0 }}
          >
            {order.map((id) => {
              const h = byId.get(id);
              return h ? <Row key={id} h={h} onEdit={() => setEditing(h)} onDrop={commitOrder} /> : null;
            })}
          </Reorder.Group>
        )}
      </section>

      {archived.length > 0 && (
        <>
          <div className="section-label" style={{ marginTop: 18 }}>
            Archived
          </div>
          <section className="glass panel">
            {archived.map((h) => (
              <div className="manage-row" key={h.id}>
                <span className="badge-hue" style={{ ['--hue' as string]: hue(h.color), opacity: 0.6 }}>
                  <Icon name={h.icon} />
                </span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 560 }}>{h.name}</div>
                  <div className="small faint">Archived · history kept</div>
                </div>
                <button className="btn" onClick={() => archive(h.id, false)}>
                  <ArchiveArrowUp /> Restore
                </button>
              </div>
            ))}
          </section>
        </>
      )}

      <AnimatePresence>{editing && <HabitSheet habit={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}</AnimatePresence>
    </div>
  );
}

export function HabitSheet({ habit, onClose }: { habit: Habit | null; onClose: () => void }) {
  const create = useStore((s) => s.createHabit);
  const update = useStore((s) => s.updateHabit);
  const archive = useStore((s) => s.archiveHabit);
  const remove = useStore((s) => s.deleteHabit);
  const count = useStore((s) => s.habits.length);
  const [f, setF] = useState<HabitInput>(() =>
    habit
      ? { ...habit }
      : {
          name: '',
          icon: 'circle',
          color: HABIT_COLORS[count % HABIT_COLORS.length],
          kind: 'check',
          target: 8,
          unit: '',
          schedule: 'daily',
          weekdays: [1, 2, 3, 4, 5],
          weeklyTarget: 3,
          description: '',
        },
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = (patch: Partial<HabitInput>) => setF((x) => ({ ...x, ...patch }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name?.trim()) return;
    const body: HabitInput = {
      name: f.name.trim(),
      icon: f.icon,
      color: f.color,
      kind: f.kind,
      target: f.kind === 'count' ? Math.max(0.01, Number(f.target) || 1) : undefined,
      unit: f.kind === 'count' ? f.unit || null : undefined,
      schedule: f.schedule,
      weekdays: f.weekdays,
      weeklyTarget: f.weeklyTarget,
      description: f.description ?? '',
      ...(f.startDate ? { startDate: f.startDate } : {}),
    };
    if (habit) await update(habit.id, body);
    else await create(body);
    sound.tap();
    onClose();
  };

  const order = [1, 2, 3, 4, 5, 6, 0];

  return (
    <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.form
        className="sheet glass glass-solid"
        onSubmit={save}
        initial={{ opacity: 0, y: 30, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.97 }}
        transition={SPRING}
        role="dialog"
        aria-label={habit ? `Edit ${habit.name}` : 'New habit'}
      >
        <h2>{habit ? 'Edit habit' : 'New habit'}</h2>
        <div className="grid">
          <label className="field">
            <span className="label">Name</span>
            <input className="input" autoFocus value={f.name ?? ''} onChange={(e) => set({ name: e.target.value })} placeholder="Meditate, Drink water, Read…" maxLength={80} required />
          </label>

          <div className="field">
            <span className="label">Type</span>
            <Segmented
              label="Type"
              value={f.kind ?? 'check'}
              onChange={(kind) => set({ kind })}
              options={[
                { value: 'check', label: 'Done / not done' },
                { value: 'count', label: 'Amount' },
              ]}
            />
          </div>

          {f.kind === 'count' && (
            <div className="row" style={{ gap: 12 }}>
              <label className="field" style={{ flex: 1 }}>
                <span className="label">Daily target</span>
                <input className="input" type="number" min="0.01" step="any" value={f.target ?? ''} onChange={(e) => set({ target: Number(e.target.value) })} required />
              </label>
              <label className="field" style={{ flex: 1 }}>
                <span className="label">Unit</span>
                <input className="input" value={f.unit ?? ''} onChange={(e) => set({ unit: e.target.value })} placeholder="glasses, min, pages" maxLength={24} />
              </label>
            </div>
          )}

          <div className="field">
            <span className="label">When</span>
            <Segmented
              label="Schedule"
              value={f.schedule ?? 'daily'}
              onChange={(schedule) => set({ schedule })}
              options={[
                { value: 'daily', label: 'Every day' },
                { value: 'weekdays', label: 'Some days' },
                { value: 'weekly', label: 'Times a week' },
              ]}
            />
            {f.schedule === 'weekdays' && (
              <div className="weekday-toggles" role="group" aria-label="Days">
                {order.map((d) => {
                  const on = f.weekdays?.includes(d) ?? false;
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set({ weekdays: on ? (f.weekdays ?? []).filter((x) => x !== d) : [...(f.weekdays ?? []), d] })}
                    >
                      {WEEKDAY_SHORT[d]}
                    </button>
                  );
                })}
              </div>
            )}
            {f.schedule === 'weekly' && (
              <div className="row">
                <div className="stepper">
                  <button type="button" className="icon-btn sm" aria-label="Fewer" onClick={() => set({ weeklyTarget: Math.max(1, (f.weeklyTarget ?? 3) - 1) })}>
                    <Minus />
                  </button>
                  <span className="v">{f.weeklyTarget}</span>
                  <button type="button" className="icon-btn sm" aria-label="More" onClick={() => set({ weeklyTarget: Math.min(7, (f.weeklyTarget ?? 3) + 1) })}>
                    <Plus />
                  </button>
                </div>
                <span className="muted small">times a week, on any days</span>
              </div>
            )}
          </div>

          <div className="field">
            <span className="label">Colour</span>
            <div className="swatches" role="group" aria-label="Colour">
              {HABIT_COLORS.map((c) => (
                <button key={c} type="button" aria-label={c} aria-pressed={f.color === c} style={{ ['--hue' as string]: hue(c) }} onClick={() => set({ color: c })} />
              ))}
            </div>
          </div>

          <div className="field">
            <span className="label">Icon</span>
            <div className="icon-grid" role="group" aria-label="Icon">
              {(Object.keys(ICONS) as IconName[]).map((name) => {
                const I = ICONS[name];
                return (
                  <button key={name} type="button" aria-label={name} aria-pressed={f.icon === name} onClick={() => set({ icon: name })}>
                    <I />
                  </button>
                );
              })}
            </div>
          </div>

          <label className="field">
            <span className="label">Notes (optional)</span>
            <textarea className="input" value={f.description ?? ''} onChange={(e) => set({ description: e.target.value })} placeholder="Why this matters, or how you'll do it" />
          </label>

          {habit && (
            <div className="field">
              <span className="label">Counts from</span>
              <DatePicker className="input date-field" label="Counts from" value={f.startDate ?? null} onChange={(d) => set({ startDate: d })}>
                <span>{f.startDate ? fmt.full(f.startDate) : 'Not set'}</span>
                <CalendarDays aria-hidden="true" />
              </DatePicker>
            </div>
          )}

          <div className="row" style={{ flexWrap: 'wrap' }}>
            {habit && !confirmDelete && (
              <>
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    await archive(habit.id, true);
                    onClose();
                  }}
                >
                  <Archive /> Archive
                </button>
                <button type="button" className="btn danger" onClick={() => setConfirmDelete(true)}>
                  <Trash /> Delete
                </button>
              </>
            )}
            {habit && confirmDelete && (
              <>
                <span className="small muted">Delete it and all its history?</span>
                <button
                  type="button"
                  className="btn danger"
                  onClick={async () => {
                    await remove(habit.id);
                    onClose();
                  }}
                >
                  Delete for good
                </button>
                <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>
                  Keep
                </button>
              </>
            )}
            <span className="spacer" />
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={!f.name?.trim()}>
              {habit ? 'Save' : 'Add habit'}
            </button>
          </div>
        </div>
      </motion.form>
    </motion.div>
  );
}
