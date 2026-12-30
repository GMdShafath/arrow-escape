// Reverse-construction level generator.
//
// Arrows are placed one at a time, and each new arrow's exit path must not cross any
// arrow placed BEFORE it. Removing them in reverse placement order is therefore always
// legal, so every board is solvable by construction. Later arrows are deliberately laid
// across earlier exit paths, which creates the dependency chains that make it a puzzle.
// Extra mechanics (keys, ice, numbers) only add constraints that agree with that order.

import { DX, DY } from './types.ts';
import type { Arrow, Dir, Gate, Level, LevelSpec, Obstacle } from './types.ts';
import { Rng } from './rng.ts';
import { buildMask } from './shapes.ts';
import { exitPath } from './rules.ts';
import { measure, solve } from './solver.ts';

interface Ctx {
  w: number;
  h: number;
  mask: Uint8Array;
  gates: Gate[];
  obstacles: Obstacle[];
  /** Cells that arrow bodies may never cover (gates and block tracks). */
  reserved: Uint8Array;
  rng: Rng;
}

function neighbours(ctx: Ctx, c: number): number[] {
  const { w, h } = ctx;
  const x = c % w;
  const y = (c / w) | 0;
  const out: number[] = [];
  if (y > 0) out.push(c - w);
  if (x < w - 1) out.push(c + 1);
  if (y < h - 1) out.push(c + w);
  if (x > 0) out.push(c - 1);
  return out;
}

function step(ctx: Ctx, c: number, dir: number): number {
  const x = (c % ctx.w) + DX[dir];
  const y = ((c / ctx.w) | 0) + DY[dir];
  return x < 0 || y < 0 || x >= ctx.w || y >= ctx.h ? -1 : y * ctx.w + x;
}

/** The exit path from (head, dir) if an arrow could be placed there, else null. */
function openPath(ctx: Ctx, occ: Int16Array, head: number, dir: Dir): number[] | null {
  const path = exitPath({ width: ctx.w, height: ctx.h }, head, dir);
  for (const c of path) {
    if (occ[c]) return null;
    for (const g of ctx.gates) if (g.cell === c && g.dir !== dir) return null;
  }
  for (const o of ctx.obstacles) {
    // A block must never be able to sit on every track cell the path needs.
    let hits = 0;
    for (const c of path) if (o.track.includes(c)) hits++;
    if (hits >= o.track.length - 1) return null;
  }
  return path;
}

