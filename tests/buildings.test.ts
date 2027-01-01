import { describe, expect, it } from 'vitest';
import { CONFIG, UNIT_TYPES, type BuildingType, type UnitType } from '../src/config';
import { addBuilding, canPlace, nearestSite } from '../src/sim/buildings';
import { gapTo, middleOf } from '../src/sim/footprint';
import { CHARTS } from '../src/sim/charts';
import { flatMap, HIGH, isSolid, LOW, ROCK, stamp, tileIndex, type GameMap } from '../src/sim/map';
import { createMatch } from '../src/sim/match';
import { flowField } from '../src/sim/paths';
import { nextRandom } from '../src/sim/rng';
import { step } from '../src/sim/step';
import { createWorld, spawnUnit, type Command, type World } from '../src/sim/world';
import { move, run } from './helpers';

const TICKS = CONFIG.sim.ticksPerSecond;
const ARMED = UNIT_TYPES.filter((type) => CONFIG.units[type].weapon);
const build = (type: BuildingType, left: number, top: number, player = 0): Command => ({ kind: 'build', player, type, left, top });
const attack = (unitId: number, targetId: number, player = 0): Command => ({ kind: 'attack', player, unitIds: [unitId], targetId });

/** Base at (10,18) to (14,22) on flat dry ground, with plenty of scrap. */
function yard(): World {
  const world = createWorld(1, flatMap());
  addBuilding(world, 0, 'base', 10, 18);
  world.scrap = [1000, 1000];
  return world;
}

