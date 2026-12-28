import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { parseMap } from '../src/sim/map';
import { tideAt } from '../src/sim/tide';
import { step } from '../src/sim/step';
import { createWorld, spawnUnit } from '../src/sim/world';
import { move, run, setClock } from './helpers';

const at = (seconds: number) => tideAt(seconds * CONFIG.sim.ticksPerSecond);
const { firstFloodSeconds: FIRST, cycleSeconds: CYCLE, floodSeconds: LENGTH, warningSeconds: WARNING } = CONFIG.tide;

describe('the clock', () => {
  it('matches the brief: 45 seconds every 3 minutes, with 20 seconds of warning', () => {
    expect([CYCLE, LENGTH, WARNING]).toEqual([180, 45, 20]);
  });

  it.each([0, 1, 2])('flood %i arrives and leaves on time', (n) => {
    const start = FIRST + n * CYCLE;
    expect(at(start - WARNING - 0.05).phase).toBe('dry');
    expect(at(start - WARNING).phase).toBe('warning');
    expect(at(start - 0.05).phase).toBe('warning');
    expect(at(start).phase).toBe('flood');
    expect(at(start + LENGTH - 0.05).phase).toBe('flood');
    expect(at(start + LENGTH).phase).toBe('dry');
    expect(at(start - 5).secondsLeft).toBeCloseTo(5);
    expect(at(start + 5).secondsLeft).toBeCloseTo(LENGTH - 5);
  });

  it('never looks dry while it is dangerous', () => {
    for (let t = 0; t < 600; t += 0.25) if (at(t).phase === 'flood') expect(at(t).level).toBe(1);
    expect(at(0).level).toBe(0);
    expect(at(60).level).toBe(0);
  });
});

// Two dry banks with low ground between them.
const channel = parseMap(['####......####', '####......####', '####......####', '####......####', '####......####']);
// The same, but with silt.
const siltBed = parseMap(['####~~~~~~####', '####~~~~~~####', '####~~~~~~####', '####~~~~~~####', '####~~~~~~####']);

describe('low ground', () => {
  it('is an ordinary route when dry', () => {
    const world = createWorld(1, channel);
    const unit = spawnUnit(world, 0, 'bulwark', 2, 2.5);
    step(world, [move(world, 12, 2.5)]);
    run(world, 8);
    expect(unit.x).toBeCloseTo(12, 0);
    expect(unit.hp).toBe(CONFIG.units.bulwark.hp);
  });

  it('holds units at the edge in a flood, unharmed, then lets them finish the trip', () => {
    const world = createWorld(1, channel);
    setClock(world, FIRST + 5);
    const unit = spawnUnit(world, 0, 'bulwark', 2, 2.5);
    step(world, [move(world, 12, 2.5)]);
    run(world, 20);
    expect(unit.x).toBeLessThan(4);
    expect(unit.waiting).toBe(true);
    expect(unit.order).not.toBeNull();
    expect(unit.hp).toBe(CONFIG.units.bulwark.hp);
    run(world, LENGTH);
    expect(unit.x).toBeCloseTo(12, 0);
    expect(unit.hp).toBe(CONFIG.units.bulwark.hp);
  });

  it('does not slow a Skimmer in a flood', () => {
    const world = createWorld(1, channel);
    setClock(world, FIRST + 5);
    const unit = spawnUnit(world, 0, 'skimmer', 2, 2.5);
    step(world, [move(world, 12, 2.5)]);
    run(world, 10 / CONFIG.units.skimmer.speed + 0.2);
    expect(unit.x).toBeCloseTo(12, 1);
    expect(unit.hp).toBe(CONFIG.units.skimmer.hp);
  });

  it.each(['hauler', 'lobber', 'bulwark'] as const)('drowns a %s left in it, but not in the first 20 seconds', (type) => {
    const world = createWorld(1, channel);
    setClock(world, FIRST);
    spawnUnit(world, 0, type, 7, 2.5);
    expect(run(world, 20)).toEqual([]);
    expect(run(world, 10)).toEqual([expect.objectContaining({ kind: 'lost', type, drowned: true })]);
  });

  it('lets a caught unit wade out, hurt', () => {
    const world = createWorld(1, channel);
    setClock(world, FIRST);
    const unit = spawnUnit(world, 0, 'lobber', 6, 2.5);
    step(world, [move(world, 2, 2.5)]);
    run(world, 12);
    expect(unit.x).toBeCloseTo(2, 0);
    expect(unit.hp).toBeLessThan(CONFIG.units.lobber.hp);
    expect(unit.hp).toBeGreaterThan(CONFIG.units.lobber.hp * 0.7);
  });
});

describe('silt', () => {
  it('stops everyone when dry, and opens to Skimmers in a flood', () => {
    const world = createWorld(1, siltBed);
    setClock(world, FIRST - 15);
    const skimmer = spawnUnit(world, 0, 'skimmer', 2, 2.5);
    step(world, [move(world, 12, 2.5)]);
    run(world, 14);
    expect(skimmer.x).toBeLessThan(4);
    expect(skimmer.waiting).toBe(true);
    run(world, 5);
    expect(skimmer.x).toBeCloseTo(12, 1);
  });

  it('never opens to anyone else: they go to the nearest ground they can stand on', () => {
    const world = createWorld(1, siltBed);
    const unit = spawnUnit(world, 0, 'bulwark', 2, 2.5);
    step(world, [move(world, 6, 2.5)]);
    run(world, 10);
    expect(unit.order).toBeNull();
    expect(unit.x).toBeGreaterThan(2.5);
    expect(unit.x).toBeLessThan(4);
  });

  it('lets a stranded Skimmer crawl off when the water goes', () => {
    const world = createWorld(1, siltBed);
    setClock(world, FIRST + LENGTH + 1);
    const unit = spawnUnit(world, 0, 'skimmer', 6, 2.5);
    step(world, [move(world, 2, 2.5)]);
    run(world, 1);
    expect(unit.x).toBeGreaterThan(4);
    run(world, 5);
    expect(unit.x).toBeCloseTo(2, 1);
  });
});
