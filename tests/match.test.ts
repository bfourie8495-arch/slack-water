import { describe, expect, it } from 'vitest';
import { createRival, rivalOrders, type Rival } from '../src/ai/rival';
import { CONFIG } from '../src/config';
import { power } from '../src/sim/buildings';
import { CHARTS, type ChartName } from '../src/sim/charts';
import { baseOf } from '../src/sim/haulers';
import { HIGH, terrainAt } from '../src/sim/map';
import { createCrowd, createMatch, winner } from '../src/sim/match';
import { step } from '../src/sim/step';
import { type SimEvent, type World } from '../src/sim/world';
import { run } from './helpers';

const TICKS = CONFIG.sim.ticksPerSecond;
const MAPS = Object.keys(CHARTS) as ChartName[];

interface Match {
  world: World;
  rivals: Rival[];
}
/** The rival playing for one side or both. */
const deal = (seed: number, players: readonly number[] = [0, 1], chart?: ChartName): Match => ({
  world: createMatch(seed, chart),
  rivals: players.map((player) => createRival(player, seed * 100 + player)),
});

function play({ world, rivals }: Match, seconds: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let t = 0; t < seconds * TICKS && winner(world) === null; t++) {
    events.push(...step(world, rivals.flatMap((rival) => rivalOrders(rival, world))));
  }
  return events;
}

describe('the set-up', () => {
  it.each(MAPS)('is exactly the same for both sides on the %s', (chart) => {
    const world = createMatch(5, chart);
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
    for (const world of [...MAPS.map((chart) => createMatch(1, chart)), createCrowd(1)]) {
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

describe('a whole match', () => {
  it.each(MAPS)('has both sides hauling, building and fighting on the %s', (chart) => {
    const match = deal(2, [0, 1], chart);
    const events = play(match, 330);
    const count = (kind: SimEvent['kind']) => events.filter((event) => event.kind === kind).length;
    expect(count('banked')).toBeGreaterThan(100);
    expect(count('built')).toBeGreaterThanOrEqual(6);
    expect(count('lost')).toBeGreaterThan(5);
  });

  const each = MAPS.flatMap((chart) => [1, 2, 3].map((seed) => [chart, seed] as const));
  it.each(each)('is lost by someone who does nothing, but not before they’ve had time to learn (%s, %i)', (chart, seed) => {
    const match = deal(seed, [1], chart);
    play(match, 15 * 60);
    expect(winner(match.world)).toBe(1);
    expect(match.world.tick / TICKS).toBeGreaterThan(150);
  });

  it.each(each)('comes to an end when the rival plays itself (%s, %i)', (chart, seed) => {
    const match = deal(seed, [0, 1], chart);
    play(match, 30 * 60);
    expect(winner(match.world)).not.toBeNull();
  });
});

describe('saving', () => {
  it('replays identically from the same seed', () => {
    const [one, two] = [deal(3), deal(3)];
    for (const match of [one, two]) play(match, 200);
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));
  });

  // Going up, in the first flood, and with an attack on its way.
  it.each([30, 95, 330])('carries on identically after saving and loading at %i seconds', (seconds) => {
    const match = deal(3);
    play(match, seconds);
    const loaded = JSON.parse(JSON.stringify(match)) as Match;
    for (const each of [match, loaded]) play(each, 30);
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(match));
  });
});
