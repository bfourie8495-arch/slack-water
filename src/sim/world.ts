import { CONFIG, UNIT_TYPES, type UnitType } from '../config';
import { applyMove, moveUnits } from './movement';
import { createRng, nextRandom, type Rng } from './rng';

export interface MoveOrder {
  kind: 'move';
  x: number;
  y: number;
  /** Closest the unit has been so far, and for how many ticks it has failed to beat it. */
  best: number;
  stalled: number;
}

export interface Unit {
  id: number;
  owner: number;
  type: UnitType;
  x: number;
  y: number;
  heading: number;
  /** Where the unit was last tick. The renderer blends between the two. */
  prevX: number;
  prevY: number;
  prevHeading: number;
  order: MoveOrder | null;
}

/** Plain data only, so a save is just JSON. */
export interface World {
  tick: number;
  rng: Rng;
  nextId: number;
  units: Unit[];
}

/** The only way anyone, player or AI, can affect the world. */
export type Command = { kind: 'move'; player: number; unitIds: number[]; x: number; y: number };

export function createWorld(seed: number): World {
  return { tick: 0, rng: createRng(seed), nextId: 1, units: [] };
}

export function spawnUnit(world: World, owner: number, type: UnitType, x: number, y: number, heading = 0): Unit {
  const unit: Unit = {
    id: world.nextId++,
    owner,
    type,
    x,
    y,
    heading,
    prevX: x,
    prevY: y,
    prevHeading: heading,
    order: null,
  };
  world.units.push(unit);
  return unit;
}

export function step(world: World, commands: readonly Command[] = []): void {
  for (const unit of world.units) {
    unit.prevX = unit.x;
    unit.prevY = unit.y;
    unit.prevHeading = unit.heading;
  }
  for (const command of commands) applyMove(world, command);
  moveUnits(world);
  world.tick++;
}

/** Milestone 1 set-up: a loose crew in the middle of an empty map, equal numbers of each type. */
export function createTrialWorld(seed: number, count: number): World {
  const world = createWorld(seed);
  const { width, height } = CONFIG.map;
  const columns = Math.ceil(Math.sqrt(count * 2));
  const rows = Math.ceil(count / columns);
  const spacing = 1.9;
  for (let i = 0; i < count; i++) {
    const column = i % columns;
    const row = Math.floor(i / columns);
    const jitterX = (nextRandom(world.rng) - 0.5) * 0.5;
    const jitterY = (nextRandom(world.rng) - 0.5) * 0.5;
    spawnUnit(
      world,
      0,
      UNIT_TYPES[(i + row) % UNIT_TYPES.length]!,
      width / 2 + (column - (columns - 1) / 2) * spacing + jitterX,
      height / 2 + (row - (rows - 1) / 2) * spacing + jitterY,
      nextRandom(world.rng) * Math.PI * 2 - Math.PI,
    );
  }
  return world;
}
