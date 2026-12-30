import { CONFIG, type UnitType } from '../config';
import { removeBuilding } from './buildings';
import { berths, gapTo, middleOf, nearestPart } from './footprint';
import { haul, unload } from './haulers';
import { isSolid, tileIndex } from './map';
import { followMove, travelTo, turnTowards } from './movement';
import { clearLine, flowField, landmark, tileCost, travelOf } from './paths';
import type { Building, Command, Point, SimEvent, Unit, World } from './world';

const TICKS = CONFIG.sim.ticksPerSecond;

/** Anything that can be shot at. */
type Target = Unit | Building;
const isBuilding = (target: Target): target is Building => 'queue' in target;

/** Damage waiting to be applied. Everything lands at once at the end of the tick, so list order can't matter. */
export interface Hurt {
  target: Target;
  amount: number;
  /** Null when the sea did it. */
  attackerId: number | null;
}

/** Distance from a point to the near edge of a target. */
const reachTo = (from: Point, target: Target) =>
  isBuilding(target)
    ? gapTo(target, from)
    : Math.hypot(target.x - from.x, target.y - from.y) - CONFIG.units[target.type].radius;

function canHit(unit: Unit, target: Target): boolean {
  const { weapon, radius } = CONFIG.units[unit.type];
  if (!weapon) return false;
  const gap = reachTo(unit, target);
  return gap >= weapon.minRange && gap <= weapon.range + radius;
}

/** The closest enemy that will do. Buildings only come up when there's no unit: they aren't going anywhere. */
function nearest(world: World, unit: Unit, allowed: (other: Target) => boolean): Target | null {
  for (const targets of [world.units, world.buildings]) {
    let best: Target | null = null;
    let bestGap = Infinity;
    for (const other of targets) {
      if (other.owner === unit.owner) continue;
      const gap = reachTo(unit, other);
      if (gap < bestGap && allowed(other)) {
        best = other;
        bestGap = gap;
      }
    }
    if (best) return best;
  }
  return null;
}

const targetsById = (world: World) =>
  new Map<number, Target>([...world.units, ...world.buildings].map((target) => [target.id, target]));

export function applyAttack(world: World, command: Command & { kind: 'attack' }): void {
  const target = targetsById(world).get(command.targetId);
  if (!target || target.owner === command.player) return;
  const wanted = new Set(command.unitIds);
  for (const unit of world.units) {
    if (!wanted.has(unit.id) || unit.owner !== command.player || !CONFIG.units[unit.type].weapon) continue;
    unit.order = { kind: 'attack', targetId: target.id, against: isBuilding(target) ? null : target.type };
    unit.targetId = null;
    unit.post = { x: unit.x, y: unit.y };
  }
}

/** No orders from its owner: free to defend itself. */
const isIdle = (unit: Unit) => !unit.order || (unit.order.kind === 'move' && unit.order.returning);

/** Every unit picks what to do this tick, and moves if it needs to. */
export function decide(world: World, flooded: boolean, events: SimEvent[]): void {
  const byId = targetsById(world);
  for (const unit of world.units) {
    unit.still++;
    unload(world, unit, events);
    const { order } = unit;
    if (order?.kind === 'gather') {
      haul(world, unit, order, flooded, events);
      continue;
    }
    if (order?.kind === 'move' && !order.returning) {
      followMove(world, unit, order, flooded);
      continue;
    }
    if (order?.kind === 'attack') {
      unit.waiting = false;
      const target = byId.get(order.targetId) ?? anotherLike(world, unit, order.against);
      if (target) {
        order.targetId = target.id;
        close(world, unit, (isBuilding(target) && threatOnTheWay(world, unit, target, byId, flooded)) || target, flooded);
        continue;
      }
      // Job done: hold this ground.
      unit.order = null;
      unit.post = { x: unit.x, y: unit.y };
    }
    guard(world, unit, byId, flooded);
  }
}

/** Another of the same kind close by, so going after somebody's Lobbers or Haulers takes one order, not one each. */
function anotherLike(world: World, unit: Unit, type: UnitType | null): Target | null {
  if (!type) return null;
  return nearest(world, unit, (other) => other.type === type && reachTo(unit, other) <= CONFIG.combat.carryOn);
}

/** Get within range, then hold. A Lobber whose target is too close stays put, which is its weakness. */
function close(world: World, unit: Unit, target: Target, flooded: boolean): void {
  const { minRange } = CONFIG.units[unit.type].weapon!;
  if (canHit(unit, target)) return;
  const tooClose = reachTo(unit, target) < minRange;
  if (isBuilding(target)) {
    if (tooClose) backOff(world, unit, target, flooded);
    else approach(world, unit, target, flooded);
  } else if (!tooClose) {
    travelTo(world, unit, target, flooded, landmark(world.map, travelOf(unit.type), flooded, target));
  }
}

