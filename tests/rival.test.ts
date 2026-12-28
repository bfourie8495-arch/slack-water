import { beforeEach, describe, expect, it } from 'vitest';
import { createRival, rivalOrders, type Rival } from '../src/ai/rival';
import { CONFIG, type UnitType } from '../src/config';
import { HIGH, terrainAt } from '../src/sim/map';
import { createMatch } from '../src/sim/match';
import { step } from '../src/sim/step';
import { tideAt } from '../src/sim/tide';
import { spawnUnit, type Command, type SimEvent, type Unit, type World, type Wreck } from '../src/sim/world';
import { setClock } from './helpers';

// Its judgement, scene by scene. The rival is player 1, up in the top right corner. You are player 0, bottom left.

const TICKS = CONFIG.sim.ticksPerSecond;
const R = CONFIG.rival;
const { warningSeconds: WARNING, floodSeconds: LENGTH, cycleSeconds: CYCLE } = CONFIG.tide;
/** When the second and third floods begin. */
const [SECOND, THIRD] = [1, 2].map((n) => CONFIG.tide.firstFloodSeconds + n * CYCLE) as [number, number];

let world: World;
let rival: Rival;
beforeEach(() => {
  world = createMatch(1);
  rival = createRival(1, 1);
});

const crew = (owner: number) => world.units.filter((unit) => unit.owner === owner && unit.type === 'hauler');
const wreckAt = (kind: Wreck['kind'], side: 'left' | 'right') =>
  world.wrecks.filter((wreck) => wreck.kind === kind).sort((a, b) => a.left - b.left)[side === 'left' ? 0 : 1]!;
/** A block of units, clear of each other. */
const muster = (owner: number, type: UnitType, count: number, x: number, y: number) =>
  Array.from({ length: count }, (_, i) => spawnUnit(world, owner, type, x + (i % 4) * 1.4, y + Math.floor(i / 4) * 1.4));
const sendCrew = (owner: number, wreck: Wreck) =>
  step(world, [{ kind: 'gather', player: owner, unitIds: crew(owner).map(({ id }) => id), wreckId: wreck.id }]);
/** An army for the rival, on the high ground below its Base. */
const garrison = (bulwarks: number, lobbers = 0) => [
  ...muster(1, 'bulwark', bulwarks, 53, 14),
  ...muster(1, 'lobber', lobbers, 53, 17),
];
const worksAt = (wreck: Wreck) => (unit: Unit) => unit.order?.kind === 'gather' && unit.order.wreckId === wreck.id;

/** Play on with only the rival giving orders. */
function play(seconds: number, each?: (orders: Command[]) => void): SimEvent[] {
  const events: SimEvent[] = [];
  for (let t = 0; t < seconds * TICKS; t++) {
    const orders = rivalOrders(rival, world);
    each?.(orders);
    events.push(...step(world, orders));
  }
  return events;
}

describe('the rival’s Haulers', () => {
  it('clear the safe wreck by the Base before they go looking for better', () => {
    const home = wreckAt('home', 'right');
    play(150);
    expect(crew(1).length).toBeGreaterThan(4);
    expect(crew(1).every(worksAt(home))).toBe(true);
    home.scrap = 0;
    play(10);
    expect(crew(1).some(worksAt(home))).toBe(false);
  });

  it('don’t set out across low ground when they’d be called straight back', () => {
    wreckAt('home', 'right').scrap = 0;
    const basin = wreckAt('basin', 'right');
    sendCrew(1, wreckAt('causeway', 'right'));
    setClock(world, SECOND - WARNING - R.lastTripSeconds + 1);
    play(R.lastTripSeconds, ([order]) => expect(order?.kind === 'gather' && order.wreckId === basin.id).toBe(false));
  });
});

