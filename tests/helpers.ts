import { CONFIG, UNIT_TYPES } from '../src/config';
import { flatMap } from '../src/sim/map';
import { nextRandom } from '../src/sim/rng';
import { step } from '../src/sim/step';
import { createWorld, spawnUnit, type Command, type SimEvent, type World } from '../src/sim/world';

export function run(world: World, seconds: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < seconds * CONFIG.sim.ticksPerSecond; i++) events.push(...step(world));
  return events;
}

export const move = (world: World, x: number, y: number, unitIds = world.units.map((u) => u.id)): Command => ({
  kind: 'move',
  player: 0,
  unitIds,
  x,
  y,
});

/** Jump the clock, so tests can start just before the tide turns. */
export function setClock(world: World, seconds: number): void {
  world.tick = Math.round(seconds * CONFIG.sim.ticksPerSecond);
}

/** A loose peaceful crowd in the middle of a flat dry map. */
export function createTrialWorld(seed: number, count: number): World {
  const world = createWorld(seed, flatMap());
  const columns = Math.ceil(Math.sqrt(count * 2));
  const rows = Math.ceil(count / columns);
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / columns);
    spawnUnit(
      world,
      0,
      UNIT_TYPES[(i + row) % UNIT_TYPES.length]!,
      world.map.width / 2 + ((i % columns) - (columns - 1) / 2) * 1.9 + (nextRandom(world.rng) - 0.5) * 0.5,
      world.map.height / 2 + (row - (rows - 1) / 2) * 1.9 + (nextRandom(world.rng) - 0.5) * 0.5,
    );
  }
  return world;
}
