import { CONFIG, type BuildingType, type UnitType } from '../config';
import type { Camera } from '../render/camera';
import { gapTo, middleOf } from '../sim/footprint';
import type { Building, Command, Point, Wreck } from '../sim/world';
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
  laden: boolean;
}

export interface View {
  units: readonly ViewUnit[];
  buildings: readonly Building[];
  wrecks: readonly Wreck[];
}

/** Something your finger landed on. */
type Hit = { kind: 'unit'; unit: ViewUnit } | { kind: 'building'; building: Building } | { kind: 'wreck'; wreck: Wreck };

/** What the controller needs from the game around it. */
export interface Surroundings {
  view(): View;
  issue(command: Command): void;
  /** The closest place a building is allowed to go. */
  site(type: BuildingType, near: Point): { left: number; top: number } | null;
  /** Would a flood come between this wreck and the player's Base? */
  cutOff(wreck: Wreck): boolean;
  /** Tell the player something in a few words. */
  say(text: string): void;
  buzz(): void;
  /** Some of the player's units were just selected. */
  picked(): void;
}

const C = CONFIG.controls;

/** Turns intents into selection changes, camera moves and commands. Never edits the world itself. */
export class Controller {
  readonly selection = new Set<number>();
  box: Box | null = null;
  /** Units inside the box right now, shown live because the finger hides one corner of it. */
  boxed: ViewUnit[] = [];
  /** The last order given, for the renderer to confirm. A marker on a unit follows it. */
  marker: { x: number; y: number; t: number; unitId: number | null; hostile: boolean } | null = null;
  /** The building being positioned, if any. It only ever sits where it's allowed to go. */
  plan: { type: BuildingType; left: number; top: number } | null = null;

  private glide = { vx: 0, vy: 0 };
  private lastPick: { x: number; y: number; t: number; type: UnitType } | null = null;
  /** Where on the map the finger is holding the plan by its middle. Null when it isn't being dragged. */
  private grip: Point | null = null;

  constructor(
    readonly player: number,
    private readonly camera: Camera,
    private readonly around: Surroundings,
  ) {}

  handle(intent: Intent): void {
    switch (intent.kind) {
      case 'tap':
        return this.tap(intent.x, intent.y, intent.t);
      case 'panStart':
        this.stopGlide();
        this.grip = this.gripAt(intent.x, intent.y);
        return;
      case 'pan':
        if (!this.grip) return this.camera.pan(intent.dx, intent.dy);
        this.grip = { x: this.grip.x + intent.dx / this.camera.zoom, y: this.grip.y + intent.dy / this.camera.zoom };
        return this.movePlan(this.grip);
      case 'panEnd':
        if (this.grip) {
          this.grip = null;
          return;
        }
        if (Math.hypot(intent.vx, intent.vy) >= C.glideMinPxPerMs) this.glide = { vx: intent.vx, vy: intent.vy };
        return;
      case 'pinch':
        this.camera.pan(intent.dx, intent.dy);
        return this.camera.zoomAt(intent.x, intent.y, intent.scale);
      case 'boxArmed':
        this.grip = null;
        return this.around.buzz();
      case 'boxMove':
        if (this.plan) return this.dragPlan(intent.box);
        this.box = intent.box;
        this.boxed = this.unitsIn(intent.box);
        return;
      case 'boxEnd': {
        this.grip = null;
        if (this.plan) return;
        const caught = this.unitsIn(intent.box);
        // An empty box is nearly always a miss, so it doesn't cost you the selection you had.
        if (caught.length > 0) this.select(caught);
        this.clearBox();
        return;
      }
      case 'boxCancel':
        this.grip = null;
        return this.clearBox();
    }
  }

  // --- Positioning a building --------------------------------------------------------------------

  /** Start with the best allowed place near the middle of the screen, so accepting it takes one more tap. */
  startPlan(type: BuildingType): void {
    const site = this.around.site(type, this.camera);
    if (!site) return this.around.say('No room for that near your buildings');
    this.clearBox();
    this.stopGlide();
    this.plan = { type, ...site };
    const { size } = CONFIG.buildings[type];
    const margin = 90;
    const x = this.camera.toScreenX(site.left + size / 2);
    const y = this.camera.toScreenY(site.top + size / 2);
    const shown = x > margin && y > margin && x < this.camera.width - margin && y < this.camera.height - margin;
    if (!shown) this.camera.centreOn(site.left + size / 2, site.top + size / 2);
  }