/** Go for the nearest place beside a building that isn't already held by a friend, so a group surrounds it. */
function approach(world: World, unit: Unit, target: Building, flooded: boolean): void {
  const { map } = world;
  const travel = travelOf(unit.type);
  const { radius } = CONFIG.units[unit.type];
  const held = (spot: Point) =>
    world.units.some(
      (other) =>
        other !== unit &&
        other.owner === unit.owner &&
        other.still > 0 &&
        Math.hypot(other.x - spot.x, other.y - spot.y) < (radius + CONFIG.units[other.type].radius) * 0.8,
    );
  const distance = (spot: Point) => Math.hypot(spot.x - unit.x, spot.y - unit.y);
  const sides = berths(target, radius)
    .filter(({ x, y }) => tileCost(map.tiles[tileIndex(map, x, y)]!, travel, flooded) === 1)
    .sort((a, b) => distance(a) - distance(b));
  const middle = middleOf(target);
  const goal = sides.find((spot) => !held(spot)) ?? sides[0] ?? middle;
  travelTo(world, unit, goal, flooded, tileIndex(map, middle.x, middle.y));
}

/** A building won't come any closer or run away, so it's worth stepping back from. */
function backOff(world: World, unit: Unit, target: Building, flooded: boolean): void {
  const { radius, weapon } = CONFIG.units[unit.type];
  const wall = nearestPart(target, unit);
  const gap = Math.max(0.01, reachTo(unit, target));
  const further = (weapon!.minRange + 0.5) / gap;
  const spot = { x: wall.x + (unit.x - wall.x) * further, y: wall.y + (unit.y - wall.y) * further };
  if (clearLine(world.map, travelOf(unit.type), flooded, radius, unit.x, unit.y, spot.x, spot.y)) {
    travelTo(world, unit, spot, flooded);
  }
}

/** Someone to take on within `roam` of the unit's post. It sticks with them, so nobody dithers between two. */
function pickFight(
  world: World,
  unit: Unit,
  byId: ReadonlyMap<number, Target>,
  roam: number,
  allowed: (other: Target) => boolean = () => true,
): Target | null {
  const { weapon, sight } = CONFIG.units[unit.type];
  const worthIt = (other: Target) => allowed(other) && reachTo(unit.post, other) <= roam + weapon!.range;
  let target = unit.targetId === null ? null : (byId.get(unit.targetId) ?? null);
  if (target && !worthIt(target)) target = null;
  // Look again once a second, so nobody chases one enemy past three others.
  if (!target || (world.tick + unit.id) % TICKS === 0) {
    target = nearest(world, unit, (other) => reachTo(unit, other) <= sight && worthIt(other)) ?? target;
  }
  unit.targetId = target?.id ?? null;
  return target;
}

/** Units sent at a building fight their way there, instead of hitting a wall while they're shot in the back. */
function threatOnTheWay(
  world: World,
  unit: Unit,
  goal: Building,
  byId: ReadonlyMap<number, Target>,
  flooded: boolean,
): Target | null {
  // Its post is the closest it has got by road, so a runaway can draw it aside but never lead it off.
  const { map } = world;
  const middle = middleOf(goal);
  const { cost } = flowField(map, travelOf(unit.type), flooded, tileIndex(map, middle.x, middle.y));
  if (cost[tileIndex(map, unit.x, unit.y)]! < cost[tileIndex(map, unit.post.x, unit.post.y)]!) {
    unit.post = { x: unit.x, y: unit.y };
  }
  const { minRange } = CONFIG.units[unit.type].weapon!;
  return pickFight(
    world,
    unit,
    byId,
    CONFIG.combat.detour,
    (other) => !isBuilding(other) && CONFIG.units[other.type].weapon !== null && reachTo(unit, other) >= minRange,
  );
}

/** With no orders, defend the post: take on what comes near, don't chase far, then come back. */
function guard(world: World, unit: Unit, byId: ReadonlyMap<number, Target>, flooded: boolean): void {
  const { weapon, leash } = CONFIG.units[unit.type];
  if (!weapon) return;
  const { post } = unit;
  const wasFighting = unit.targetId !== null;
  const target = pickFight(world, unit, byId, leash);

  if (target) {
    unit.order = null;
    unit.waiting = false;
    if (leash > 0) close(world, unit, target, flooded);
    return;
  }
  // Only a chase sends a unit back to its post. One nudged aside by a crowd stays where it ended up,
  // otherwise the crowd would shove for ever.
  const strayed = Math.hypot(post.x - unit.x, post.y - unit.y) > CONFIG.combat.postSlack;
  if (wasFighting && strayed && !unit.order) {
    const hub = tileIndex(world.map, post.x, post.y);
    unit.order = { kind: 'move', x: post.x, y: post.y, hub, best: 1e9, stalled: 0, returning: true };
  }
  if (unit.order?.kind === 'move') followMove(world, unit, unit.order, flooded);
  else unit.waiting = false;
}

