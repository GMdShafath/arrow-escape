// Turns a level number (or a date) into generator parameters.

import type { LevelSpec, Mechanic, ShapeName } from './types.ts';
import { Rng } from './rng.ts';
import { MIN_WIDTH } from './shapes.ts';

/** Bump when generation changes: old seeds then describe different boards. */
export const GENERATOR_VERSION = 1;

export const CATEGORIES = [
  { upTo: 10, name: 'Beginner', color: '#34d399' },
  { upTo: 30, name: 'Easy', color: '#4ade80' },
  { upTo: 60, name: 'Normal', color: '#38bdf8' },
  { upTo: 100, name: 'Medium', color: '#818cf8' },
  { upTo: 200, name: 'Hard', color: '#fbbf24' },
  { upTo: 350, name: 'Very Hard', color: '#fb923c' },
  { upTo: 500, name: 'Expert', color: '#f87171' },
  { upTo: 1000, name: 'Master', color: '#e879f9' },
  { upTo: Infinity, name: 'Extreme', color: '#ff4d8d' },
] as const;

export function category(level: number) {
  return CATEGORIES.find((c) => level <= c.upTo)!;
}

export const SHAPE_ORDER: ShapeName[] = [
  'square', 'rectangle', 'triangle', 'diamond', 'circle', 'hexagon',
  'pentagon', 'heart', 'star', 'cross', 'spiral', 'irregular',
];

export const MECHANIC_INTRO: Record<Mechanic, number> = {
  locked: 12, frozen: 22, limited: 32, hidden: 42, chain: 52, gate: 65,
  spinner: 80, timed: 95, obstacle: 115, rotating: 135, layers: 160,
};

const COMBINED_FROM = 101;

export function shapeFor(level: number): ShapeName {
  if (level <= 36) return SHAPE_ORDER[Math.floor((level - 1) / 3)];
  const pool: ShapeName[] = [...SHAPE_ORDER];
  if (level >= COMBINED_FROM) pool.push('combined', 'combined', 'irregular');
  // Walk a shuffled deck so the same outline never appears twice in a row.
  const block = Math.floor(level / pool.length);
  const deck = new Rng(`shapes:${block}`).shuffle(pool.slice());
  const i = level % pool.length;
  if (i > 0 && deck[i] === deck[i - 1]) return deck[(i + 5) % deck.length];
  return deck[i];
}

export function mechanicsFor(level: number): Mechanic[] {
  const all = Object.keys(MECHANIC_INTRO) as Mechanic[];
  const intro = all.find((m) => MECHANIC_INTRO[m] === level);
  if (intro) return [intro];
  const unlocked = all.filter((m) => MECHANIC_INTRO[m] < level);
  if (unlocked.length === 0) return [];
  const rng = new Rng(`mech:${level}`);
  // Practise a freshly taught mechanic on its own for two levels.
  const fresh = unlocked.find((m) => level - MECHANIC_INTRO[m] <= 2);
  if (fresh) return [fresh];
  let count =
    level < 60 ? (rng.next() < 0.6 ? 1 : 0) :
    level < 200 ? rng.int(1, 2) :
    level < 500 ? 2 :
    level <= 1000 ? rng.int(2, 3) :
    rng.int(3, 4);
  if (level % 10 === 0) count++; // special challenge level
  const out: Mechanic[] = [];
  for (const m of rng.shuffle(unlocked)) {
    if (out.length >= count) break;
    if (m === 'timed' && out.includes('limited')) continue;
    if (m === 'limited' && out.includes('timed')) continue;
    out.push(m);
  }
  return out;
}

export function isChallengeLevel(level: number): boolean {
  return level % 10 === 0;
}

/** Piecewise-linear interpolation over [level, value] points. */
function curve(level: number, points: [number, number][]): number {
  if (level <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (level <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + ((y1 - y0) * (level - x0)) / (x1 - x0);
    }
  }
  return points[points.length - 1][1];
}

