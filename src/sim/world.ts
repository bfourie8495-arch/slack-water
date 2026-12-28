import { CONFIG, type UnitType } from '../config';
import { applyAttack, decide, drown, fire, landShells, settleDamage, type Hurt } from './combat';
import type { GameMap } from './map';
import { applyMove, separate } from './movement';
import { createRng, type Rng } from './rng';
import { tideAt } from './tide';

export interface Point {
  x: number;
  y: number;
}

export interface MoveOrder extends Point {
  kind: 'move';
  /** The tile the whole group is heading for. Sharing it means sharing one flow field. */
  hub: number;
  /** Closest the unit has been so far, and for how many ticks it has failed to beat it. */
  best: number;
  stalled: number;
  /** An idle unit going back to its post after a chase. Unlike a real order, it will break off to fight. */
  returning: boolean;
}

export interface AttackOrder {
  kind: 'attack';
  targetId: number;
}

export interface Unit extends Point {
  id: number;
  owner: number;
  type: UnitType;
  heading: number;
  hp: number;
  /** Where the unit was last tick. The renderer blends between the two. */
  prevX: number;
  prevY: number;
  prevHeading: number;
  order: MoveOrder | AttackOrder | null;
  /** Where it was last told to be. Idle units defend this spot and come back to it. */
  post: Point;
  /** Who an idle unit has chosen to fight. */
  targetId: number | null;
  /** Ticks until the weapon is ready. */
  reload: number;
  /** Ticks since it last moved under its own power. */
  still: number;
  /** Held up at the water's edge, or cut off. It carries on when the way opens. */
  waiting: boolean;
}

export interface Shell {
  owner: number;
  attackerId: number;
  from: Point;
  to: Point;
  firedAt: number;
  landsAt: number;
  damage: number;
  blast: number;
}

/** Plain data only, so a save is just JSON. */
export interface World {
  tick: number;
  rng: Rng;
  nextId: number;
  map: GameMap;
  units: Unit[];
  shells: Shell[];
}

/** The only way anyone, player or AI, can affect the world. */
export type Command =
  | { kind: 'move'; player: number; unitIds: number[]; x: number; y: number }
  | { kind: 'attack'; player: number; unitIds: number[]; targetId: number };

/** What just happened, for drawing and (later) sound. The simulation never reads these back. */
export type SimEvent =
  | { kind: 'shot'; owner: number; type: UnitType; from: Point; to: Point }
  | { kind: 'lob'; owner: number; from: Point }
  | { kind: 'blast'; at: Point; radius: number }
  | { kind: 'lost'; owner: number; type: UnitType; at: Point; drowned: boolean };

export function createWorld(seed: number, map: GameMap): World {
  return { tick: 0, rng: createRng(seed), nextId: 1, map, units: [], shells: [] };
}

export function spawnUnit(world: World, owner: number, type: UnitType, x: number, y: number, heading = 0): Unit {
  const unit: Unit = {
    id: world.nextId++,
    owner,
    type,
    x,
    y,
    heading,
    hp: CONFIG.units[type].hp,
    prevX: x,
    prevY: y,
    prevHeading: heading,
    order: null,
    post: { x, y },
    targetId: null,
    reload: 0,
    still: 0,
    waiting: false,
  };
  world.units.push(unit);
  return unit;
}

export function step(world: World, commands: readonly Command[] = []): SimEvent[] {
  const events: SimEvent[] = [];
  const hurts: Hurt[] = [];
  const flooded = tideAt(world.tick).phase === 'flood';

  for (const unit of world.units) {
    unit.prevX = unit.x;
    unit.prevY = unit.y;
    unit.prevHeading = unit.heading;
  }
  for (const command of commands) {
    if (command.kind === 'move') applyMove(world, command, flooded);
    else applyAttack(world, command);
  }
  decide(world, flooded);
  separate(world, flooded);
  fire(world, hurts, events);
  landShells(world, hurts, events);
  drown(world, flooded, hurts);
  settleDamage(world, hurts, events);
  world.tick++;
  return events;
}
