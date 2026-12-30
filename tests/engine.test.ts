import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../src/engine/generator.ts';
import { SHAPE_ORDER, category, dailySpec, levelSpec, mechanicsFor, shapeFor, specFromSeed, weeklySpec, WEEKLY_STAGES, MECHANIC_INTRO } from '../src/engine/difficulty.ts';
import { checkArrow, createState, exitPath, removeArrow, restoreArrow } from '../src/engine/rules.ts';
import { cloneState, freeArrows, solve } from '../src/engine/solver.ts';
import { Session, verifyReplay } from '../src/engine/session.ts';
import type { Level, LevelSpec, Mechanic, ShapeName } from '../src/engine/types.ts';
import type { BoardState } from '../src/engine/rules.ts';

/** Structural invariants every generated board must satisfy. */
function assertValid(level: Level) {
  for (const layer of [0, 1]) {
    const used = new Set<number>();
    for (const a of level.arrows.filter((a) => a.layer === layer)) {
      for (let i = 0; i < a.cells.length; i++) {
        const c = a.cells[i];
        assert.equal(level.mask[c], 1, `${level.seed}: arrow outside the shape`);
        assert.ok(!used.has(c), `${level.seed}: overlapping arrows`);
        used.add(c);
        if (i > 0) {
          const p = a.cells[i - 1];
          const d = Math.abs((c % level.width) - (p % level.width)) + Math.abs(((c / level.width) | 0) - ((p / level.width) | 0));
          assert.equal(d, 1, `${level.seed}: broken arrow body`);
        }
      }
      for (const g of level.gates) assert.ok(!a.cells.includes(g.cell));
      for (const o of level.obstacles) assert.ok(!o.track.some((c) => a.cells.includes(c)));
      if (!a.spinner) {
        const path = exitPath(level, a.cells[0], a.dir);
        assert.ok(!path.some((c) => a.cells.includes(c)), `${level.seed}: arrow blocks itself`);
      }
    }
  }
  assert.ok(solve(level).solvable, `${level.seed}: unsolvable`);
}

/** Plays a level to completion through the public Session API, waiting out sliding blocks. */
function playThrough(level: Level): Session {
  const s = new Session(level);
  let t = 0;
  for (let guard = 0; s.status === 'playing' && guard < 5000; guard++) {
    const id = freeArrows(level, s.state)[0];
    assert.notEqual(id, undefined, `${level.seed}: soft lock`);
    const arrow = level.arrows[id];
    t += 200;
    if (arrow.spinner) {
      const now = checkArrow(level, s.state, id, t);
      if (!now.ok) { s.tap(id, t); continue; }
    }
    for (let wait = 0; !checkArrow(level, s.state, id, t).ok; wait++) {
      assert.ok(wait < 200, `${level.seed}: never becomes free`);
      t += 137;
    }
    assert.equal(s.tap(id, t).kind, 'escape');
  }
  return s;
}

test('escape rules: only a clear path lets an arrow leave', () => {
  // 3x1 board: A points right but B sits in front of it.
  const level = {
    width: 3, height: 1, gates: [], obstacles: [], mechanics: [],
    lives: 3, mask: new Uint8Array([1, 1, 1]),
    arrows: [{ id: 0, cells: [0], dir: 1, layer: 0 }, { id: 1, cells: [2], dir: 1, layer: 0 }],
  } as unknown as Level;
  const state = createState(level);
  assert.deepEqual(checkArrow(level, state, 0, 0), { ok: false, reason: 'arrow', blocker: 1, cell: 2 });
  assert.equal(checkArrow(level, state, 1, 0).ok, true);
  removeArrow(level, state, 1);
  assert.equal(checkArrow(level, state, 0, 0).ok, true);
  restoreArrow(level, state, 1);
  assert.equal(checkArrow(level, state, 0, 0).ok, false);
});

test('two arrows facing each other are reported unsolvable', () => {
  const level = {
    width: 3, height: 1, gates: [], obstacles: [], mechanics: [], mask: new Uint8Array([1, 1, 1]),
    arrows: [{ id: 0, cells: [0], dir: 1, layer: 0 }, { id: 1, cells: [2], dir: 3, layer: 0 }],
  } as unknown as Level;
  assert.equal(solve(level).solvable, false);
});

test('every shape generates valid, solvable, well-filled boards', () => {
  const shapes: ShapeName[] = [...SHAPE_ORDER, 'combined'];
  for (const shape of shapes) {
    for (let i = 0; i < 12; i++) {
      const spec: LevelSpec = {
        seed: `shape:${shape}:${i}`, number: 50, shape, width: 13, height: 13,
        minLen: 2, maxLen: 6, depBias: 0.5, candidates: 1, mechanics: [],
      };
      const level = generateLevel(spec);
      assertValid(level);
      const inside = level.mask.reduce((a, b) => a + b, 0);
      const filled = level.arrows.reduce((a, x) => a + x.cells.length, 0);
      assert.ok(filled / inside > 0.72, `${shape} #${i} only ${Math.round((filled / inside) * 100)}% filled`);
    }
  }
});

test('every mechanic, alone and combined, stays solvable and playable', () => {
  const all = Object.keys(MECHANIC_INTRO) as Mechanic[];
  const sets: Mechanic[][] = all.map((m) => [m]);
  sets.push(['locked', 'frozen', 'chain', 'layers'], ['gate', 'obstacle', 'spinner', 'hidden'], all);
  for (const mechanics of sets) {
    for (let i = 0; i < 15; i++) {
      const level = generateLevel({
        seed: `mech:${mechanics.join('+')}:${i}`, number: 300, shape: SHAPE_ORDER[i % SHAPE_ORDER.length],
        width: 12, height: 13, minLen: 2, maxLen: 6, depBias: 0.8, candidates: 1, mechanics,
      });
      assertValid(level);
      const s = playThrough(level);
      assert.equal(s.status === 'won' || s.lossReason === 'moves', true, level.seed);
      if (s.status === 'won') assert.ok(verifyReplay(level, s.log), `${level.seed}: replay rejected`);
    }
  }
});

