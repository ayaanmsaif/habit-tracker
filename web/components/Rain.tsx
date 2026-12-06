import { useEffect, useRef } from 'react';
import { useAmbience } from '../lib/ambience.ts';

interface Drops {
  x: Float32Array;
  y: Float32Array;
  len: Float32Array;
  speed: Float32Array;
  layer: Uint8Array;
}

// Far, middle and near rain: further drops are shorter, slower and fainter.
const LAYERS = [
  { share: 0.45, len: [7, 13], speed: [480, 640], width: 1, alpha: 0.5 },
  { share: 0.35, len: [13, 22], speed: [760, 980], width: 1.1, alpha: 0.75 },
  { share: 0.2, len: [24, 40], speed: [1150, 1450], width: 1.5, alpha: 0.55 },
] as const;
const WIND = -0.13;

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function makeDrops(w: number, h: number): Drops {
  const n = Math.round(Math.min(420, (w * h) / 4200));
  const d: Drops = { x: new Float32Array(n), y: new Float32Array(n), len: new Float32Array(n), speed: new Float32Array(n), layer: new Uint8Array(n) };
  let i = 0;
  LAYERS.forEach((l, li) => {
    const count = li === LAYERS.length - 1 ? n - i : Math.round(n * l.share);
    for (let k = 0; k < count && i < n; k++, i++) {
      d.layer[i] = li;
      d.len[i] = rand(l.len[0], l.len[1]);
      d.speed[i] = rand(l.speed[0], l.speed[1]);
      d.x[i] = rand(0, w + h * -WIND);
      d.y[i] = rand(-h, h);
    }
  });
  return d;
}

/**
 * Rain falling on the wallpaper, behind the glass, while the rain sound is on. Fine slanted streaks in three
 * depths plus an overcast veil; with reduced motion it holds still.
 */
export function Rain() {
  const on = useAmbience((s) => s.rain);
  const canvas = useRef<HTMLCanvasElement>(null);
  const target = useRef(on);
  const wake = useRef<(() => void) | null>(null);
  target.current = on;

  useEffect(() => {
    wake.current?.();
  }, [on]);

  useEffect(() => {
    const cv = canvas.current!;
    const g = cv.getContext('2d')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let w = 0;
    let h = 0;
    let drops = makeDrops(1, 1);
    let level = 0;
    let raf = 0;
    let last = 0;

    const size = () => {
      const dpr = Math.min(devicePixelRatio || 1, 1.5);
      w = innerWidth;
      h = innerHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      drops = makeDrops(w, h);
    };

    const draw = () => {
      g.clearRect(0, 0, w, h);
      if (level <= 0) return;
      const dark = document.documentElement.dataset.ink === 'dark';
      const rgb = dark ? '214 226 255' : '46 66 102';
      const strength = dark ? 0.44 : 0.3;
      const n = drops.x.length;
      // Fewer drops while the rain builds up or dies away.
      const shown = Math.round(n * Math.min(1, level * 1.2));
      LAYERS.forEach((l, li) => {
        g.beginPath();
        for (let i = 0; i < shown; i++) {
          if (drops.layer[i] !== li) continue;
          const x = drops.x[i];
          const y = drops.y[i];
          const len = drops.len[i];
          g.moveTo(x, y);
          g.lineTo(x + WIND * len, y + len);
        }
        g.lineWidth = l.width;
        g.lineCap = 'round';
        g.strokeStyle = `rgb(${rgb} / ${(l.alpha * strength * level).toFixed(3)})`;
        g.stroke();
      });
    };

    const step = (t: number) => {
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
      last = t;
      const goal = target.current ? 1 : 0;
      level += Math.sign(goal - level) * Math.min(Math.abs(goal - level), dt / 1.6);
      const n = drops.x.length;
      for (let i = 0; i < n; i++) {
        const dy = drops.speed[i] * dt;
        drops.y[i] += dy;
        drops.x[i] += dy * WIND;
        if (drops.y[i] > h + 4 || drops.x[i] < -40) {
          drops.y[i] = -drops.len[i] - Math.random() * 60;
          drops.x[i] = rand(0, w + h * -WIND);
        }
      }
      draw();
      if (level > 0 || goal > 0) raf = requestAnimationFrame(step);
      else {
        raf = 0;
        last = 0;
      }
    };

    const run = () => {
      if (still.matches) {
        level = target.current ? 1 : 0;
        draw();
        return;
      }
      if (!raf && (target.current || level > 0)) raf = requestAnimationFrame(step);
    };

    size();
    wake.current = run;
    run();
    const onResize = () => {
      size();
      if (still.matches) draw();
    };
    addEventListener('resize', onResize);
    still.addEventListener('change', run);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('resize', onResize);
      still.removeEventListener('change', run);
      wake.current = null;
    };
  }, []);

  return (
    <>
      <div className="rain-veil" data-on={on} aria-hidden="true" />
      <canvas ref={canvas} className="rain" aria-hidden="true" />
    </>
  );
}