  confirmPlan(): void {
    if (this.plan) this.around.issue({ kind: 'build', player: this.player, ...this.plan });
    this.cancelPlan();
  }

  cancelPlan(): void {
    this.plan = null;
    this.grip = null;
  }

  /** Move the plan to the allowed place closest to this one. */
  private movePlan(near: Point): void {
    const site = this.plan && this.around.site(this.plan.type, near);
    if (site) this.plan = { type: this.plan!.type, ...site };
  }

  /** The middle of the plan, if a finger at this point on the screen is on it. */
  private gripAt(x: number, y: number): Point | null {
    if (!this.plan) return null;
    const { size } = CONFIG.buildings[this.plan.type];
    const footprint = { left: this.plan.left, top: this.plan.top, width: size, height: size };
    const touch = { x: this.camera.toWorldX(x), y: this.camera.toWorldY(y) };
    return gapTo(footprint, touch) * this.camera.zoom <= C.touchTargetPx / 2 ? middleOf(footprint) : null;
  }

  /** Someone who pressed and paused before dragging means the same as someone who didn't. */
  private dragPlan({ startX, startY, x, y }: Box): void {
    this.grip ??= this.gripAt(startX, startY);
    if (!this.grip) return;
    this.movePlan({ x: this.grip.x + (x - startX) / this.camera.zoom, y: this.grip.y + (y - startY) / this.camera.zoom });
  }

  // --- Selecting and ordering --------------------------------------------------------------------

  /** Forget units that have been lost. */
  prune(): void {
    if (this.selection.size === 0) return;
    const alive = new Set(this.around.view().units.map((unit) => unit.id));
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
    const spot = { x: this.camera.toWorldX(x), y: this.camera.toWorldY(y) };
    if (this.plan) return this.movePlan(spot);

    const last = this.lastPick;
    this.lastPick = null;
    // The second tap needn't hit anything: the unit may have moved on since the first.
    if (last && t - last.t <= C.doubleTapMs && Math.hypot(x - last.x, y - last.y) <= C.doubleTapPx) {
      this.select(this.mine().filter((unit) => unit.type === last.type && this.onScreen(unit)));
      return;
    }

    const hit = this.pick(x, y);
    if (hit?.kind === 'unit' && hit.unit.owner === this.player) {
      this.select([hit.unit]);
      this.lastPick = { x, y, t, type: hit.unit.type };
      return;
    }
    const chosen = this.mine().filter((unit) => this.selection.has(unit.id));
    if (chosen.length === 0) {
      if (hit && hit.kind !== 'unit') this.around.say(this.describe(hit));
      return;
    }

    if (hit?.kind === 'unit') return this.attack(chosen, hit.unit.id, hit.unit, hit.unit.id, t);
    if (hit?.kind === 'building' && hit.building.owner !== this.player) {
      return this.attack(chosen, hit.building.id, middleOf(hit.building), null, t);
    }
    if (hit?.kind === 'wreck') return this.gather(chosen, hit.wreck, t);
    this.move(chosen, spot, t);
  }

  private move(units: readonly ViewUnit[], { x, y }: Point, t: number): void {
    this.around.issue({ kind: 'move', player: this.player, unitIds: units.map(({ id }) => id), x, y });
    this.marker = { x, y, t, unitId: null, hostile: false };
  }

  private attack(units: readonly ViewUnit[], targetId: number, { x, y }: Point, unitId: number | null, t: number): void {
    const fighters = units.filter((unit) => CONFIG.units[unit.type].weapon);
    if (fighters.length === 0) return this.around.say('Haulers can’t fight');
    this.around.issue({ kind: 'attack', player: this.player, unitIds: fighters.map(({ id }) => id), targetId });
    this.marker = { x, y, t, unitId, hostile: true };
  }

