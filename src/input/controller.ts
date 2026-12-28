import { CONFIG, type UnitType } from '../config';
import type { Camera } from '../render/camera';
import type { Command } from '../sim/world';
import type { Box, Intent } from './gestures';

/** A unit as last drawn. Picking uses this, so you hit what you saw rather than where the unit is by now. */
export interface ViewUnit {
  id: number;
  owner: number;
  type: UnitType;
  x: number;
  y: number;
  heading: number;
  hp: number;
  waiting: boolean;
  drowning: boolean;
}

const C = CONFIG.controls;

/** Turns intents into selection changes, camera moves and commands. Never edits the world itself. */
export class Controller {
  readonly selection = new Set<number>();
  box: Box | null = null;
  /** Units inside the box right now, shown live because the finger hides one corner of it. */
  boxed: ViewUnit[] = [];
  /** The last order given, for the renderer to confirm. An attack marker follows its target. */
  marker: { x: number; y: number; t: number; targetId: number | null } | null = null;

  private glide = { vx: 0, vy: 0 };
  private lastPick: { x: number; y: number; t: number; type: UnitType } | null = null;

  constructor(
    readonly player: number,
    private readonly camera: Camera,
    private readonly view: () => readonly ViewUnit[],
    private readonly issue: (command: Command) => void,
    private readonly buzz: () => void = () => {},
  ) {}

  handle(intent: Intent): void {
    switch (intent.kind) {
      case 'tap':
        return this.tap(intent.x, intent.y, intent.t);
      case 'panStart':
        this.stopGlide();
        return;
      case 'pan':
        return this.camera.pan(intent.dx, intent.dy);
      case 'panEnd':
        if (Math.hypot(intent.vx, intent.vy) >= C.glideMinPxPerMs) this.glide = { vx: intent.vx, vy: intent.vy };
        return;
      case 'pinch':
        this.camera.pan(intent.dx, intent.dy);
        return this.camera.zoomAt(intent.x, intent.y, intent.scale);
      case 'boxArmed':
        return this.buzz();
      case 'boxMove':
        this.box = intent.box;
        this.boxed = this.unitsIn(intent.box);
        return;
      case 'boxEnd': {
        const caught = this.unitsIn(intent.box);
        // An empty box is nearly always a miss, so it doesn't cost you the selection you had.
        if (caught.length > 0) this.select(caught);
        this.clearBox();
        return;
      }
      case 'boxCancel':
        return this.clearBox();
    }
  }

  /** Forget units that have been lost. */
  prune(): void {
    if (this.selection.size === 0) return;
    const alive = new Set(this.view().map((unit) => unit.id));
    for (const id of this.selection) if (!alive.has(id)) this.selection.delete(id);
  }

  /** Keep a flicked map gliding. `dt` is milliseconds. */
  update(dt: number): void {
    if (this.glide.vx === 0 && this.glide.vy === 0) return;
    this.camera.pan(this.glide.vx * dt, this.glide.vy * dt);
    const keep = Math.exp(-dt / C.glideMs);
    this.glide.vx *= keep;
    this.glide.vy *= keep;
    if (Math.hypot(this.glide.vx, this.glide.vy) < 0.02) this.stopGlide();
  }

  stopGlide(): void {
    this.glide = { vx: 0, vy: 0 };
  }

  clearSelection(): void {
    this.selection.clear();
    this.lastPick = null;
  }

  private tap(x: number, y: number, t: number): void {
    const last = this.lastPick;
    this.lastPick = null;
    // The second tap needn't hit anything: the unit may have moved on since the first.
    if (last && t - last.t <= C.doubleTapMs && Math.hypot(x - last.x, y - last.y) <= C.doubleTapPx) {
      this.select(this.mine().filter((unit) => unit.type === last.type && this.onScreen(unit)));
      return;
    }

    const unit = this.pick(x, y);
    if (unit && unit.owner !== this.player) {
      this.issue({ kind: 'attack', player: this.player, unitIds: [...this.selection], targetId: unit.id });
      this.marker = { x: unit.x, y: unit.y, t, targetId: unit.id };
      return;
    }
    if (unit) {
      this.select([unit]);
      this.lastPick = { x, y, t, type: unit.type };
      return;
    }

    if (this.selection.size === 0) return;
    const worldX = this.camera.toWorldX(x);
    const worldY = this.camera.toWorldY(y);
    this.issue({ kind: 'move', player: this.player, unitIds: [...this.selection], x: worldX, y: worldY });
    this.marker = { x: worldX, y: worldY, t, targetId: null };
  }

  /**
   * The best unit under a finger: whichever has its edge nearest the touch, within reach.
   * Enemies only count when you have someone to send at them.
   */
  private pick(x: number, y: number): ViewUnit | null {
    let best: ViewUnit | null = null;
    let bestGap = Infinity;
    for (const unit of this.view()) {
      if (unit.owner !== this.player && this.selection.size === 0) continue;
      const radius = CONFIG.units[unit.type].radius * this.camera.zoom;
      const reach = this.selection.has(unit.id)
        ? radius + C.selectedReachPx
        : Math.max(radius, C.touchTargetPx / 2);
      const distance = Math.hypot(this.camera.toScreenX(unit.x) - x, this.camera.toScreenY(unit.y) - y);
      if (distance <= reach && distance - radius < bestGap) {
        best = unit;
        bestGap = distance - radius;
      }
    }
    return best;
  }

  /** Touching the box is enough. Requiring a unit to be fully inside makes boxes miss. */
  private unitsIn(box: Box): ViewUnit[] {
    const left = Math.min(box.startX, box.x);
    const right = Math.max(box.startX, box.x);
    const top = Math.min(box.startY, box.y);
    const bottom = Math.max(box.startY, box.y);
    return this.mine().filter((unit) => {
      const x = this.camera.toScreenX(unit.x);
      const y = this.camera.toScreenY(unit.y);
      const dx = x - Math.min(right, Math.max(left, x));
      const dy = y - Math.min(bottom, Math.max(top, y));
      return Math.hypot(dx, dy) <= CONFIG.units[unit.type].radius * this.camera.zoom;
    });
  }

  private mine(): ViewUnit[] {
    return this.view().filter((unit) => unit.owner === this.player);
  }

  private onScreen(unit: ViewUnit): boolean {
    const x = this.camera.toScreenX(unit.x);
    const y = this.camera.toScreenY(unit.y);
    return x >= 0 && y >= 0 && x <= this.camera.width && y <= this.camera.height;
  }

  private select(units: readonly ViewUnit[]): void {
    this.selection.clear();
    for (const unit of units) this.selection.add(unit.id);
  }

  private clearBox(): void {
    this.box = null;
    this.boxed = [];
  }
}
