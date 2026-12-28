import { CONFIG } from '../config';
import type { Command, Unit, World } from './world';

const DT = 1 / CONFIG.sim.ticksPerSecond;
const TAU = Math.PI * 2;

interface Point {
  x: number;
  y: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Signed shortest turn from one angle to another. */
export function angleDelta(from: number, to: number): number {
  let delta = (to - from) % TAU;
  if (delta > Math.PI) delta -= TAU;
  if (delta < -Math.PI) delta += TAU;
  return delta;
}

export function applyMove(world: World, command: Command): void {
  if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) return;
  const wanted = new Set(command.unitIds);
  // The simulation, not the interface, enforces that you can only order your own units.
  const units = world.units.filter((unit) => wanted.has(unit.id) && unit.owner === command.player);
  if (units.length === 0) return;

  const spots = assignSpots(units, command);
  units.forEach((unit, i) => {
    const spot = spots[i]!;
    unit.order = { kind: 'move', x: spot.x, y: spot.y, best: Infinity, stalled: 0 };
  });
}

/**
 * Give every unit its own spot around the target, otherwise a group fights forever over one point.
 * Shortest pairings go first, comparing spots with where each unit already sits in the group,
 * so the group roughly keeps its shape and few paths cross.
 */
function assignSpots(units: readonly Unit[], target: Point): Point[] {
  const widest = Math.max(...units.map((unit) => CONFIG.units[unit.type].radius));
  const margin = widest;
  const { width, height } = CONFIG.map;
  const centre = {
    x: clamp(target.x, margin, width - margin),
    y: clamp(target.y, margin, height - margin),
  };
  if (units.length === 1) return [centre];

  const spots = honeycomb(centre, units.length, widest * 2 + CONFIG.movement.formationGap, margin);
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
  const taken = new Set<number>();
  for (const pair of pairs) {
    if (result[pair.unit] || taken.has(pair.spot)) continue;
    result[pair.unit] = spots[pair.spot];
    taken.add(pair.spot);
  }
  return result as Point[];
}

/** The `count` honeycomb cells nearest the centre that are on the map. */
function honeycomb(centre: Point, count: number, spacing: number, margin: number): Point[] {
  const { width, height } = CONFIG.map;
  for (let reach = Math.ceil(Math.sqrt(count)); ; reach += 2) {
    const cells: (Point & { distance: number })[] = [];
    for (let row = -reach; row <= reach; row++) {
      for (let column = -reach; column <= reach; column++) {
        const x = centre.x + (column + (row & 1 ? 0.5 : 0)) * spacing;
        const y = centre.y + row * spacing * 0.866;
        if (x < margin || y < margin || x > width - margin || y > height - margin) continue;
        cells.push({ x, y, distance: Math.hypot(x - centre.x, y - centre.y) });
      }
    }
    // In a corner most of the grid is off the map, so widen the search until enough fits.
    if (cells.length >= count) {
      return cells.sort((a, b) => a.distance - b.distance || a.y - b.y || a.x - b.x).slice(0, count);
    }
  }
}

export function moveUnits(world: World): void {
  for (const unit of world.units) if (unit.order) advance(unit);
  separate(world.units);
  const { width, height } = CONFIG.map;
  for (const unit of world.units) {
    const { radius } = CONFIG.units[unit.type];
    unit.x = clamp(unit.x, radius, width - radius);
    unit.y = clamp(unit.y, radius, height - radius);
  }
}

function advance(unit: Unit): void {
  const order = unit.order!;
  const { speed, turnRate } = CONFIG.units[unit.type];
  const { arriveDistance, patienceSeconds, settleDistance } = CONFIG.movement;

  const dx = order.x - unit.x;
  const dy = order.y - unit.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= arriveDistance) {
    unit.order = null;
    return;
  }

  if (distance < order.best - 0.01) {
    order.best = distance;
    order.stalled = 0;
  } else if (++order.stalled * DT >= patienceSeconds && distance < settleDistance) {
    unit.order = null;
    return;
  }

  // Units move the moment they are told to and turn while moving: orders must never feel ignored.
  const travel = Math.min(speed * DT, distance);
  unit.x += (dx / distance) * travel;
  unit.y += (dy / distance) * travel;
  const turn = angleDelta(unit.heading, Math.atan2(dy, dx));
  unit.heading += clamp(turn, -turnRate * DT, turnRate * DT);
}

/** Push overlapping units apart, the lighter one further. Every pair is checked: 60 units is only 1,770. */
function separate(units: readonly Unit[]): void {
  const cos = Math.cos(CONFIG.movement.sidestepRadians);
  const sin = Math.sin(CONFIG.movement.sidestepRadians);
  for (let i = 0; i < units.length; i++) {
    const a = units[i]!;
    const statsA = CONFIG.units[a.type];
    for (let j = i + 1; j < units.length; j++) {
      const b = units[j]!;
      const statsB = CONFIG.units[b.type];
      const reach = statsA.radius + statsB.radius;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (dx * dx + dy * dy >= reach * reach) continue;

      const distance = Math.hypot(dx, dy);
      // Exactly on top of each other: any direction will do, as long as it's the same every time.
      let nx = distance > 1e-6 ? dx / distance : 1;
      let ny = distance > 1e-6 ? dy / distance : 0;
      if (a.order || b.order) [nx, ny] = [nx * cos - ny * sin, nx * sin + ny * cos];

      const overlap = reach - distance;
      const shareA = statsB.mass / (statsA.mass + statsB.mass);
      a.x -= nx * overlap * shareA;
      a.y -= ny * overlap * shareA;
      b.x += nx * overlap * (1 - shareA);
      b.y += ny * overlap * (1 - shareA);
    }
  }
}
