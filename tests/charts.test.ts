import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { CHARTS, seabed, type ChartName } from '../src/sim/charts';
import { gapTo, middleOf } from '../src/sim/footprint';
import { baseOf, cutOff } from '../src/sim/haulers';
import { HIGH, LOW, ROCK, SILT, tileIndex } from '../src/sim/map';
import { createMatch } from '../src/sim/match';
import { flowField, tileCost } from '../src/sim/paths';
import { step } from '../src/sim/step';
import { spawnUnit } from '../src/sim/world';
import { move, run, setClock } from './helpers';

const { firstFloodSeconds: FLOOD, floodSeconds: LENGTH, warningSeconds: WARNING } = CONFIG.tide;

/** How far it is on foot from Base to Base. */
function crossing(name: ChartName, flooded: boolean): number {
  const map = seabed(name);
  const [home, away] = CHARTS[name].starts.map(([x, y]) => tileIndex(map, x, y)) as [number, number];
  return flowField(map, 'ground', flooded, away).cost[home]!;
}

describe.each(Object.keys(CHARTS) as ChartName[])('the %s', (name) => {
  const map = seabed(name);

  it('is the same for both sides, wrecks and all', () => {
    expect([...map.tiles].reverse()).toEqual(map.tiles);
    const { tiles } = createMatch(1, name).map;
    expect([...tiles].reverse()).toEqual(tiles);
  });

  it('leaves no dry ground that a unit could be sent to but never reach', () => {
    const [x, y] = CHARTS[name].starts[0];
    const { cost } = flowField(map, 'ground', false, tileIndex(map, x, y));
    map.tiles.forEach((terrain, tile) => {
      if (terrain === LOW || terrain === HIGH) expect(cost[tile]!).toBeLessThan(200);
    });
  });

  it('has no gap too narrow for a Bulwark', () => {
    // Every open tile must be part of some open 2x2 square.
    const open = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < map.width && y < map.height && map.tiles[y * map.width + x] !== ROCK;
    map.tiles.forEach((terrain, tile) => {
      if (terrain === ROCK) return;
      const x = tile % map.width;
      const y = Math.floor(tile / map.width);
      const roomy = [[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([dx, dy]) =>
        [[0, 0], [1, 0], [0, 1], [1, 1]].every(([ex, ey]) => open(x + dx! + ex!, y + dy! + ey!)),
      );
      expect(roomy, `tile ${x},${y}`).toBe(true);
    });
  });

  it('gives Skimmers more ground in a flood, not less', () => {
    const open = (flooded: boolean) => map.tiles.filter((terrain) => tileCost(terrain, 'skim', flooded) === 1).length;
    expect(open(true) - open(false)).toBe(map.tiles.filter((terrain) => terrain === SILT).length);
    expect(open(true)).toBeGreaterThan(open(false));
  });

  it('has a back road for an attack to take, out of sight of the short way', () => {
    for (const { x, y } of CHARTS[name].backRoads) {
      const there = tileIndex(map, x, y);
      const { cost } = flowField(map, 'ground', false, there);
      const [home, away] = CHARTS[name].starts.map(([bx, by]) => cost[tileIndex(map, bx, by)]!) as [number, number];
      expect(home + away).toBeGreaterThan(crossing(name, false) * 1.15);
      expect(home + away).toBeLessThan(crossing(name, false) * 2);
    }
  });
});

it('the Basin has a short way across that floods and a longer way round that never does', () => {
  const [dry, wet] = [crossing('basin', false), crossing('basin', true)];
  expect(wet).toBeGreaterThan(dry * 1.15);
  // Any step into water costs 60, so a cheaper total means a wholly dry route.
  expect(wet).toBeLessThan(dry + 60);
});

describe('the Ridge', () => {
  const open = (seconds: number) => {
    const world = createMatch(1, 'ridge');
    setClock(world, seconds);
    return { world, prize: world.wrecks.find(({ kind }) => kind === 'ridge')! };
  };

  it('has a road from Base to Base that no flood ever closes', () => {
    expect(crossing('ridge', true)).toBe(crossing('ridge', false));
    const { world } = open(FLOOD - WARNING);
    world.units = [];
    // Nobody at the other end to shoot them: only the sea.
    world.buildings = world.buildings.filter(({ owner }) => owner === 0);
    const army = [0, 1, 2, 3].map((i) => spawnUnit(world, 0, 'bulwark', 15 + i * 1.5, 14));
    const [x, y] = CHARTS.ridge.starts[1];
    step(world, [move(world, x - 4, y - 4)]);
    run(world, 30);
    for (const unit of army) expect([unit.hp, Math.hypot(unit.x - x, unit.y - y) < 9]).toEqual([CONFIG.units.bulwark.hp, true]);
  });

  it('leaves only two places to work in a flood: beside your Base, and the middle', () => {
    const { world } = open(0);
    const base = baseOf(world, 0)!;
    const dry = world.wrecks.filter((wreck) => !cutOff(world, wreck, base)).map(({ kind }) => kind);
    // Theirs is at the other end of the road, under their gun.
    expect(dry.sort()).toEqual(['home', 'home', 'ridge']);
  });

  it('brings its scrap in with the tide: nothing until the warning, and then there for both sides at once', () => {
    const { world, prize } = open(FLOOD - WARNING - 1);
    expect(prize.scrap).toBe(0);
    const events = run(world, 2);
    const { scrap } = CONFIG.wrecks.ridge;
    expect(events).toContainEqual({ kind: 'washedUp', wreckId: prize.id, amount: scrap });
    expect(prize.scrap).toBe(scrap);
    expect(middleOf(prize)).toEqual({ x: world.map.width / 2, y: world.map.height / 2 });
  });

  it('never leaves more than one tide’s worth, however long nobody comes for it', () => {
    const { world, prize } = open(FLOOD - 1);
    world.units = [];
    prize.scrap = 300;
    setClock(world, FLOOD + CONFIG.tide.cycleSeconds - WARNING - 1);
    const amounts = run(world, WARNING + LENGTH + 2).flatMap((event) => (event.kind === 'washedUp' ? [event.amount] : []));
    // Once, at the warning, and not again when the water goes.
    expect(amounts).toEqual([CONFIG.wrecks.ridge.washUp - 300]);
  });

  it('can be reached early: Haulers hand in what they have, wait beside it, and load the moment it fills', () => {
    const { world, prize } = open(FLOOD - WARNING - 30);
    const crew = world.units.filter(({ owner, type }) => owner === 0 && type === 'hauler');
    world.units = crew;
    crew[0]!.cargo = 8;
    const gather = { kind: 'gather' as const, player: 0, unitIds: crew.map(({ id }) => id), wreckId: prize.id };
    step(world, [gather]);
    run(world, 29);
    expect(world.scrap[0]).toBe(CONFIG.economy.startScrap + 8);
    for (const unit of crew) expect([gapTo(prize, unit) < 1, unit.cargo]).toEqual([true, 0]);
    // They're first to it: every one of them has a load aboard before anyone could walk there from a Base.
    run(world, 1 + CONFIG.economy.loadSeconds + 1);
    for (const unit of crew) expect(unit.cargo).toBe(CONFIG.wrecks.ridge.load);
    // Once it's empty again they find something else to do, unless they're told to wait for the next one.
    prize.scrap = 0;
    run(world, 30);
    for (const { order } of crew) expect(order).toMatchObject({ kind: 'gather', wreckId: world.wrecks[0]!.id });
    step(world, [gather]);
    run(world, 20);
    for (const unit of crew) expect(gapTo(prize, unit)).toBeLessThan(1);
  });

  it('sends Haulers that were waiting for it out at the warning, not after the flood', () => {
    const { world, prize } = open(FLOOD - WARNING - 30);
    for (const wreck of world.wrecks) wreck.scrap = 0;
    // With nothing left anywhere, they go home to wait for the next tide.
    const crew = world.units.filter(({ owner, type }) => owner === 0 && type === 'hauler');
    run(world, 25);
    for (const { order } of crew) expect(order).toMatchObject({ kind: 'gather', wreckId: prize.id, stage: 'shelter' });
    const banked = world.scrap[0]!;
    run(world, 5 + WARNING + 20);
    expect(world.scrap[0]).toBeGreaterThan(banked + CONFIG.wrecks.ridge.load);
    expect(crew.every(({ hp }) => hp === CONFIG.units.hauler.hp)).toBe(true);
  });
});
