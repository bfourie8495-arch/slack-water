import { CONFIG, type BuildingType, type UnitType } from '../config';
import { berths, gapTo, middleOf, type Footprint } from './footprint';
import { findWork } from './haulers';
import { BUILT, HIGH, isSolid, stamp, tileIndex } from './map';
import { tileCost, travelOf } from './paths';
import { spawnUnit, type Building, type Command, type Point, type SimEvent, type Unit, type World } from './world';

const TICKS = CONFIG.sim.ticksPerSecond;
const isUnitType = (type: UnitType | BuildingType): type is UnitType => type in CONFIG.units;

// --- What a player can afford ------------------------------------------------------------------

/** Units in the field, units on order, and how many this player's Base and Generators can keep running. */
export function power(world: World, player: number): { running: number; ordered: number; limit: number } {
  const running = world.units.filter((unit) => unit.owner === player).length;
  let ordered = 0;
  let limit = 0;
  for (const building of world.buildings) {
    if (building.owner !== player) continue;
    ordered += building.queue.length;
    if (building.toBuild === 0) limit += CONFIG.buildings[building.type].power;
  }
  return { running, ordered, limit: Math.min(limit, CONFIG.economy.maxPower) };
}

/** With no Haulers left the next one is free, so losing them all is a setback and not the end. */
export function priceOf(world: World, player: number, type: UnitType | BuildingType): number {
  if (!isUnitType(type)) return CONFIG.buildings[type].cost;
  const stranded =
    type === 'hauler' &&
    !world.units.some((unit) => unit.owner === player && unit.type === 'hauler') &&
    !world.buildings.some(({ owner, queue }) => owner === player && queue.some((item) => item.type === 'hauler'));
  return stranded ? 0 : CONFIG.units[type].cost;
}

export type Obstacle = 'maker' | 'queue' | 'power' | 'scrap';

/** Why a player can't have this now, or null if they can. The buttons and the rules both ask here. */
export function obstacleTo(world: World, player: number, type: UnitType | BuildingType): Obstacle | null {
  if (isUnitType(type)) {
    const makers = makersOf(world, player, type);
    if (makers.length === 0) return 'maker';
    if (makers.every((maker) => maker.queue.length >= CONFIG.economy.queueLimit)) return 'queue';
    const { running, ordered, limit } = power(world, player);
    if (running + ordered >= limit) return 'power';
  }
  return world.scrap[player]! < priceOf(world, player, type) ? 'scrap' : null;
}

const makersOf = (world: World, player: number, type: UnitType) =>
  world.buildings.filter(
    (building) => building.owner === player && building.toBuild === 0 && building.type === CONFIG.units[type].madeBy,
  );

// --- Units on order ----------------------------------------------------------------------------

/** Ticks until this building has cleared its queue. */
const backlog = ({ queue, progress }: Building) =>
  queue.reduce((sum, { type }) => sum + CONFIG.units[type].buildSeconds * TICKS, -progress);

export function applyMake(world: World, { player, type }: Command & { kind: 'make' }): void {
  if (!isUnitType(type) || obstacleTo(world, player, type)) return;
  const paid = priceOf(world, player, type);
  const makers = makersOf(world, player, type).filter(({ queue }) => queue.length < CONFIG.economy.queueLimit);
  const soonest = makers.reduce((best, maker) => (backlog(maker) < backlog(best) ? maker : best));
  world.scrap[player]! -= paid;
  soonest.queue.push({ type, paid });
}

export function applyCancel(world: World, { player, type }: Command & { kind: 'cancel' }): void {
  let from: Building | null = null;
  let place = -1;
  for (const building of world.buildings) {
    if (building.owner !== player) continue;
    const last = building.queue.findLastIndex((item) => item.type === type);
    if (last > place) [from, place] = [building, last];
  }
  if (!from) return;
  world.scrap[player]! += from.queue[place]!.paid;
  from.queue.splice(place, 1);
  if (place === 0) from.progress = 0;
}

// --- Putting buildings up ----------------------------------------------------------------------

const squareAt = (type: BuildingType, left: number, top: number): Footprint => {
  const { size } = CONFIG.buildings[type];
  return { left, top, width: size, height: size };
};

/** All on dry high ground, near something you own, with clear space all round. */
export function canPlace(world: World, player: number, type: BuildingType, left: number, top: number): boolean {
  if (type === 'base' || !Number.isInteger(left) || !Number.isInteger(top)) return false;
  const { map, buildings } = world;
  const { buildReach, clearance } = CONFIG.economy;
  const site = squareAt(type, left, top);
  const near = buildings.some(
    (other) => other.owner === player && other.toBuild === 0 && gapTo(other, middleOf(site)) <= buildReach,
  );
  if (!near) return false;
  for (let row = top - clearance; row < top + site.height + clearance; row++) {
    for (let column = left - clearance; column < left + site.width + clearance; column++) {
      // Off the map counts as solid: a gap at the edge can be too narrow as well.
      if (row < 0 || column < 0 || row >= map.height || column >= map.width) return false;
      const terrain = map.tiles[row * map.width + column]!;
      if (isSolid(terrain)) return false;
      const inside = row >= top && row < top + site.height && column >= left && column < left + site.width;
      if (inside && terrain !== HIGH) return false;
    }
  }
  return true;
}

