import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRival, rivalOrders } from '../src/ai/rival';
import { CONFIG } from '../src/config';
import { lastPlan, nextChart, nextRung, recall, recordResult, remember, saveMatch, takeMatch, type Save } from '../src/save';
import { createMatch } from '../src/sim/match';
import { step } from '../src/sim/step';

const { rungs, firstRung } = CONFIG.rival;

let shelf: Map<string, string>;
beforeEach(() => {
  shelf = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => shelf.get(name) ?? null,
    setItem: (name: string, value: string) => void shelf.set(name, value),
    removeItem: (name: string) => void shelf.delete(name),
  });
});

const fresh = (): Save => ({
  world: createMatch(4),
  rival: createRival(1, 9),
  losses: [1, 2],
  given: [30, 40],
  look: { x: 12, y: 29, zoom: 34 },
});

describe('a saved match', () => {
  it('comes back exactly as it was, at any point in the match', () => {
    const match = fresh();
    for (let tick = 0; tick < 400 * CONFIG.sim.ticksPerSecond; tick++) {
      step(match.world, rivalOrders(match.rival, match.world));
      if (tick % 313 !== 0) continue;
      saveMatch(match);
      expect(takeMatch()).toMatchObject(JSON.parse(JSON.stringify(match)) as object);
      // JSON turns these into null without a word.
      expect(JSON.stringify(match, (_, value: unknown) => (typeof value === 'number' && !Number.isFinite(value) ? 'BAD' : value))).not.toContain('BAD');
    }
  });

  it('is handed over once, so a broken one can’t stop the game twice', () => {
    saveMatch(fresh());
    expect(takeMatch()).not.toBeNull();
    expect(takeMatch()).toBeNull();
  });

  it('still opens if it’s from before the opponent had plans, or before there was a ladder', () => {
    const { rival, ...rest } = fresh();
    const { plan, rung: _, ...before } = rival;
    remember('match', { shape: 2, ...rest, rival: { ...before, plan } });
    expect(takeMatch()!.rival).toEqual({ ...before, plan, rung: firstRung });
    remember('match', { shape: 1, ...rest, rival: before });
    const match = takeMatch()!;
    expect(match.rival).toEqual({ ...before, plan: 'siege', rung: firstRung });
    for (let tick = 0; tick < 60 * CONFIG.sim.ticksPerSecond; tick++) step(match.world, rivalOrders(match.rival, match.world));
    expect(match.world.units.length).toBeGreaterThan(rest.world.units.length);
  });

  it('still opens if it’s from before there was a second map', () => {
    const { world, ...rest } = fresh();
    const { chart: _, ...before } = world;
    remember('match', { shape: 3, ...rest, world: before });
    const match = takeMatch()!;
    expect(match.world).toEqual({ ...before, chart: 'basin' });
    expect(match.rival).toEqual(rest.rival);
    for (let tick = 0; tick < 60 * CONFIG.sim.ticksPerSecond; tick++) step(match.world, rivalOrders(match.rival, match.world));
    expect(match.world.units.length).toBeGreaterThan(before.units.length);
  });

  it('is dropped if it’s from a version that kept matches differently', () => {
    remember('match', { shape: 0, ...fresh() });
    expect(takeMatch()).toBeNull();
    expect(shelf.size).toBe(0);
  });
});

describe('a phone that won’t remember', () => {
  it('starts afresh when what’s there is junk', () => {
    shelf.set('slack-water-match', '{"shape":1,');
    shelf.set('slack-water-results', '"hello"');
    expect(takeMatch()).toBeNull();
    expect(nextChart()).toBe('basin');
    expect(nextRung()).toBe(firstRung);
    expect(recordResult({ won: true, seconds: 60 })).toEqual({ won: 1, lost: 0, usualSeconds: 60 });
  });

  it('plays on when storage is blocked or full', () => {
    const no = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: no, setItem: no, removeItem: no });
    expect(() => saveMatch(fresh())).not.toThrow();
    expect(takeMatch()).toBeNull();
    expect(recall('sound-off')).toBeNull();
  });
});

describe('your rung', () => {
  const finish = (won: boolean) => {
    recordResult({ won, seconds: 600, plan: 'siege' });
    return nextRung();
  };

  it('goes up one for a win and down two for a loss', () => {
    expect(nextRung()).toBe(firstRung);
    expect([true, true, false, true].map(finish)).toEqual([firstRung + 1, firstRung + 2, firstRung, firstRung + 1]);
  });

  it('stays on the ladder at both ends', () => {
    expect(rungs.map(() => finish(true)).at(-1)).toBe(rungs.length);
    expect(finish(false)).toBe(rungs.length - 2);
    expect(rungs.map(() => finish(false)).at(-1)).toBe(1);
    expect(finish(true)).toBe(2);
  });

  it('counts matches from before there was a ladder, but not ones against an easier opponent', () => {
    const old = [1, 2, 3, 4].map(() => ({ won: true, seconds: 640 }));
    remember('results', old);
    expect(nextRung()).toBe(firstRung);
    const since = [false, true, true, true, true].map((won) => ({ won, seconds: 600, plan: 'raid' }));
    remember('results', [...old, ...since]);
    expect(nextRung()).toBe(firstRung + 2);
    expect(finish(true)).toBe(firstRung + 3);
  });

  it('doesn’t move when the oldest results are forgotten', () => {
    for (let i = 0; i < 99; i++) finish(true);
    // The hundredth match, and then one that pushes the first off the end.
    expect(finish(false)).toBe(rungs.length - 2);
    expect(finish(true)).toBe(rungs.length - 1);
    expect((recall('results') as unknown[]).length).toBe(100);
  });
});

describe('the maps', () => {
  it('take turns, starting with the Basin', () => {
    const played = Array.from({ length: 4 }, () => {
      const chart = nextChart();
      recordResult({ won: true, seconds: 600, plan: 'raid', chart });
      return chart;
    });
    expect(played).toEqual(['basin', 'ridge', 'basin', 'ridge']);
  });

  it('give anyone who has only ever had one of them the other next', () => {
    remember('results', [{ won: true, seconds: 640, plan: 'siege', rung: 7 }]);
    expect(nextChart()).toBe('ridge');
    expect(nextRung()).toBe(8);
  });
});

describe('your results', () => {
  it('add up, with the middle match as the usual length', () => {
    recordResult({ won: true, seconds: 700 });
    recordResult({ won: false, seconds: 1500 });
    expect(recordResult({ won: true, seconds: 640 })).toEqual({ won: 2, lost: 1, usualSeconds: 700 });
  });

  it('remember what the opponent did last, so it does something else even after you’ve closed the game', () => {
    expect(lastPlan()).toBeUndefined();
    // From before it had plans.
    remember('results', [{ won: true, seconds: 700 }]);
    expect(lastPlan()).toBeUndefined();
    recordResult({ won: true, seconds: 640, plan: 'raid' });
    recordResult({ won: false, seconds: 900, plan: 'hoard' });
    expect(lastPlan()).toBe('hoard');
  });

  it('go halfway between the middle two when there are two of them', () => {
    recordResult({ won: true, seconds: 787 });
    expect(recordResult({ won: true, seconds: 491 }).usualSeconds).toBe(639);
  });
});
