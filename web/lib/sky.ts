import * as SunCalc from 'suncalc';
import { create } from 'zustand';
import type { ThemeMode } from '../../shared/types.ts';

// ---------- colour maths (OKLab, so blends stay vivid instead of going muddy) ----------

type Lab = [number, number, number];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toLinear = (c: number) => {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (c: number) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(1, v)) * 255);
};

function hexToLab(hex: string): Lab {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function labToHex([L, a, b]: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(fromLinear);
  return '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
}

const mix = (a: string, b: string, t: number) => {
  const A = hexToLab(a);
  const B = hexToLab(b);
  return labToHex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
};

// ---------- the wallpaper by sun altitude ----------

/** Colours of the abstract wallpaper: a base gradient, four colour fields and the light of the sun or moon. */
interface Palette {
  top: string;
  bottom: string;
  a: string;
  b: string;
  c: string;
  d: string;
  glow: string;
}

interface Stop {
  alt: number;
  morning: Palette;
  /** Defaults to the morning colours. */
  evening?: Partial<Palette>;
  glowAlpha: number;
}

const NIGHT: Palette = { top: '#060914', bottom: '#0c1330', a: '#1d2c86', b: '#45288a', c: '#0b4a70', d: '#5a2470', glow: '#9fb4ff' };

const STOPS: Stop[] = [
  { alt: -90, morning: NIGHT, glowAlpha: 0.22 },
  { alt: -18, morning: NIGHT, glowAlpha: 0.22 },
  {
    alt: -12,
    morning: { top: '#0a1230', bottom: '#162252', a: '#2a43ad', b: '#663db2', c: '#17649a', d: '#a04a88', glow: '#a8b8ff' },
    glowAlpha: 0.28,
  },
  {
    alt: -6,
    morning: { top: '#152860', bottom: '#3a4c96', a: '#425ecd', b: '#8559c6', c: '#d86e8c', d: '#ee9479', glow: '#ffb08a' },
    evening: { c: '#dc5d78', d: '#ec8257', glow: '#ff9a6a' },
    glowAlpha: 0.42,
  },
  {
    alt: -2,
    morning: { top: '#8ea2e4', bottom: '#ffd0b4', a: '#ff9e82', b: '#c29cff', c: '#ffcf9e', d: '#ff86ac', glow: '#ffd7b0' },
    evening: { top: '#8f8fdc', bottom: '#ffbf98', a: '#ff8a5e', b: '#ff6f9c', c: '#ffbe6a', d: '#9c88ff', glow: '#ffc08a' },
    glowAlpha: 0.65,
  },
  {
    alt: 3,
    morning: { top: '#a3b9f2', bottom: '#ffe2cc', a: '#ffae8c', b: '#b7a6ff', c: '#ffd9a8', d: '#ff9ec2', glow: '#fff0d8' },
    evening: { top: '#a6b0ee', bottom: '#ffd7b4', a: '#ff9a68', b: '#ff86b0', c: '#ffcc78', d: '#a596ff', glow: '#ffdcae' },
    glowAlpha: 0.7,
  },
  {
    alt: 10,
    morning: { top: '#acd0fb', bottom: '#fff2e4', a: '#78c0ff', b: '#c3b4ff', c: '#ffd5b2', d: '#8adfe6', glow: '#ffffff' },
    evening: { top: '#b6c8f6', bottom: '#ffe8d0', a: '#ffa974', b: '#ff92b8', c: '#ffd27c', d: '#a89cff', glow: '#fff1dc' },
    glowAlpha: 0.6,
  },
  {
    alt: 22,
    morning: { top: '#b4d9ff', bottom: '#f1f7ff', a: '#5db2ff', b: '#8ee2f2', c: '#b6aeff', d: '#9ae7c8', glow: '#ffffff' },
    evening: { top: '#b7d6fb', bottom: '#fbf5f0', a: '#62b0ff', b: '#ffc9ab', c: '#b4acff', d: '#9fe3d6' },
    glowAlpha: 0.5,
  },
  {
    alt: 90,
    morning: { top: '#b0d6ff', bottom: '#f3f8ff', a: '#58aeff', b: '#8ae0f4', c: '#b2aaff', d: '#95e6c6', glow: '#ffffff' },
    glowAlpha: 0.5,
  },
];

const KEYS = ['top', 'bottom', 'a', 'b', 'c', 'd', 'glow'] as const;

export interface SkyState extends Palette {
  glowAlpha: number;
  glowX: number;
  glowY: number;
  /** Dark interface (light text) */
  dark: boolean;
  phase: string;
  sunrise: Date | null;
  sunset: Date | null;
}

function paletteAt(alt: number, evening: boolean): Palette & { glowAlpha: number } {
  let i = STOPS.findIndex((s) => s.alt >= alt);
  if (i <= 0) i = 1;
  const A = STOPS[i - 1];
  const B = STOPS[i];
  const t = Math.max(0, Math.min(1, (alt - A.alt) / (B.alt - A.alt)));
  const pa: Palette = evening ? { ...A.morning, ...A.evening } : A.morning;
  const pb: Palette = evening ? { ...B.morning, ...B.evening } : B.morning;
  const out = { glowAlpha: A.glowAlpha + (B.glowAlpha - A.glowAlpha) * t } as Palette & { glowAlpha: number };
  for (const k of KEYS) out[k] = mix(pa[k], pb[k], t);
  return out;
}

function phaseName(alt: number, evening: boolean): string {
  if (alt < -12) return 'Night';
  if (alt < -0.833) return evening ? 'Dusk' : 'Dawn';
  if (alt < 6) return evening ? 'Sunset' : 'Sunrise';
  if (alt < 15) return evening ? 'Golden hour' : 'Morning light';
  return evening ? 'Afternoon' : 'Day';
}

export function guessLocation(): { lat: number; lon: number } {
  // Without a location: longitude from the UTC offset, a mid latitude.
  return { lat: 40, lon: -new Date().getTimezoneOffset() / 4 };
}

export function computeSky(mode: ThemeMode, when: Date, lat: number, lon: number): SkyState {
  const times = SunCalc.getTimes(when, lat, lon);
  const sunrise = Number.isNaN(times.sunrise?.getTime()) ? null : times.sunrise;
  const sunset = Number.isNaN(times.sunset?.getTime()) ? null : times.sunset;

  if (mode === 'light') {
    return { ...paletteAt(30, false), glowX: 80, glowY: 6, dark: false, phase: 'Light', sunrise, sunset };
  }
  if (mode === 'dark') {
    return { ...paletteAt(-14, false), glowX: 80, glowY: 8, glowAlpha: 0.24, dark: true, phase: 'Dark', sunrise, sunset };
  }

  // suncalc 2 works in degrees, with azimuth measured clockwise from north.
  const sun = SunCalc.getPosition(when, lat, lon);
  const alt = sun.altitude;
  const evening = when.getTime() > times.solarNoon.getTime();
  const p = paletteAt(alt, evening);

  // The glow follows the sun by day and the moon by night.
  let az = sun.azimuth;
  let glowY = Math.max(-10, Math.min(105, 62 - alt * 1.6));
  let glowAlpha = p.glowAlpha;
  if (alt < -8) {
    const moon = SunCalc.getMoonPosition(when, lat, lon);
    const lit = SunCalc.getMoonIllumination(when).fraction;
    const moonAlt = moon.altitude;
    az = moon.azimuth;
    glowY = Math.max(-10, Math.min(110, 62 - moonAlt * 1.4));
    glowAlpha = moonAlt > -2 ? 0.12 + 0.4 * lit : 0.08;
  }
  // Facing south: east (morning) on the left, west (evening) on the right.
  const fromSouth = ((az - 180 + 540) % 360) - 180;
  const glowX = Math.max(-5, Math.min(105, 50 + (fromSouth / 180) * 70));

  return { ...p, glowAlpha, glowX, glowY, dark: alt < -4, phase: phaseName(alt, evening), sunrise, sunset };
}

// ---------- live state ----------

interface SkyStore {
  sky: SkyState | null;
  /** Hours added to the clock to preview another time of day (null = live). */
  previewHour: number | null;
  setSky(s: SkyState): void;
  setPreviewHour(h: number | null): void;
}

export const useSkyStore = create<SkyStore>((set) => ({
  sky: null,
  previewHour: null,
  setSky: (sky) => set({ sky }),
  setPreviewHour: (previewHour) => set({ previewHour }),
}));

export function applySky(s: SkyState) {
  const root = document.documentElement;
  const st = root.style;
  for (const k of KEYS) st.setProperty(`--wp-${k}`, s[k]);
  st.setProperty('--glow-a', s.glowAlpha.toFixed(3));
  st.setProperty('--glow-x', `${s.glowX.toFixed(1)}%`);
  st.setProperty('--glow-y', `${s.glowY.toFixed(1)}%`);
  root.dataset.ink = s.dark ? 'dark' : 'light';
  root.style.colorScheme = s.dark ? 'dark' : 'light';
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = s.top;
}
