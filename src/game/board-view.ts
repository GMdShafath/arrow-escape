// Canvas renderer and input for the puzzle board.

import { DX, DY, type Dir, type Level } from '../engine/types.ts';
import { activeLayer, exitPath, obstacleCell } from '../engine/rules.ts';
import type { Session, TapResult } from '../engine/session.ts';
import type { Theme } from '../meta/catalog.ts';

export interface ViewStyle {
  theme: Theme;
  arrow: string;
  board: string;
  reducedMotion: boolean;
  highContrast: boolean;
}

interface Point { x: number; y: number }

type Anim =
  | { type: 'escape'; id: number; start: number; dur: number; dir: Dir }
  | { type: 'blocked'; id: number; blocker?: number; cell?: number; start: number; dur: number }
  | { type: 'appear'; id: number; start: number; dur: number }
  | { type: 'turn'; id: number; start: number; dur: number };

interface Ripple { x: number; y: number; start: number }

const PAD = 0.35; // board margin, in cells

export class BoardView {
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private session: Session;
  private style: ViewStyle;
  private elapsed: () => number;
  private onTap: (id: number) => void;
  private anims: Anim[] = [];
  private ripples: Ripple[] = [];
  private guides = false;
  private width = 0;
  private height = 0;
  private cell = 1;
  private zoom = 1;
  private pan = { x: 0, y: 0 };
  private angle = 0;
  private targetAngle = 0;
  private hintId: number | null = null;
  private revealed = new Set<number>();
  private frame = 0;
  /** Everything that is not moving, painted once and re-used on animation frames. */
  private still = document.createElement('canvas');
  private stillG = this.still.getContext('2d')!;
  private stale = true;
  private stillKey = '';
  private ratio = 1;
  private dead = false;
  private observer: ResizeObserver;
  private pointers = new Map<number, Point>();
  private gesture = { moved: false, startX: 0, startY: 0, distance: 0 };

