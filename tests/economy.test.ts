import { describe, expect, it } from 'vitest';
import { CONFIG, type UnitType } from '../src/config';
import { addBuilding, power } from '../src/sim/buildings';
import type { ChartName } from '../src/sim/charts';
import { gapTo } from '../src/sim/footprint';
import { flatMap, parseMap, stamp, SILT } from '../src/sim/map';
import { addWreck, createMatch } from '../src/sim/match';
import { step } from '../src/sim/step';
import { createWorld, spawnUnit, type Building, type Command, type Unit, type World, type Wreck } from '../src/sim/world';
import { move, run, setClock } from './helpers';

const TICKS = CONFIG.sim.ticksPerSecond;
const { firstFloodSeconds: FLOOD, floodSeconds: LENGTH, warningSeconds: WARNING } = CONFIG.tide;

const gather = (units: readonly Unit[], wreck: Wreck, player = 0): Command => ({
  kind: 'gather',
  player,
  unitIds: units.map(({ id }) => id),
  wreckId: wreck.id,
});
const make = (type: UnitType, player = 0): Command => ({ kind: 'make', player, type });
const cancel = (type: UnitType): Command => ({ kind: 'cancel', player: 0, type });

/** A flat dry map with a Base on the left and one wreck to its right. */
function yard(kind: Wreck['kind'] = 'home'): { world: World; base: Building; wreck: Wreck } {
  const world = createWorld(1, flatMap());
  const base = addBuilding(world, 0, 'base', 10, 18);
  const wreck = addWreck(world, { kind, left: 20, top: 19, ...size(kind) });
  return { world, base, wreck };
}
const size = (kind: Wreck['kind']) => ({ width: CONFIG.wrecks[kind].width, height: CONFIG.wrecks[kind].height });
const aboard = (world: World) => world.units.reduce((sum, unit) => sum + unit.cargo, 0);

