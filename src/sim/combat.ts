import { CONFIG } from '../config';
import { tileIndex } from './map';
import { followMove, travelTo, turnTowards } from './movement';
import { landmark, tileCost, travelOf } from './paths';
import type { Command, SimEvent, Unit, World } from './world';

const TICKS = CONFIG.sim.ticksPerSecond;

/** Damage waiting to be applied. Everything lands at once at the end of the tick, so list order can't matter. */
export interface Hurt {
  unit: Unit;
  amount: number;
  /** Null when the sea did it. */
  attackerId: number | null;
}

/** Distance from one unit to the near edge of another. */
const gapTo = (unit: Unit, target: Unit) =>
  Math.hypot(target.x - unit.x, target.y - unit.y) - CONFIG.units[target.type].radius;

function canHit(unit: Unit, target: Unit): boolean {
  const { weapon, radius } = CONFIG.units[unit.type];
  if (!weapon) return false;
  const gap = gapTo(unit, target);
  return gap >= weapon.minRange && gap <= weapon.range + radius;
}

function nearest(units: readonly Unit[], unit: Unit, allowed: (other: Unit) => boolean): Unit | null {
  let best: Unit | null = null;
  let bestGap = Infinity;
  for (const other of units) {
    if (other.owner === unit.owner) continue;
    const gap = gapTo(unit, other);
    if (gap < bestGap && allowed(other)) {
      best = other;
      bestGap = gap;
    }
  }
  return best;
}

export function applyAttack(world: World, command: Command & { kind: 'attack' }): void {
  const target = world.units.find((unit) => unit.id === command.targetId);
  if (!target || target.owner === command.player) return;
  const wanted = new Set(command.unitIds);
  for (const unit of world.units) {
    if (!wanted.has(unit.id) || unit.owner !== command.player || !CONFIG.units[unit.type].weapon) continue;
    unit.order = { kind: 'attack', targetId: target.id };
    unit.targetId = null;
  }
}

/** No orders from its owner: free to defend itself. */
const isIdle = (unit: Unit) => !unit.order || (unit.order.kind === 'move' && unit.order.returning);

/** Every unit picks what to do this tick, and moves if it needs to. */
export function decide(world: World, flooded: boolean): void {
  const byId = new Map(world.units.map((unit) => [unit.id, unit]));
  for (const unit of world.units) {
    unit.still++;
    const { order } = unit;
    if (order?.kind === 'move' && !order.returning) {
      followMove(world, unit, order, flooded);
      continue;
    }
    if (order?.kind === 'attack') {
      unit.waiting = false;
      const target = byId.get(order.targetId);
      if (target) {
        close(world, unit, target, flooded);
        continue;
      }
      // Job done: hold this ground.
      unit.order = null;
      unit.post = { x: unit.x, y: unit.y };
    }
    guard(world, unit, byId, flooded);
  }
}

/** Get within range, then hold. A Lobber whose target is too close stays put, which is its weakness. */
function close(world: World, unit: Unit, target: Unit, flooded: boolean): void {
  const { weapon } = CONFIG.units[unit.type];
  if (canHit(unit, target) || gapTo(unit, target) < weapon!.minRange) return;
  travelTo(world, unit, target, flooded, landmark(world.map, travelOf(unit.type), flooded, target));
}

/** With no orders, defend the post: take on what comes near, don't chase far, then come back. */
function guard(world: World, unit: Unit, byId: Map<number, Unit>, flooded: boolean): void {
  const { weapon, sight, leash } = CONFIG.units[unit.type];
  if (!weapon) return;
  const { post } = unit;
  const worthIt = (other: Unit) => Math.hypot(other.x - post.x, other.y - post.y) <= leash + weapon.range;
  const wasFighting = unit.targetId !== null;
  let target = wasFighting ? (byId.get(unit.targetId!) ?? null) : null;
  if (target && !worthIt(target)) target = null;
  // Look again once a second, so nobody chases one enemy past three others.
  if (!target || (world.tick + unit.id) % TICKS === 0) {
    target = nearest(world.units, unit, (other) => gapTo(unit, other) <= sight && worthIt(other)) ?? target;
  }
  unit.targetId = target?.id ?? null;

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
  const byId = new Map(world.units.map((unit) => [unit.id, unit]));
  for (const unit of world.units) {
    const { weapon } = CONFIG.units[unit.type];
    if (!weapon) continue;
    if (unit.reload > 0) unit.reload--;

    // Shoot the chosen target if possible, otherwise anything in reach: an order to go somewhere
    // or to chase someone never means ignoring the enemy alongside.
    const chosenId = unit.order?.kind === 'attack' ? unit.order.targetId : unit.targetId;
    const chosen = chosenId === null ? undefined : byId.get(chosenId);
    const target = chosen && canHit(unit, chosen) ? chosen : nearest(world.units, unit, (other) => canHit(unit, other));
    if (!target) continue;
    if (unit.still > 0) turnTowards(unit, target.x, target.y);
    if (unit.reload > 0 || unit.still < weapon.setUp * TICKS) continue;

    unit.reload = Math.round(weapon.reload * TICKS);
    const from = { x: unit.x, y: unit.y };
    const to = { x: target.x, y: target.y };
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
      hurts.push({ unit: target, amount: weapon.damage, attackerId: unit.id });
      events.push({ kind: 'shot', owner: unit.owner, type: unit.type, from, to });
    }
  }
}

export function landShells(world: World, hurts: Hurt[], events: SimEvent[]): void {
  if (world.shells.length === 0) return;
  for (const shell of world.shells) {
    if (shell.landsAt > world.tick) continue;
    events.push({ kind: 'blast', at: shell.to, radius: shell.blast });
    for (const unit of world.units) {
      if (unit.owner === shell.owner) continue;
      const gap = Math.hypot(unit.x - shell.to.x, unit.y - shell.to.y) - CONFIG.units[unit.type].radius;
      if (gap <= shell.blast) hurts.push({ unit, amount: shell.damage, attackerId: shell.attackerId });
    }
  }
  world.shells = world.shells.filter((shell) => shell.landsAt > world.tick);
}

/** Is the sea hurting this unit right now? */
export function isDrowning(world: World, unit: { type: Unit['type']; x: number; y: number }, flooded: boolean): boolean {
  if (!flooded || travelOf(unit.type) === 'skim') return false;
  return tileCost(world.map.tiles[tileIndex(world.map, unit.x, unit.y)]!, 'ground', true) > 1;
}

export function drown(world: World, flooded: boolean, hurts: Hurt[]): void {
  if (!flooded) return;
  for (const unit of world.units) {
    if (!isDrowning(world, unit, flooded)) continue;
    hurts.push({ unit, amount: (CONFIG.units[unit.type].hp * CONFIG.tide.drownPerSecond) / TICKS, attackerId: null });
  }
}

export function settleDamage(world: World, hurts: readonly Hurt[], events: SimEvent[]): void {
  if (hurts.length === 0) return;
  const lastBlow = new Map<Unit, Hurt>();
  for (const hurt of hurts) {
    hurt.unit.hp -= hurt.amount;
    lastBlow.set(hurt.unit, hurt);
    // An idle unit under fire from beyond its sight goes after whoever is doing it.
    if (isIdle(hurt.unit) && hurt.unit.targetId === null) hurt.unit.targetId = hurt.attackerId;
  }
  world.units = world.units.filter((unit) => {
    if (unit.hp > 0) return true;
    const drowned = lastBlow.get(unit)?.attackerId === null;
    events.push({ kind: 'lost', owner: unit.owner, type: unit.type, at: { x: unit.x, y: unit.y }, drowned });
    return false;
  });
}
