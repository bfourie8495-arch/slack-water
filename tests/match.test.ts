import { describe, expect, it } from 'vitest';
import { sparringOrders } from '../src/ai/sparring';
import { CONFIG } from '../src/config';
import { power } from '../src/sim/buildings';
import { baseOf } from '../src/sim/haulers';
import { HIGH, terrainAt } from '../src/sim/map';
import { createCrowd, createMatch, winner } from '../src/sim/match';
import { step } from '../src/sim/step';
import { tideAt } from '../src/sim/tide';
import { type SimEvent, type World } from '../src/sim/world';
import { run } from './helpers';

const TICKS = CONFIG.sim.ticksPerSecond;

function play(seed: number, seconds: number, players: readonly number[] = [0, 1]): { world: World; events: SimEvent[] } {
  const world = createMatch(seed);
  const events: SimEvent[] = [];
  for (let t = 0; t < seconds * TICKS && winner(world) === null; t++) {
    events.push(...step(world, t % TICKS === 0 ? players.flatMap((player) => sparringOrders(world, player)) : []));
  }
  return { world, events };
}

describe('the set-up', () => {
  it('is exactly the same for both sides', () => {
    const world = createMatch(5);
    const { width, height } = world.map;
    expect([...world.map.tiles].reverse()).toEqual(world.map.tiles);
    const [ours, theirs] = [0, 1].map((owner) => world.units.filter((unit) => unit.owner === owner)) as [World['units'], World['units']];
    ours.forEach((unit, i) => {
      expect(theirs[i]).toMatchObject({ type: unit.type });
      expect(theirs[i]!.x).toBeCloseTo(width - unit.x, 9);
      expect(theirs[i]!.y).toBeCloseTo(height - unit.y, 9);
    });
    expect(world.scrap[0]).toBe(world.scrap[1]);
  });

  it('starts everyone clear of walls and water, with the Haulers already working', () => {
    for (const world of [createMatch(1), createCrowd(1)]) {
      for (const unit of world.units) {
        expect(terrainAt(world.map, unit.x, unit.y)).toBe(HIGH);
        if (unit.type === 'hauler') expect(unit.order?.kind).toBe('gather');
      }
    }
  });

  it('has a 60-unit version for checking the frame rate, within the power limit', () => {
    const world = createCrowd(1);
    expect(world.units).toHaveLength(60);
    for (const player of [0, 1]) expect(power(world, player)).toEqual({ running: 30, ordered: 0, limit: 30 });
  });
});

describe('winning', () => {
  it('means destroying the Base, and nothing else', () => {
    const world = createMatch(1);
    expect(winner(world)).toBeNull();
    world.units = world.units.filter((unit) => unit.owner === 0);
    expect(winner(world)).toBeNull();
    world.buildings = world.buildings.filter((building) => building !== baseOf(world, 1));
    expect(winner(world)).toBe(0);
    world.buildings = [];
    expect(winner(world)).toBe('draw');
    run(world, 2);
  });
});

describe('the stand-in opponent', () => {
  it('builds an economy and an army within the same rules as you', () => {
    const { world, events } = play(2, 200);
    for (const player of [0, 1]) {
      const own = world.buildings.filter(({ owner }) => owner === player).map(({ type }) => type);
      expect(own).toContain('workshop');
      expect(own).toContain('generator');
      expect(world.scrap[player]).toBeGreaterThanOrEqual(0);
      const { running, ordered, limit } = power(world, player);
      expect(running + ordered).toBeLessThanOrEqual(limit);
    }
    expect(events.filter((event) => event.kind === 'banked').length).toBeGreaterThan(100);
  });

  it('can only give orders, like you: it never changes anything itself', () => {
    const { world } = play(1, 100);
    for (let t = 0; t < 60; t++) {
      const before = JSON.stringify(world);
      const orders = sparringOrders(world, 1);
      expect(JSON.stringify(world)).toBe(before);
      expect(orders.every(({ player }) => player === 1)).toBe(true);
      step(world, orders);
      run(world, 1);
    }
  });

  it.each([1, 2, 3])('keeps its slow units out of the second flood, when its attack is under way (%i)', (seed) => {
    const { firstFloodSeconds, cycleSeconds } = CONFIG.tide;
    const { world, events } = play(seed, firstFloodSeconds + cycleSeconds + 10);
    expect(tideAt(world.tick).phase).toBe('flood');
    expect(events.filter((event) => event.kind === 'lost' && event.drowned)).toEqual([]);
    for (const unit of world.units) if (unit.type !== 'skimmer') expect(terrainAt(world.map, unit.x, unit.y)).toBe(HIGH);
  });

  it.each([1, 2, 3])('beats someone who does nothing (%i)', (seed) => {
    const { world } = play(seed, 15 * 60, [1]);
    expect(winner(world)).toBe(1);
  });

  it.each([1, 2])('finishes a match against itself (%i)', (seed) => {
    const { world } = play(seed, 25 * 60);
    expect(winner(world)).not.toBeNull();
  });
});

describe('saving', () => {
  it('replays identically from the same seed', () => {
    expect(JSON.stringify(play(3, 150).world)).toBe(JSON.stringify(play(3, 150).world));
  });

  it.each([30, 95, 170])('carries on identically after saving and loading at %i seconds', (seconds) => {
    const { world } = play(3, seconds);
    const loaded = JSON.parse(JSON.stringify(world)) as World;
    for (const each of [world, loaded]) {
      for (let t = 0; t < 30 * TICKS; t++) step(each, t % TICKS === 0 ? [0, 1].flatMap((player) => sparringOrders(each, player)) : []);
    }
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(world));
  });
});
