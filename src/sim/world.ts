import { CONFIG, type BuildingType, type UnitType, type WreckKind } from '../config';
import type { Footprint } from './footprint';
import type { ChartName } from './charts';
import type { GameMap } from './map';
import { createRng, type Rng } from './rng';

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
  /** A unit or a building. */
  targetId: number;
  /** The kind of unit it was sent after. With that one gone, it goes on to another of them nearby. */
  against: UnitType | null;
}

/** A Hauler's round: out to a wreck, load, home, and out again until told otherwise. */
export interface GatherOrder {
  kind: 'gather';
  wreckId: number;
  /** `shelter` is home, but staying there until the tide has been and gone. */
  stage: 'out' | 'load' | 'home' | 'shelter';
  /** Where it means to stand, so a crew spreads round a wreck instead of piling up. */
  berth: Point | null;
  /** Ticks spent loading so far. */
  loaded: number;
  /** Sent to a wreck the tide has yet to fill. It waits there instead of looking for other work. */
  early?: boolean;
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
  order: MoveOrder | AttackOrder | GatherOrder | null;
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
  /** Scrap on board. Only Haulers ever have any. */
  cargo: number;
}

export interface Building extends Footprint {
  id: number;
  owner: number;
  type: BuildingType;
  hp: number;
  /** Ticks of building work still to do. It does nothing until this reaches 0. */
  toBuild: number;
  /** Units on order, first in line first, and what was paid for each. */
  queue: { type: UnitType; paid: number }[];
  /** Ticks spent on the first in line. */
  progress: number;
  /** Ticks until its weapon is ready, if it has one. */
  reload: number;
}

export interface Wreck extends Footprint {
  id: number;
  kind: WreckKind;
  scrap: number;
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
  /** Which map it's played on. */
  chart: ChartName;
  tick: number;
  rng: Rng;
  nextId: number;
  /** The seabed with every wreck and building stamped on it. */
  map: GameMap;
  units: Unit[];
  buildings: Building[];
  wrecks: Wreck[];
  shells: Shell[];
  /** Scrap in hand, by player. */
  scrap: number[];
}

/** The only way anyone, player or AI, can affect the world. */
export type Command =
  | { kind: 'move'; player: number; unitIds: number[]; x: number; y: number }
  | { kind: 'attack'; player: number; unitIds: number[]; targetId: number }
  | { kind: 'gather'; player: number; unitIds: number[]; wreckId: number }
  | { kind: 'build'; player: number; type: BuildingType; left: number; top: number }
  /** Order a unit. The simulation picks which building makes it. */
  | { kind: 'make'; player: number; type: UnitType }
  /** Take back the last one ordered, for a full refund. */
  | { kind: 'cancel'; player: number; type: UnitType };

/** What just happened, for drawing and sound. The simulation never reads these back. */
export type SimEvent =
  | { kind: 'shot'; owner: number; type: UnitType | BuildingType; from: Point; to: Point }
  | { kind: 'lob'; owner: number; from: Point }
  | { kind: 'blast'; at: Point; radius: number }
  | { kind: 'lost'; owner: number; type: UnitType; at: Point; drowned: boolean }
  | { kind: 'banked'; owner: number; amount: number; at: Point }
  | { kind: 'emptied'; wreckId: number }
  | { kind: 'washedUp'; wreckId: number; amount: number }
  | { kind: 'built'; owner: number; type: BuildingType; at: Point }
  | { kind: 'made'; owner: number; type: UnitType; at: Point }
  | { kind: 'struck'; owner: number; type: BuildingType; at: Point }
  | { kind: 'razed'; owner: number; type: BuildingType; at: Point; size: number };

export function createWorld(seed: number, map: GameMap, chart: ChartName = 'basin'): World {
  return { chart, tick: 0, rng: createRng(seed), nextId: 1, map, units: [], buildings: [], wrecks: [], shells: [], scrap: [0, 0] };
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
    cargo: 0,
  };
  world.units.push(unit);
  return unit;
}