describe('hauling', () => {
  it('goes back and forth by itself, and no scrap appears or vanishes on the way', () => {
    const { world, wreck } = yard();
    const crew = [18, 20, 22].map((y) => spawnUnit(world, 0, 'hauler', 16, y));
    step(world, [gather(crew, wreck)]);
    let trips = 0;
    for (let i = 0; i < 60 * TICKS; i++) {
      trips += step(world).filter((event) => event.kind === 'banked').length;
      expect(world.scrap[0]! + aboard(world) + wreck.scrap).toBe(CONFIG.wrecks.home.scrap);
    }
    expect(trips).toBeGreaterThanOrEqual(15);
    expect(world.scrap[0]).toBe(trips * CONFIG.wrecks.home.load);
  });

  it('carries more from a richer wreck', () => {
    const kinds = ['home', 'causeway', 'basin', 'island'] as const;
    const loads = kinds.map((kind) => {
      const { world, wreck } = yard(kind);
      step(world, [gather([spawnUnit(world, 0, 'hauler', 18, 20)], wreck)]);
      return run(world, 15).find((event) => event.kind === 'banked')!.amount;
    });
    expect(loads).toEqual(kinds.map((kind) => CONFIG.wrecks[kind].load));
    expect([...loads].sort((a, b) => a - b)).toEqual(loads);
  });

  it('spreads round a wreck instead of piling up', () => {
    const { world, wreck } = yard();
    const crew = Array.from({ length: 8 }, (_, i) => spawnUnit(world, 0, 'hauler', 17, 15 + i * 1.2));
    step(world, [gather(crew, wreck)]);
    let together = 0;
    for (let i = 0; i < 30 * TICKS; i++) {
      step(world);
      const loading = crew.filter(({ order }) => order?.kind === 'gather' && order.stage === 'load');
      together = Math.max(together, loading.length);
      for (const a of loading) for (const b of loading) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.9);
    }
    expect(together).toBeGreaterThanOrEqual(5);
  });

  it('takes the last scrap, moves on to the next wreck, and stops when there is none', () => {
    const { world, wreck } = yard();
    const next = addWreck(world, { kind: 'home', left: 20, top: 27, ...size('home') });
    wreck.scrap = 13;
    next.scrap = 10;
    const hauler = spawnUnit(world, 0, 'hauler', 18, 20);
    step(world, [gather([hauler], wreck)]);
    const events = run(world, 60);
    expect(events.filter((event) => event.kind === 'banked').map((event) => event.amount)).toEqual([8, 5, 8, 2]);
    expect(events.filter((event) => event.kind === 'emptied')).toHaveLength(2);
    expect(hauler.order).toBeNull();
    expect(world.scrap[0]).toBe(23);
  });

  it('waits at home when every wreck is empty, and goes out for what the next flood washes up', () => {
    const { world, base, wreck } = yard();
    const island = addWreck(world, { kind: 'island', left: 24, top: 24, ...size('island') });
    wreck.scrap = 5;
    island.scrap = 0;
    const crew = [18, 20].map((y) => spawnUnit(world, 0, 'hauler', 16, y));
    setClock(world, FLOOD - 30);
    step(world, [gather(crew, wreck)]);
    run(world, 30 + LENGTH - 2);
    expect(world.scrap[0]).toBe(5);
    expect(crew.every((hauler) => gapTo(base, hauler) < 2)).toBe(true);
    const events = run(world, 4);
    expect(events).toContainEqual({ kind: 'washedUp', wreckId: island.id, amount: CONFIG.wrecks.island.washUp });
    run(world, 25);
    expect(world.scrap[0]).toBeGreaterThan(5);
  });

  it('never washes up more than a wreck began with, and only on the island', () => {
    const { world, wreck } = yard();
    const island = addWreck(world, { kind: 'island', left: 24, top: 24, ...size('island') });
    wreck.scrap = 100;
    island.scrap = CONFIG.wrecks.island.scrap - 40;
    setClock(world, FLOOD + LENGTH - 1);
    const amounts = run(world, 2).flatMap((event) => (event.kind === 'washedUp' ? [event.amount] : []));
    expect(amounts).toEqual([40]);
    expect([wreck.scrap, island.scrap]).toEqual([100, CONFIG.wrecks.island.scrap]);
    setClock(world, FLOOD + LENGTH + 180 - 1);
    expect(run(world, 2).some(({ kind }) => kind === 'washedUp')).toBe(false);
  });

  it('isn’t held up by its own army parked in the way', () => {
    const takings = (parked: boolean) => {
      const { world, wreck } = yard();
      if (parked) for (let i = 0; i < 18; i++) spawnUnit(world, 0, 'bulwark', 15.2 + (i % 3) * 1.5, 15.5 + Math.floor(i / 3) * 1.5);
      const crew = [19, 20, 21].map((y) => spawnUnit(world, 0, 'hauler', 19, y));
      step(world, [gather(crew, wreck)]);
      run(world, 40);
      return world.scrap[0]!;
    };
    expect(takings(true)).toBe(takings(false));
  });

  it('delivers what it has before starting on another wreck, or when parked by the Base', () => {
    const { world, wreck } = yard();
    const other = addWreck(world, { kind: 'basin', left: 30, top: 27, ...size('basin') });
    const [a, b] = [19, 21].map((y) => spawnUnit(world, 0, 'hauler', 17, y)) as [Unit, Unit];
    a.cargo = b.cargo = 8;
    step(world, [gather([a], other), move(world, 15, 21, [b.id])]);
    run(world, 4);
    expect(world.scrap[0]).toBe(16);
    expect(a.order).toMatchObject({ kind: 'gather', wreckId: other.id, stage: 'out' });
    expect(b.order).toBeNull();
    expect(wreck.scrap).toBe(CONFIG.wrecks.home.scrap);
  });

  it('is only for your own Haulers, and only where there is something left', () => {
    const { world, wreck } = yard();
    addBuilding(world, 1, 'base', 50, 18);
    const theirs = spawnUnit(world, 1, 'hauler', 30, 20);
    const fighter = spawnUnit(world, 0, 'bulwark', 30, 24);
    const hauler = spawnUnit(world, 0, 'hauler', 30, 28);
    step(world, [gather([theirs, fighter], wreck)]);
    expect([theirs.order, fighter.order]).toEqual([null, null]);
    wreck.scrap = 0;
    step(world, [gather([hauler], wreck)]);
    expect(hauler.order).toBeNull();
  });
});

