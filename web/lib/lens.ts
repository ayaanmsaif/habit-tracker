/**
 * Liquid-glass refraction for elements with the `lens` class.
 *
 * Each element gets an SVG displacement filter shaped to its own size and corner radius: near the edge the
 * backdrop is pulled inward, like light bending through the rounded rim of a glass slab. The filter is handed
 * to CSS as `--lens` and used in `backdrop-filter` after the blur. Only Chromium supports SVG filters there,
 * so other browsers keep the plain frosted glass.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Glass surfaces that bend light: the floating chrome, plus controls that sit straight on the wallpaper. */
const LENS_SELECTOR = '.lens, .filters :is(.segmented, .btn, .select), .view-head .btn';

function supported(): boolean {
  if (typeof window === 'undefined') return false;
  const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands;
  // Windows passes its "Transparency effects" switch on as prefers-reduced-transparency. It's often off for
  // reasons that have nothing to do with this app, so the glass doesn't follow it.
  return Boolean(brands?.some((b) => b.brand === 'Chromium'));
}

/** Displacement map for a w×h rounded rectangle: red/green hold the x/y offset, 128 meaning none. */
function displacementMap(w: number, h: number, r: number, bezel: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const img = g.createImageData(w, h);
  const data = img.data;
  const hw = w / 2;
  const hh = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hw;
      const py = y + 0.5 - hh;
      const qx = Math.abs(px) - (hw - r);
      const qy = Math.abs(py) - (hh - r);
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const out = Math.hypot(ox, oy);
      // Distance in from the edge of the rounded rectangle.
      const dist = r - out - Math.min(Math.max(qx, qy), 0);
      let dx = 0;
      let dy = 0;
      if (dist >= 0 && dist < bezel) {
        let nx: number;
        let ny: number;
        if (qx > 0 && qy > 0) {
          nx = ox / out;
          ny = oy / out;
        } else if (qx > qy) {
          nx = 1;
          ny = 0;
        } else {
          nx = 0;
          ny = 1;
        }
        // Steepest at the rim, flat where the bezel meets the face of the glass.
        const t = 1 - dist / bezel;
        const mag = t * t * (3 - 2 * t) * t;
        dx = -Math.sign(px) * nx * mag;
        dy = -Math.sign(py) * ny * mag;
      }
      const i = (y * w + x) * 4;
      data[i] = 128 + dx * 127;
      data[i + 1] = 128 + dy * 127;
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

let defs: SVGDefsElement | null = null;
const filters = new Map<string, string>();

function filterFor(w: number, h: number, r: number, strength: number): string {
  const bezel = Math.max(6, Math.min(r, Math.min(w, h) / 2, 22));
  const key = `${w}x${h}r${r}s${strength}`;
  const found = filters.get(key);
  if (found) return found;
  if (!defs) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.position = 'absolute';
    defs = document.createElementNS(SVG_NS, 'defs');
    svg.appendChild(defs);
    document.body.appendChild(svg);
  }
  const id = `lens-${filters.size}`;
  const f = document.createElementNS(SVG_NS, 'filter');
  f.id = id;
  for (const [k, v] of Object.entries({
    x: '0',
    y: '0',
    width: String(w),
    height: String(h),
    filterUnits: 'userSpaceOnUse',
    primitiveUnits: 'userSpaceOnUse',
    'color-interpolation-filters': 'sRGB',
  }))
    f.setAttribute(k, v);
  const image = document.createElementNS(SVG_NS, 'feImage');
  image.setAttribute('href', displacementMap(w, h, r, bezel));
  for (const [k, v] of Object.entries({ x: '0', y: '0', width: String(w), height: String(h), preserveAspectRatio: 'none', result: 'map' }))
    image.setAttribute(k, v);
  const disp = document.createElementNS(SVG_NS, 'feDisplacementMap');
  for (const [k, v] of Object.entries({ in: 'SourceGraphic', in2: 'map', scale: String(strength), xChannelSelector: 'R', yChannelSelector: 'G' }))
    disp.setAttribute(k, v);
  f.append(image, disp);
  defs.appendChild(f);
  const ref = `url(#${id})`;
  filters.set(key, ref);
  return ref;
}

function apply(el: HTMLElement) {
  const w = Math.round(el.offsetWidth);
  const h = Math.round(el.offsetHeight);
  if (w < 8 || h < 8 || w * h > 1_600_000) {
    el.style.removeProperty('--lens');
    return;
  }
  const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2);
  const strength = Number(el.dataset.lens) || 56;
  el.style.setProperty('--lens', filterFor(w, h, Math.round(r), strength));
}

export function startLens() {
  if (!supported()) return;
  const watched = new Set<HTMLElement>();
  const ro = new ResizeObserver((entries) => {
    for (const e of entries) apply(e.target as HTMLElement);
  });
  let queued = false;
  const scan = () => {
    queued = false;
    for (const el of watched) {
      if (el.isConnected) continue;
      ro.unobserve(el);
      watched.delete(el);
    }
    document.querySelectorAll<HTMLElement>(LENS_SELECTOR).forEach((el) => {
      if (watched.has(el)) return;
      watched.add(el);
      ro.observe(el);
    });
  };
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(scan);
  }).observe(document.body, { childList: true, subtree: true });
  scan();
  document.documentElement.dataset.lens = 'on';
}
