import { beforeEach, describe, expect, it } from 'vitest';
import { createRival, planAt, rivalOrders, type PlanName, type Rival } from '../src/ai/rival';
import { CONFIG, type UnitType } from '../src/config';
import { CHARTS } from '../src/sim/charts';
import { HIGH, terrainAt, tileIndex } from '../src/sim/map';
import { createMatch } from '../src/sim/match';
import { flowField } from '../src/sim/paths';
import { step } from '../src/sim/step';
import { tideAt } from '../src/sim/tide';
import { spawnUnit, type Command, type SimEvent, type Unit, type World, type Wreck } from '../src/sim/world';
import { setClock } from './helpers';

// Its judgement, scene by scene. The rival is player 1, up in the top right corner. You are player 0, bottom left.

const TICKS = CONFIG.sim.ticksPerSecond;
const R = CONFIG.rival;
const { warningSeconds: WARNING, floodSeconds: LENGTH, cycleSeconds: CYCLE } = CONFIG.tide;
const PACE = R.rungs[R.firstRung - 1]!.secondsPerOrder;
/** Long enough for it to get round to something: the order it's busy with, one for the army, one for the base. */
const NOTICE = PACE * 3;
/** When the second and third floods begin. */
const [SECOND, THIRD] = [1, 2].map((n) => CONFIG.tide.firstFloodSeconds + n * CYCLE) as [number, number];