/** Every open tile must be part of some open 2x2 square, or a Bulwark could get stuck. */
function tightSpots(map: GameMap): string[] {
  const open = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < map.width && y < map.height && !isSolid(map.tiles[y * map.width + x]!);
  return map.tiles.flatMap((terrain, tile) => {
    if (isSolid(terrain)) return [];
    const x = tile % map.width;
    const y = Math.floor(tile / map.width);
    const roomy = [[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([dx, dy]) =>
      [[0, 0], [1, 0], [0, 1], [1, 1]].every(([ex, ey]) => open(x + dx! + ex!, y + dy! + ey!)),
    );
    return roomy ? [] : [`${x},${y}`];
  });
}

describe('putting up a building', () => {
  it('costs what it says, goes up in the time it says, and only then works', () => {
    const world = yard();
    const { cost, buildSeconds, hp } = CONFIG.buildings.workshop;
    step(world, [build('workshop', 17, 18)]);
    const shop = world.buildings[1]!;
    expect(world.scrap[0]).toBe(1000 - cost);
    expect(shop.hp).toBeLessThan(hp * 0.12);
    run(world, buildSeconds / 2);
    expect(shop.hp / hp).toBeCloseTo(0.55, 1);
    step(world, [{ kind: 'make', player: 0, type: 'skimmer' }]);
    expect(shop.queue).toEqual([]);
    const events = run(world, buildSeconds / 2);
    expect(events).toContainEqual(expect.objectContaining({ kind: 'built', type: 'workshop' }));
    expect(shop.hp).toBe(hp);
    step(world, [{ kind: 'make', player: 0, type: 'skimmer' }]);
    expect(shop.queue).toHaveLength(1);
  });

  it('keeps damage taken while it was going up', () => {
    const world = yard();
    step(world, [build('generator', 17, 18)]);
    run(world, 5);
    world.buildings[1]!.hp -= 50;
    run(world, 15);
    expect(world.buildings[1]!.hp).toBe(CONFIG.buildings.generator.hp - 50);
  });

  it('is refused off the map, out of reach, too close to anything solid, on low ground, or without the scrap', () => {
    const world = yard();
    world.map = stamp(world.map, { left: 18, top: 10, width: 2, height: 2 }, ROCK);
    world.map = stamp(world.map, { left: 10, top: 28, width: 3, height: 3 }, LOW);
    const allowed = (type: BuildingType, left: number, top: number) => canPlace(world, 0, type, left, top);
    expect(allowed('generator', 16, 18)).toBe(true);
    expect(allowed('generator', 15, 18)).toBe(false); // one tile from the Base
    expect(allowed('generator', 11, 19)).toBe(false); // on top of it
    expect(allowed('generator', 18, 13)).toBe(false); // one tile from the rock
    expect(allowed('generator', 18, 14)).toBe(true);
    expect(allowed('generator', 10, 27)).toBe(false); // half on low ground
    expect(allowed('generator', 6, 1)).toBe(false); // too far
    expect(allowed('generator', 1, 19)).toBe(false); // too narrow a gap at the edge
    expect(allowed('generator', 2, 19)).toBe(true);
    expect(allowed('generator', 16.5, 18)).toBe(false);
    expect(allowed('base', 17, 18)).toBe(false);
    expect(canPlace(world, 1, 'generator', 16, 18)).toBe(false); // not their Base

    world.scrap[0] = CONFIG.buildings.generator.cost - 1;
    step(world, [build('generator', 16, 18), build('generator', 11, 19)]);
    expect(world.buildings).toHaveLength(1);
    expect(world.scrap[0]).toBe(CONFIG.buildings.generator.cost - 1);
  });

  it('can reach further from each new building, once it is finished', () => {
    const world = yard();
    step(world, [build('generator', 20, 19)]);
    expect(canPlace(world, 0, 'generator', 27, 19)).toBe(false);
    run(world, CONFIG.buildings.generator.buildSeconds);
    expect(canPlace(world, 0, 'generator', 27, 19)).toBe(true);
  });

  it('suggests the closest allowed site to where you point', () => {
    const world = yard();
    expect(nearestSite(world, 0, 'workshop', { x: 18.5, y: 19.5 })).toEqual({ left: 17, top: 18 });
    const beside = nearestSite(world, 0, 'workshop', { x: 13.5, y: 20 })!;
    expect(beside.left).toBe(14 + CONFIG.economy.clearance);
    const far = nearestSite(world, 0, 'workshop', { x: 60, y: 20 })!;
    expect(canPlace(world, 0, 'workshop', far.left, far.top)).toBe(true);
    expect(far.left).toBeGreaterThan(18);
    expect(nearestSite(world, 1, 'workshop', { x: 20, y: 20 })).toBeNull();
  });

  it('moves anyone standing there out of the way', () => {
    const world = yard();
    for (let i = 0; i < 9; i++) spawnUnit(world, i % 2, UNIT_TYPES[i % 4]!, 17.3 + (i % 3) * 1.1, 18.4 + Math.floor(i / 3) * 1.1).hp = 1e9;
    step(world, [build('workshop', 17, 18)]);
    for (const unit of world.units) expect(gapTo(world.buildings[1]!, unit)).toBeGreaterThan(CONFIG.units[unit.type].radius * 0.9);
  });
});

describe('buildings and routes', () => {
  it('units go round a new building in their way, and straight through once it’s gone', () => {
    const cross = (world: World) => {
      const unit = spawnUnit(world, 0, 'bulwark', 16, 20);
      step(world, [move(world, 30, 20, [unit.id])]);
      let widest = 0;
      for (let i = 0; i < 20 * TICKS && unit.order; i++) {
        step(world);
        widest = Math.max(widest, Math.abs(unit.y - 20));
        for (const building of world.buildings) expect(gapTo(building, unit)).toBeGreaterThan(CONFIG.units.bulwark.radius - 0.02);
      }
      expect(unit.x).toBeCloseTo(30, 0);
      return widest;
    };
    const world = yard();
    expect(cross(world)).toBeLessThan(0.1);
    const shop = addBuilding(world, 0, 'workshop', 21, 18);
    expect(cross(world)).toBeGreaterThan(1.5);
    shop.hp = 0.1;
    spawnUnit(world, 1, 'skimmer', 22, 16.8);
    run(world, 1);
    expect(world.buildings).toHaveLength(1);
    expect(world.map.tiles[tileIndex(world.map, 22, 19)]).toBe(HIGH);
    world.units = [];
    expect(cross(world)).toBeLessThan(0.1);
  });

  it('a unit already on its way takes the new route', () => {
    const world = yard();
    const unit = spawnUnit(world, 0, 'lobber', 16, 24);
    step(world, [move(world, 34, 24, [unit.id])]);
    run(world, 1);
    addBuilding(world, 0, 'workshop', 22, 22);
    run(world, 14);
    expect(Math.hypot(unit.x - 34, unit.y - 24)).toBeLessThan(0.2);
  });

  it.each([1, 2, 3])('however many you put up, no gap is too tight and no Base is cut off (%i)', (seed) => {
    const world = createMatch(seed);
    const [[x, y], theirs] = CHARTS.basin.starts;
    const [home, away] = [tileIndex(world.map, x, y - 3), tileIndex(world.map, ...theirs)];
    expect(tightSpots(world.map)).toEqual([]);
    const before = flowField(world.map, 'ground', true, away).cost[home]!;
    let refused = 0;
    while (refused < 15) {
      const point = { x: nextRandom(world.rng) * 64, y: nextRandom(world.rng) * 40 };
      const type = nextRandom(world.rng) < 0.5 ? 'workshop' : 'generator';
      const site = nearestSite(world, 0, type, point);
      if (!site) refused++;
      else addBuilding(world, 0, type, site.left, site.top);
    }
    expect(world.buildings.length).toBeGreaterThan(15);
    expect(tightSpots(world.map)).toEqual([]);
    // Still a dry way round, even in a flood: one step into the water would add 60.
    expect(flowField(world.map, 'ground', true, away).cost[home]!).toBeLessThan(before + 40);
  });
});

describe('attacking a building', () => {
  it.each(ARMED)('a %s can bring one down, from any side and from right up against it', (type: UnitType) => {
    for (const [x, y] of [[40, 20], [30, 8], [31.5, 34], [20, 20], [28, 20], [31, 16.8]] as const) {
      const world = yard();
      const target = addBuilding(world, 1, 'workshop', 30, 19);
      target.hp = 100;
      const unit = spawnUnit(world, 0, type, x, y);
      step(world, [attack(unit.id, target.id)]);
      run(world, 45);
      expect(world.buildings, `${type} from ${x},${y}`).toHaveLength(1);
      expect(unit.order).toBeNull();
    }
  });

  it('a group spreads round it rather than queueing', () => {
    const world = yard();
    const target = addBuilding(world, 1, 'base', 40, 18);
    const crew = Array.from({ length: 10 }, (_, i) => spawnUnit(world, 0, 'bulwark', 30, 13 + i * 1.4));
    step(world, crew.map((unit) => attack(unit.id, target.id)));
    run(world, 14);
    const inReach = crew.filter((unit) => gapTo(target, unit) <= CONFIG.units.bulwark.weapon.range + CONFIG.units.bulwark.radius);
    expect(inReach.length).toBeGreaterThanOrEqual(8);
  });

  it('idle units deal with enemy units first, then with buildings in sight', () => {
    const world = yard();
    const target = addBuilding(world, 1, 'generator', 33, 19);
    const guard = spawnUnit(world, 0, 'skimmer', 28, 20);
    const foe = spawnUnit(world, 1, 'hauler', 24, 20);
    step(world);
    expect(guard.targetId).toBe(foe.id);
    run(world, 15);
    expect(world.units).toEqual([guard]);
    expect(guard.targetId).toBe(target.id);
    const { damage, reload } = CONFIG.units.skimmer.weapon;
    run(world, (target.hp / damage) * reload + 5);
    expect(world.buildings).toHaveLength(1);
  });

  it('shells hit enemy buildings and units together, and never their own', () => {
    const world = yard();
    const own = addBuilding(world, 0, 'generator', 24, 22);
    const target = addBuilding(world, 1, 'generator', 24, 18);
    // Right beside where the shell lands. A fighter there would be shot at first, and this is about the blast.
    const bystander = spawnUnit(world, 1, 'hauler', 23.4, 19);
    const lobber = spawnUnit(world, 0, 'lobber', 17, 19);
    step(world, [attack(lobber.id, target.id)]);
    run(world, 6);
    expect(target.hp).toBeLessThan(CONFIG.buildings.generator.hp);
    expect(bystander.hp).toBeLessThan(CONFIG.units.hauler.hp);
    expect(own.hp).toBe(CONFIG.buildings.generator.hp);
  });

  it('can’t be ordered against your own', () => {
    const world = yard();
    const unit = spawnUnit(world, 0, 'bulwark', 20, 20);
    step(world, [attack(unit.id, world.buildings[0]!.id)]);
    expect(unit.order).toBeNull();
  });

  describe('a Base with nobody home', () => {
    /** Player 1 sends these units at player 0's Base from 16 tiles away. */
    const siege = (crew: Partial<Record<UnitType, number>>) => {
      const world = yard();
      const base = world.buildings[0]!;
      const types = ARMED.flatMap((type) => new Array<UnitType>(crew[type] ?? 0).fill(type));
      const army = types.map((type, i) => spawnUnit(world, 1, type, 30, 10 + i * 1.5));
      step(world, [{ kind: 'attack', player: 1, unitIds: army.map(({ id }) => id), targetId: base.id }]);
      return { world, base };
    };

    it('sees off a raider or two, without hurting its own side', () => {
      const { world, base } = siege({ skimmer: 2 });
      const hauler = spawnUnit(world, 0, 'hauler', 15, 24);
      run(world, 20);
      expect(world.units).toEqual([hauler]);
      expect(hauler.hp).toBe(CONFIG.units.hauler.hp);
      expect(base.hp).toBeGreaterThan(CONFIG.buildings.base.hp * 0.95);
    });

    it('falls to an army inside a minute, with most of the army left', () => {
      const { world } = siege({ bulwark: 4, skimmer: 6, lobber: 4 });
      run(world, 60);
      expect(world.buildings).toEqual([]);
      expect(world.units.length).toBeGreaterThan(7);
    });

    it('can be shelled from beyond its reach', () => {
      const { world, base } = siege({ lobber: 2 });
      run(world, 30);
      expect(base.hp).toBeLessThan(CONFIG.buildings.base.hp);
      expect(world.units.map(({ hp }) => hp)).toEqual([CONFIG.units.lobber.hp, CONFIG.units.lobber.hp]);
    });
  });

  it('tells the screen where and how big when one falls', () => {
    const world = yard();
    const target = addBuilding(world, 1, 'generator', 24, 18);
    target.hp = 1;
    spawnUnit(world, 0, 'skimmer', 23, 19);
    expect(run(world, 1)).toContainEqual({ kind: 'razed', owner: 1, type: 'generator', at: middleOf(target), size: 2 });
  });
});