function sizing(level: number, shape: ShapeName) {
  let width = Math.round(curve(level, [
    [1, 4], [3, 6], [10, 9], [30, 13], [60, 15], [100, 16], [200, 18], [350, 19], [500, 20], [1000, 22], [3000, 24],
  ]));
  const challenge = isChallengeLevel(level) ? 1 : 0;
  width = Math.max(MIN_WIDTH[shape], width + challenge);
  const stretch =
    shape === 'rectangle' ? 1.5 :
    shape === 'square' || shape === 'circle' || shape === 'star' || shape === 'spiral' || shape === 'cross' ? 1 :
    shape === 'heart' || shape === 'hexagon' ? 1.05 : 1.2;
  return { width, height: Math.round(width * stretch) };
}

function makeSpec(seed: string, number: number, difficulty: number, shape: ShapeName, mechanics: Mechanic[]): LevelSpec {
  const size = sizing(difficulty, shape);
  return {
    seed,
    number,
    shape,
    ...size,
    minLen: difficulty < 4 ? 2 : 2 + (difficulty > 200 ? 1 : 0),
    maxLen: Math.round(curve(difficulty, [[1, 3], [10, 8], [30, 14], [60, 16], [200, 18], [1000, 22]])),
    depBias: curve(difficulty, [[1, 0], [10, 0.15], [60, 0.45], [200, 0.7], [500, 1], [2000, 1.4]]),
    candidates: Math.round(curve(difficulty, [[1, 1], [30, 2], [100, 3], [1000, 4], [2000, 5]])),
    mechanics,
  };
}

/** adapt: -1 eases, +1 tightens. It is part of the seed, so the server can rebuild the board. */
export function levelSpec(level: number, adapt = 0): LevelSpec {
  const seed = `v${GENERATOR_VERSION}:L:${level}:${adapt}`;
  const difficulty = level <= 10 ? level : Math.max(1, Math.round(level * (1 + adapt * 0.22)));
  return makeSpec(seed, level, difficulty, shapeFor(level), mechanicsFor(level));
}

export function dailySpec(date: string): LevelSpec {
  const rng = new Rng(`daily:${date}`);
  const difficulty = rng.int(45, 140);
  const mechanics = rng.shuffle<Mechanic>(['locked', 'frozen', 'chain', 'gate', 'hidden', 'spinner']).slice(0, rng.int(1, 2));
  return makeSpec(`v${GENERATOR_VERSION}:D:${date}`, difficulty, difficulty, rng.pick(SHAPE_ORDER.slice(2)), mechanics);
}

export const WEEKLY_STAGES = 5;

export function weeklySpec(week: string, stage: number): LevelSpec {
  const rng = new Rng(`weekly:${week}:${stage}`);
  const difficulty = 30 + stage * 45;
  const pool: Mechanic[] = ['locked', 'frozen', 'chain', 'gate', 'spinner', 'limited', 'layers', 'obstacle'];
  const mechanics = rng.shuffle(pool).slice(0, 1 + Math.floor(stage / 2));
  return makeSpec(`v${GENERATOR_VERSION}:W:${week}:${stage}`, difficulty, difficulty, rng.pick(SHAPE_ORDER.slice(2)), mechanics);
}

/** Rebuilds the parameters for any seed produced above; null if the seed is not ours. */
export function specFromSeed(seed: string): LevelSpec | null {
  const parts = seed.split(':');
  if (parts[0] !== `v${GENERATOR_VERSION}`) return null;
  if (parts[1] === 'L' && parts.length === 4) {
    const level = Number(parts[2]);
    const adapt = Number(parts[3]);
    if (!Number.isInteger(level) || level < 1 || level > 1_000_000 || ![-1, 0, 1].includes(adapt)) return null;
    return levelSpec(level, adapt);
  }
  if (parts[1] === 'D' && parts.length === 3 && /^\d{4}-\d\d-\d\d$/.test(parts[2])) return dailySpec(parts[2]);
  if (parts[1] === 'W' && parts.length === 4 && /^\d{4}-W\d\d$/.test(parts[2])) {
    const stage = Number(parts[3]);
    if (!Number.isInteger(stage) || stage < 0 || stage >= WEEKLY_STAGES) return null;
    return weeklySpec(parts[2], stage);
  }
  return null;
}
