import { CONFIG } from '../config';
import { gapTo, middleOf } from '../sim/footprint';
import { baseOf } from '../sim/haulers';
import { HIGH, isSolid, tileIndex, type GameMap } from '../sim/map';
import { flowField, landmark, tileCost, travelOf } from '../sim/paths';
import { tideAt, type Tide } from '../sim/tide';
import type { Building, Point, Unit, World } from '../sim/world';

// What the rival can know, and how it sizes things up.

const TICKS = CONFIG.sim.ticksPerSecond;

/**
 * The world as one player can know it by looking round the map. The other side's scrap, what it has on order and
 * what its units have been told to do are blanked out, so the rival can't use them even by accident.
 */
export function see(world: World, player: number): World {
  return {
    ...world,
    rng: { state: 0 },
    scrap: world.scrap.map((scrap, owner) => (owner === player ? scrap : 0)),
    units: world.units.map((unit) =>
      unit.owner === player
        ? unit
        : { ...unit, order: null, targetId: null, post: { x: unit.x, y: unit.y }, reload: 0, still: 0, waiting: false },
    ),
    buildings: world.buildings.map((building) =>
      building.owner === player ? building : { ...building, queue: [], progress: 0, reload: 0 },
    ),
  };
}

/** Everything it takes in at a glance. */
export interface Scene {
  world: World;
  player: number;
  tide: Tide;
  /** Since the match began. */
  seconds: number;
  base: Building;
  theirBase: Building;
  haulers: Unit[];
  fighters: Unit[];
  theirHaulers: Unit[];
  /** The other side's fighters. */
  foes: Unit[];
}

/** Null once either Base has gone and there's nothing left to play for. */
export function survey(real: World, player: number): Scene | null {
  // The real world stops here: from now on there's only what this player can see.
  const world = see(real, player);
  const base = baseOf(world, player);
  const theirBase = baseOf(world, 1 - player);
  if (!base || !theirBase) return null;
  const crew = (owner: number, armed: boolean) =>
    world.units.filter((unit) => unit.owner === owner && (CONFIG.units[unit.type].weapon !== null) === armed);
  return {
    world,
    player,
    tide: tideAt(world.tick),
    seconds: world.tick / TICKS,
    base,
    theirBase,
    haulers: crew(player, false),
    fighters: crew(player, true),
    theirHaulers: crew(1 - player, false),
    foes: crew(1 - player, true),
  };
}

// --- Sizing things up --------------------------------------------------------------------------

/**
 * What a unit or a Base counts for in a fight. Two armies of the same total come out about even, because a side's
 * strength grows with what it can deal and with what it can take. Range is worth extra. All from the stats, so it
 * keeps up when they change.
 */
export function might(thing: Unit | Building): number {
  const weapon = 'queue' in thing ? CONFIG.buildings[thing.type].weapon : CONFIG.units[thing.type].weapon;
  return weapon ? Math.sqrt((weapon.damage / weapon.reload) * thing.hp) * (1 + weapon.range / 4) : 0;
}

export const mightOf = (things: readonly (Unit | Building)[]) => things.reduce((sum, thing) => sum + might(thing), 0);

export const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export const centreOf = (units: readonly Unit[]): Point => ({
  x: units.reduce((sum, { x }) => sum + x, 0) / units.length,
  y: units.reduce((sum, { y }) => sum + y, 0) / units.length,
});

export const nearestTo = <T>(list: readonly T[], distance: (item: T) => number): T | undefined =>
  list.reduce<T | undefined>((best, item) => (!best || distance(item) < distance(best) ? item : best), undefined);

/** Close enough to a Base for its gun to have a say. */
export const underGun = (base: Building, at: Point) => gapTo(base, at) < CONFIG.buildings.base.weapon.range + 2;

/** Would the other side win a fight here before our own could get here to stop it? */
export function outmatched({ base, fighters, foes }: Scene, at: Point): boolean {
  const { guardRange, coverRange } = CONFIG.rival;
  const threat = mightOf(foes.filter((foe) => apart(foe, at) < guardRange));
  const cover = mightOf(fighters.filter((unit) => apart(unit, at) < coverRange));
  return threat > 0 && threat > cover + (underGun(base, at) ? might(base) : 0);
}