test('campaign levels 1-400 and samples up to 100000 are solvable', () => {
  const numbers = Array.from({ length: 400 }, (_, i) => i + 1);
  numbers.push(501, 777, 1000, 1001, 1500, 2500, 5000, 9999, 100000);
  for (const n of numbers) {
    const level = generateLevel(levelSpec(n));
    assertValid(level);
    assert.equal(level.shape, shapeFor(n));
    const s = playThrough(level);
    assert.equal(s.status, 'won', `level ${n}: ${s.lossReason}`);
    assert.equal(s.stars(), 3);
  }
});

test('adaptive variants, daily and weekly puzzles are solvable', () => {
  for (let n = 11; n < 200; n += 17) for (const adapt of [-1, 1]) assertValid(generateLevel(levelSpec(n, adapt)));
  for (let d = 1; d <= 40; d++) assertValid(generateLevel(dailySpec(`2027-01-${String((d % 28) + 1).padStart(2, '0')}`)));
  for (let w = 1; w <= 6; w++) for (let s = 0; s < WEEKLY_STAGES; s++) assertValid(generateLevel(weeklySpec(`2027-W0${w}`, s)));
});

test('a seed regenerates exactly the same level; different levels differ', () => {
  for (const n of [1, 37, 160, 640]) {
    const a = generateLevel(levelSpec(n));
    const b = generateLevel(specFromSeed(a.seed)!);
    assert.deepEqual(b, a);
  }
  const layouts = new Set<string>();
  for (let n = 1; n <= 200; n++) layouts.add(JSON.stringify(generateLevel(levelSpec(n)).arrows));
  assert.equal(layouts.size, 200);
  assert.equal(specFromSeed('v1:L:abc:0'), null);
  assert.equal(specFromSeed('v1:L:5:9'), null);
  assert.equal(specFromSeed('hack'), null);
});

test('difficulty rises with level', () => {
  const average = (from: number) => {
    let score = 0, arrows = 0, depth = 0;
    for (let n = from; n < from + 20; n++) {
      const m = generateLevel(levelSpec(n)).metrics;
      score += m.score; arrows += m.arrows; depth += m.depth;
    }
    return { score: score / 20, arrows: arrows / 20, depth: depth / 20 };
  };
  const bands = [1, 31, 101, 351, 1001].map(average);
  for (let i = 1; i < bands.length; i++) {
    assert.ok(bands[i].score > bands[i - 1].score, `score band ${i}: ${JSON.stringify(bands)}`);
  }
  assert.ok(bands[4].arrows > bands[0].arrows * 2.5);
  assert.ok(bands[4].depth > bands[0].depth * 2);
  assert.equal(category(10).name, 'Beginner');
  assert.equal(category(11).name, 'Easy');
  assert.equal(category(1001).name, 'Extreme');
  assert.deepEqual(mechanicsFor(12), ['locked']);
  assert.deepEqual(mechanicsFor(5), []);
});

test('greedy solver agrees with exhaustive backtracking', () => {
  const search = (level: Level, state: BoardState, seen: Set<string>): boolean => {
    if (state.escaped === level.arrows.length) return true;
    const key = state.removed.join('');
    if (seen.has(key)) return false;
    seen.add(key);
    return freeArrows(level, state).some((id) => {
      const next = cloneState(state);
      removeArrow(level, next, id);
      return search(level, next, seen);
    });
  };
  // Random (not necessarily solvable) tiny boards of one-cell arrows.
  let seed = 7;
  const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let unsolvable = 0;
  for (let i = 0; i < 400; i++) {
    const cells = new Set<number>();
    while (cells.size < 7) cells.add(rand(16));
    const level = {
      width: 4, height: 4, gates: [], obstacles: [], mechanics: [], mask: new Uint8Array(16).fill(1),
      arrows: [...cells].map((c, id) => ({ id, cells: [c], dir: rand(4), layer: 0 })),
    } as unknown as Level;
    const exact = search(level, createState(level), new Set());
    assert.equal(solve(level).solvable, exact);
    if (!exact) unsolvable++;
  }
  assert.ok(unsolvable > 20, 'sample should include unsolvable boards');
});

test('session: mistakes cost lives, undo restores, revive continues', () => {
  const level = generateLevel(levelSpec(40));
  const s = new Session(level);
  const blocked = level.arrows.find((a) => !checkArrow(level, s.state, a.id, 0).ok && !a.spinner)!;
  s.tap(blocked.id, 1);
  assert.equal(s.lives, 2);
  s.tap(blocked.id, 2);
  s.tap(blocked.id, 3);
  assert.equal(s.status, 'lost');
  s.revive();
  assert.equal(s.status, 'playing');
  assert.equal(s.lives, 1);
  const free = freeArrows(level, s.state)[0];
  const before = s.left;
  s.tap(free, 4);
  assert.equal(s.left, before - 1);
  s.undo();
  assert.equal(s.left, before);
  assert.equal(s.log.length, 0);
});

test('generation is fast enough for low-end phones', () => {
  const start = performance.now();
  for (let n = 2000; n < 2010; n++) generateLevel(levelSpec(n));
  const perLevel = (performance.now() - start) / 10;
  console.log(`  hardest levels: ${perLevel.toFixed(0)} ms each on this machine`);
  assert.ok(perLevel < 600);
});