let world: World;
let rival: Rival;
beforeEach(() => {
  world = createMatch(1);
  rival = createRival(1, 1);
  rival.plan = 'siege';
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

describe('the rival’s plan', () => {
  const PLANS = Object.keys(R.plans) as PlanName[];

  it('can be any of them, and is never the same twice running', () => {
    const seeds = Array.from({ length: 60 }, (_, seed) => seed);
    expect(new Set(seeds.map((seed) => createRival(1, seed).plan))).toEqual(new Set(PLANS));
    for (const last of PLANS) {
      const next = new Set(seeds.map((seed) => createRival(1, seed, last).plan));
      expect(next).toEqual(new Set(PLANS.filter((name) => name !== last)));
    }
  });

  it('is only an opening: it moves on to something that can win', () => {
    for (const name of PLANS) {
      rival.plan = name;
      expect(planAt(rival, 0)).toBe(R.plans[name]);
      expect(planAt(rival, 3600).lasts).toBe(Infinity);
      expect(planAt(rival, 3600).firstAttack).toBeLessThan(600);
    }
  });

  it('shows in what it builds, and in when it comes', () => {
    /** The first eight fighters it makes, how many Haulers it wants, and when it first sets out for your Base. */
    const opening = (plan: PlanName) => {
      world = createMatch(3);
      rival = createRival(1, 3);
      rival.plan = plan;
      const made: UnitType[] = [];
      let setOut = Infinity;
      play(240, ([order]) => {
        if (order?.kind === 'make') made.push(order.type);
        if (rival.mission?.kind === 'attack') setOut = Math.min(setOut, world.tick / TICKS);
      });
      const fighters = made.filter((type) => type !== 'hauler').slice(0, 8);
      const count = (wanted: UnitType) => fighters.filter((type) => type === wanted).length;
      return { skimmers: count('skimmer'), lobbers: count('lobber'), haulers: made.length - made.filter((type) => type !== 'hauler').length, setOut };
    };
    const [rush, raid, siege, hoard] = [opening('rush'), opening('raid'), opening('siege'), opening('hoard')];
    expect(rush.setOut).toBeLessThan(220);
    expect(Math.min(raid.setOut, siege.setOut, hoard.setOut)).toBe(Infinity);
    expect(raid.skimmers).toBeGreaterThanOrEqual(4);
    expect(Math.max(rush.skimmers, siege.skimmers, hoard.skimmers)).toBeLessThan(raid.skimmers);
    expect(siege.lobbers).toBeGreaterThan(Math.max(rush.lobbers, raid.lobbers));
    expect(hoard.haulers).toBeGreaterThan(rush.haulers);
  });
});

describe('the ladder', () => {
  const steps = R.rungs.slice(1).map((rung, i) => [R.rungs[i]!, rung] as const);

  it('gets harder with every rung, in Haulers, in pace or in both', () => {
    for (const [below, above] of steps) {
      expect(above.moreHaulers).toBeGreaterThanOrEqual(below.moreHaulers);
      expect(above.secondsPerOrder).toBeLessThanOrEqual(below.secondsPerOrder);
      expect(above).not.toEqual(below);
    }
  });

  it('starts at the opponent you already know', () => {
    expect(R.rungs[R.firstRung - 1]).toEqual({ moreHaulers: 0, secondsPerOrder: 5 });
    expect(createRival(1, 1).rung).toBe(R.firstRung);
  });

  it('shows in the match: more Haulers and more orders at the top than at the bottom', () => {
    const playAt = (rung: number) => {
      world = createMatch(5);
      rival = createRival(1, 5, undefined, rung);
      rival.plan = 'siege';
      let orders = 0;
      play(240, (given) => void (orders += given.length));
      return { haulers: crew(1).length, orders };
    };
    const [bottom, middle, top] = [1, R.firstRung, R.rungs.length].map(playAt) as [ReturnType<typeof playAt>, ReturnType<typeof playAt>, ReturnType<typeof playAt>];
    const { haulers } = R.plans.siege;
    expect(bottom.haulers).toBe(haulers + R.rungs[0]!.moreHaulers);
    expect(middle.haulers).toBe(haulers);
    expect(top.haulers).toBe(haulers + R.rungs.at(-1)!.moreHaulers);
    expect(middle.orders).toBeGreaterThan(bottom.orders);
    expect(top.orders).toBeGreaterThan(middle.orders);
  });
});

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
    // The warning, and time to notice it.
    play(30 - WARNING + NOTICE);
    expect(tideAt(world.tick).phase).toBe('warning');
    expect(crew(1).every(worksAt(causeway))).toBe(true);
    const during = play(LENGTH + WARNING - NOTICE);
    expect(during.filter((event) => event.kind === 'lost')).toEqual([]);
    expect(during.filter((event) => event.kind === 'banked' && event.owner === 1).length).toBeGreaterThan(3);
    play(NOTICE);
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
    // Half of your ten at the very most. It wants two, but the order to come home takes a few seconds.
    expect(taken).toBeLessThanOrEqual(5);
    expect(rival.mission).toBeNull();
    expect(world.units.filter(({ owner, type }) => owner === 1 && type === 'skimmer').every(({ x }) => x > 44)).toBe(true);
  });

  it('sends the slow ones off first, so everyone arrives together', () => {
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
    const late = arrived.get('skimmer')! - arrived.get('bulwark')!;
    // Never out in front. Behind is fine, by as long as it takes to be told.
    expect(late).toBeGreaterThan(-1);
    expect(late).toBeLessThan(PACE * 1.5);
  });

  it('waits behind its Base when it’s outnumbered, so you have to come past the gun, and in front when it isn’t', () => {
    const base = world.buildings.find(({ owner }) => owner === 1)!;
    const guards = garrison(4);
    setClock(world, dry);
    const army = muster(0, 'bulwark', 12, 6, 8);
    const isBehind = ({ x, y }: Unit) => x > base.left + 2 && y < base.top + 2;
    play(15);
    expect(guards.every(isBehind)).toBe(true);
    world.units = world.units.filter((unit) => !army.includes(unit));
    rival.attackAfter = Infinity;
    play(15);
    expect(guards.some(isBehind)).toBe(false);
  });

  it('goes in all together, and its Skimmers go round your front to the Lobbers once the lines have met', () => {
    const [front, back] = [muster(0, 'bulwark', 4, 42, 15), muster(0, 'lobber', 4, 37, 16)];
    garrison(8);
    muster(1, 'skimmer', 6, 53, 17);
    setClock(world, dry);
    const typeOf = (id: number) => world.units.find((unit) => unit.id === id)?.type;
    const sent: { by: UnitType | undefined; count: number; at: UnitType | undefined; gap: number }[] = [];
    play(14, ([order]) => {
      if (order?.kind !== 'attack') return;
      const ours = world.units.filter(({ owner, type }) => owner === 1 && type === 'bulwark');
      const gap = Math.min(...ours.flatMap((a) => [...front, ...back].filter(({ hp }) => hp > 0).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
      sent.push({ by: typeOf(order.unitIds[0]!), count: order.unitIds.length, at: typeOf(order.targetId), gap });
    });
    const [first] = sent;
    expect(first).toMatchObject({ by: 'bulwark', at: 'bulwark' });
    expect(first!.count).toBeGreaterThanOrEqual(8);
    const skimmers = sent.filter(({ by }) => by === 'skimmer');
    expect(skimmers.length).toBeGreaterThan(0);
    expect(skimmers.every(({ at, gap }) => at === 'lobber' && gap < R.contact + 1)).toBe(true);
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
    play(NOTICE);
    expect(crew(1).length).toBeGreaterThanOrEqual(2);
    expect(crew(1).every(({ x, order }) => x > 48 && order?.kind !== 'gather')).toBe(true);
    world.units = world.units.filter((unit) => !army.includes(unit));
    play(R.shunSeconds + 6);
    expect(crew(1).every(worksAt(basin))).toBe(true);
  });

  it('doesn’t run a raid past an army, but goes once a road is clear', () => {
    const raiders = muster(1, 'skimmer', 4, 49, 14);
    sendCrew(0, wreckAt('causeway', 'left'));
    setClock(world, dry);
    // Across both the ways they could go, and too far off to be guarding the Haulers.
    const wall = [...muster(0, 'bulwark', 6, 31, 25), ...muster(0, 'bulwark', 6, 41, 27)];
    // Long enough for your Haulers to go to and fro a few times while it's looking.
    play(45, () => expect(rival.mission?.kind).not.toBe('raid'));
    expect(raiders.every(({ x }) => x > 44)).toBe(true);
    world.units = world.units.filter((unit) => !wall.includes(unit));
    let went = false;
    play(25, () => (went ||= rival.mission?.kind === 'raid'));
    expect(went).toBe(true);
  });

  describe('once a raid is out', () => {
    const wait = 20;
    /** Four Skimmers most of the way to a wreck where nobody happens to be. */
    const raid = () => {
      const wreck = wreckAt('causeway', 'left');
      const spot = { x: wreck.left - 1, y: wreck.top + 1 };
      const party = muster(1, 'skimmer', 4, 36, 30);
      setClock(world, dry);
      rival.mission = { kind: 'raid', party: party.map(({ id }) => id), quarry: [], ambush: { ...spot, until: world.tick + wait * TICKS } };
      return { party, spot };
    };

    it('waits at the wreck for your Haulers to come back out, but not for ever', () => {
      const { party, spot } = raid();
      play(wait - 2);
      expect(party.every(({ x, y }) => Math.hypot(x - spot.x, y - spot.y) < 4)).toBe(true);
      play(wait);
      expect(party.every(({ x }) => x > 40)).toBe(true);
    });

    it('leaves a Hauler that has got home, and goes for one that’s still out', () => {
      const { party } = raid();
      const [home, out] = [spawnUnit(world, 0, 'hauler', 14, 25), spawnUnit(world, 0, 'hauler', 28, 33)];
      step(world, [{ kind: 'attack', player: 1, unitIds: party.map(({ id }) => id), targetId: home.id }]);
      expect(rivalOrders(rival, world)).toMatchObject([{ kind: 'attack', targetId: out.id }]);
    });

    it.each([
      ['carries on past an army it can keep clear of', R.wideBerth + 2, 'raid'],
      ['turns back from one that’s right on top of it', R.wideBerth - 2, 'retreat'],
    ])('%s', (_, distance, kind) => {
      const { party } = raid();
      const middle = party.reduce((sum, { x }) => sum + x, 0) / party.length;
      for (let i = 0; i < 6; i++) spawnUnit(world, 0, 'bulwark', middle + (i - 2.5) * 0.4, 30 - distance);
      rivalOrders(rival, world);
      expect(rival.mission?.kind).toBe(kind);
    });
  });

  it('comes round the back some of the time, and still gets there', () => {
    const army = garrison(8, 4);
    setClock(world, THIRD + LENGTH + 5);
    play(4);
    expect(rival.mission?.kind).toBe('attack');
    const [corner] = CHARTS.basin.backRoads;
    rival.mission!.via = corner!;
    const base = world.buildings.find(({ owner }) => owner === 0)!;
    let [toCorner, toBase] = [Infinity, Infinity];
    play(75, () => {
      for (const { x, y, hp } of army) {
        if (hp <= 0) continue;
        toCorner = Math.min(toCorner, Math.hypot(x - corner!.x, y - corner!.y));
        if (rival.mission?.via === null) toBase = Math.min(toBase, Math.hypot(x - base.left - 2, y - base.top - 2));
      }
    });
    expect(toCorner).toBeLessThan(3);
    expect(toBase).toBeLessThan(12);
  });

  it('won’t take on an army it can’t beat in the open, even with your Base wide open', () => {
    garrison(6, 3);
    muster(0, 'bulwark', 14, 6, 6);
    setClock(world, THIRD + LENGTH + 5);
    play(40, () => expect(rival.mission?.kind).not.toBe('attack'));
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
    play(R.plans.siege.firstAttack - 151, () => expect(rival.mission?.kind).not.toBe('attack'));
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

describe('the rival on the Ridge', () => {
  /** When the second warning sounds: by then any plan could attack. */
  const WARNED = SECOND - WARNING;
  beforeEach(() => {
    world = createMatch(1, 'ridge');
  });
  const prize = () => world.wrecks.find(({ kind }) => kind === 'ridge')!;
  const army = () => world.units.filter(({ owner, type }) => owner === 1 && type !== 'hauler');
  /** Enough to beat you, beside its Base at the bottom right. */
  const strong = () => [...muster(1, 'bulwark', 6, 47, 24), ...muster(1, 'lobber', 4, 49, 23)];

  it('attacks with the tide, not before it', () => {
    strong();
    setClock(world, WARNED - 40);
    const missions: (string | undefined)[] = [];
    play(38, () => missions.push(rival.mission?.kind));
    expect(missions).not.toContain('attack');
    // First it gets everyone off the flats, and the road is dry all the way, so the water takes nobody.
    const events = play(2 + WARNING + LENGTH / 2, () => missions.push(rival.mission?.kind));
    expect(missions).toContain('attack');
    expect(events.some((event) => event.kind === 'lost' && event.owner === 1 && event.drowned)).toBe(false);
  });

  it('works the rich wrecks on the flats while it’s dry, and the middle as soon as the tide brings something', () => {
    setClock(world, WARNED - 60);
    play(20);
    expect(crew(1).every(worksAt(wreckAt('offshore', 'right')))).toBe(true);
    play(40 + NOTICE);
    expect(crew(1).every(worksAt(prize()))).toBe(true);
    // Nobody is there to stop it, so by the time the water goes it has most of it.
    play(WARNING + LENGTH - NOTICE - 5);
    expect(prize().scrap).toBeLessThan(CONFIG.wrecks.ridge.scrap / 2);
  });

  it('waits no more than a third of the way out, though the road is high ground all the way to you', () => {
    strong();
    setClock(world, WARNED - 110);
    play(60);
    const { starts } = CHARTS.ridge;
    const { cost } = flowField(world.map, 'ground', false, tileIndex(world.map, ...starts[1]));
    const wayAcross = cost[tileIndex(world.map, ...starts[0])]!;
    for (const { type, x, y } of army()) expect(cost[tileIndex(world.map, x, y)]!, type).toBeLessThan(wayAcross * 0.5);
  });

  it('builds on the far side of its Base from you, and clear of the road', () => {
    const [, y] = CHARTS.ridge.starts[1];
    world.scrap[1] = 1000;
    play(40);
    const built = world.buildings.filter(({ owner, type }) => owner === 1 && type !== 'base');
    expect(built.length).toBeGreaterThanOrEqual(2);
    for (const { top, type } of built) expect(top, type).toBeGreaterThan(y);
  });
});
