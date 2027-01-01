import { CONFIG } from '../config';
import { berths, gapTo, middleOf, type Footprint } from './footprint';
import { isSolid, tileIndex, type GameMap } from './map';
import { travelTo, turnTowards } from './movement';
import { flowField, tileCost } from './paths';
import { tideAt } from './tide';
import type { Building, Command, GatherOrder, Point, SimEvent, Unit, World, Wreck } from './world';

const { radius } = CONFIG.units.hauler;

export const baseOf = (world: World, player: number): Building | undefined =>
  world.buildings.find((building) => building.owner === player && building.type === 'base');

const goalTile = (map: GameMap, place: Footprint) => {
  const { x, y } = middleOf(place);
  return tileIndex(map, x, y);
};

/** Where a Hauler could stand to work here once the ground is dry. */
const standable = (map: GameMap, place: Footprint) =>
  berths(place, radius).filter(({ x, y }) => tileCost(map.tiles[tileIndex(map, x, y)]!, 'ground', false) === 1);

/** The easiest place round a wreck to reach from the Base, and how far it is. */
export function wayTo(world: World, wreck: Wreck, base: Building, flooded: boolean): { tile: number; cost: number } {
  const { cost } = flowField(world.map, 'ground', flooded, goalTile(world.map, base));
  let best = { tile: -1, cost: Infinity };
  for (const { x, y } of standable(world.map, wreck)) {
    const tile = tileIndex(world.map, x, y);
    if (cost[tile]! < best.cost) best = { tile, cost: cost[tile]! };
  }
  return best;
}

/** Does a flood come between this wreck and the Base? */
export function cutOff(world: World, wreck: Wreck, base: Building): boolean {
  const { map } = world;
  const { next } = flowField(map, 'ground', true, goalTile(map, base));
  let { tile } = wayTo(world, wreck, base, true);
  for (; tile !== -1 && !isSolid(map.tiles[tile]!); tile = next[tile]!) {
    if (tileCost(map.tiles[tile]!, 'ground', true) > 1) return true;
  }
  return false;
}

// --- Orders ------------------------------------------------------------------------------------

const newRound = (unit: Unit, wreckId: number, stage: GatherOrder['stage'], early = false): GatherOrder => ({
  kind: 'gather',
  wreckId,
  stage: unit.cargo > 0 && stage === 'out' ? 'home' : stage,
  berth: null,
  loaded: 0,
  ...(early && { early }),
});

/** An order from the player goes ahead whatever the tide is doing: a last load before the water is their risk. */
export function applyGather(world: World, command: Command & { kind: 'gather' }): void {
  const wreck = world.wrecks.find(({ id }) => id === command.wreckId);
  const early = wreck !== undefined && wreck.scrap <= 0;
  if (!wreck || (early && !CONFIG.wrecks[wreck.kind].tidal)) return;
  const wanted = new Set(command.unitIds);
  for (const unit of world.units) {
    if (!wanted.has(unit.id) || unit.owner !== command.player || unit.type !== 'hauler') continue;
    unit.order = newRound(unit, wreck.id, 'out', early);
    unit.targetId = null;
  }
}

/** Put a Hauler to work on the nearest wreck with anything left. With none, it waits at home for the tide to bring more. */
export function findWork(world: World, unit: Unit): void {
  unit.order = null;
  const base = baseOf(world, unit.owner);
  if (!base) return;
  let best: Wreck | null = null;
  let bestCost = Infinity;
  for (const wreck of world.wrecks) {
    const { cost } = wayTo(world, wreck, base, false);
    if (wreck.scrap <= 0 || cost >= bestCost) continue;
    best = wreck;
    bestCost = cost;
  }
  const next = best ?? world.wrecks.find(({ kind }) => CONFIG.wrecks[kind].washUp > 0);
  if (next) unit.order = newRound(unit, next.id, best && wiseToGo(world, best, base) ? 'out' : 'shelter');
}

const wiseToGo = (world: World, wreck: Wreck, base: Building) =>
  tideAt(world.tick).phase === 'dry' || !cutOff(world, wreck, base);

/** Each tide brings fresh scrap to the middle, so there's always something to fight over and no match can run dry. */
function washUp(world: World, arriving: boolean, events: SimEvent[]): void {
  for (const wreck of world.wrecks) {
    const kind = CONFIG.wrecks[wreck.kind];
    if (kind.tidal !== arriving) continue;
    const amount = Math.min(kind.washUp, kind.scrap - wreck.scrap);
    if (amount <= 0) continue;
    wreck.scrap += amount;
    events.push({ kind: 'washedUp', wreckId: wreck.id, amount });
  }
}

