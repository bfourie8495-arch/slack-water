import { describe, expect, it } from 'vitest';
import { sparringOrders } from '../src/ai/sparring';
import { CONFIG, type UnitType } from '../src/config';
import { createBattle, nextWave, reinforce, winner } from '../src/sim/battle';
import { basinMap, flatMap, HIGH, parseMap, terrainAt } from '../src/sim/map';
import { tideAt } from '../src/sim/tide';
import { createWorld, spawnUnit, step, type Command, type World } from '../src/sim/world';
import { move, run, setClock } from './helpers';

const attack = (unitIds: number[], targetId: number, player = 0): Command => ({ kind: 'attack', player, unitIds, targetId });

/** Two lines a set distance apart, everyone attacking. Returns how many are left on each side. */
function duel(left: UnitType[], right: UnitType[], apart: number): [number, number] {
  const world = createWorld(1, flatMap());
  left.forEach((type, i) => spawnUnit(world, 0, type, 32 - apart / 2, 14 + i * 1.5));
  right.forEach((type, i) => spawnUnit(world, 1, type, 32 + apart / 2, 14 + i * 1.5, Math.PI));
  const count = (owner: number) => world.units.filter((unit) => unit.owner === owner).length;
  for (let t = 0; t < 20 * 120 && count(0) > 0 && count(1) > 0; t++) {
    const orders = world.units.flatMap((unit) => {
      if (unit.order) return [];
      const foes = world.units.filter((other) => other.owner !== unit.owner);
      const near = foes.sort((a, b) => Math.hypot(a.x - unit.x, a.y - unit.y) - Math.hypot(b.x - unit.x, b.y - unit.y));
      return near[0] ? [attack([unit.id], near[0].id, unit.owner)] : [];
    });
    step(world, orders);
  }
  return [count(0), count(1)];
}
const four = (type: UnitType) => new Array<UnitType>(4).fill(type);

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

describe('battle', () => {
  const play = (seed: number, seconds: number) => {
    const world = createBattle(seed, basinMap(), CONFIG.battle.small);
    let drowned = 0;
    for (let t = 0; t < seconds * 20; t++) {
      reinforce(world);
      const orders = t % 20 === 0 ? [...sparringOrders(world, 0), ...sparringOrders(world, 1)] : [];
      for (const event of step(world, orders)) if (event.kind === 'lost' && event.drowned) drowned++;
    }
    return { world, drowned };
  };

  it('is identical every time from the same seed', () => {
    expect(JSON.stringify(play(3, 100).world)).toBe(JSON.stringify(play(3, 100).world));
  });

  it('carries on identically after saving and loading mid-fight', () => {
    const { world } = play(3, 38);
    expect(world.units.some((unit) => unit.hp < CONFIG.units[unit.type].hp)).toBe(true);
    const loaded = JSON.parse(JSON.stringify(world)) as World;
    run(world, 10);
    run(loaded, 10);
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(world));
  });

  it('the sparring partner gets its slow units out of the water in time', () => {
    const flood = CONFIG.tide.firstFloodSeconds;
    for (let seed = 1; seed <= 4; seed++) {
      const { world, drowned } = play(seed, flood + 10);
      expect(tideAt(world.tick).phase).toBe('flood');
      expect(drowned).toBe(0);
      const slow = world.units.filter((unit) => unit.type !== 'skimmer');
      expect(slow.length).toBeGreaterThan(0);
      for (const unit of slow) expect(terrainAt(world.map, unit.x, unit.y)).toBe(HIGH);
    }
  });

  it('isn’t over until the last reinforcements have landed', () => {
    const world = createBattle(1, basinMap(), CONFIG.battle.small);
    const last = CONFIG.battle.waveSeconds.at(-1)!;
    world.units = world.units.filter((unit) => unit.owner === 0);
    setClock(world, last);
    expect(winner(world, nextWave(world) !== null)).toBeNull();
    reinforce(world);
    step(world);
    expect(nextWave(world)).toBeNull();
    expect(world.units.some((unit) => unit.owner === 1)).toBe(true);
    expect(winner(world, false)).toBeNull();
    world.units = world.units.filter((unit) => unit.owner === 0);
    expect(winner(world, false)).toBe(0);
  });
});
