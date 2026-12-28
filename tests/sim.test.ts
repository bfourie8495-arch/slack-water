import { describe, expect, it } from 'vitest';
import { CONFIG, UNIT_TYPES } from '../src/config';
import { createTrialWorld, createWorld, spawnUnit, step, type Command, type World } from '../src/sim/world';

const TICKS = CONFIG.sim.ticksPerSecond;
const run = (world: World, seconds: number) => {
  for (let i = 0; i < seconds * TICKS; i++) step(world);
};
const move = (world: World, x: number, y: number, unitIds = world.units.map((u) => u.id)): Command => ({
  kind: 'move',
  player: 0,
  unitIds,
  x,
  y,
});

/** How deep the worst pair of units is overlapping, in tiles. */
function worstOverlap(world: World): number {
  let worst = 0;
  world.units.forEach((a, i) => {
    for (const b of world.units.slice(i + 1)) {
      const reach = CONFIG.units[a.type].radius + CONFIG.units[b.type].radius;
      worst = Math.max(worst, reach - Math.hypot(a.x - b.x, a.y - b.y));
    }
  });
  return worst;
}

describe('one unit', () => {
  it.each(UNIT_TYPES)('%s reaches the exact spot in the time its speed implies', (type) => {
    const world = createWorld(1);
    const unit = spawnUnit(world, 0, type, 10, 10);
    step(world, [move(world, 22, 15)]);
    const expected = 13 / CONFIG.units[type].speed;
    run(world, expected - 0.3);
    expect(unit.order).not.toBeNull();
    run(world, 0.6);
    expect(unit.order).toBeNull();
    expect(Math.hypot(unit.x - 22, unit.y - 15)).toBeLessThan(0.1);
  });

  it('starts moving on the tick the order arrives', () => {
    const world = createWorld(1);
    const unit = spawnUnit(world, 0, 'bulwark', 10, 10, Math.PI);
    step(world, [move(world, 20, 10)]);
    expect(unit.x).toBeGreaterThan(10);
  });

  it('stops at the edge when sent off the map', () => {
    const world = createWorld(1);
    const unit = spawnUnit(world, 0, 'skimmer', 5, 5);
    step(world, [move(world, -50, 900)]);
    run(world, 15);
    const { radius } = CONFIG.units.skimmer;
    expect(unit.order).toBeNull();
    expect(unit.x).toBeCloseTo(radius, 1);
    expect(unit.y).toBeCloseTo(CONFIG.map.height - radius, 1);
  });

  it('turns the short way round', () => {
    const world = createWorld(1);
    const unit = spawnUnit(world, 0, 'lobber', 30, 20, 3);
    step(world, [move(world, 20, 19)]); // just the other side of straight left
    run(world, 1);
    expect(unit.heading).toBeGreaterThan(3);
  });
});

describe('groups', () => {
  it.each([
    [20, 12, 10],
    [60, 12, 10],
    [60, 0, 0], // a corner: most of the usual formation is off the map
    [60, 32, 20], // on the spot
  ])('%i units sent to (%i, %i) all settle, on the map and not stacked', (count, x, y) => {
    const world = createTrialWorld(7, count);
    step(world, [move(world, x, y)]);
    run(world, 45);
    expect(world.units.filter((unit) => unit.order)).toHaveLength(0);
    expect(worstOverlap(world)).toBeLessThan(0.08);
    for (const unit of world.units) {
      expect(unit.x).toBeGreaterThanOrEqual(0);
      expect(unit.y).toBeGreaterThanOrEqual(0);
      expect(Math.hypot(unit.x - x, unit.y - y)).toBeLessThan(count === 60 ? 13 : 5);
    }
  });

  it('stay still once settled', () => {
    const world = createTrialWorld(7, 60);
    step(world, [move(world, 15, 15)]);
    run(world, 45);
    const before = world.units.map((unit) => [unit.x, unit.y]);
    run(world, 5);
    world.units.forEach((unit, i) => {
      expect(Math.hypot(unit.x - before[i]![0]!, unit.y - before[i]![1]!)).toBeLessThan(0.1);
    });
  });

  it('meeting head-on slide past instead of locking', () => {
    const world = createWorld(1);
    const a = spawnUnit(world, 0, 'bulwark', 10, 20);
    const b = spawnUnit(world, 0, 'bulwark', 20, 20);
    step(world, [move(world, 20, 20, [a.id]), move(world, 10, 20, [b.id])]);
    run(world, 10);
    expect(Math.hypot(a.x - 20, a.y - 20)).toBeLessThan(0.2);
    expect(Math.hypot(b.x - 10, b.y - 20)).toBeLessThan(0.2);
  });

  it('get past a parked crowd', () => {
    const world = createTrialWorld(3, 60);
    const runner = spawnUnit(world, 0, 'skimmer', 4, 20);
    step(world, [move(world, 60, 20, [runner.id])]);
    run(world, 40);
    expect(Math.hypot(runner.x - 60, runner.y - 20)).toBeLessThan(0.2);
  });

  it('settle around a crowd already parked in a corner instead of shoving for ever', () => {
    const world = createTrialWorld(5, 60);
    const ids = world.units.map((unit) => unit.id);
    step(world, [move(world, 0, 0, ids.slice(0, 30))]);
    run(world, 40);
    step(world, [move(world, 0, 0, ids.slice(30))]);
    run(world, 40);
    expect(world.units.filter((unit) => unit.order)).toHaveLength(0);
    expect(worstOverlap(world)).toBeLessThan(0.15);
  });
});

describe('rules', () => {
  it("ignores orders for another crew's units, unknown units and nonsense places", () => {
    const world = createWorld(1);
    const mine = spawnUnit(world, 0, 'hauler', 10, 10);
    const theirs = spawnUnit(world, 1, 'hauler', 20, 10);
    step(world, [move(world, 30, 30, [theirs.id, 999]), move(world, NaN, 5, [mine.id])]);
    expect(theirs.order).toBeNull();
    expect(mine.order).toBeNull();
  });

  it('plays out identically from the same seed and orders', () => {
    const play = () => {
      const world = createTrialWorld(42, 60);
      step(world, [move(world, 50, 30)]);
      run(world, 4);
      step(world, [move(world, 8, 8, world.units.slice(0, 25).map((u) => u.id))]);
      run(world, 6);
      return JSON.stringify(world);
    };
    expect(play()).toBe(play());
  });

  // Straight after the order matters: its `best` starts at Infinity, which JSON can't store.
  it.each([0, 3])('carries on identically after saving and loading %i seconds into a move', (seconds) => {
    const original = createTrialWorld(42, 20);
    step(original, [move(original, 50, 30)]);
    run(original, seconds);
    const loaded = JSON.parse(JSON.stringify(original)) as World;
    run(original, 5);
    run(loaded, 5);
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(original));
  });
});