describe('hauling and the tide', () => {
  /** The real map, with every Hauler of player 0 sent to one wreck just before the warning. */
  const send = (kind: Wreck['kind'], seconds: number) => {
    const world = createMatch(1);
    world.units = world.units.filter((unit) => unit.owner === 0 && unit.type === 'hauler');
    const wreck = world.wrecks.find((other) => other.kind === kind)!;
    setClock(world, seconds);
    step(world, [gather(world.units, wreck)]);
    return { world, wreck };
  };
  const stages = (world: World) => new Set(world.units.map(({ order }) => (order?.kind === 'gather' ? order.stage : null)));

  it.each(['basin', 'island'] as const)('Haulers at the %s wreck get home before the flood and go back after it', (kind) => {
    const { world, wreck } = send(kind, FLOOD - WARNING - 25);
    run(world, 25);
    expect(wreck.scrap).toBeLessThan(CONFIG.wrecks[kind].scrap);
    run(world, WARNING);
    expect(stages(world)).toEqual(new Set(['shelter']));
    run(world, LENGTH - 1);
    for (const unit of world.units) expect([unit.hp, unit.cargo]).toEqual([CONFIG.units.hauler.hp, 0]);
    expect(world.units).toHaveLength(CONFIG.match.crew.hauler);
    const banked = world.scrap[0]!;
    run(world, 40);
    expect(world.scrap[0]).toBeGreaterThan(banked);
  });

  it.each([1, 6, 9, 13])('a crew bound for the island %i s before the warning turns round the moment it sounds', (lead) => {
    const { world } = send('island', FLOOD - WARNING - lead);
    run(world, lead - 0.1);
    expect(stages(world)).not.toContain('shelter');
    run(world, 0.2);
    expect(stages(world)).toEqual(new Set(['shelter']));
    // Home and dry well before the water, with whatever they had on board handed in.
    run(world, WARNING - 5);
    const base = world.buildings.find(({ owner }) => owner === 0)!;
    for (const unit of world.units) expect([gapTo(base, unit) < 3, unit.cargo]).toEqual([true, 0]);
  });

  it.each(['home', 'causeway'] as const)('Haulers at the %s wreck work right through it', (kind) => {
    const { world, wreck } = send(kind, FLOOD - WARNING - 5);
    run(world, WARNING + 5);
    const left = wreck.scrap;
    run(world, LENGTH);
    expect(wreck.scrap).toBeLessThan(left - CONFIG.wrecks[kind].load * 4);
    for (const unit of world.units) expect(unit.hp).toBe(CONFIG.units.hauler.hp);
  });

  it('an order given after the warning is obeyed, for one trip', () => {
    const { world, wreck } = send('basin', FLOOD - WARNING + 1);
    run(world, 2);
    expect(stages(world)).toEqual(new Set(['out']));
    run(world, WARNING - 3);
    expect(wreck.scrap).toBeLessThan(CONFIG.wrecks.basin.scrap);
    run(world, 25);
    expect(stages(world)).toEqual(new Set(['shelter']));
  });

  it('new Haulers go to the nearest wreck, but don’t set out across low ground with the tide due', () => {
    const world = createMatch(1);
    for (const wreck of world.wrecks) if (wreck.kind === 'home') wreck.scrap = 0;
    world.units = [];
    setClock(world, FLOOD - 5);
    step(world, [make('hauler')]);
    run(world, CONFIG.units.hauler.buildSeconds);
    const [hauler] = world.units;
    expect(hauler!.order).toMatchObject({ kind: 'gather', stage: 'shelter' });
    const basin = world.wrecks.find(({ id }) => id === (hauler!.order as { wreckId: number }).wreckId)!;
    expect(basin.kind).toBe('basin');
    run(world, LENGTH - 5);
    expect(basin.scrap).toBe(CONFIG.wrecks.basin.scrap);
    run(world, 25);
    expect(basin.scrap).toBeLessThan(CONFIG.wrecks.basin.scrap);
  });
});

