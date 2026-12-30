import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRival, rivalOrders } from '../src/ai/rival';
import { CONFIG } from '../src/config';
import { lastPlan, recall, recordResult, remember, saveMatch, takeMatch, type Save } from '../src/save';
import { createMatch } from '../src/sim/match';
import { step } from '../src/sim/step';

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

  it('still opens if it’s from before the opponent had plans', () => {
    const { rival, ...rest } = fresh();
    const { plan: _, ...before } = rival;
    remember('match', { shape: 1, ...rest, rival: before });
    const match = takeMatch()!;
    expect(match.rival).toEqual({ ...before, plan: 'siege' });
    for (let tick = 0; tick < 60 * CONFIG.sim.ticksPerSecond; tick++) step(match.world, rivalOrders(match.rival, match.world));
    expect(match.world.units.length).toBeGreaterThan(rest.world.units.length);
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
