import { describe, expect, it } from 'vitest';
import { CONFIG, type UnitType } from '../src/config';
import { addBuilding } from '../src/sim/buildings';
import { gapTo } from '../src/sim/footprint';
import { flatMap, parseMap } from '../src/sim/map';
import { nextRandom } from '../src/sim/rng';
import { step } from '../src/sim/step';
import { createWorld, spawnUnit, type Command, type World } from '../src/sim/world';
import { move, run } from './helpers';

const attack = (unitIds: number[], targetId: number, player = 0): Command => ({ kind: 'attack', player, unitIds, targetId });

/** Two lines a set distance apart, everyone attacking. Returns how many are left on each side. */
function duel(left: UnitType[], right: UnitType[], apart: number): [number, number] {
  const world = createWorld(1, flatMap());
  left.forEach((type, i) => spawnUnit(world, 0, type, 32 - apart / 2, 14 + i * 1.5));
  right.forEach((type, i) => spawnUnit(world, 1, type, 32 + apart / 2, 14 + i * 1.5, Math.PI));
  fightItOut(world);
  return [count(world, 0), count(world, 1)];
}

const count = (world: World, player: number) => world.units.filter(({ owner }) => owner === player).length;

/** Everyone goes for whoever is nearest, and Skimmers for the nearest Lobber, until one side is gone. */
function fightItOut(world: World): void {
  for (let t = 0; t < 20 * 120 && count(world, 0) > 0 && count(world, 1) > 0; t++) {
    const orders = world.units.flatMap((unit) => {
      if (unit.order) return [];
      const all = world.units.filter((other) => other.owner !== unit.owner);
      const lobbers = unit.type === 'skimmer' ? all.filter(({ type }) => type === 'lobber') : [];
      const foes = lobbers.length > 0 ? lobbers : all;
      const near = foes.sort((a, b) => Math.hypot(a.x - unit.x, a.y - unit.y) - Math.hypot(b.x - unit.x, b.y - unit.y));
      return near[0] ? [attack([unit.id], near[0].id, unit.owner)] : [];
    });
    step(world, orders);
  }
}
const four = (type: UnitType) => new Array<UnitType>(4).fill(type);

type Army = Partial<Record<UnitType, number>>;
const cost = (army: Army) => Object.entries(army).reduce((sum, [type, count]) => sum + CONFIG.units[type as UnitType].cost * count, 0);

/** How many of 8 battles the first army wins, from slightly different starts. Lobbers line up behind the rest. */
function wins(ours: Army, theirs: Army): number {
  let won = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const world = createWorld(seed, flatMap());
    const [us, them] = seed % 2 ? [0, 1] : [1, 0];
    for (const [owner, army] of [[us, ours], [them, theirs]] as const) {
      const side = owner === 0 ? -1 : 1;
      for (const [type, count] of Object.entries(army) as [UnitType, number][]) {
        for (let i = 0; i < count; i++) {
          const back = 6 + (type === 'lobber' ? 2.5 : 0) + Math.floor(i / 6) * 1.5;
          const y = 16 + (i % 6) * 1.5 + nextRandom(world.rng) * 0.4;
          spawnUnit(world, owner, type, 32 + side * back + nextRandom(world.rng) * 0.4, y, owner === 0 ? 0 : Math.PI);
        }
      }
    }
    fightItOut(world);
    if (world.units.some(({ owner }) => owner === us)) won++;
  }
  return won;
}