describe('the rival and the tide', () => {
  it('moves its Haulers to a dry wreck at the warning, and back to the rich one afterwards', () => {
    wreckAt('home', 'right').scrap = 0;
    const [basin, causeway] = [wreckAt('basin', 'right'), wreckAt('causeway', 'right')];
    setClock(world, SECOND - 60);
    play(30);
    expect(crew(1).every(worksAt(basin))).toBe(true);
    // The warning, and a few seconds to notice it.
    play(20);
    expect(tideAt(world.tick).phase).toBe('warning');
    expect(crew(1).every(worksAt(causeway))).toBe(true);
    const during = play(LENGTH + 5);
    expect(during.filter((event) => event.kind === 'lost')).toEqual([]);
    expect(during.filter((event) => event.kind === 'banked' && event.owner === 1).length).toBeGreaterThan(3);
    play(15);
    expect(tideAt(world.tick).phase).toBe('dry');
    expect(crew(1).every(worksAt(basin))).toBe(true);
  });

  it('gets slow units off the low ground before the water comes', () => {
    setClock(world, SECOND - WARNING - 1);
    const caught = [...muster(1, 'bulwark', 3, 36, 24), ...muster(1, 'lobber', 3, 40, 27)];
    expect(caught.every(({ x, y }) => terrainAt(world.map, x, y) !== HIGH)).toBe(true);
    const events = play(WARNING + LENGTH);
    expect(events.filter((event) => event.kind === 'lost')).toEqual([]);
    expect(caught.every(({ hp, type }) => hp === CONFIG.units[type].hp)).toBe(true);
  });

  it('won’t march when the sea would catch it, but will take the high road once the flood is in', () => {
    const army = garrison(8, 4);
    setClock(world, THIRD - 30);
    play(30, () => expect(rival.mission).toBeNull());
    expect(army.every(({ x }) => x > 45)).toBe(true);
    const dry: boolean[] = [];
    play(LENGTH - 1, () => dry.push(army.every(({ x, y }) => terrainAt(world.map, x, y) === HIGH)));
    expect(rival.mission?.kind).toBe('attack');
    expect(Math.max(...army.map(({ y }) => y))).toBeGreaterThan(25);
    expect(dry.every(Boolean)).toBe(true);
  });

  it('sends Skimmers across the flood after Haulers with nobody to look after them', () => {
    sendCrew(0, wreckAt('causeway', 'left'));
    muster(1, 'skimmer', 3, 53, 14);
    const slow = garrison(4);
    setClock(world, SECOND + 1);
    let sent: Unit[] = [];
    const events = play(LENGTH - 5, () => {
      if (rival.mission?.kind === 'raid') sent = world.units.filter(({ id }) => rival.mission!.party.includes(id));
    });
    expect(tideAt(world.tick).phase).toBe('flood');
    expect(new Set(sent.map(({ type }) => type))).toEqual(new Set(['skimmer']));
    expect(events.filter((event) => event.kind === 'lost' && event.owner === 0 && event.type === 'hauler').length).toBeGreaterThan(0);
    expect(events.filter((event) => event.kind === 'lost' && event.drowned)).toEqual([]);
    expect(slow.every(({ x }) => x > 45)).toBe(true);
  });
});