  constructor(canvas: HTMLCanvasElement, session: Session, style: ViewStyle, elapsed: () => number, onTap: (id: number) => void) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d')!;
    this.session = session;
    this.style = style;
    this.elapsed = elapsed;
    this.onTap = onTap;
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.cancel);
    canvas.addEventListener('wheel', this.wheel, { passive: false });
    this.refreshReveals();
    this.syncRotation(true);
    const now = performance.now();
    if (!style.reducedMotion) {
      for (const a of this.level.arrows) {
        if (!session.state.removed[a.id]) this.anims.push({ type: 'appear', id: a.id, start: now + (a.id % 24) * 14, dur: 260 });
      }
    }
    this.resize();
  }

  private get level(): Level {
    return this.session.level;
  }

  destroy(): void {
    this.dead = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
  }

  setStyle(style: ViewStyle): void {
    this.style = style;
    this.draw();
  }

  setHint(id: number | null): void {
    this.hintId = id;
    this.draw();
  }

  /** Grid overlay that helps line up exit paths. */
  toggleGuides(): boolean {
    this.guides = !this.guides;
    this.draw();
    return this.guides;
  }

  resetZoom(): void {
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.draw();
  }

  /** Call after the session has applied a tap. */
  animate(result: TapResult, dirBefore?: Dir): void {
    const start = performance.now();
    const quick = this.style.reducedMotion;
    if (result.kind === 'escape') {
      this.anims = this.anims.filter((a) => a.id !== result.id);
      const length = this.level.arrows[result.id].cells.length;
      this.anims.push({ type: 'escape', id: result.id, start, dur: quick ? 120 : 340 + length * 18, dir: dirBefore! });
      this.refreshReveals();
      this.syncRotation();
    } else if (result.kind === 'blocked') {
      this.anims.push({ type: 'blocked', id: result.id, blocker: result.blocker, cell: result.cell, start, dur: quick ? 250 : 480 });
    } else if (result.kind === 'turn') {
      this.anims.push({ type: 'turn', id: result.id, start, dur: quick ? 1 : 180 });
    }
    if (this.hintId !== null && result.kind !== 'ignored' && result.kind !== 'blocked') this.hintId = null;
    this.draw();
  }

  /** Redraw after undo or revive. */
  sync(restored?: number): void {
    this.anims = this.anims.filter((a) => a.id !== restored);
    if (restored !== undefined) this.anims.push({ type: 'appear', id: restored, start: performance.now(), dur: 220 });
    this.hintId = null;
    this.refreshReveals();
    this.syncRotation();
    this.draw();
  }

  /** Page coordinates of an arrow's head, for the tutorial pointer and automated tests. */
  screenPosition(id: number): Point {
    const rect = this.canvas.getBoundingClientRect();
    const p = this.centre(this.level.arrows[id].cells[0]);
    const s = this.toScreen(p);
    return { x: rect.left + s.x, y: rect.top + s.y };
  }

  private refreshReveals(): void {
    const { width: w } = this.level;
    const gone = new Set<number>();
    for (const a of this.level.arrows) if (this.session.state.removed[a.id]) for (const c of a.cells) gone.add(c);
    this.revealed.clear();
    for (const a of this.level.arrows) {
      if (!a.hidden) continue;
      const near = a.cells.some((c) => gone.has(c - w) || gone.has(c + w) || (c % w > 0 && gone.has(c - 1)) || (c % w < w - 1 && gone.has(c + 1)));
      if (near) this.revealed.add(a.id);
    }
  }

  private syncRotation(immediate = false): void {
    const every = this.level.rotateEvery;
    this.targetAngle = every ? Math.floor(this.session.state.escaped / every) * (Math.PI / 2) : 0;
    if (immediate || this.style.reducedMotion) this.angle = this.targetAngle;
  }

  // ---- geometry ---------------------------------------------------------

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.max(1, Math.round(rect.width * ratio));
    this.canvas.height = Math.max(1, Math.round(rect.height * ratio));
    this.ratio = ratio;
    this.still.width = this.canvas.width;
    this.still.height = this.canvas.height;
    this.draw();
  }

  /** Cell size that fits the board at its current rotation. */
  private fit(): number {
    const w = this.level.width + PAD * 2;
    const h = this.level.height + PAD * 2;
    const c = Math.abs(Math.cos(this.angle));
    const s = Math.abs(Math.sin(this.angle));
    return Math.min(this.width / (w * c + h * s), this.height / (w * s + h * c), 64);
  }

  private centre(cell: number): Point {
    return { x: (cell % this.level.width) + 0.5, y: ((cell / this.level.width) | 0) + 0.5 };
  }

  private toScreen(p: Point): Point {
    const x = (p.x - this.level.width / 2) * this.cell * this.zoom;
    const y = (p.y - this.level.height / 2) * this.cell * this.zoom;
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    return { x: this.width / 2 + this.pan.x + x * c - y * s, y: this.height / 2 + this.pan.y + x * s + y * c };
  }

  private toBoard(p: Point): Point {
    const x = p.x - this.width / 2 - this.pan.x;
    const y = p.y - this.height / 2 - this.pan.y;
    const c = Math.cos(-this.angle);
    const s = Math.sin(-this.angle);
    const k = this.cell * this.zoom;
    return { x: (x * c - y * s) / k + this.level.width / 2, y: (x * s + y * c) / k + this.level.height / 2 };
  }

  /** The arrow under (or very near) a point. */
  private hit(p: Point): number | null {
    const layer = activeLayer(this.session.state);
    let best: number | null = null;
    // At least a fingertip (18px), however dense the board is.
    let bestDistance = Math.max(0.85, 18 / (this.cell * this.zoom));
    for (const a of this.level.arrows) {
      if (a.layer !== layer || this.session.state.removed[a.id]) continue;
      for (const c of a.cells) {
        const q = this.centre(c);
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        if (d < bestDistance) {
          bestDistance = d;
          best = a.id;
        }
      }
    }
    return best;
  }

  // ---- input ------------------------------------------------------------

  private local(e: PointerEvent | WheelEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private down = (e: PointerEvent) => {
    this.canvas.setPointerCapture?.(e.pointerId);
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 1) this.gesture = { moved: false, startX: p.x, startY: p.y, distance: 0 };
    else this.gesture.moved = true;
  };

  private move = (e: PointerEvent) => {
    const before = this.pointers.get(e.pointerId);
    if (!before) return;
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.gesture.distance) this.setZoom(this.zoom * (distance / this.gesture.distance), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      this.gesture.distance = distance;
      return;
    }
    if (Math.hypot(p.x - this.gesture.startX, p.y - this.gesture.startY) > 12) this.gesture.moved = true;
    if (this.gesture.moved && this.zoom > 1) {
      this.pan.x += p.x - before.x;
      this.pan.y += p.y - before.y;
      this.clampPan();
      this.draw();
    }
  };

  private up = (e: PointerEvent) => {
    const known = this.pointers.delete(e.pointerId);
    this.gesture.distance = 0;
    if (!known || this.pointers.size > 0 || this.gesture.moved) return;
    const at = this.toBoard(this.local(e));
    const id = this.hit(at);
    if (id === null) return;
    if (!this.style.reducedMotion) this.ripples.push({ x: at.x, y: at.y, start: performance.now() });
    this.onTap(id);
  };

  private cancel = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    this.gesture.distance = 0;
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    this.setZoom(this.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), this.local(e));
  };

  private setZoom(zoom: number, at: Point): void {
    const next = Math.max(1, Math.min(3, zoom));
    const k = next / this.zoom;
    this.pan.x = at.x - this.width / 2 - (at.x - this.width / 2 - this.pan.x) * k;
    this.pan.y = at.y - this.height / 2 - (at.y - this.height / 2 - this.pan.y) * k;
    this.zoom = next;
    this.clampPan();
    this.draw();
  }

  private clampPan(): void {
    const mx = (this.width * (this.zoom - 1)) / 2;
    const my = (this.height * (this.zoom - 1)) / 2;
    this.pan.x = Math.max(-mx, Math.min(mx, this.pan.x));
    this.pan.y = Math.max(-my, Math.min(my, this.pan.y));
  }

  // ---- drawing ----------------------------------------------------------

  /** Request a full repaint (something changed). */
  draw(): void {
    this.stale = true;
    this.schedule();
  }

  private schedule(): void {
    if (this.dead || this.frame) return;
    this.frame = requestAnimationFrame(this.render);
  }

  private boardTransform(g: CanvasRenderingContext2D): void {
    const k = this.cell * this.zoom;
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    g.translate(this.width / 2 + this.pan.x, this.height / 2 + this.pan.y);
    g.rotate(this.angle);
    g.scale(k, k);
    g.translate(-this.level.width / 2, -this.level.height / 2);
  }

  private render = (now: number) => {
    this.frame = 0;
    if (this.dead || this.width === 0) return;
    const rotating = Math.abs(this.targetAngle - this.angle) > 0.001;
    if (rotating) {
      this.angle += (this.targetAngle - this.angle) * 0.14;
      if (Math.abs(this.targetAngle - this.angle) < 0.002) this.angle = this.targetAngle;
    }
    this.cell = this.fit();
    this.anims = this.anims.filter((a) => now < a.start + a.dur);

    const g = this.g;
    const level = this.level;
    const state = this.session.state;
    const layer = activeLayer(state);
    const moving = new Set<number>();
    if (this.hintId !== null) moving.add(this.hintId);
    for (const anim of this.anims) {
      moving.add(anim.id);
      if (anim.type === 'blocked' && anim.blocker !== undefined) moving.add(anim.blocker);
    }

    const key = [...moving].join();
    if (this.stale || rotating || key !== this.stillKey) {
      this.stale = false;
      this.stillKey = key;
      this.g = this.stillG;
      this.g.setTransform(1, 0, 0, 1, 0, 0);
      this.g.clearRect(0, 0, this.still.width, this.still.height);
      this.boardTransform(this.g);
      this.drawBoard();
      this.drawFixtures();
      if (layer === 0) {
        for (const a of level.arrows) if (a.layer === 1 && !state.removed[a.id]) this.drawArrow(a.id, now, true);
      }
      for (const a of level.arrows) if (a.layer === layer && !state.removed[a.id] && !moving.has(a.id)) this.drawArrow(a.id, now, false);
      this.g = g;
    }

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.still.width && this.still.height) g.drawImage(this.still, 0, 0);
    this.boardTransform(g);
    for (const id of moving) if (level.arrows[id].layer === layer && !state.removed[id]) this.drawArrow(id, now, false);
    for (const anim of this.anims) if (anim.type === 'escape') this.drawEscape(anim, now);
    this.drawBlocks();
    this.drawRipples(now);

    if (this.ripples.length > 0 || this.anims.length > 0 || this.hintId !== null || rotating || level.obstacles.length > 0) this.schedule();
  };

  private drawBoard(): void {
    const { g, level, style } = this;
    const t = style.theme;
    const state = this.session.state;
    const ink = t.light ? '30,35,80' : '255,255,255';
    // Dark themes keep a soft silhouette; on paper the arrows themselves draw the shape.
    if (t.board !== t.bg) {
      g.fillStyle = t.board;
      g.beginPath();
      for (let i = 0; i < level.mask.length; i++) {
        if (!level.mask[i]) continue;
        g.roundRect((i % level.width) - 0.18, ((i / level.width) | 0) - 0.18, 1.36, 1.36, 0.45);
      }
      g.fill('nonzero');
    }
    g.lineWidth = this.px(1);
    for (let i = 0; i < level.mask.length; i++) {
      if (!level.mask[i]) continue;
      const x = i % level.width;
      const y = (i / level.width) | 0;
      if (this.guides || style.board === 'grid') {
        g.strokeStyle = `rgba(${ink},0.11)`;
        g.strokeRect(x, y, 1, 1);
      }
      if (style.board === 'tiles' && (x + y) % 2 === 0) {
        g.fillStyle = `rgba(${ink},0.05)`;
        g.fillRect(x, y, 1, 1);
      }
      // A dot remembers where an arrow used to be.
      if (style.board !== 'clean' && !state.occupancy[0][i] && !state.occupancy[1][i]) {
        g.fillStyle = `rgba(${ink},0.22)`;
        g.beginPath();
        g.arc(x + 0.5, y + 0.5, Math.max(0.08, this.px(1.6)), 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  /** A length given in screen pixels, expressed in cells. */
  private px(pixels: number): number {
    return pixels / (this.cell * this.zoom);
  }

  private drawRipples(now: number): void {
    const g = this.g;
    this.ripples = this.ripples.filter((r) => now - r.start < 420);
    for (const r of this.ripples) {
      const t = Math.max(0, (now - r.start) / 420);
      g.save();
      g.strokeStyle = g.fillStyle = this.style.theme.accent;
      g.lineWidth = this.px(3);
      g.globalAlpha = (1 - t) * 0.7;
      g.beginPath();
      g.arc(r.x, r.y, this.px(8 + t * 22), 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = (1 - t) * 0.25;
      g.fill();
      g.restore();
    }
  }

  private drawFixtures(): void {
    const { g, level, style } = this;
    for (const gate of level.gates) {
      const p = this.centre(gate.cell);
      g.save();
      g.translate(p.x, p.y);
      g.rotate((gate.dir * Math.PI) / 2);
      g.fillStyle = style.theme.accent2;
      g.globalAlpha = 0.22;
      g.beginPath();
      g.roundRect(-0.46, -0.46, 0.92, 0.92, 0.18);
      g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = style.theme.accent2;
      g.lineWidth = 0.09;
      g.lineCap = 'round';
      for (const y of [-0.12, 0.18]) {
        g.beginPath();
        g.moveTo(-0.22, y + 0.08);
        g.lineTo(0, y - 0.14);
        g.lineTo(0.22, y + 0.08);
        g.stroke();
      }
      g.restore();
    }
    g.strokeStyle = style.theme.muted;
    g.globalAlpha = 0.5;
    g.lineWidth = 0.1;
    g.setLineDash([0.12, 0.2]);
    for (const o of level.obstacles) {
      const a = this.centre(o.track[0]);
      const b = this.centre(o.track[o.track.length - 1]);
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
    }
    g.setLineDash([]);
    g.globalAlpha = 1;
  }

  private drawBlocks(): void {
    const { g, level, style } = this;
    const time = this.elapsed();
    for (const o of level.obstacles) {
      // Drawn exactly on the cell the rules use, with a quick slide into it.
      const cell = obstacleCell(o, time);
      const previous = obstacleCell(o, time - o.periodMs);
      const slide = style.reducedMotion ? 1 : Math.min(1, (time % o.periodMs) / 140);
      const a = this.centre(previous);
      const b = this.centre(cell);
      const x = a.x + (b.x - a.x) * slide;
      const y = a.y + (b.y - a.y) * slide;
      g.fillStyle = style.theme.text;
      g.beginPath();
      g.roundRect(x - 0.4, y - 0.4, 0.8, 0.8, 0.2);
      g.fill();
      g.fillStyle = style.theme.board;
      g.beginPath();
      g.roundRect(x - 0.18, y - 0.18, 0.36, 0.36, 0.08);
      g.fill();
    }
  }

  private colour(id: number): string {
    const palette = this.style.theme.arrow;
    if (this.style.highContrast) return this.style.theme.light ? '#000000' : '#ffffff';
    return palette[(id * 5 + 3) % palette.length];
  }

  /** Centre line of an arrow from tail to head. */
  private spine(id: number): Point[] {
    const a = this.level.arrows[id];
    const dir = this.session.state.dirs[id];
    const points = a.cells.map((c) => this.centre(c)).reverse();
    const head = points[points.length - 1];
    if (points.length === 1) {
      return [{ x: head.x - DX[dir] * 0.3, y: head.y - DY[dir] * 0.3 }, { x: head.x + DX[dir] * 0.12, y: head.y + DY[dir] * 0.12 }];
    }
    return points;
  }

  private stroke(points: Point[], colour: string, dir: Dir, hideHead: boolean): void {
    const { g, style } = this;
    const width = Math.max(style.arrow === 'chunky' ? 0.24 : 0.13, this.px(2.2));
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = colour;
    g.fillStyle = colour;
    const path = () => {
      g.beginPath();
      g.moveTo(points[0].x, points[0].y);
      // Softly rounded corners. Radius 0 on straight runs, so this is safe for every point.
      for (let i = 1; i < points.length - 1; i++) g.arcTo(points[i].x, points[i].y, points[i + 1].x, points[i + 1].y, 0.2);
      g.lineTo(points[points.length - 1].x, points[points.length - 1].y);
    };
    if (style.arrow === 'neon') {
      g.save();
      g.globalAlpha *= 0.28;
      g.lineWidth = width * 2.8;
      path();
      g.stroke();
      g.restore();
    }
    g.lineWidth = width;
    path();
    g.stroke();
    if (style.arrow === 'stitch') {
      g.save();
      g.strokeStyle = style.theme.bg;
      g.lineWidth = width * 0.4;
      g.setLineDash([0.14, 0.14]);
      path();
      g.stroke();
      g.restore();
    }
    const head = points[points.length - 1];
    if (hideHead) {
      for (const p of [points[0], head]) this.badge(p, '?', colour, style.theme.bg);
      return;
    }
    const size = Math.max(style.arrow === 'chunky' ? 0.36 : 0.27, this.px(5));
    g.save();
    g.translate(head.x, head.y);
    g.rotate((dir * Math.PI) / 2);
    g.beginPath();
    g.moveTo(0, -size);
    g.lineTo(size * 0.9, size * 0.6);
    g.lineTo(-size * 0.9, size * 0.6);
    g.closePath();
    g.fill();
    g.restore();
  }

  private label(text: string, p: Point, size: number, colour: string): void {
    const g = this.g;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(-this.angle);
    g.scale(size / 20, size / 20);
    g.fillStyle = colour;
    g.font = 'bold 20px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 0, 1);
    g.restore();
  }

  private badge(p: Point, text: string, background: string, colour: string): void {
    const g = this.g;
    g.fillStyle = background;
    g.beginPath();
    const r = Math.max(0.31, this.px(7.5));
    g.arc(p.x, p.y, r, 0, Math.PI * 2);
    g.fill();
    this.label(text, p, r * 1.25, colour);
  }

  private icon(p: Point, kind: 'lock' | 'key'): void {
    const g = this.g;
    const t = this.style.theme;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(-this.angle);
    const grow = Math.max(1, this.px(8) / 0.33);
    g.scale(grow, grow);
    g.fillStyle = kind === 'lock' ? '#475569' : '#f59e0b';
    g.beginPath();
    g.arc(0, 0, 0.33, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = g.fillStyle = t.light ? '#ffffff' : '#fff7e6';
    g.lineWidth = 0.065;
    g.lineCap = 'round';
    g.beginPath();
    if (kind === 'lock') {
      g.arc(0, -0.05, 0.1, Math.PI, 0);
      g.stroke();
      g.fillRect(-0.15, -0.04, 0.3, 0.21);
    } else {
      g.arc(-0.09, 0, 0.09, 0, Math.PI * 2);
      g.moveTo(0, 0);
      g.lineTo(0.2, 0);
      g.moveTo(0.14, 0);
      g.lineTo(0.14, 0.1);
      g.stroke();
    }
    g.restore();
  }

  private drawArrow(id: number, now: number, dim: boolean): void {
    const { g, level, session, style } = this;
    const a = level.arrows[id];
    const dir = session.state.dirs[id];
    let points = this.spine(id);
    let colour = this.colour(id);
    const frozen = a.frozen !== undefined && session.state.escaped < a.frozen;
    const locked = a.lockedBy !== undefined && !session.state.removed[a.lockedBy];
    if (frozen) colour = '#a5e8ff';
    if (locked) colour = '#8b93a7';

    g.save();
    if (dim) g.globalAlpha = 0.18;
    let offset = { x: 0, y: 0 };
    let turn = 0;
    for (const anim of this.anims) {
      const t = Math.max(0, Math.min(1, (now - anim.start) / anim.dur));
      if (anim.type === 'appear' && anim.id === id) g.globalAlpha *= t;
      if (anim.type === 'blocked') {
        if (anim.id === id) {
          colour = '#ff4d5e';
          // Lunge toward the obstruction, then spring back.
          const distance = Math.sin(Math.min(1, t * 2) * Math.PI) * 0.32 + (t > 0.5 ? Math.sin(t * 38) * 0.05 * (1 - t) : 0);
          offset = { x: DX[dir] * distance, y: DY[dir] * distance };
        } else if (anim.blocker === id && Math.floor(t * 6) % 2 === 0) colour = '#ff4d5e';
      }
      if (anim.type === 'turn' && anim.id === id) turn = -(1 - t) * (Math.PI / 2);
    }
    points = points.map((p) => ({ x: p.x + offset.x, y: p.y + offset.y }));
    if (turn) {
      const c = this.centre(a.cells[0]);
      g.translate(c.x, c.y);
      g.rotate(turn);
      g.translate(-c.x, -c.y);
    }
    if (this.hintId === id) {
      const pulse = 0.5 + Math.sin(now / 160) * 0.5;
      colour = style.theme.accent;
      g.save();
      g.strokeStyle = colour;
      g.globalAlpha = 0.14 + pulse * 0.2;
      g.lineWidth = 0.5 + pulse * 0.2;
      g.lineCap = g.lineJoin = 'round';
      g.beginPath();
      points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.stroke();
      g.restore();
    }
    const concealed = !!a.hidden && !this.revealed.has(id);
    this.stroke(points, colour, dir, concealed);

    if (!dim) {
      const tail = points[0];
      if (a.spinner) {
        const c = this.centre(a.cells[0]);
        g.strokeStyle = colour;
        g.lineWidth = 0.06;
        g.setLineDash([0.45, 0.25]);
        g.beginPath();
        g.arc(c.x, c.y, 0.47, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
      if (frozen) this.badge(tail, String(a.frozen! - session.state.escaped), '#0369a1', '#ffffff');
      else if (locked) this.icon(tail, 'lock');
      else if (a.chain !== undefined) this.badge(tail, String(a.chain), style.theme.text, style.theme.board);
      if (a.isKey) this.icon(a.cells.length > 1 ? points[Math.floor((points.length - 1) / 2)] : tail, 'key');
    }
    g.restore();
  }

  private drawEscape(anim: Extract<Anim, { type: 'escape' }>, now: number): void {
    const { g, level } = this;
    const a = level.arrows[anim.id];
    const body = this.spine(anim.id);
    const head = a.cells[0];
    const steps = exitPath(level, head, anim.dir).length + Math.max(level.width, level.height);
    const front = body[body.length - 1];
    const track = [...body, { x: front.x + DX[anim.dir] * steps, y: front.y + DY[anim.dir] * steps }];
    // Slide the body along its own path and out along the exit direction.
    const lengths = track.slice(1).map((p, i) => Math.hypot(p.x - track[i].x, p.y - track[i].y));
    const bodyLength = lengths.slice(0, -1).reduce((s, l) => s + l, 0);
    const t = Math.max(0, Math.min(1, (now - anim.start) / anim.dur));
    const travelled = t * t * (bodyLength + exitPath(level, head, anim.dir).length + 3);
    const at = (d: number): Point => {
      let i = 0;
      while (i < lengths.length - 1 && d > lengths[i]) d -= lengths[i++];
      const f = lengths[i] ? d / lengths[i] : 0;
      return { x: track[i].x + (track[i + 1].x - track[i].x) * f, y: track[i].y + (track[i + 1].y - track[i].y) * f };
    };
    const points = [at(travelled)];
    let walked = 0;
    for (let i = 0; i < track.length - 1; i++) {
      walked += lengths[i];
      if (walked > travelled && walked < travelled + bodyLength) points.push(track[i + 1]);
    }
    points.push(at(travelled + bodyLength));
    g.save();
    g.globalAlpha = 1 - t * t * t;
    this.stroke(points, this.style.theme.accent, anim.dir, false);
    g.restore();
  }
}