/** When the warning sounds, Haulers the sea would cut off head home. When it drains, they go back out. */
export function mindTheTide(world: World, events: SimEvent[]): void {
  const now = tideAt(world.tick).phase;
  if (now === tideAt(world.tick - 1).phase || now === 'flood') return;
  washUp(world, now === 'warning', events);
  for (const unit of world.units) {
    const { order } = unit;
    if (order?.kind !== 'gather') continue;
    const base = baseOf(world, unit.owner);
    const wreck = world.wrecks.find(({ id }) => id === order.wreckId);
    const isOpen = now === 'dry' || !base || !wreck || !cutOff(world, wreck, base);
    if (!isOpen) unit.order = newRound(unit, order.wreckId, 'shelter');
    // Some were only waiting for the tide to bring them something.
    else if (order.stage === 'shelter') unit.order = newRound(unit, order.wreckId, 'out');
  }
}

// --- The round ---------------------------------------------------------------------------------

/** Any Hauler beside its Base hands over what it is carrying, whatever else it was told to do. */
export function unload(world: World, unit: Unit, events: SimEvent[]): void {
  if (unit.cargo === 0) return;
  const base = baseOf(world, unit.owner);
  if (!base || gapTo(base, unit) > radius + 0.6) return;
  world.scrap[unit.owner]! += unit.cargo;
  events.push({ kind: 'banked', owner: unit.owner, amount: unit.cargo, at: { x: unit.x, y: unit.y } });
  unit.cargo = 0;
}

/** One tick of a gathering order. */
export function haul(world: World, unit: Unit, order: GatherOrder, flooded: boolean, events: SimEvent[]): void {
  const base = baseOf(world, unit.owner);
  const wreck = world.wrecks.find(({ id }) => id === order.wreckId);
  if (!base || !wreck) {
    unit.order = null;
    return;
  }
  if (order.stage === 'home' && unit.cargo === 0) {
    if (wiseToGo(world, wreck, base)) unit.order = order = newRound(unit, wreck.id, 'out', order.early);
    else order.stage = 'shelter';
  }
  if (order.stage === 'home' || order.stage === 'shelter') {
    goTo(world, unit, order, base, flooded);
    return;
  }
  if (wreck.scrap <= 0) {
    if (order.early) goTo(world, unit, order, wreck, flooded);
    else findWork(world, unit);
    return;
  }
  delete order.early;
  if (!goTo(world, unit, order, wreck, flooded)) {
    order.stage = 'out';
    order.loaded = 0;
    return;
  }

  order.stage = 'load';
  const { x, y } = middleOf(wreck);
  turnTowards(unit, x, y);
  if (++order.loaded < CONFIG.economy.loadSeconds * CONFIG.sim.ticksPerSecond) return;
  unit.cargo = Math.min(CONFIG.wrecks[wreck.kind].load, wreck.scrap);
  wreck.scrap -= unit.cargo;
  if (wreck.scrap === 0) events.push({ kind: 'emptied', wreckId: wreck.id });
  unit.order = newRound(unit, wreck.id, 'home');
}

/** Head for a free place round a wreck or the Base. True once there. */
function goTo(world: World, unit: Unit, order: GatherOrder, place: Footprint, flooded: boolean): boolean {
  order.berth ??= freeBerth(world, unit, place);
  if (Math.hypot(order.berth.x - unit.x, order.berth.y - unit.y) <= CONFIG.movement.arriveDistance) {
    unit.waiting = false;
    return true;
  }
  travelTo(world, unit, order.berth, flooded, goalTile(world.map, place));
  return false;
}

/** The nearest place nobody else is heading for. If they are all spoken for, share. */
function freeBerth(world: World, unit: Unit, place: Footprint): Point {
  const spoken = world.units.flatMap(({ order }) => (order?.kind === 'gather' && order.berth ? [order.berth] : []));
  const spots = standable(world.map, place);
  const free = spots.filter((spot) => !spoken.some((other) => Math.hypot(other.x - spot.x, other.y - spot.y) < radius));
  const distance = (spot: Point) => Math.hypot(spot.x - unit.x, spot.y - unit.y);
  const choice = free.length > 0 ? free : spots;
  return choice.reduce((best, spot) => (distance(spot) < distance(best) ? spot : best), choice[0] ?? middleOf(place));
}
