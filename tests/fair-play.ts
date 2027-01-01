import { describe, expect, it } from 'vitest';
import { createRival, planAt, rivalOrders, type Rival } from '../src/ai/rival';
import { CONFIG } from '../src/config';
import { power } from '../src/sim/buildings';
import type { ChartName } from '../src/sim/charts';
import { baseOf } from '../src/sim/haulers';
import { createMatch } from '../src/sim/match';
import { step } from '../src/sim/step';
import type { Command, World } from '../src/sim/world';

// What keeps the rival honest: your rules, your prices, your view of the map, and no more hands than you.

const TICKS = CONFIG.sim.ticksPerSecond;
const R = CONFIG.rival;

/** Two rivals play each other. `each` sees the one being checked and its orders, just before they're carried out. */
type Each = (world: World, rival: Rival, orders: Command[]) => void;
function duelOn(chart: ChartName, rung: number, seconds: number, seed: number, each: Each): World {
  const world = createMatch(seed, chart);
  const [other, rival] = [createRival(0, seed * 7), createRival(1, seed, undefined, rung)];
  for (let t = 0; t < seconds * TICKS && baseOf(world, 0) && baseOf(world, 1); t++) {
    const theirs = rivalOrders(other, world);
    const orders = rivalOrders(rival, world);
    each(world, rival, orders);
    step(world, [...theirs, ...orders]);
  }
  return world;
}

/** A copy of its memory, free to look again right now. */
const awake = (rival: Rival): Rival => ({ ...structuredClone(rival), readyAt: 0 });

/** Each map and rung checked has a file of its own, so they can all run at once: these are long matches. */
export const fairPlay = (chart: ChartName, rung: number) => describe(`the rival on the ${chart}, rung ${rung}`, () => {
  const duel = (seconds: number, seed: number, each: Each) => duelOn(chart, rung, seconds, seed, each);

  it('gives one order at a time and never faster than a person could', () => {
    const times: number[] = [];
    duel(420, 1, (world, _, orders) => {
      expect(orders.length).toBeLessThanOrEqual(1);
      if (orders.length === 1) times.push(world.tick / TICKS);
    });
    const gaps = times.slice(1).map((time, i) => time - times[i]!);
    expect(times.length).toBeGreaterThan(50);
    const { secondsPerOrder } = R.rungs[rung - 1]!;
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(secondsPerOrder * 0.6 - 0.05);
    expect(times.length / 7).toBeLessThan((60 / secondsPerOrder) * 1.1);
  });

  it('only gives orders to its own side, and never touches the world itself', () => {
    let given = 0;
    duel(420, 1, (world, rival) => {
      if (world.tick % 7 !== 0) return;
      const before = JSON.stringify(world);
      const orders = rivalOrders(awake(rival), world);
      expect(orders.every(({ player }) => player === 1)).toBe(true);
      expect(JSON.stringify(world)).toBe(before);
      given += orders.length;
    });
    expect(given).toBeGreaterThan(200);
  });

  it('knows only what you could see: not your scrap, your queues or your orders', () => {
    let given = 0;
    duel(480, 1, (world, rival) => {
      if (world.tick % 11 !== 0) return;
      const altered = structuredClone(world);
      altered.scrap[0] = 9999;
      altered.rng.state = 42;
      for (const unit of altered.units.filter(({ owner }) => owner === 0)) {
        const order = { kind: 'move', x: 50, y: 12, returning: false };
        Object.assign(unit, { order, targetId: 1, post: { x: 50, y: 12 }, reload: 9, still: 99, waiting: true });
      }
      for (const building of altered.buildings.filter(({ owner }) => owner === 0)) {
        Object.assign(building, { queue: [{ type: 'bulwark', paid: 1 }], progress: 7, reload: 9 });
      }
      const [honest, tempted] = [awake(rival), awake(rival)];
      const orders = rivalOrders(honest, world);
      expect(rivalOrders(tempted, altered)).toEqual(orders);
      expect(tempted).toEqual(honest);
      given += orders.length;
    });
    // At the top it fills its 30 places sooner, and then there's less to ask for.
    expect(given).toBeGreaterThan(150);
  });

  it('pays your prices, and stays within the same power limit', () => {
    let bought = 0;
    const army = new Set<string>();
    const world = duel(420, 1, (now, _, orders) => {
      const { running, ordered, limit } = power(now, 1);
      expect(running + ordered).toBeLessThanOrEqual(limit);
      for (const order of orders) {
        if (order.kind !== 'make' && order.kind !== 'build') continue;
        const after = structuredClone(now);
        const events = step(after, [order]);
        const banked = events.reduce((sum, event) => sum + (event.kind === 'banked' && event.owner === 1 ? event.amount : 0), 0);
        const { cost } = order.kind === 'make' ? CONFIG.units[order.type] : CONFIG.buildings[order.type];
        expect(after.scrap[1]).toBe(now.scrap[1]! + banked - cost);
        bought++;
        if (order.kind === 'make' && order.type !== 'hauler') army.add(order.type);
      }
    });
    expect(bought).toBeGreaterThan(25);
    const own = world.buildings.filter(({ owner }) => owner === 1).map(({ type }) => type);
    expect(own).toEqual(expect.arrayContaining(['base', 'workshop', 'generator']));
    expect(army.size).toBe(3);
  });

  it('attacks at most once for each tide, and never with more than the wave it’s allowed', () => {
    let attacks = 0;
    // On the Ridge it comes with the tide, from the warning on. On the Basin it waits for the water to go.
    const { firstFloodSeconds, cycleSeconds, floodSeconds, warningSeconds } = CONFIG.tide;
    const withTide = R.on[chart].attackWithTide;
    // As many matches as it takes to see enough attacks, so a change to the balance doesn't empty this test.
    for (let seed = 1; attacks < 5 && seed <= 8; seed++) {
      const spells = new Set<number>();
      let was: Rival['mission'] = null;
      duel(720, seed, (world, rival) => {
        const { mission } = rival;
        if (mission?.kind === 'attack' && was?.kind !== 'attack') {
          const seconds = world.tick / TICKS;
          const spell = Math.floor((seconds - firstFloodSeconds + (withTide ? warningSeconds : 0)) / cycleSeconds);
          const plan = planAt(rival, seconds);
          expect(seconds).toBeGreaterThanOrEqual(plan.firstAttack - (withTide ? warningSeconds + floodSeconds : 0));
          expect(spells.has(spell)).toBe(false);
          const late = Math.max(0, seconds - plan.firstAttack);
          expect(mission.party.length).toBeLessThanOrEqual(plan.wave + (late / 60) * R.wavePerMinute);
          spells.add(spell);
          attacks++;
        }
        was = mission;
      });
    }
    expect(attacks).toBeGreaterThanOrEqual(5);
  });
});