describe('leaving safety pays', () => {
  /** What the first crew brings home, starting as a flood drains away. */
  const income = (chart: ChartName, kind: Wreck['kind'], seconds: number) => {
    const world = createMatch(1, chart);
    world.units = world.units.filter(({ owner, type }) => owner === 0 && type === 'hauler');
    const wreck = world.wrecks.find((each) => each.kind === kind)!;
    wreck.scrap = 1e6;
    setClock(world, FLOOD + LENGTH);
    step(world, [gather(world.units, wreck)]);
    return run(world, seconds).reduce((sum, event) => sum + (event.kind === 'banked' ? event.amount : 0), 0);
  };
  const { cycleSeconds } = CONFIG.tide;

  it('on the Basin: the further out and the wetter, the more a Hauler earns, floods included', () => {
    const kinds = ['home', 'causeway', 'basin', 'island'] as const;
    const [home, causeway, basin, island] = kinds.map((kind) => income('basin', kind, cycleSeconds)) as [number, number, number, number];
    expect(causeway).toBeGreaterThan(home * 1.1);
    expect(Math.min(basin, island)).toBeGreaterThan(causeway * 1.05);
    expect(basin).toBeGreaterThan(home * 1.3);
  });

  it('on the Ridge: the flats while they’re dry, and the middle when the tide comes', () => {
    const kinds = ['home', 'inshore', 'offshore', 'ridge'] as const;
    const dry = cycleSeconds - LENGTH - WARNING;
    const [home, inshore, offshore, middle] = kinds.map((kind) => income('ridge', kind, dry)) as [number, number, number, number];
    expect(inshore).toBeGreaterThan(home * 1.2);
    expect(offshore).toBeGreaterThan(inshore * 1.2);
    expect(middle).toBeGreaterThan(offshore);
  });
});

