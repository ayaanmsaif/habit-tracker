import { useEffect } from 'react';
import { useStore } from '../lib/store.ts';
import { applySky, computeSky, guessLocation, useSkyStore } from '../lib/sky.ts';

const stop = (v: string, opacity = 1) => ({ stopColor: `var(--wp-${v})`, stopOpacity: opacity });

/**
 * An abstract wallpaper in the manner of a desktop background: soft colour fields that the glass panels
 * float over. Its colours follow the sun (see lib/sky.ts). It never moves, so scrolling stays cheap.
 */
export function Sky() {
  const theme = useStore((s) => s.settings.theme);
  const lat = useStore((s) => s.settings.latitude);
  const lon = useStore((s) => s.settings.longitude);
  const preview = useSkyStore((s) => s.previewHour);

  useEffect(() => {
    const tick = () => {
      const loc = lat != null && lon != null ? { lat, lon } : guessLocation();
      const when = new Date();
      if (preview != null) when.setHours(Math.floor(preview), Math.round((preview % 1) * 60), 0, 0);
      document.documentElement.style.setProperty('--sky-speed', preview != null ? '0.5s' : '2.4s');
      const sky = computeSky(theme, when, loc.lat, loc.lon);
      applySky(sky);
      useSkyStore.getState().setSky(sky);
    };
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [theme, lat, lon, preview]);

  return (
    <div className="wallpaper" aria-hidden="true">
      <svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="wp-base" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={stop('top')} />
            <stop offset="1" style={stop('bottom')} />
          </linearGradient>
          <linearGradient id="wp-band1" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" style={stop('a')} />
            <stop offset="0.55" style={stop('b')} />
            <stop offset="1" style={stop('c')} />
          </linearGradient>
          <linearGradient id="wp-band2" x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0" style={stop('c', 0.95)} />
            <stop offset="0.6" style={stop('d', 0.9)} />
            <stop offset="1" style={stop('a', 0.85)} />
          </linearGradient>
          <radialGradient id="wp-orb1" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" style={stop('d')} />
            <stop offset="1" style={stop('d', 0)} />
          </radialGradient>
          <radialGradient id="wp-orb2" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" style={stop('b', 0.9)} />
            <stop offset="1" style={stop('b', 0)} />
          </radialGradient>
          <linearGradient id="wp-sheen" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.45" stopColor="#fff" stopOpacity="0.5" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <filter id="wp-soft" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="26" />
          </filter>
          <filter id="wp-softer" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
        </defs>
        <rect width="1600" height="1000" fill="url(#wp-base)" />
        <g filter="url(#wp-soft)">
          <ellipse cx="230" cy="140" rx="420" ry="280" fill="url(#wp-orb2)" />
          <path
            d="M-220 170 C 180 60, 520 330, 900 250 S 1460 30, 1840 110 L 1840 350 C 1460 270, 1200 540, 860 515 S 240 330, -220 430 Z"
            fill="url(#wp-band2)"
          />
          <ellipse cx="1330" cy="840" rx="380" ry="300" fill="url(#wp-orb1)" />
          <path
            d="M-220 720 C 240 520, 600 780, 960 560 S 1500 190, 1840 250 L 1840 540 C 1500 480, 1260 740, 950 840 S 300 880, -220 1040 Z"
            fill="url(#wp-band1)"
          />
        </g>
        <path
          filter="url(#wp-softer)"
          d="M-220 590 C 300 440, 700 640, 1100 440 S 1600 220, 1840 230 L 1840 290 C 1600 300, 1180 520, 1100 540 S 320 540, -220 660 Z"
          fill="url(#wp-sheen)"
          opacity="0.55"
        />
      </svg>
      <div className="wallpaper-glow" />
    </div>
  );
}