describe('what beats what', () => {
  it('Skimmers beat Lobbers', () => {
    const [skimmers, lobbers] = duel(four('skimmer'), four('lobber'), 12);
    expect(lobbers).toBe(0);
    expect(skimmers).toBeGreaterThanOrEqual(2);
  });
  it('Bulwarks beat Skimmers that stand and fight', () => {
    expect(duel(four('bulwark'), four('skimmer'), 12)).toEqual([4, 0]);
  });
  it('Lobbers alone lose to Bulwarks, but behind a Bulwark line they win', () => {
    expect(duel(four('lobber'), four('bulwark'), 12)[0]).toBe(0);
    const world = createWorld(1, flatMap());
    for (let i = 0; i < 2; i++) spawnUnit(world, 0, 'bulwark', 26, 19 + i * 1.4);
    for (let i = 0; i < 2; i++) spawnUnit(world, 0, 'lobber', 19.5, 19 + i * 1.4);
    const foes = [0, 1, 2].map((i) => spawnUnit(world, 1, 'bulwark', 40, 18.5 + i * 1.4));
    step(world, [{ kind: 'move', player: 1, unitIds: foes.map((foe) => foe.id), x: 25, y: 20 }]);
    run(world, 60);
    expect(world.units.every((unit) => unit.owner === 0)).toBe(true);
  });
  // At the size of a real battle. With 8 or 9 a side Lobbers look harmless, and twenty of them can be unbeatable.
  it('every army has something that beats it, for the same scrap', () => {
    const [bulwarks, lobbers, skimmers]: Army[] = [{ bulwark: 17 }, { lobber: 19 }, { skimmer: 31 }];
    const [shelling, flanking]: Army[] = [{ bulwark: 8, lobber: 10 }, { bulwark: 8, skimmer: 17 }];
    for (const army of [lobbers!, skimmers!, shelling!, flanking!]) expect(Math.abs(cost(army) - cost(bulwarks!))).toBeLessThan(50);
    // Lobbers behind a wall beat a bare wall, and Skimmers going round the wall at least match them.
    expect(wins(shelling!, bulwarks!)).toBeGreaterThanOrEqual(5);
    expect(wins(flanking!, shelling!)).toBeGreaterThanOrEqual(4);
    // The bare wall holds its own against that. Nothing but Lobbers, or nothing but Skimmers, is asking for it.
    expect(wins(bulwarks!, flanking!)).toBeGreaterThanOrEqual(3);
    expect(wins(lobbers!, bulwarks!)).toBeLessThanOrEqual(1);
    expect(wins(skimmers!, lobbers!)).toBeGreaterThanOrEqual(7);
    expect(wins(skimmers!, bulwarks!)).toBe(0);
  });

  it('is even when both sides are the same', () => {
    for (const type of ['skimmer', 'bulwark'] as const) {
      const [left, right] = duel(four(type), four(type), 10);
      expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    }
  });
});

describe('weapons', () => {
  it('a Lobber hits a parked target, misses a moving one, and is helpless up close', () => {
    const hits = (x: number, moving: boolean) => {
      const world = createWorld(1, flatMap());
      const lobber = spawnUnit(world, 0, 'lobber', 20, 20);
      const target = spawnUnit(world, 1, 'hauler', x, 20);
      const orders: Command[] = [attack([lobber.id], target.id)];
      if (moving) orders.push({ kind: 'move', player: 1, unitIds: [target.id], x, y: 38 });
      step(world, orders);
      run(world, 4);
      return target.hp < CONFIG.units.hauler.hp;
    };
    expect(hits(27, false)).toBe(true);
    expect(hits(27, true)).toBe(false);
    expect(hits(22, false)).toBe(false);
  });

  it('everyone but the Lobber can shoot on the move', () => {
    const shots = (type: UnitType) => {
      const world = createWorld(1, flatMap());
      spawnUnit(world, 0, type, 20, 20);
      spawnUnit(world, 1, 'hauler', 25, 21.2);
      step(world, [move(world, 40, 20, [1])]);
      return run(world, 5).filter((event) => event.kind === 'shot' || event.kind === 'lob').length;
    };
    expect(shots('skimmer')).toBeGreaterThan(0);
    expect(shots('bulwark')).toBeGreaterThan(0);
    expect(shots('lobber')).toBe(0);
  });

  it('units that kill each other on the same tick both go', () => {
    const world = createWorld(1, flatMap());
    for (const [owner, x] of [[0, 20], [1, 21.2]] as const) spawnUnit(world, owner, 'bulwark', x, 20).hp = 1;
    run(world, 1);
    expect(world.units).toEqual([]);
  });

  it('shells never hurt their own side', () => {
    const world = createWorld(1, flatMap());
    const lobber = spawnUnit(world, 0, 'lobber', 20, 20);
    const friend = spawnUnit(world, 0, 'bulwark', 26, 20);
    const foe = spawnUnit(world, 1, 'hauler', 27.2, 20);
    step(world, [attack([lobber.id], foe.id)]);
    run(world, 5);
    expect(foe.hp).toBeLessThan(CONFIG.units.hauler.hp);
    expect(friend.hp).toBe(CONFIG.units.bulwark.hp);
  });
});

