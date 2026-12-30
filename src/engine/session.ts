// One play-through of a level: moves, lives, limits, undo and scoring.

import type { BlockReason, BoardState } from './rules.ts';
import { checkArrow, createState, remaining, removeArrow, restoreArrow } from './rules.ts';
import type { Dir, Level } from './types.ts';

/** [arrow id, ms since start] for every tap that changed the board. */
export type Move = [number, number];

export type TapResult =
  | { kind: 'escape'; id: number }
  | { kind: 'turn'; id: number; dir: Dir }
  | { kind: 'blocked'; id: number; reason: BlockReason; blocker?: number; cell?: number }
  | { kind: 'ignored' };

export type Status = 'playing' | 'won' | 'lost';
export type LossReason = 'lives' | 'moves' | 'time';

interface Undo { id: number; turned?: Dir }

export class Session {
  readonly level: Level;
  state: BoardState;
  lives: number;
  movesUsed = 0;
  mistakes = 0;
  hints = 0;
  status: Status = 'playing';
  lossReason?: LossReason;
  log: Move[] = [];
  bonusMoves = 0;
  bonusSec = 0;
  private history: Undo[] = [];

  constructor(level: Level) {
    this.level = level;
    this.state = createState(level);
    this.lives = level.lives;
  }

  get left(): number {
    return remaining(this.state);
  }

  get movesLeft(): number | undefined {
    return this.level.moveLimit === undefined ? undefined : this.level.moveLimit + this.bonusMoves - this.movesUsed;
  }

  secondsLeft(elapsedMs: number): number | undefined {
    if (this.level.timeLimitSec === undefined) return undefined;
    return Math.max(0, this.level.timeLimitSec + this.bonusSec - elapsedMs / 1000);
  }

  tap(id: number, elapsedMs: number): TapResult {
    if (this.status !== 'playing' || this.state.removed[id]) return { kind: 'ignored' };
    const arrow = this.level.arrows[id];
    const time = Math.round(elapsedMs);
    const check = checkArrow(this.level, this.state, id, time);
    if (check.reason === 'layer') return { kind: 'ignored' };
    this.movesUsed++;
    let result: TapResult;
    if (check.ok) {
      this.history.push({ id });
      removeArrow(this.level, this.state, id);
      this.log.push([id, time]);
      result = { kind: 'escape', id };
    } else if (arrow.spinner && (check.reason === 'arrow' || check.reason === 'gate' || check.reason === 'obstacle')) {
      this.history.push({ id, turned: this.state.dirs[id] });
      this.state.dirs[id] = ((this.state.dirs[id] + 1) % 4) as Dir;
      this.log.push([id, time]);
      result = { kind: 'turn', id, dir: this.state.dirs[id] };
    } else {
      this.mistakes++;
      this.lives--;
      result = { kind: 'blocked', id, reason: check.reason!, blocker: check.blocker, cell: check.cell };
    }
    this.settle();
    return result;
  }

  private settle(): void {
    if (this.left === 0) this.status = 'won';
    else if (this.lives <= 0) this.lose('lives');
    else if (this.movesLeft !== undefined && this.movesLeft <= 0) this.lose('moves');
  }

  lose(reason: LossReason): void {
    if (this.status !== 'playing') return;
    this.status = 'lost';
    this.lossReason = reason;
  }

  /** Second chance after failing (rewarded ad or coins). */
  revive(elapsedMs = 0): void {
    if (this.status !== 'lost') return;
    if (this.lossReason === 'lives') this.lives = 1;
    if (this.lossReason === 'moves') this.bonusMoves += 5;
    if (this.lossReason === 'time') this.bonusSec += Math.max(0, elapsedMs / 1000 - this.level.timeLimitSec! - this.bonusSec) + 30;
    // A revive can follow two exhausted limits at once.
    if (this.lives <= 0) this.lives = 1;
    if (this.movesLeft !== undefined && this.movesLeft <= 0) this.bonusMoves += 5;
    this.status = 'playing';
    this.lossReason = undefined;
  }

  get canUndo(): boolean {
    return this.status === 'playing' && this.history.length > 0;
  }

  /** Takes back the last escape or turn (and the move it cost). Lost hearts stay lost. */
  undo(): { id: number; restored: boolean } | null {
    if (!this.canUndo) return null;
    const last = this.history.pop()!;
    this.log.pop();
    this.movesUsed--;
    if (last.turned !== undefined) {
      this.state.dirs[last.id] = last.turned;
      return { id: last.id, restored: false };
    }
    restoreArrow(this.level, this.state, last.id);
    return { id: last.id, restored: true };
  }

  stars(): 1 | 2 | 3 {
    if (this.mistakes === 0 && this.hints === 0) return 3;
    return this.mistakes <= 1 ? 2 : 1;
  }
}

/**
 * Re-plays a submitted move log against a freshly generated level.
 * Returns true only if every move was legal and the board ends empty.
 */
export function verifyReplay(level: Level, log: Move[]): boolean {
  if (!Array.isArray(log) || log.length < level.arrows.length || log.length > level.arrows.length * 5) return false;
  const session = new Session(level);
  let last = 0;
  for (const move of log) {
    if (!Array.isArray(move) || move.length !== 2) return false;
    const [id, time] = move;
    if (!Number.isInteger(id) || id < 0 || id >= level.arrows.length) return false;
    if (!Number.isFinite(time) || time < last) return false;
    last = time;
    // Lives and limits are the client's concern (revives are allowed); legality is not.
    session.lives = 3;
    session.bonusMoves = level.arrows.length * 10;
    const result = session.tap(id, time);
    if (result.kind !== 'escape' && result.kind !== 'turn') return false;
  }
  return session.left === 0;
}