function fillLayer(ctx: Ctx, spec: LevelSpec, layer: 0 | 1, firstId: number, maxArrows: number): Arrow[] {
  const { rng, mask, reserved } = ctx;
  const size = ctx.w * ctx.h;
  const occ = new Int16Array(size);
  /** Pull of each cell: how much a body there would deepen the dependency chains. */
  const pull = new Float32Array(size);
  const rays: number[][] = [];
  /** Is arrow i still free to leave, and how long is the chain already waiting on it? */
  const open: boolean[] = [];
  const waiting: number[] = [];
  /** Highest placement index whose exit path covers each cell (-1 = none). */
  const lastRay = new Int16Array(size).fill(-1);
  const arrows: Arrow[] = [];
  const dead = new Uint8Array(size * 4);

  const usable = (c: number) => mask[c] === 1 && !reserved[c] && !occ[c];
  const freeDegree = (c: number) => neighbours(ctx, c).filter(usable).length;

  while (arrows.length < maxArrows) {
    const options: { head: number; dir: Dir; path: number[]; weight: number }[] = [];
    for (let head = 0; head < size; head++) {
      if (!usable(head)) continue;
      for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
        if (dead[head * 4 + d]) continue;
        const path = openPath(ctx, occ, head, d);
        if (!path) {
          dead[head * 4 + d] = 1; // paths only get more crowded
          continue;
        }
        const neck = step(ctx, head, (d + 2) % 4);
        const hasNeck = neck >= 0 && usable(neck);
        // Favour interior heads early (edges stay available) and awkward corners.
        const inside = path.filter((c) => mask[c]).length;
        options.push({ head, dir: d, path, weight: (hasNeck ? 1 : 0.04) * (1 + inside * 0.7) * (5 - freeDegree(head)) });
      }
    }
    if (options.length === 0) break;

    const chosen = rng.weighted(options, (o) => o.weight);
    const pathSet = new Set(chosen.path);
    const cells = [chosen.head];
    const index = arrows.length;
    occ[chosen.head] = index + 1;
    const target = rng.int(spec.minLen, spec.maxLen);
    let heading = (chosen.dir + 2) % 4;
    let tail = chosen.head;
    while (cells.length < target) {
      const moves: { cell: number; dir: number; weight: number }[] = [];
      for (let d = 0; d < 4; d++) {
        if (cells.length === 1 && d !== heading) continue; // the neck lines up with the head
        const c = step(ctx, tail, d);
        if (c < 0 || !usable(c) || pathSet.has(c)) continue;
        const straight = d === heading ? 3.5 : 1;
        const crowd = 1 + (4 - freeDegree(c)) * 0.9;
        const cross = 1 + pull[c] * spec.depBias * 2.5;
        moves.push({ cell: c, dir: d, weight: straight * crowd * cross });
      }
      if (moves.length === 0) break;
      const m = rng.weighted(moves, (x) => x.weight);
      cells.push(m.cell);
      occ[m.cell] = index + 1;
      tail = m.cell;
      heading = m.dir;
    }
    arrows.push({ id: firstId + index, cells, dir: chosen.dir, layer });
    rays.push(chosen.path);
    open.push(true);
    waiting.push(0);
    for (const c of chosen.path) lastRay[c] = index;

    // Record which earlier arrows the new body now blocks.
    const body = new Set(cells);
    for (let i = 0; i < index; i++) {
      if (rays[i].some((c) => body.has(c))) {
        open[i] = false;
        waiting[index] = Math.max(waiting[index], waiting[i] + 1);
      }
    }
    pull.fill(0);
    for (let i = 0; i <= index; i++) {
      const w = open[i] ? 1 + waiting[i] : 0.15;
      for (const c of rays[i]) pull[c] += w;
    }
  }

  // Fill leftover gaps by lengthening tails. Arrow i may grow into cell c only if no
  // arrow placed at or after i needs c to escape.
  let grew = true;
  while (grew) {
    grew = false;
    for (let i = arrows.length - 1; i >= 0; i--) {
      const a = arrows[i];
      if (a.cells.length >= spec.maxLen + 3) continue;
      const tail = a.cells[a.cells.length - 1];
      for (let d = 0; d < 4; d++) {
        const c = step(ctx, tail, d);
        if (c < 0 || !usable(c) || lastRay[c] >= i) continue;
        // A one-cell arrow may only extend straight back from its head.
        if (a.cells.length === 1 && d !== (a.dir + 2) % 4) continue;
        a.cells.push(c);
        occ[c] = i + 1;
        grew = true;
        break;
      }
    }
  }
  return arrows;
}

/** Picks up to `count` random items that satisfy the predicate. */
function sample<T>(rng: Rng, items: T[], count: number, ok: (t: T) => boolean): T[] {
  return rng.shuffle(items.filter(ok)).slice(0, count);
}

const plain = (a: Arrow) => a.lockedBy === undefined && !a.isKey && a.frozen === undefined && a.chain === undefined && !a.spinner;

function decorate(ctx: Ctx, spec: LevelSpec, arrows: Arrow[]): void {
  const { rng } = ctx;
  const has = (m: LevelSpec['mechanics'][number]) => spec.mechanics.includes(m);
  const n = arrows.length;
  // Within one layer, a higher id was placed later and can always be removed earlier.
  const sameLayer = (a: Arrow, b: Arrow) => a.layer === b.layer;
  const extra = Math.floor(n / 14);

  if (has('spinner')) {
    for (const a of sample(rng, arrows, 1 + extra, (a) => plain(a) && a.cells.length <= 3)) {
      // Trimming a tail keeps the board solvable: it only frees cells.
      a.cells.length = 1;
      a.spinner = true;
      a.dir = ((a.dir + rng.int(1, 3)) % 4) as Dir;
    }
  }
  if (has('locked')) {
    let pairs = 1 + extra;
    for (const locked of rng.shuffle(arrows.slice())) {
      if (pairs === 0) break;
      if (!plain(locked)) continue;
      const keys = arrows.filter((k) => k.id > locked.id && sameLayer(k, locked) && plain(k));
      if (keys.length === 0) continue;
      const key = rng.pick(keys);
      locked.lockedBy = key.id;
      key.isKey = true;
      pairs--;
    }
  }
  if (has('chain')) {
    const length = Math.min(3 + Math.floor(n / 25), 6);
    const members = sample(rng, arrows.filter((a) => a.layer === 0), length, plain).sort((a, b) => b.id - a.id);
    if (members.length >= 2) members.forEach((a, i) => (a.chain = i + 1));
  }
  if (has('frozen')) {
    for (const a of sample(rng, arrows, 1 + extra, plain)) {
      const layerEnd = arrows.filter((o) => o.layer === a.layer).length;
      const firstOfLayer = arrows.findIndex((o) => o.layer === a.layer);
      // Arrows that the construction order guarantees can leave before this one.
      const before = (a.layer === 1 ? n - layerEnd : 0) + (firstOfLayer + layerEnd - 1 - a.id);
      if (before >= 2) a.frozen = rng.int(Math.max(2, before >> 2), Math.max(2, Math.min(before, (before >> 1) + 2)));
    }
  }
  if (has('hidden')) {
    for (const a of sample(rng, arrows, Math.ceil(n * 0.3), (a) => plain(a) && a.cells.length > 1)) a.hidden = true;
  }
}

