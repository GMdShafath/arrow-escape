/** 0 = up, 1 = right, 2 = down, 3 = left (clockwise). */
export type Dir = 0 | 1 | 2 | 3;

export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;

export type ShapeName =
  | 'square' | 'rectangle' | 'triangle' | 'diamond' | 'circle' | 'hexagon'
  | 'pentagon' | 'heart' | 'star' | 'cross' | 'spiral' | 'irregular' | 'combined';

export type Mechanic =
  | 'locked' | 'frozen' | 'limited' | 'hidden' | 'chain' | 'gate'
  | 'spinner' | 'timed' | 'obstacle' | 'rotating' | 'layers';

export interface Arrow {
  id: number;
  /** Cell indices (y * width + x), head first. */
  cells: number[];
  /** Direction the arrow escapes in. For spinners, the starting direction. */
  dir: Dir;
  /** 0 = top layer (active first), 1 = bottom layer. */
  layer: 0 | 1;
  /** Arrow that must escape first (it carries the key). */
  lockedBy?: number;
  /** Carries a key for some locked arrow. */
  isKey?: boolean;
  /** Thaws after this many arrows have escaped. */
  frozen?: number;
  /** Numbered arrows leave in ascending order, starting at 1. */
  chain?: number;
  /** Direction is concealed until a neighbouring arrow escapes. */
  hidden?: boolean;
  /** One-cell arrow that turns clockwise when tapped while blocked. */
  spinner?: boolean;
}

export interface Gate {
  cell: number;
  /** Only arrows travelling in this direction may pass. */
  dir: Dir;
}

export interface Obstacle {
  /** Straight run of cells the block slides back and forth along. */
  track: number[];
  periodMs: number;
}

export interface Metrics {
  arrows: number;
  initiallyFree: number;
  blocked: number;
  dependencies: number;
  /** Number of "waves" needed to clear the board: the longest forced sequence. */
  depth: number;
  /** Waves in which only one arrow can move. */
  critical: number;
  score: number;
}

export interface Level {
  seed: string;
  number: number;
  width: number;
  height: number;
  shape: ShapeName;
  /** 1 where the cell is part of the board. */
  mask: Uint8Array;
  arrows: Arrow[];
  gates: Gate[];
  obstacles: Obstacle[];
  mechanics: Mechanic[];
  lives: number;
  moveLimit?: number;
  timeLimitSec?: number;
  /** Board turns 90 degrees after this many escapes (display only). */
  rotateEvery?: number;
  metrics: Metrics;
}

export interface LevelSpec {
  seed: string;
  number: number;
  shape: ShapeName;
  width: number;
  height: number;
  minLen: number;
  maxLen: number;
  /** 0..1, how strongly arrow bodies are steered across other arrows' exit paths. */
  depBias: number;
  /** Candidate layouts generated; the hardest is kept. */
  candidates: number;
  mechanics: Mechanic[];
}
