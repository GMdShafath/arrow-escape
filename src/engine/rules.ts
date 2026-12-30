// The single source of truth for "can this arrow escape?".
// Used by the game, the solver, the generator tests and the leaderboard server.

import { DX, DY } from './types.ts';
import type { Arrow, Dir, Level, Obstacle } from './types.ts';

export interface BoardState {
  removed: Uint8Array;
  /** Current direction of every arrow (only spinners change). */
  dirs: Dir[];
  escaped: number;
  /** Arrows left on each layer. */
  layerLeft: [number, number];
  /** cell -> arrow id + 1 for each layer (0 = empty). */
  occupancy: [Int16Array, Int16Array];
}

export type BlockReason = 'arrow' | 'locked' | 'frozen' | 'chain' | 'gate' | 'obstacle' | 'layer';

export interface Check {
  ok: boolean;
  reason?: BlockReason;
  /** Arrow standing in the way (or the key / previous number). */
  blocker?: number;
  /** Cell where the path stops. */
  cell?: number;
}

export function createState(level: Level): BoardState {
  const size = level.width * level.height;
  const occupancy: [Int16Array, Int16Array] = [new Int16Array(size), new Int16Array(size)];
  const layerLeft: [number, number] = [0, 0];
  for (const a of level.arrows) {
    layerLeft[a.layer]++;
    for (const c of a.cells) occupancy[a.layer][c] = a.id + 1;
  }
  return {
    removed: new Uint8Array(level.arrows.length),
    dirs: level.arrows.map((a) => a.dir),
    escaped: 0,
    layerLeft,
    occupancy,
  };
}

export function activeLayer(state: BoardState): 0 | 1 {
  return state.layerLeft[0] > 0 ? 0 : 1;
}

/** Position of a sliding block at time t: back and forth along its track. */
export function obstacleCell(o: Obstacle, timeMs: number): number {
  const n = o.track.length;
  const step = Math.floor(Math.max(0, timeMs) / o.periodMs) % (2 * n - 2);
  return o.track[step < n ? step : 2 * n - 2 - step];
}

/** Cells in front of an arrow's head up to the edge of the grid. */
export function exitPath(level: Pick<Level, 'width' | 'height'>, head: number, dir: Dir): number[] {
  const { width: w, height: h } = level;
  const path: number[] = [];
  let x = (head % w) + DX[dir];
  let y = ((head / w) | 0) + DY[dir];
  while (x >= 0 && y >= 0 && x < w && y < h) {
    path.push(y * w + x);
    x += DX[dir];
    y += DY[dir];
  }
  return path;
}

/** Why the arrow cannot move right now, ignoring the direction of its path. */
function constraint(level: Level, state: BoardState, a: Arrow): Check | null {
  if (a.layer !== activeLayer(state)) return { ok: false, reason: 'layer' };
  if (a.lockedBy !== undefined && !state.removed[a.lockedBy]) return { ok: false, reason: 'locked', blocker: a.lockedBy };
  if (a.frozen !== undefined && state.escaped < a.frozen) return { ok: false, reason: 'frozen' };
  if (a.chain !== undefined && a.chain > 1) {
    const prev = level.arrows.find((o) => o.chain === a.chain! - 1);
    if (prev && !state.removed[prev.id]) return { ok: false, reason: 'chain', blocker: prev.id };
  }
  return null;
}

/**
 * timeMs = null ignores sliding blocks (they always move out of the way if you wait,
 * which is what the solver relies on).
 */
export function checkPath(level: Level, state: BoardState, a: Arrow, dir: Dir, timeMs: number | null): Check {
  const occ = state.occupancy[a.layer];
  const path = exitPath(level, a.cells[0], dir);
  for (const cell of path) {
    const owner = occ[cell];
    if (owner && owner !== a.id + 1) return { ok: false, reason: 'arrow', blocker: owner - 1, cell };
    if (owner === a.id + 1) return { ok: false, reason: 'arrow', blocker: a.id, cell };
    for (const g of level.gates) {
      if (g.cell === cell && g.dir !== dir) return { ok: false, reason: 'gate', cell };
    }
    if (timeMs !== null) {
      for (const o of level.obstacles) {
        if (obstacleCell(o, timeMs) === cell) return { ok: false, reason: 'obstacle', cell };
      }
    }
  }
  return { ok: true };
}

export function checkArrow(level: Level, state: BoardState, id: number, timeMs: number | null): Check {
  const a = level.arrows[id];
  if (!a || state.removed[id]) return { ok: false };
  return constraint(level, state, a) ?? checkPath(level, state, a, state.dirs[id], timeMs);
}

/** True if the arrow can leave, turning it first if it is a spinner. */
export function canEventuallyEscape(level: Level, state: BoardState, id: number): boolean {
  const a = level.arrows[id];
  if (state.removed[id] || constraint(level, state, a)) return false;
  if (!a.spinner) return checkPath(level, state, a, state.dirs[id], null).ok;
  return ([0, 1, 2, 3] as Dir[]).some((d) => checkPath(level, state, a, d, null).ok);
}

export function removeArrow(level: Level, state: BoardState, id: number): void {
  const a = level.arrows[id];
  state.removed[id] = 1;
  state.escaped++;
  state.layerLeft[a.layer]--;
  for (const c of a.cells) state.occupancy[a.layer][c] = 0;
}

export function restoreArrow(level: Level, state: BoardState, id: number): void {
  const a = level.arrows[id];
  state.removed[id] = 0;
  state.escaped--;
  state.layerLeft[a.layer]++;
  for (const c of a.cells) state.occupancy[a.layer][c] = id + 1;
}

export function remaining(state: BoardState): number {
  return state.layerLeft[0] + state.layerLeft[1];
}