  /** Haulers get to work and anyone with them stands guard. */
  private gather(units: readonly ViewUnit[], wreck: Wreck, t: number): void {
    const haulers = units.filter((unit) => unit.type === 'hauler');
    const others = units.filter((unit) => unit.type !== 'hauler');
    const middle = middleOf(wreck);
    if (others.length > 0) this.move(others, middle, t);
    if (haulers.length === 0) return;
    if (wreck.scrap === 0) {
      if (!CONFIG.wrecks[wreck.kind].tidal) return this.around.say('Nothing left in this wreck');
      this.around.say('Empty until the next warning. They’ll wait there');
    }
    this.around.issue({ kind: 'gather', player: this.player, unitIds: haulers.map(({ id }) => id), wreckId: wreck.id });
    this.marker = { ...middle, t, unitId: null, hostile: false };
  }

  /**
   * The best thing under a finger: whichever has its edge nearest the touch, within reach. A finger on a wall
   * means the building, even with a small unit's halo spilling over it.
   * Enemy units only count when you have someone to send at them.
   */
  private pick(x: number, y: number): Hit | null {
    let best: Hit | null = null;
    let bestGap = Infinity;
    const { units, buildings, wrecks } = this.around.view();
    for (const unit of units) {
      if (unit.owner !== this.player && this.selection.size === 0) continue;
      const radius = CONFIG.units[unit.type].radius * this.camera.zoom;
      const reach = this.selection.has(unit.id)
        ? radius + C.selectedReachPx
        : Math.max(radius, C.touchTargetPx / 2);
      const distance = Math.hypot(this.camera.toScreenX(unit.x) - x, this.camera.toScreenY(unit.y) - y);
      if (distance <= reach && distance - radius < bestGap) {
        best = { kind: 'unit', unit };
        bestGap = distance - radius;
      }
    }
    const spot = { x: this.camera.toWorldX(x), y: this.camera.toWorldY(y) };
    for (const place of [...buildings, ...wrecks]) {
      const gap = gapTo(place, spot) * this.camera.zoom;
      // Something this big needs no halo, unless you're zoomed right out.
      const halo = Math.max(0, (C.touchTargetPx - place.height * this.camera.zoom) / 2);
      if (gap > halo || gap >= bestGap) continue;
      best = 'queue' in place ? { kind: 'building', building: place } : { kind: 'wreck', wreck: place };
      bestGap = gap;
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
    return this.around.view().units.filter((unit) => unit.owner === this.player);
  }

  private onScreen(unit: ViewUnit): boolean {
    const x = this.camera.toScreenX(unit.x);
    const y = this.camera.toScreenY(unit.y);
    return x >= 0 && y >= 0 && x <= this.camera.width && y <= this.camera.height;
  }

  private select(units: readonly ViewUnit[]): void {
    this.selection.clear();
    for (const unit of units) this.selection.add(unit.id);
    if (units.length > 0) this.around.picked();
  }

  private clearBox(): void {
    this.box = null;
    this.boxed = [];
  }

  /** What a building or wreck is for, when you tap it with nobody selected. */
  private describe(hit: Exclude<Hit, { kind: 'unit' }>): string {
    if (hit.kind === 'wreck') {
      const { scrap, kind } = hit.wreck;
      if (scrap === 0) return CONFIG.wrecks[kind].tidal ? 'Empty. The tide fills it when the warning sounds' : 'Empty wreck';
      const tide = this.around.cutOff(hit.wreck) ? 'Cut off by the tide' : 'Safe in a flood';
      return `${scrap.toLocaleString('en-GB')} scrap left, ${CONFIG.wrecks[kind].load} a load. ${tide}`;
    }
    const { type, owner, toBuild } = hit.building;
    if (owner !== this.player) {
      return { base: 'Enemy Base: destroy it to win', workshop: 'Enemy Workshop', generator: 'Enemy Generator' }[type];
    }
    if (toBuild > 0) return `Ready in ${Math.ceil(toBuild / CONFIG.sim.ticksPerSecond)} seconds`;
    return {
      base: 'Base: makes Haulers, takes in scrap and shoots raiders',
      workshop: 'Workshop: makes Skimmers, Lobbers and Bulwarks',
      generator: `Generator: powers ${CONFIG.buildings.generator.power} more units, up to ${CONFIG.economy.maxPower} in all`,
    }[type];
  }
}
