import { CONFIG } from '../config';
import { isSolid, LOW, tileIndex, type GameMap } from './map';
import { clearLine, everPassable, flowField, tileCost, travelOf, type Travel } from './paths';
import type { Command, MoveOrder, Point, Unit, World } from './world';

const DT = 1 / CONFIG.sim.ticksPerSecond;
const TAU = Math.PI * 2;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Signed shortest turn from one angle to another. */
export function angleDelta(from: number, to: number): number {
  let delta = (to - from) % TAU;
  if (delta > Math.PI) delta -= TAU;
  if (delta < -Math.PI) delta += TAU;
  return delta;
}

export function turnTowards(unit: Unit, x: number, y: number): void {
  const most = CONFIG.units[unit.type].turnRate * DT;
  unit.heading += clamp(angleDelta(unit.heading, Math.atan2(y - unit.y, x - unit.x)), -most, most);
}

// --- Orders ------------------------------------------------------------------------------------

export function applyMove(world: World, command: Command & { kind: 'move' }, flooded: boolean): void {
  if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) return;
  const wanted = new Set(command.unitIds);
  // The simulation, not the interface, enforces that you can only order your own units.
  const units = world.units.filter((unit) => wanted.has(unit.id) && unit.owner === command.player);

  // Skimmers can go where others can't, so each kind of traveller gets spots it can actually use.
  const taken: Point[] = [];
  for (const travel of ['ground', 'skim'] as const) {
    const party = units.filter((unit) => travelOf(unit.type) === travel);
    if (party.length === 0) continue;
    const { hub, spots } = assignSpots(world.map, party, travel, command, flooded, taken);
    party.forEach((unit, i) => {
      const spot = spots[i]!;
      taken.push(spot);
      unit.order = { kind: 'move', x: spot.x, y: spot.y, hub, best: 1e9, stalled: 0, returning: false };
      unit.post = { x: spot.x, y: spot.y };
      unit.targetId = null;
    });
  }
}

/** Is there room for a body this size here, clear of walls and hazards? */
export function roomFor(map: GameMap, travel: Travel, flooded: boolean, x: number, y: number, radius: number): boolean {
  if (x < radius || y < radius || x > map.width - radius || y > map.height - radius) return false;
  const reach = radius * 0.9;
  return [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]].every(
    ([dx, dy]) => tileCost(map.tiles[tileIndex(map, x + dx!, y + dy!)]!, travel, flooded) === 1,
  );
}

/**
 * Give every unit its own spot around the target, otherwise a group fights forever over one point.
 * Shortest pairings go first, comparing spots with where each unit already sits in the group,
 * so the group roughly keeps its shape and few paths cross.
 */
function assignSpots(
  map: GameMap,
  units: readonly Unit[],
  travel: Travel,
  target: Point,
  flooded: boolean,
  taken: readonly Point[],
): { hub: number; spots: Point[] } {
  const widest = Math.max(...units.map((unit) => CONFIG.units[unit.type].radius));
  const spacing = widest * 2 + CONFIG.movement.formationGap;
  target = { x: clamp(target.x, widest, map.width - widest), y: clamp(target.y, widest, map.height - widest) };
  // Judge spots by the state of the tide in which the target can be reached. Sent to flooded ground,
  // units line up for where they'll stand once it drains.
  const terrain = map.tiles[tileIndex(map, target.x, target.y)]!;
  const reachable = everPassable(terrain, travel) && tileCost(terrain, travel, flooded) > 1 ? !flooded : flooded;

  const isRoom = (x: number, y: number) => roomFor(map, travel, reachable, x, y, widest);
  const centre = isRoom(target.x, target.y) ? { x: target.x, y: target.y } : honeycomb(map, target, 1, 0.5, isRoom)[0]!;
  const hub = tileIndex(map, centre.x, centre.y);
  if (units.length === 1 && taken.length === 0) return { hub, spots: [centre] };

  const { cost } = flowField(map, travel, reachable, hub);
  const spots = honeycomb(map, centre, units.length, spacing, (x, y) => {
    if (!isRoom(x, y)) return false;
    if (taken.some((spot) => Math.hypot(spot.x - x, spot.y - y) < spacing * 0.8)) return false;
    // Near as the crow flies but on the far side of a ridge isn't near.
    return cost[tileIndex(map, x, y)]! <= Math.hypot(x - centre.x, y - centre.y) * 1.6 + 2;
  });

  const middleX = units.reduce((sum, unit) => sum + unit.x, 0) / units.length;
  const middleY = units.reduce((sum, unit) => sum + unit.y, 0) / units.length;
  const pairs: { unit: number; spot: number; cost: number }[] = [];
  units.forEach((unit, u) => {
    spots.forEach((spot, s) => {
      const dx = unit.x - middleX - (spot.x - centre.x);
      const dy = unit.y - middleY - (spot.y - centre.y);
      pairs.push({ unit: u, spot: s, cost: dx * dx + dy * dy });
    });
  });
  pairs.sort((a, b) => a.cost - b.cost || a.unit - b.unit || a.spot - b.spot);

  const result = new Array<Point | undefined>(units.length);
  const used = new Set<number>();
  for (const pair of pairs) {
    if (result[pair.unit] || used.has(pair.spot)) continue;
    result[pair.unit] = spots[pair.spot];
    used.add(pair.spot);
  }
  return { hub, spots: result as Point[] };
}

