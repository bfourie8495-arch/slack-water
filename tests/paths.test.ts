import { describe, expect, it } from 'vitest';
import { CONFIG, UNIT_TYPES } from '../src/config';
import { seabed } from '../src/sim/charts';
import { parseMap, ROCK, tileIndex } from '../src/sim/map';
import { flowField } from '../src/sim/paths';
import { step } from '../src/sim/step';
import { createWorld, spawnUnit } from '../src/sim/world';
import { move, run } from './helpers';

const wall = parseMap([
  '############',
  '############',
  '#####X######',
  '#####X######',
  '#####X######',
  '#####X######',
  '#####X######',
  '############',
  '############',
]);

describe('flow field', () => {
  it('leads from every open tile to the goal, always getting closer', () => {
    const map = seabed('basin');
    const goal = tileIndex(map, 54, 11);
    const { next, cost } = flowField(map, 'ground', false, goal);
    map.tiles.forEach((terrain, start) => {
      if (terrain === ROCK) return expect(next[start]).toBe(-1);
      let tile = start;
      while (tile !== goal) {
        const onward = next[tile]!;
        expect(cost[onward]!).toBeLessThan(cost[tile]!);
        tile = onward;
      }
    });
  });

  it('finds the true shortest way round a wall', () => {
    const { cost } = flowField(wall, 'ground', false, tileIndex(wall, 7.5, 4.5));
    // One diagonal to get alongside, straight up, across the top, straight down, one diagonal in.
    // It can't be shortened by cutting the wall's corners.
    expect(cost[tileIndex(wall, 3.5, 4.5)]).toBeCloseTo(2 * Math.SQRT2 + 2 + 2 + 2, 5);
  });

  it('won’t cut between two rocks that touch at a corner', () => {
    const map = parseMap(['#X#', 'X##', '###']);
    expect(flowField(map, 'ground', false, 8).next[0]).toBe(-1);
  });

  it('is worked out again when the tide changes, and reused when it hasn’t', () => {
    const map = seabed('basin');
    const goal = tileIndex(map, 54, 11);
    const dry = flowField(map, 'ground', false, goal);
    expect(flowField(map, 'ground', false, goal)).toBe(dry);
    const wet = flowField(map, 'ground', true, goal);
    const home = tileIndex(map, 10, 29);
    expect(wet.cost[home]!).toBeGreaterThan(dry.cost[home]!);
  });
});

describe('walking', () => {
  it.each(UNIT_TYPES)('a %s goes round a wall without touching it', (type) => {
    const world = createWorld(1, wall);
    const unit = spawnUnit(world, 0, type, 3.5, 4.5);
    step(world, [move(world, 8.5, 4.5)]);
    for (let i = 0; i < 20 * 14; i++) {
      step(world);
      const gapX = Math.max(5 - unit.x, unit.x - 6, 0);
      const gapY = Math.max(2 - unit.y, unit.y - 7, 0);
      expect(Math.hypot(gapX, gapY)).toBeGreaterThan(CONFIG.units[type].radius - 0.02);
    }
    expect(Math.hypot(unit.x - 8.5, unit.y - 4.5)).toBeLessThan(0.1);
  });

  it('a tap on rock sends the unit beside it', () => {
    const world = createWorld(1, wall);
    const unit = spawnUnit(world, 0, 'hauler', 2, 3.5);
    step(world, [move(world, 5.3, 3.5)]);
    run(world, 6);
    expect(unit.order).toBeNull();
    expect(unit.x).toBeGreaterThan(3);
  });

  it('a mixed group crosses the real map and everyone arrives', () => {
    const world = createWorld(1, seabed('basin'));
    for (let i = 0; i < 24; i++) {
      spawnUnit(world, 0, UNIT_TYPES[i % 4]!, 5 + (i % 6) * 1.5, 26 + Math.floor(i / 6) * 1.5);
    }
    step(world, [move(world, 54, 11)]);
    run(world, 60);
    expect(world.units.filter((unit) => unit.order)).toHaveLength(0);
    for (const unit of world.units) expect(Math.hypot(unit.x - 54, unit.y - 11)).toBeLessThan(8);
  });
});