export const isGround = (unit: Unit) => travelOf(unit.type) === 'ground';
const floods = (map: GameMap, tile: number) => tileCost(map.tiles[tile]!, 'ground', true) > 1;
export const onLowGround = (map: GameMap, { x, y }: Point) => floods(map, tileIndex(map, x, y));

/** Seconds for a unit to get somewhere, or Infinity if the sea would stop it or catch it on the way. */
export function tripTime({ world: { map }, tide }: Scene, unit: Unit, goal: Unit | Building | Point): number {
  const travel = travelOf(unit.type);
  const flooded = tide.phase === 'flood';
  const place = 'queue' in goal ? middleOf(goal) : goal;
  const goalTile = 'queue' in goal ? tileIndex(map, place.x, place.y) : landmark(map, travel, flooded, place);
  const { cost, next } = flowField(map, travel, flooded, goalTile);
  let tile = tileIndex(map, unit.x, unit.y);
  const seconds = cost[tile]! / CONFIG.units[unit.type].speed;
  if (travel === 'skim' || (!flooded && seconds + CONFIG.rival.tideMargin < tide.secondsLeft)) return seconds;
  for (; tile !== -1 && !isSolid(map.tiles[tile]!); tile = next[tile]!) if (floods(map, tile)) return Infinity;
  return seconds;
}

/** Every third step of a unit's way to somewhere, for seeing who it would run into. */
export function roadFor({ world: { map }, tide }: Scene, unit: Unit, goal: Point): Point[] {
  const travel = travelOf(unit.type);
  const flooded = tide.phase === 'flood';
  const end = landmark(map, travel, flooded, goal);
  const { next } = flowField(map, travel, flooded, end);
  const road: Point[] = [];
  let tile = tileIndex(map, unit.x, unit.y);
  for (let step = 0; tile !== -1 && !isSolid(map.tiles[tile]!); step++, tile = next[tile]!) {
    if (step % 3 === 0) road.push({ x: (tile % map.width) + 0.5, y: Math.floor(tile / map.width) + 0.5 });
  }
  return road;
}

/**
 * The last high ground on the short way from one Base to the other: a doorstep to gather on. Where it's high ground all
 * the way, no further out than a share of it.
 */
export function doorstep({ world: { map }, base, theirBase }: Scene): Point {
  const goal = middleOf(theirBase);
  const { cost, next } = flowField(map, 'ground', false, tileIndex(map, goal.x, goal.y));
  const { left, top, width, height } = base;
  // Start from whichever side of our own Base is nearest theirs.
  let tile = tileIndex(map, left - 1, top - 1);
  for (let y = top - 1; y <= top + height; y++) {
    for (let x = left - 1; x <= left + width; x++) {
      const other = tileIndex(map, x, y);
      if (cost[other]! < cost[tile]!) tile = other;
    }
  }
  const trail = [tile];
  const limit = cost[tile]! * (1 - CONFIG.rival.furthestOut);
  while (cost[tile]! > limit && map.tiles[next[tile]!] === HIGH) trail.push((tile = next[tile]!));
  // A few steps back from the edge, so the whole group has room to stand in the dry.
  const back = trail[Math.max(0, trail.length - 1 - CONFIG.rival.stepsBack)]!;
  return { x: (back % map.width) + 0.5, y: Math.floor(back / map.width) + 0.5 };
}

/** The closest high ground by dry route, a tile in from the edge so there's room to stand. */
export function nearestShelter(map: GameMap, unit: Unit): Point | null {
  const { cost } = flowField(map, 'ground', false, tileIndex(map, unit.x, unit.y));
  let best = -1;
  for (let tile = 0; tile < map.tiles.length; tile++) {
    if (map.tiles[tile] !== HIGH || (best !== -1 && cost[tile]! >= cost[best]!)) continue;
    const x = tile % map.width;
    if (x < 1 || x >= map.width - 1 || tile < map.width || tile >= map.tiles.length - map.width) continue;
    if ([1, -1, map.width, -map.width].every((offset) => map.tiles[tile + offset] === HIGH)) best = tile;
  }
  return best === -1 ? null : { x: (best % map.width) + 0.5, y: Math.floor(best / map.width) + 0.5 };
}