describe('the rival’s judgement', () => {
  const dry = SECOND + LENGTH + 5;

  it('sends enough guards to deal with a raider, and keeps the rest at home', () => {
    garrison(10);
    setClock(world, dry);
    const raider = spawnUnit(world, 0, 'skimmer', 42, 13);
    let sent = 0;
    const events = play(12, ([order]) => {
      if (order?.kind === 'attack' && order.targetId === raider.id) sent = Math.max(sent, order.unitIds.length);
    });
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(5);
    expect(events.some((event) => event.kind === 'lost' && event.owner === 0)).toBe(true);
  });

  it('calls off the chase when a raider runs, so nobody is led into your guns', () => {
    wreckAt('home', 'right').scrap = 0;
    const guards = garrison(6, 4);
    muster(0, 'bulwark', 8, 15, 23);
    const bait = muster(0, 'skimmer', 3, 26, 22).map(({ id }) => id);
    rival.attackAfter = rival.raidAfter = Infinity;
    setClock(world, dry);
    const go = (x: number, y: number) => step(world, [{ kind: 'move', player: 0, unitIds: bait, x, y }]);
    play(14);
    go(38, 21);
    let chased = false;
    play(4, ([order]) => (chased ||= order?.kind === 'attack'));
    expect(chased).toBe(true);
    go(14, 25);
    const events = play(25);
    expect(events.filter((event) => event.kind === 'lost' && event.owner === 1)).toEqual([]);
    expect(guards.every(({ x }) => x > 32)).toBe(true);
  });

  it('takes a few Haulers on a raid and goes home, instead of wiping you out', () => {
    muster(0, 'hauler', 6, 24, 33);
    sendCrew(0, wreckAt('causeway', 'left'));
    muster(1, 'skimmer', 5, 53, 14);
    setClock(world, dry);
    const events = play(50);
    const taken = events.filter((event) => event.kind === 'lost' && event.owner === 0 && event.type === 'hauler').length;
    expect(taken).toBeGreaterThanOrEqual(1);
    expect(taken).toBeLessThanOrEqual(R.raidToll + 2);
    expect(rival.mission).toBeNull();
    expect(world.units.filter(({ owner, type }) => owner === 1 && type === 'skimmer').every(({ x }) => x > 44)).toBe(true);
  });

  it('holds its Skimmers back on the march, so everyone arrives together', () => {
    const wave = [...garrison(5), ...muster(1, 'skimmer', 4, 53, 17)];
    // Nobody at home to stop them, so all that's timed is the walk.
    world.units = world.units.filter((unit) => unit.owner === 1);
    setClock(world, dry);
    const base = world.buildings.find(({ owner }) => owner === 0)!;
    const arrived = new Map<string, number>();
    play(60, () => {
      for (const { type, x, y } of wave) if (Math.hypot(x - base.left - 2, y - base.top - 2) < 12 && !arrived.has(type)) arrived.set(type, world.tick / TICKS);
    });
    expect([...arrived.keys()].sort()).toEqual(['bulwark', 'skimmer']);
    expect(Math.abs(arrived.get('bulwark')! - arrived.get('skimmer')!)).toBeLessThan(8);
  });

  it('won’t throw a few guards at an army out in the open, and takes its Haulers elsewhere', () => {
    wreckAt('home', 'right').scrap = 0;
    const guards = garrison(2);
    setClock(world, dry);
    // Already at work out there when the army turns up beside them.
    muster(1, 'hauler', 3, 37, 19);
    sendCrew(1, wreckAt('basin', 'right'));
    muster(0, 'bulwark', 12, 31, 15);
    const attacks: Command[] = [];
    play(12, (orders) => attacks.push(...orders.filter(({ kind }) => kind === 'attack')));
    expect(attacks).toEqual([]);
    expect(guards.every(({ x }) => x > 45)).toBe(true);
    expect(crew(1).length).toBeGreaterThanOrEqual(4);
    expect(crew(1).some(worksAt(wreckAt('basin', 'right')))).toBe(false);
  });

  it('brings its Haulers home when there’s an army across every road, and sends them back out after', () => {
    wreckAt('home', 'right').scrap = 0;
    setClock(world, dry);
    const basin = wreckAt('basin', 'right');
    // Neither is at a wreck. They stand between the wrecks and the Base.
    const army = [...muster(0, 'bulwark', 8, 45, 16), ...muster(0, 'bulwark', 8, 40, 5)];
    play(12);
    expect(crew(1).length).toBeGreaterThanOrEqual(3);
    expect(crew(1).every(({ x, order }) => x > 48 && order?.kind !== 'gather')).toBe(true);
    world.units = world.units.filter((unit) => !army.includes(unit));
    play(R.shunSeconds + 6);
    expect(crew(1).every(worksAt(basin))).toBe(true);
  });

  it('pulls back from a fight it’s losing', () => {
    const party = muster(1, 'bulwark', 3, 24, 24);
    muster(0, 'bulwark', 10, 18, 22);
    setClock(world, dry);
    rival.mission = { kind: 'attack', party: party.map(({ id }) => id) };
    play(1);
    expect(rival.mission.kind).toBe('retreat');
    expect(party.every(({ order }) => order?.kind === 'move' && order.x > 40)).toBe(true);
  });

  it('leaves your Base alone until you’ve had time to build something, however strong it is', () => {
    garrison(8, 4);
    setClock(world, 150);
    play(R.firstAttackSeconds - 151, () => expect(rival.mission?.kind).not.toBe('attack'));
    play(12);
    expect(rival.mission?.kind).toBe('attack');
  });

  it('stays at home while your army is on its way over', () => {
    garrison(8, 4);
    setClock(world, THIRD + LENGTH + 5);
    const army = muster(0, 'bulwark', 6, 38, 22);
    play(8);
    expect(rival.mission).toBeNull();
    world.units = world.units.filter((unit) => !army.includes(unit));
    play(8);
    expect(rival.mission?.kind).toBe('attack');
  });
});