export function fire(world: World, hurts: Hurt[], events: SimEvent[]): void {
  const byId = targetsById(world);
  for (const unit of world.units) {
    const { weapon } = CONFIG.units[unit.type];
    if (!weapon) continue;
    if (unit.reload > 0) unit.reload--;

    // Shoot the chosen target if possible, otherwise anything in reach: an order to go somewhere
    // or to chase someone never means ignoring the enemy alongside.
    const chosenId = unit.targetId ?? (unit.order?.kind === 'attack' ? unit.order.targetId : null);
    const chosen = chosenId === null ? undefined : byId.get(chosenId);
    const target = chosen && canHit(unit, chosen) ? chosen : nearest(world, unit, (other) => canHit(unit, other));
    if (!target) continue;
    const aim = isBuilding(target) ? nearestPart(target, unit) : target;
    if (unit.still > 0) turnTowards(unit, aim.x, aim.y);
    if (unit.reload > 0 || unit.still < weapon.setUp * TICKS) continue;

    unit.reload = Math.round(weapon.reload * TICKS);
    const from = { x: unit.x, y: unit.y };
    const to = { x: aim.x, y: aim.y };
    if (weapon.shell) {
      const flight = Math.max(1, Math.round((Math.hypot(to.x - from.x, to.y - from.y) / weapon.shell.speed) * TICKS));
      world.shells.push({
        owner: unit.owner,
        attackerId: unit.id,
        from,
        to,
        firedAt: world.tick,
        landsAt: world.tick + flight,
        damage: weapon.damage,
        blast: weapon.shell.blast,
      });
      events.push({ kind: 'lob', owner: unit.owner, from });
    } else {
      hurts.push({ target, amount: weapon.damage, attackerId: unit.id });
      events.push({ kind: 'shot', owner: unit.owner, type: unit.type, from, to });
    }
  }
  for (const building of world.buildings) standGuard(world, building, hurts, events);
}

/** The Base shoots the nearest enemy unit in reach. */
function standGuard(world: World, building: Building, hurts: Hurt[], events: SimEvent[]): void {
  const { id, owner, type } = building;
  const { weapon } = CONFIG.buildings[type];
  if (!weapon) return;
  if (building.reload > 0) building.reload--;
  if (building.reload > 0) return;
  const gap = (unit: Unit) => gapTo(building, unit) - CONFIG.units[unit.type].radius;
  const inReach = world.units.filter((unit) => unit.owner !== owner && gap(unit) <= weapon.range);
  if (inReach.length === 0) return;
  const target = inReach.reduce((best, unit) => (gap(unit) < gap(best) ? unit : best));
  building.reload = Math.round(weapon.reload * TICKS);
  hurts.push({ target, amount: weapon.damage, attackerId: id });
  events.push({ kind: 'shot', owner, type, from: middleOf(building), to: { x: target.x, y: target.y } });
}

export function landShells(world: World, hurts: Hurt[], events: SimEvent[]): void {
  if (world.shells.length === 0) return;
  for (const shell of world.shells) {
    if (shell.landsAt > world.tick) continue;
    events.push({ kind: 'blast', at: shell.to, radius: shell.blast });
    for (const target of [...world.units, ...world.buildings]) {
      if (target.owner === shell.owner || reachTo(shell.to, target) > shell.blast) continue;
      hurts.push({ target, amount: shell.damage, attackerId: shell.attackerId });
    }
  }
  world.shells = world.shells.filter((shell) => shell.landsAt > world.tick);
}

/** Is the sea hurting this unit right now? */
export function isDrowning(world: World, unit: { type: Unit['type']; x: number; y: number }, flooded: boolean): boolean {
  if (!flooded || travelOf(unit.type) === 'skim') return false;
  const terrain = world.map.tiles[tileIndex(world.map, unit.x, unit.y)]!;
  return !isSolid(terrain) && tileCost(terrain, 'ground', true) > 1;
}

export function drown(world: World, flooded: boolean, hurts: Hurt[]): void {
  if (!flooded) return;
  for (const unit of world.units) {
    if (!isDrowning(world, unit, flooded)) continue;
    hurts.push({ target: unit, amount: (CONFIG.units[unit.type].hp * CONFIG.tide.drownPerSecond) / TICKS, attackerId: null });
  }
}

export function settleDamage(world: World, hurts: readonly Hurt[], events: SimEvent[]): void {
  if (hurts.length === 0) return;
  const lastBlow = new Map<Target, Hurt>();
  for (const hurt of hurts) {
    const { target } = hurt;
    target.hp -= hurt.amount;
    lastBlow.set(target, hurt);
    // An idle unit under fire from beyond its sight goes after whoever is doing it.
    if (!isBuilding(target) && isIdle(target) && target.targetId === null) target.targetId = hurt.attackerId;
  }
  world.units = world.units.filter((unit) => {
    if (unit.hp > 0) return true;
    const drowned = lastBlow.get(unit)?.attackerId === null;
    events.push({ kind: 'lost', owner: unit.owner, type: unit.type, at: { x: unit.x, y: unit.y }, drowned });
    return false;
  });
  for (const building of world.buildings) {
    if (!lastBlow.has(building)) continue;
    const { owner, type, width: size } = building;
    const at = middleOf(building);
    if (building.hp > 0) {
      events.push({ kind: 'struck', owner, type, at });
      continue;
    }
    events.push({ kind: 'razed', owner, type, at, size });
    removeBuilding(world, building);
  }
}
