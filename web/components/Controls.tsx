import { useId } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bot, Info, X } from 'lucide-react';
import { useStore } from '../lib/store.ts';
import { sound } from '../lib/sound.ts';

export const SPRING = { type: 'spring', stiffness: 520, damping: 38 } as const;

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  const id = useId();
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => {
            if (o.value !== value) sound.tap();
            onChange(o.value);
          }}
        >
          {o.value === value && <motion.span layoutId={`seg-${id}`} className="seg-pill" transition={SPRING} />}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      onClick={() => {
        sound.tap();
        onChange(!checked);
      }}
    >
      <motion.span className="knob" initial={false} animate={{ x: checked ? 20 : 0 }} transition={SPRING} />
    </button>
  );
}

/** A range slider whose track fills up to the thumb, as on iOS. */
export function Slider({
  value,
  min,
  max,
  step,
  label,
  onChange,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  onChange: (v: number) => void;
  /** Called when the user lets go. */
  onCommit?: (v: number) => void;
}) {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <input
      type="range"
      className="slider"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      style={{ ['--val' as string]: `${pct}%` }}
      onChange={(e) => onChange(Number(e.target.value))}
      onPointerUp={(e) => onCommit?.(Number(e.currentTarget.value))}
      onKeyUp={(e) => onCommit?.(Number(e.currentTarget.value))}
    />
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div className="toasts" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            className="toast glass glass-solid lens"
            data-tone={t.tone}
            initial={{ opacity: 0, y: -18, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.94 }}
            transition={SPRING}
          >
            {t.tone === 'agent' ? <Bot /> : <Info />}
            <span>{t.text}</span>
            <button className="icon-btn sm" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
              <X />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