describe('orders and guarding', () => {
  it('refuses attacks on friends, on nobody, by the unarmed, and with someone else’s units', () => {
    const world = createWorld(1, flatMap());
    const mine = spawnUnit(world, 0, 'bulwark', 5, 5);
    const hauler = spawnUnit(world, 0, 'hauler', 8, 5);
    const theirs = spawnUnit(world, 1, 'bulwark', 50, 30);
    const theirFriend = spawnUnit(world, 1, 'bulwark', 50, 34);
    step(world, [
      attack([mine.id], hauler.id),
      attack([mine.id], 999),
      attack([hauler.id], theirs.id),
      attack([theirs.id], mine.id),
      attack([theirs.id], theirFriend.id),
    ]);
    expect(world.units.every((unit) => unit.order === null)).toBe(true);
  });

  it('an idle unit takes on what comes near, then returns to its post', () => {
    const world = createWorld(1, flatMap());
    const guard = spawnUnit(world, 0, 'skimmer', 20, 20);
    spawnUnit(world, 1, 'hauler', 26, 20);
    run(world, 12);
    expect(world.units).toEqual([guard]);
    run(world, 5);
    expect(Math.hypot(guard.x - 20, guard.y - 20)).toBeLessThanOrEqual(CONFIG.combat.postSlack);
  });

  it.each(['skimmer', 'bulwark'] as const)('an idle %s isn’t lured past its leash', (type) => {
    const world = createWorld(1, flatMap());
    const guard = spawnUnit(world, 0, type, 20, 20);
    guard.hp = 1e9;
    const bait = spawnUnit(world, 1, 'skimmer', 25, 20);
    let furthest = 0;
    for (let t = 0; t < 20 * 40; t++) {
      step(world, t % 10 ? [] : [{ kind: 'move', player: 1, unitIds: [bait.id], x: guard.x + 6, y: 20 }]);
      furthest = Math.max(furthest, guard.x - 20);
    }
    const { leash } = CONFIG.units[type];
    if (leash > 0) expect(furthest).toBeGreaterThan(2);
    expect(furthest).toBeLessThan(leash + 0.5);
  });

  it('an idle unit shelled from beyond its sight fights back', () => {
    const world = createWorld(1, flatMap());
    const victim = spawnUnit(world, 0, 'skimmer', 20, 20);
    const lobber = spawnUnit(world, 1, 'lobber', 28.8, 20);
    step(world, [attack([lobber.id], victim.id, 1)]);
    run(world, 6);
    expect(victim.x).toBeGreaterThan(21);
  });

  it('two Bulwarks hold a gap that a crowd of Skimmers would otherwise pour through', () => {
    const gap = parseMap(['#######X#######', '#######X#######', '###############', '###############', '###############', '#######X#######', '#######X#######']);
    const through = (defended: boolean) => {
      const world = createWorld(1, gap);
      if (defended) for (const y of [2.8, 4.2]) spawnUnit(world, 1, 'bulwark', 7.5, y, Math.PI).hp = 1e9;
      const raiders = [1, 2, 3, 4, 5].map((y) => spawnUnit(world, 0, 'skimmer', 2, y));
      for (const raider of raiders) raider.hp = 1e9;
      step(world, [move(world, 13, 3.5, raiders.map((raider) => raider.id))]);
      run(world, 12);
      return raiders.filter((raider) => raider.x > 8.5).length;
    };
    expect(through(false)).toBe(5);
    expect(through(true)).toBe(0);
  });
});