/** The `count` honeycomb cells nearest the centre that pass the test. */
export function honeycomb(
  map: GameMap,
  centre: Point,
  count: number,
  spacing: number,
  allowed: (x: number, y: number) => boolean,
): Point[] {
  const furthest = Math.ceil((map.width + map.height) / spacing);
  for (let reach = Math.ceil(Math.sqrt(count)); ; reach *= 2) {
    const cells: (Point & { distance: number })[] = [];
    for (let row = -reach; row <= reach; row++) {
      for (let column = -reach; column <= reach; column++) {
        const x = centre.x + (column + (row & 1 ? 0.5 : 0)) * spacing;
        const y = centre.y + row * spacing * 0.866;
        if (allowed(x, y)) cells.push({ x, y, distance: Math.hypot(x - centre.x, y - centre.y) });
      }
    }
    // Near an edge most of the grid is unusable, so widen the search until enough fits.
    if (cells.length >= count) {
      return cells.sort((a, b) => a.distance - b.distance || a.y - b.y || a.x - b.x).slice(0, count);
    }
    // Nowhere left to look: double up on the centre, and let the units sort it out by shoving.
    if (reach > furthest) return Array.from({ length: count }, (_, i) => cells[i] ?? { x: centre.x, y: centre.y });
  }
}

// --- Travel ------------------------------------------------------------------------------------

/** Carry out a move order for one tick. */
export function followMove(world: World, unit: Unit, order: MoveOrder, flooded: boolean): void {
  const { arriveDistance, patienceSeconds, settleDistance } = CONFIG.movement;
  const distance = Math.hypot(order.x - unit.x, order.y - unit.y);
  if (distance <= arriveDistance) {
    unit.order = null;
    unit.waiting = false;
    return;
  }
  const direct = travelTo(world, unit, order, flooded, order.hub);
  if (distance < order.best - 0.01) {
    order.best = distance;
    order.stalled = 0;
  } else if (!direct || unit.waiting) {
    // Going round something, or waiting for the tide, isn't being stuck.
    order.stalled = 0;
  } else if (++order.stalled * DT >= patienceSeconds && distance < settleDistance) {
    unit.order = null;
    unit.post = { x: unit.x, y: unit.y };
  }
}

/** Move one tick towards a point. Returns true if there was a clear straight line to it. */
export function travelTo(world: World, unit: Unit, goal: Point, flooded: boolean, hub?: number): boolean {
  const { map } = world;
  const stats = CONFIG.units[unit.type];
  const travel = travelOf(unit.type);
  const here = tileIndex(map, unit.x, unit.y);
  const terrain = map.tiles[here]!;
  const caught = tileCost(terrain, travel, flooded) > 1;

  unit.waiting = false;
  let waypoint: Point | null = goal;
  const direct = !caught && clearLine(map, travel, flooded, stats.radius, unit.x, unit.y, goal.x, goal.y);
  if (!direct) waypoint = nextWaypoint(map, unit, travel, stats.radius, flooded, here, goal, caught, hub);
  if (!waypoint) {
    unit.waiting = true;
    return false;
  }

  const dx = waypoint.x - unit.x;
  const dy = waypoint.y - unit.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1e-6) return direct;
  const slowed = !caught ? 1 : terrain === LOW ? CONFIG.tide.wadeSpeed : CONFIG.tide.mireSpeed;
  const reach = Math.min(stats.speed * slowed * DT, distance);
  // Units move the moment they are told to and turn while moving: orders must never feel ignored.
  turnTowards(unit, waypoint.x, waypoint.y);
  unit.x += (dx / distance) * reach;
  unit.y += (dy / distance) * reach;
  unit.still = 0;
  return direct;
}

/** Read the flow field, then look ahead along it for the furthest tile in plain sight, to cut the zigzags. */
function nextWaypoint(
  map: GameMap,
  unit: Unit,
  travel: Travel,
  radius: number,
  flooded: boolean,
  here: number,
  goal: Point,
  caught: boolean,
  hub: number | undefined,
): Point | null {
  const goalTile = tileIndex(map, goal.x, goal.y);
  let field = flowField(map, travel, flooded, hub ?? goalTile);
  // Close to the group's meeting point, switch to the route to this unit's own spot.
  if (hub !== undefined && hub !== goalTile && (field.next[here] === -1 || field.cost[here]! < 3)) {
    field = flowField(map, travel, flooded, goalTile);
  }
  if (here === goalTile) return goal;

  const middle = (tile: number): Point => ({ x: (tile % map.width) + 0.5, y: Math.floor(tile / map.width) + 0.5 });
  let tile = field.next[here]!;
  if (tile === -1) return null;
  if (caught) return middle(tile);
  // Never step into a hazard: wait at the edge until the way is open.
  if (tileCost(map.tiles[tile]!, travel, flooded) > 1) return null;

  let waypoint = middle(tile);
  for (let look = 0; look < 8; look++) {
    tile = field.next[tile]!;
    if (tile === -1) break;
    const further = middle(tile);
    if (!clearLine(map, travel, flooded, radius, unit.x, unit.y, further.x, further.y)) break;
    waypoint = further;
  }
  return waypoint;
}