/** The allowed site whose middle is closest to a point. Null if there's no room anywhere. */
export function nearestSite(world: World, player: number, type: BuildingType, { x, y }: Point): { left: number; top: number } | null {
  const { size } = CONFIG.buildings[type];
  let best: { left: number; top: number } | null = null;
  let bestDistance = Infinity;
  for (let top = 0; top <= world.map.height - size; top++) {
    for (let left = 0; left <= world.map.width - size; left++) {
      const distance = Math.hypot(left + size / 2 - x, top + size / 2 - y);
      if (distance >= bestDistance || !canPlace(world, player, type, left, top)) continue;
      best = { left, top };
      bestDistance = distance;
    }
  }
  return best;
}

/** Every tile a new building could cover, for showing the player where there's room. */
export function openGround(world: World, player: number, type: BuildingType): Point[] {
  const { width, height } = world.map;
  const { size } = CONFIG.buildings[type];
  const tiles = new Set<number>();
  for (let top = 0; top <= height - size; top++) {
    for (let left = 0; left <= width - size; left++) {
      if (!canPlace(world, player, type, left, top)) continue;
      for (let i = 0; i < size * size; i++) tiles.add((top + Math.floor(i / size)) * width + left + (i % size));
    }
  }
  return [...tiles].map((tile) => ({ x: tile % width, y: Math.floor(tile / width) }));
}

export function applyBuild(world: World, { player, type, left, top }: Command & { kind: 'build' }): void {
  if (obstacleTo(world, player, type) || !canPlace(world, player, type, left, top)) return;
  world.scrap[player]! -= priceOf(world, player, type);
  const building = addBuilding(world, player, type, left, top);
  building.toBuild = CONFIG.buildings[type].buildSeconds * TICKS;
  building.hp *= CONFIG.economy.scaffoldHp;
  clearSite(world, building);
}

/** Put a finished building on the map. */
export function addBuilding(world: World, owner: number, type: BuildingType, left: number, top: number): Building {
  const site = squareAt(type, left, top);
  const building: Building = {
    ...site,
    id: world.nextId++,
    owner,
    type,
    hp: CONFIG.buildings[type].hp,
    toBuild: 0,
    queue: [],
    progress: 0,
    reload: 0,
  };
  world.buildings.push(building);
  world.map = stamp(world.map, site, BUILT);
  return building;
}

export function removeBuilding(world: World, building: Building): void {
  world.buildings = world.buildings.filter((other) => other !== building);
  world.map = stamp(world.map, building, HIGH);
}

/** Anyone standing on the site steps out of the way. */
function clearSite(world: World, site: Footprint): void {
  for (const unit of world.units) {
    const { radius } = CONFIG.units[unit.type];
    if (gapTo(site, unit) >= radius) continue;
    const spot = closest(exits(world, site, radius, travelOf(unit.type)), unit);
    if (spot) Object.assign(unit, spot);
  }
}

const exits = (world: World, place: Footprint, radius: number, travel: 'ground' | 'skim') =>
  berths(place, radius).filter(({ x, y }) => tileCost(world.map.tiles[tileIndex(world.map, x, y)]!, travel, true) === 1);

const closest = (spots: readonly Point[], to: Point): Point | undefined =>
  spots.reduce<Point | undefined>(
    (best, spot) => (!best || Math.hypot(spot.x - to.x, spot.y - to.y) < Math.hypot(best.x - to.x, best.y - to.y) ? spot : best),
    undefined,
  );

// --- Every tick --------------------------------------------------------------------------------

/** Building work and production. */
export function runBuildings(world: World, events: SimEvent[]): void {
  for (const building of world.buildings) {
    if (building.toBuild > 0) {
      const { hp, buildSeconds } = CONFIG.buildings[building.type];
      building.hp += (hp * (1 - CONFIG.economy.scaffoldHp)) / (buildSeconds * TICKS);
      if (--building.toBuild === 0) {
        building.hp = Math.min(hp, Math.round(building.hp));
        events.push({ kind: 'built', owner: building.owner, type: building.type, at: middleOf(building) });
      }
      continue;
    }
    const next = building.queue[0];
    if (!next) continue;
    if (building.progress < CONFIG.units[next.type].buildSeconds * TICKS) building.progress++;
    if (building.progress < CONFIG.units[next.type].buildSeconds * TICKS) continue;
    // Losing a Generator holds up what's on order until there's power for it.
    const { running, limit } = power(world, building.owner);
    if (running >= limit) continue;
    building.queue.shift();
    building.progress = 0;
    const { x, y } = release(world, building, next.type);
    events.push({ kind: 'made', owner: building.owner, type: next.type, at: { x, y } });
  }
}

/** A new unit comes out on the side facing the middle of the map. Haulers go straight to work. */
function release(world: World, building: Building, type: UnitType): Unit {
  const { radius } = CONFIG.units[type];
  const front = { x: world.map.width / 2, y: world.map.height / 2 };
  const doors = exits(world, building, radius, travelOf(type));
  const clear = doors.filter((door) =>
    world.units.every((unit) => Math.hypot(unit.x - door.x, unit.y - door.y) > radius + CONFIG.units[unit.type].radius),
  );
  const door = closest(clear.length > 0 ? clear : doors, front) ?? middleOf(building);
  const unit = spawnUnit(world, building.owner, type, door.x, door.y, Math.atan2(front.y - door.y, front.x - door.x));
  if (type === 'hauler') findWork(world, unit);
  return unit;
}