describe('making units', () => {
  const workshop = (world: World, left = 20) => addBuilding(world, 0, 'workshop', left, 10);
  const rich = () => {
    const { world, ...rest } = yard();
    spawnUnit(world, 0, 'hauler', 30, 30);
    world.scrap[0] = 1000;
    return { world, ...rest };
  };

  it.each(['hauler', 'skimmer', 'lobber', 'bulwark'] as const)('a %s costs what it says and takes as long as it says', (type) => {
    const { world, base } = rich();
    const maker = type === 'hauler' ? base : workshop(world);
    const { cost, buildSeconds, radius } = CONFIG.units[type];
    step(world, [make(type)]);
    expect(world.scrap[0]).toBe(1000 - cost);
    for (let i = 1; i < buildSeconds * TICKS - 1; i++) step(world);
    expect(world.units).toHaveLength(1);
    const events = step(world);
    expect(world.units).toHaveLength(2);
    const unit = world.units[1]!;
    expect(unit).toMatchObject({ type, owner: 0 });
    expect(events).toContainEqual({ kind: 'made', type, owner: 0, at: { x: unit.x, y: unit.y } });
    expect(gapTo(maker, unit)).toBeGreaterThanOrEqual(radius);
    expect(gapTo(maker, unit)).toBeLessThan(1.5);
    expect(unit.order?.kind).toBe(type === 'hauler' ? 'gather' : undefined);
  });

  it('refuses without a finished Workshop, enough scrap, enough power or room in the queue', () => {
    const { world, base } = rich();
    step(world, [make('skimmer')]);
    const shop = workshop(world);
    shop.toBuild = 5;
    step(world, [make('skimmer')]);
    expect(shop.queue).toEqual([]);
    shop.toBuild = 0;

    world.scrap[0] = CONFIG.units.skimmer.cost - 1;
    step(world, [make('skimmer')]);
    expect(shop.queue).toEqual([]);
    expect(world.scrap[0]).toBe(CONFIG.units.skimmer.cost - 1);

    world.scrap[0] = 1000;
    step(world, new Array(7).fill(make('skimmer')));
    expect(shop.queue).toHaveLength(CONFIG.economy.queueLimit);
    step(world, new Array(7).fill(make('hauler')));
    // One Hauler, five Skimmers on order, and power for ten.
    expect(base.queue).toHaveLength(4);
    expect(power(world, 0)).toEqual({ running: 1, ordered: 9, limit: 10 });
  });

  it('shares the work between two Workshops', () => {
    const { world } = rich();
    const shops = [workshop(world, 20), workshop(world, 26)];
    step(world, [make('bulwark'), make('skimmer'), make('skimmer')]);
    expect(shops.map(({ queue }) => queue.map(({ type }) => type))).toEqual([['bulwark'], ['skimmer', 'skimmer']]);
  });

  it('gives a full refund for the last one ordered', () => {
    const { world } = rich();
    const shop = workshop(world);
    step(world, [make('lobber'), make('bulwark'), make('lobber')]);
    run(world, 3);
    step(world, [cancel('lobber')]);
    expect(shop.queue.map(({ type }) => type)).toEqual(['lobber', 'bulwark']);
    expect(shop.progress).toBeGreaterThan(50);
    step(world, [cancel('lobber'), cancel('lobber')]);
    expect(shop.queue.map(({ type }) => type)).toEqual(['bulwark']);
    expect(shop.progress).toBeLessThan(3);
    expect(world.scrap[0]).toBe(1000 - CONFIG.units.bulwark.cost);
  });

  it('is limited by power: 10 from the Base, 10 from each Generator, never above 30', () => {
    const { world } = rich();
    const limits = [0, 1, 2, 3].map((i) => {
      if (i > 0) addBuilding(world, 0, 'generator', 30 + i * 4, 10);
      return power(world, 0).limit;
    });
    expect(limits).toEqual([10, 20, 30, 30]);
  });

  it('holds what’s on order when a Generator is lost, and carries on when there’s power again', () => {
    const { world } = rich();
    const generator = addBuilding(world, 0, 'generator', 34, 10);
    for (let i = 0; i < 9; i++) spawnUnit(world, 0, 'skimmer', 30 + i, 34);
    step(world, [make('hauler')]);
    generator.hp = 0.5;
    const foe = spawnUnit(world, 1, 'skimmer', 34, 9);
    run(world, 1);
    expect(world.buildings).toHaveLength(1);
    foe.hp = 0;
    run(world, 20);
    world.units = world.units.filter((unit) => unit.owner === 0);
    expect(power(world, 0)).toEqual({ running: 10, ordered: 1, limit: 10 });
    world.units.pop();
    run(world, 0.1);
    expect(power(world, 0)).toEqual({ running: 10, ordered: 0, limit: 10 });
  });

  it('gives a crew with no Haulers one for free, and no way to turn that into scrap', () => {
    const { world, base } = yard();
    step(world, [make('hauler'), make('hauler')]);
    expect(base.queue).toEqual([{ type: 'hauler', paid: 0 }]);
    step(world, [cancel('hauler')]);
    expect(world.scrap[0]).toBe(0);
    step(world, [make('hauler')]);
    run(world, 30);
    expect(world.units).toHaveLength(1);
    expect(world.scrap[0]).toBeGreaterThan(0);
  });
});

it('Haulers find their way out of a yard with only one side open', () => {
  // The wreck is right behind the Base, but silt closes the straight line between them.
  const world = createWorld(1, parseMap(new Array(24).fill('#'.repeat(30))));
  world.map = stamp(world.map, { left: 14, top: 2, width: 3, height: 20 }, SILT);
  addBuilding(world, 0, 'base', 8, 10);
  const wreck = addWreck(world, { kind: 'home', left: 20, top: 11, ...size('home') });
  step(world, [gather([spawnUnit(world, 0, 'hauler', 12.6, 12)], wreck)]);
  run(world, 45);
  expect(world.scrap[0]).toBeGreaterThan(0);
});
