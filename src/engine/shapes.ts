import type { ShapeName } from './types.ts';
import { Rng } from './rng.ts';

type Inside = (u: number, v: number) => boolean; // u, v in [-1, 1], v grows downward
type Point = [number, number];

function polygon(points: Point[]): Inside {
  return (u, v) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
}

/** Regular polygon scaled so that its bounding box fills the grid. */
function regular(radii: number[], rotation: number): Inside {
  const raw: Point[] = radii.map((r, i) => {
    const a = rotation + (i * 2 * Math.PI) / radii.length;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
  const xs = raw.map((p) => p[0]);
  const ys = raw.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return polygon(raw.map(([x, y]) => [((x - x0) / (x1 - x0)) * 2.08 - 1.04, ((y - y0) / (y1 - y0)) * 2.08 - 1.04]));
}

const circle: Inside = (u, v) => u * u + v * v <= 1.06;
const diamond: Inside = (u, v) => Math.abs(u) + Math.abs(v) <= 1.12;
const triangle: Inside = polygon([[0, -1.12], [1.14, 1.04], [-1.14, 1.04]]);
const hexagon: Inside = regular([1, 1, 1, 1, 1, 1], 0);
const pentagon: Inside = regular([1, 1, 1, 1, 1], -Math.PI / 2);
const star: Inside = regular([1, 0.52, 1, 0.52, 1, 0.52, 1, 0.52, 1, 0.52], -Math.PI / 2);
const cross: Inside = (u, v) => Math.abs(u) <= 0.4 || Math.abs(v) <= 0.4;

// Two lobes over a point, with a deep notch so the outline reads even on a coarse grid.
const heartTip: Inside = polygon([[-1.06, -0.22], [0, -0.42], [1.06, -0.22], [0, 1.1]]);
const heart: Inside = (u, v) => {
  const x = Math.abs(u) - 0.51;
  const y = v + 0.42;
  return x * x + y * y <= 0.32 || heartTip(u, v);
};

const spiral: Inside = (u, v) => {
  const r = Math.sqrt(u * u + v * v);
  if (r > 1.12) return false;
  if (r < 0.24) return true;
  const turn = Math.atan2(v, u) / (2 * Math.PI) + 0.5;
  const phase = (r * 2.1 - turn + 10) % 1;
  return phase < 0.72;
};

const COMBINED: Inside[] = [
  // ring
  (u, v) => circle(u, v) && u * u + v * v > 0.12,
  // framed diamond
  (u, v) => diamond(u * 1.05, v * 1.05) || (Math.abs(u) > 0.62 && Math.abs(v) > 0.62),
  // hourglass
  (u, v) => Math.abs(u) <= Math.abs(v) * 0.85 + 0.22,
  // square with a diamond window
  (u, v) => Math.abs(u) + Math.abs(v) > 0.42,
  // star in a ring
  (u, v) => {
    const r = u * u + v * v;
    return star(u / 0.74, v / 0.74) || (r > 0.72 && r <= 1.2);
  },
  // twin circles
  (u, v) => (u * u + (v + 0.45) * (v + 0.45) <= 0.34) || (u * u + (v - 0.45) * (v - 0.45) <= 0.34) ||
    (Math.abs(u) > 0.55 && Math.abs(v) < 0.8),
];

const CUSTOM: Inside[] = [
  // house
  polygon([[0, -1.1], [1.1, -0.15], [0.82, -0.15], [0.82, 1.05], [-0.82, 1.05], [-0.82, -0.15], [-1.1, -0.15]]),
  // lightning bolt
  polygon([[-0.15, -1.1], [0.95, -1.1], [0.25, -0.2], [0.95, -0.2], [-0.55, 1.15], [-0.15, 0.2], [-0.95, 0.2]]),
  // crescent
  (u, v) => circle(u, v) && (u - 0.5) * (u - 0.5) + (v + 0.15) * (v + 0.15) > 0.52,
  // tree
  polygon([[0, -1.12], [0.7, -0.35], [0.4, -0.35], [1.05, 0.5], [0.3, 0.5], [0.3, 1.08], [-0.3, 1.08], [-0.3, 0.5], [-1.05, 0.5], [-0.4, -0.35], [-0.7, -0.35]]),
  // big arrow
  polygon([[0, -1.12], [1.12, 0.05], [0.48, 0.05], [0.48, 1.05], [-0.48, 1.05], [-0.48, 0.05], [-1.12, 0.05]]),
];

/** Union of random overlapping rectangles and discs, mirrored for a pleasing outline. */
function blob(rng: Rng): Inside {
  const parts: Inside[] = [(u, v) => Math.abs(u) <= 0.45 && Math.abs(v) <= 0.45];
  const count = rng.int(3, 5);
  for (let i = 0; i < count; i++) {
    const cx = rng.next() * 0.8;
    const cy = rng.next() * 1.5 - 0.75;
    const rx = 0.25 + rng.next() * 0.3;
    const ry = 0.2 + rng.next() * 0.3;
    if (rng.next() < 0.5) parts.push((u, v) => Math.abs(u - cx) <= rx && Math.abs(v - cy) <= ry);
    else parts.push((u, v) => ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1.3);
  }
  const mirror = rng.next() < 0.7;
  return (u, v) => parts.some((p) => p(mirror ? Math.abs(u) : u, v));
}

function insideFor(shape: ShapeName, rng: Rng): Inside {
  switch (shape) {
    case 'square':
    case 'rectangle': return () => true;
    case 'triangle': return triangle;
    case 'diamond': return diamond;
    case 'circle': return circle;
    case 'hexagon': return hexagon;
    case 'pentagon': return pentagon;
    case 'heart': return heart;
    case 'star': return star;
    case 'cross': return cross;
    case 'spiral': return spiral;
    case 'irregular': return rng.next() < 0.55 ? blob(rng) : rng.pick(CUSTOM);
    case 'combined': return rng.pick(COMBINED);
  }
}

/** Keeps only the largest 4-connected region so no cell is stranded. */
function largestRegion(mask: Uint8Array, w: number, h: number): Uint8Array {
  const seen = new Uint8Array(mask.length);
  let best: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const region = [start];
    seen[start] = 1;
    for (let i = 0; i < region.length; i++) {
      const c = region[i];
      const x = c % w;
      const y = (c / w) | 0;
      for (const n of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, y > 0 ? c - w : -1, y < h - 1 ? c + w : -1]) {
        if (n >= 0 && mask[n] && !seen[n]) {
          seen[n] = 1;
          region.push(n);
        }
      }
    }
    if (region.length > best.length) best = region;
  }
  const out = new Uint8Array(mask.length);
  for (const c of best) out[c] = 1;
  return out;
}

export function buildMask(shape: ShapeName, w: number, h: number, rng: Rng): Uint8Array {
  const inside = insideFor(shape, rng);
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = ((x + 0.5) / w) * 2 - 1;
      const v = ((y + 0.5) / h) * 2 - 1;
      if (inside(u, v)) mask[y * w + x] = 1;
    }
  }
  return largestRegion(mask, w, h);
}

/** Smallest grid width at which each outline is still recognisable. */
export const MIN_WIDTH: Record<ShapeName, number> = {
  square: 4, rectangle: 4, triangle: 9, diamond: 9, circle: 9, hexagon: 9, pentagon: 9,
  heart: 13, star: 15, cross: 9, spiral: 13, irregular: 10, combined: 13,
};
