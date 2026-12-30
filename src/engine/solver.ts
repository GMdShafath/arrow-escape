// Exact solver.
//
// Every mechanic in ArrowX is "monotone": removing an arrow only ever frees cells and
// satisfies constraints (keys, ice, numbers, layers), so a legal move can never turn a
// solvable board into an unsolvable one. Sliding blocks can always be waited out and
// spinners can always be turned. Greedy removal is therefore a complete decision
// procedure: if it gets stuck, NO move order can clear the board. No backtracking is
// needed, and a player can never soft-lock a level. tests/engine.test.ts checks this
// claim against an exhaustive backtracking search.

import type { BoardState } from './rules.ts';
import { activeLayer, canEventuallyEscape, checkPath, createState, exitPath, remaining, removeArrow } from './rules.ts';
import type { Level, Metrics } from './types.ts';

export interface Solution {
  solvable: boolean;
  /** A complete removal order (arrow ids). */
  order: number[];
  waves: number[][];
}

export function freeArrows(level: Level, state: BoardState): number[] {
  const free: number[] = [];
  for (const a of level.arrows) {
    if (canEventuallyEscape(level, state, a.id)) free.push(a.id);
  }
  return free;
}

export function solve(level: Level, from?: BoardState): Solution {
  const state = from ? cloneState(from) : createState(level);
  const order: number[] = [];
  const waves: number[][] = [];
  while (remaining(state) > 0) {
    const wave = freeArrows(level, state);
    if (wave.length === 0) return { solvable: false, order, waves };
    waves.push(wave);
    for (const id of wave) {
      removeArrow(level, state, id);
      order.push(id);
    }
  }
  return { solvable: true, order, waves };
}

export function cloneState(s: BoardState): BoardState {
  return {
    removed: s.removed.slice(),
    dirs: s.dirs.slice(),
    escaped: s.escaped,
    layerLeft: [s.layerLeft[0], s.layerLeft[1]],
    occupancy: [s.occupancy[0].slice(), s.occupancy[1].slice()],
  };
}

/** The free arrow that unblocks the most others, or null if none can move. */
export function bestHint(level: Level, state: BoardState): number | null {
  const free = freeArrows(level, state);
  if (free.length === 0) return null;
  const layer = activeLayer(state);
  let best = free[0];
  let bestGain = -1;
  for (const id of free) {
    const cells = new Set(level.arrows[id].cells);
    let gain = 0;
    for (const a of level.arrows) {
      if (a.id === id || state.removed[a.id] || a.layer !== layer) continue;
      if (a.lockedBy === id || exitPath(level, a.cells[0], state.dirs[a.id]).some((c) => cells.has(c))) gain++;
    }
    if (gain > bestGain) {
      bestGain = gain;
      best = id;
    }
  }
  return best;
}

export function measure(level: Level): Metrics {
  const state = createState(level);
  let dependencies = 0;
  for (const a of level.arrows) {
    const blockers = new Set<number>();
    for (const c of exitPath(level, a.cells[0], a.dir)) {
      const owner = state.occupancy[a.layer][c];
      if (owner) blockers.add(owner - 1);
    }
    dependencies += blockers.size;
    if (a.lockedBy !== undefined) dependencies++;
    if (a.chain !== undefined && a.chain > 1) dependencies++;
    if (a.frozen !== undefined) dependencies++;
  }
  const initiallyFree = level.arrows.filter(
    (a) => a.layer === 0 && checkPath(level, state, a, a.dir, null).ok && canEventuallyEscape(level, state, a.id),
  ).length;
  const solution = solve(level);
  const arrows = level.arrows.length;
  const depth = solution.waves.length;
  const critical = solution.waves.filter((w) => w.length === 1).length;
  const blocked = arrows - initiallyFree;
  const score = Math.round(
    arrows + blocked * 0.6 + dependencies * 0.5 + depth * 3 + critical * 2 + level.mechanics.length * 8 +
    (level.width * level.height) / 12,
  );
  return { arrows, initiallyFree, blocked, dependencies, depth, critical, score };
}
