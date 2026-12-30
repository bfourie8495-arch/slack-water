import { describe, expect, it } from 'vitest';
import { purpose } from '../src/bar';
import { addBuilding } from '../src/sim/buildings';
import { flatMap } from '../src/sim/map';
import { createWorld, type World } from '../src/sim/world';

function yard(): World {
  const world = createWorld(1, flatMap());
  addBuilding(world, 0, 'base', 10, 18);
  return world;
}

describe('what the next building would do for you', () => {
  it('says when a Generator would only be a spare', () => {
    const world = yard();
    expect(purpose(world, 0, 'generator')).toBe('Generator: powers 10 more units, up to 30 in all');
    addBuilding(world, 0, 'generator', 20, 10);
    expect(purpose(world, 0, 'generator')).toBe('Generator: powers 10 more units, up to 30 in all');
    // One that's still going up counts too, or you'd pay for the spare before you were told.
    addBuilding(world, 0, 'generator', 20, 20).toBuild = 100;
    expect(purpose(world, 0, 'generator')).toMatch(/only be a spare.*30 units/);
  });

  it('doesn’t count the other side’s', () => {
    const world = yard();
    for (const top of [5, 10, 15]) addBuilding(world, 1, 'generator', 40, top);
    addBuilding(world, 1, 'workshop', 40, 25);
    expect(purpose(world, 0, 'generator')).toMatch(/10 more/);
    expect(purpose(world, 0, 'workshop')).toMatch(/^Workshop: makes/);
  });

  it('says what a second Workshop is for', () => {
    const world = yard();
    addBuilding(world, 0, 'workshop', 20, 10);
    expect(purpose(world, 0, 'workshop')).toMatch(/more of them work faster/);
  });
});