// --- Bodies ------------------------------------------------------------------------------------

/** Holding a gap: a Bulwark standing still can't be shoved by the enemy. */
const isBraced = (unit: Unit) => CONFIG.units[unit.type].braces && unit.still > 0;

/** Haulers at work slip past their own side. Otherwise two-way traffic jams, and a parked army stops the scrap. */
const canPass = (a: Unit, b: Unit) =>
  a.owner === b.owner && (a.order?.kind === 'gather' || b.order?.kind === 'gather');

/** Push overlapping units apart, the lighter one further. Every pair is checked: 60 units is only 1,770. */
export function separate(world: World, flooded: boolean): void {
  const { units, map } = world;
  const cos = Math.cos(CONFIG.movement.sidestepRadians);
  const sin = Math.sin(CONFIG.movement.sidestepRadians);
  const before = units.map((unit) => ({ x: unit.x, y: unit.y }));

  const push = (a: Unit, b: Unit, shareA: number, sidestep: boolean) => {
    const reach = CONFIG.units[a.type].radius + CONFIG.units[b.type].radius;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (dx * dx + dy * dy >= reach * reach) return;
    const distance = Math.hypot(dx, dy);
    // Exactly on top of each other: any direction will do, as long as it's the same every time.
    let nx = distance > 1e-6 ? dx / distance : 1;
    let ny = distance > 1e-6 ? dy / distance : 0;
    if (sidestep) [nx, ny] = [nx * cos - ny * sin, nx * sin + ny * cos];
    const overlap = reach - distance;
    a.x -= nx * overlap * shareA;
    a.y -= ny * overlap * shareA;
    b.x += nx * overlap * (1 - shareA);
    b.y += ny * overlap * (1 - shareA);
  };

  const held: [blocker: Unit, blocked: Unit][] = [];
  for (let i = 0; i < units.length; i++) {
    const a = units[i]!;
    for (let j = i + 1; j < units.length; j++) {
      const b = units[j]!;
      if (canPass(a, b)) continue;
      if (a.owner !== b.owner && isBraced(a) !== isBraced(b)) {
        held.push(isBraced(a) ? [a, b] : [b, a]);
        continue;
      }
      const massA = CONFIG.units[a.type].mass;
      const massB = CONFIG.units[b.type].mass;
      push(a, b, massB / (massA + massB), a.still === 0 || b.still === 0);
    }
  }
  // Last, so a crowd pushing from behind can't squeeze anyone through a held gap. Twice, because
  // being put back by one Bulwark can press a unit into the next.
  for (let pass = 0; pass < 2; pass++) for (const [blocker, blocked] of held) push(blocker, blocked, 0, false);

  units.forEach((unit, i) => {
    const { radius } = CONFIG.units[unit.type];
    keepOutOfSolids(map, unit, radius);
    unit.x = clamp(unit.x, radius, map.width - radius);
    unit.y = clamp(unit.y, radius, map.height - radius);
    // Nobody gets shoved off dry ground into the water, onto silt or inside a wall by a crowd.
    const travel = travelOf(unit.type);
    const costAt = (point: Point) => tileCost(map.tiles[tileIndex(map, point.x, point.y)]!, travel, flooded);
    if (costAt(unit) > costAt(before[i]!)) {
      unit.x = before[i]!.x;
      unit.y = before[i]!.y;
    }
  });
}

function keepOutOfSolids(map: GameMap, unit: Unit, radius: number): void {
  for (let row = Math.floor(unit.y - radius); row <= Math.floor(unit.y + radius); row++) {
    for (let column = Math.floor(unit.x - radius); column <= Math.floor(unit.x + radius); column++) {
      if (row < 0 || column < 0 || row >= map.height || column >= map.width) continue;
      if (!isSolid(map.tiles[row * map.width + column]!)) continue;
      const dx = unit.x - clamp(unit.x, column, column + 1);
      const dy = unit.y - clamp(unit.y, row, row + 1);
      const distance = Math.hypot(dx, dy);
      if (distance >= radius || distance < 1e-6) continue;
      unit.x += (dx / distance) * (radius - distance);
      unit.y += (dy / distance) * (radius - distance);
    }
  }
}