function placeFixtures(ctx: Ctx, spec: LevelSpec): void {
  const { rng, mask, w, h } = ctx;
  const interior = () => {
    const out: number[] = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) if (mask[y * w + x] && !ctx.reserved[y * w + x]) out.push(y * w + x);
    }
    return out;
  };
  if (spec.mechanics.includes('obstacle') && w >= 6 && h >= 6) {
    const count = w >= 13 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const starts = rng.shuffle(interior());
      for (const start of starts) {
        const dir = rng.int(1, 2); // right or down
        const track = [start];
        while (track.length < 4) {
          const c = step(ctx, track[track.length - 1], dir);
          if (c < 0 || !mask[c] || ctx.reserved[c]) break;
          track.push(c);
        }
        if (track.length >= 3) {
          ctx.obstacles.push({ track, periodMs: rng.int(900, 1300) });
          for (const c of track) ctx.reserved[c] = 1;
          break;
        }
      }
    }
  }
  if (spec.mechanics.includes('gate')) {
    const count = w >= 12 ? 3 : 2;
    for (const cell of rng.shuffle(interior()).slice(0, count)) {
      ctx.gates.push({ cell, dir: rng.int(0, 3) as Dir });
      ctx.reserved[cell] = 1;
    }
  }
}

function construct(spec: LevelSpec, attempt: number): Level {
  const rng = new Rng(`${spec.seed}#${attempt}`);
  // The outline depends on the level seed only, so all candidates share a shape.
  const mask = buildMask(spec.shape, spec.width, spec.height, new Rng(`${spec.seed}#shape`));
  const ctx: Ctx = {
    w: spec.width,
    h: spec.height,
    mask,
    gates: [],
    obstacles: [],
    reserved: new Uint8Array(spec.width * spec.height),
    rng,
  };
  placeFixtures(ctx, spec);
  const layered = spec.mechanics.includes('layers');
  const arrows = fillLayer(ctx, spec, 0, 0, 1000);
  if (layered) {
    const lower = fillLayer(ctx, { ...spec, maxLen: spec.maxLen + 1 }, 1, arrows.length, Math.max(4, arrows.length >> 1));
    arrows.push(...lower);
  }
  decorate(ctx, spec, arrows);

  const has = (m: LevelSpec['mechanics'][number]) => spec.mechanics.includes(m);
  const n = arrows.length;
  const level: Level = {
    seed: spec.seed,
    number: spec.number,
    width: spec.width,
    height: spec.height,
    shape: spec.shape,
    mask,
    arrows,
    gates: ctx.gates,
    obstacles: ctx.obstacles,
    mechanics: spec.mechanics,
    lives: 3,
    metrics: undefined as never,
  };
  if (has('limited')) {
    const spins = arrows.filter((a) => a.spinner).length * 3;
    level.moveLimit = n + spins + Math.max(2, Math.ceil(n * (spec.number > 500 ? 0.06 : 0.14)));
  }
  if (has('timed')) level.timeLimitSec = Math.round(25 + n * (spec.number > 1000 ? 2.4 : spec.number > 350 ? 3 : 3.8));
  if (has('rotating')) level.rotateEvery = Math.max(3, Math.round(n / 6));
  level.metrics = measure(level);
  return level;
}

export function generateLevel(spec: LevelSpec): Level {
  let best: Level | null = null;
  for (let attempt = 0; attempt < spec.candidates + 4; attempt++) {
    const level = construct(spec, attempt);
    // Defence in depth: never hand out a board the solver cannot clear.
    if (level.arrows.length < 2 || !solve(level).solvable) continue;
    if (!best || level.metrics.score > best.metrics.score) best = level;
    if (attempt >= spec.candidates - 1) break;
  }
  if (!best) throw new Error(`Could not generate level ${spec.seed}`);
  return best;
}