describe('sent at a building', () => {
  /** Three Bulwarks already at work on an enemy Workshop. */
  const siege = () => {
    const world = createWorld(1, flatMap());
    const shop = addBuilding(world, 1, 'workshop', 40, 19);
    const group = [0, 1, 2].map((i) => spawnUnit(world, 0, 'bulwark', 36, 19 + i * 1.4));
    step(world, [attack(group.map(({ id }) => id), shop.id)]);
    run(world, 6);
    expect(shop.hp).toBeLessThan(CONFIG.buildings.workshop.hp);
    return { world, shop, group };
  };

  it('units turn on whoever is shooting them, then go back to the building', () => {
    const { world, shop, group } = siege();
    const lobber = spawnUnit(world, 1, 'lobber', group[0]!.x - 4.5, group[0]!.y);
    run(world, 8);
    expect(world.units).not.toContain(lobber);
    const { hp } = shop;
    run(world, 5);
    expect(shop.hp).toBeLessThan(hp);
  });

  it('a building says when it’s hit, once a tick at most, and when it falls', () => {
    const { world, shop } = siege();
    const events = run(world, 3).filter((event) => event.kind === 'struck' || event.kind === 'razed');
    expect(events.length).toBeGreaterThan(3);
    expect(events.length).toBeLessThanOrEqual(3 * CONFIG.sim.ticksPerSecond);
    expect(events[0]).toEqual({ kind: 'struck', owner: 1, type: 'workshop', at: { x: 41.5, y: 20.5 } });
    shop.hp = 1;
    expect(run(world, 1).filter((event) => event.kind === 'struck' || event.kind === 'razed')).toEqual([
      { kind: 'razed', owner: 1, type: 'workshop', at: { x: 41.5, y: 20.5 }, size: 3 },
    ]);
  });

  it('they leave Haulers alone', () => {
    const { world, shop, group } = siege();
    const hauler = spawnUnit(world, 1, 'hauler', group[0]!.x - 4, group[0]!.y);
    const { hp } = shop;
    run(world, 4);
    expect(hauler.hp).toBe(CONFIG.units.hauler.hp);
    expect(shop.hp).toBeLessThan(hp);
  });

  it('a runaway can draw them aside, but never lead them away', () => {
    const world = createWorld(1, flatMap());
    const shop = addBuilding(world, 1, 'workshop', 45, 19);
    const group = [0, 1, 2].map((i) => spawnUnit(world, 0, 'bulwark', 30, 19 + i * 1.4));
    const bait = spawnUnit(world, 1, 'skimmer', 28, 17);
    bait.hp = 1e9;
    step(world, [attack(group.map(({ id }) => id), shop.id)]);
    const closest = group.map(() => Infinity);
    let ledBack = 0;
    for (let t = 0; t < 20 * 55; t++) {
      // Always just out of reach, always heading home.
      const { x, y } = group[0]!;
      step(world, t % 10 ? [] : [{ kind: 'move', player: 1, unitIds: [bait.id], x: Math.max(1, x - 3), y }]);
      group.forEach((unit, i) => {
        const gap = gapTo(shop, unit);
        closest[i] = Math.min(closest[i]!, gap);
        ledBack = Math.max(ledBack, gap - closest[i]!);
      });
    }
    expect(ledBack).toBeGreaterThan(1);
    expect(ledBack).toBeLessThan(CONFIG.combat.detour + 1);
    expect(world.buildings).not.toContain(shop);
  });

  it('but an order to attack one unit means that unit, whoever else is about', () => {
    const world = createWorld(1, flatMap());
    const mine = spawnUnit(world, 0, 'skimmer', 20, 20);
    const wanted = spawnUnit(world, 1, 'hauler', 30, 20);
    const nearer = spawnUnit(world, 1, 'lobber', 21.5, 24);
    step(world, [attack([mine.id], wanted.id)]);
    run(world, 4);
    expect(wanted.hp).toBeLessThan(CONFIG.units.hauler.hp);
    expect(nearer.hp).toBe(CONFIG.units.lobber.hp);
  });

  describe('once that unit is gone', () => {
    /** Three Skimmers sent after the first of these Haulers, with a Lobber nearer to it than the next one is. */
    const hunt = (haulers: number[]) => {
      const world = createWorld(1, flatMap());
      const hunters = [19, 20, 21].map((y) => spawnUnit(world, 0, 'skimmer', 20, y).id);
      const flock = haulers.map((x) => spawnUnit(world, 1, 'hauler', x, 20));
      const lobber = spawnUnit(world, 1, 'lobber', 23, 25.5);
      lobber.reload = Infinity;
      step(world, [attack(hunters, flock[0]!.id)]);
      return { world, flock, lobber };
    };

    it('they carry on to the next of the same kind, past anyone else', () => {
      const { world, flock, lobber } = hunt([25, 29, 33]);
      for (let t = 0; t < 20 * 40 && flock.some(({ hp }) => hp > 0); t++) step(world);
      expect(flock.every(({ hp }) => hp <= 0)).toBe(true);
      expect(lobber.hp).toBe(CONFIG.units.lobber.hp);
    });

    it('but don’t set off across the map for one', () => {
      const { world, flock } = hunt([25, 25 + CONFIG.combat.carryOn + 6]);
      run(world, 30);
      expect(flock[0]!.hp).toBeLessThanOrEqual(0);
      expect(flock[1]!.hp).toBe(CONFIG.units.hauler.hp);
    });
  });
});
