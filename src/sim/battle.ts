import { CONFIG, type UnitType } from '../config';
import { STARTS, type GameMap } from './map';
import { nextRandom } from './rng';
import { createWorld, spawnUnit, type World } from './world';

// Milestone 2 scaffolding: two equal crews, and reinforcements in place of an economy.
// Milestone 3 replaces this file with bases and production.

export type Crew = Partial<Record<UnitType, number>>;

export function createBattle(seed: number, map: GameMap, crew: Crew): World {
  const world = createWorld(seed, map);
  land(world, crew);
  return world;
}

/** Put the same crew ashore on both home banks, sturdiest in front. */
function land(world: World, crew: Crew): void {
  const roster = (['bulwark', 'skimmer', 'lobber', 'hauler'] as const).flatMap((type) =>
    new Array<UnitType>(crew[type] ?? 0).fill(type),
  );
  const perRank = Math.max(4, Math.ceil(Math.sqrt(roster.length * 1.4)));
  const spacing = 1.6;
  const jitter = roster.map(() => [nextRandom(world.rng) - 0.5, nextRandom(world.rng) - 0.5] as const);
  STARTS.forEach(([startX, startY], owner) => {
    const facing = owner === 0 ? 1 : -1;
    roster.forEach((type, i) => {
      const rank = Math.floor(i / perRank);
      const inRank = Math.min(perRank, roster.length - rank * perRank);
      const ahead = (1 - rank) * spacing + jitter[i]![0] * 0.4;
      const across = ((i % perRank) - (inRank - 1) / 2) * spacing + jitter[i]![1] * 0.4;
      // Both crews use the same jitter, mirrored, so the set-ups are exactly equal.
      spawnUnit(world, owner, type, startX + ahead * facing, startY + across * facing, owner === 0 ? 0 : Math.PI);
    });
  });
}

/** Seconds until the next reinforcements, or null when there are none left. */
export function nextWave(world: World): number | null {
  const now = world.tick / CONFIG.sim.ticksPerSecond;
  const next = CONFIG.battle.waveSeconds.find((time) => time >= now);
  return next === undefined ? null : next - now;
}

/** Call before every tick. */
export function reinforce(world: World): void {
  const { waveSeconds, wave } = CONFIG.battle;
  if (waveSeconds.some((time) => time * CONFIG.sim.ticksPerSecond === world.tick)) land(world, wave);
}

/** Who has won, once one side has nobody left and nobody coming. Null while it's undecided. */
export function winner(world: World, wavesToCome: boolean): number | 'draw' | null {
  if (wavesToCome) return null;
  const alive = STARTS.map((_, owner) => world.units.some((unit) => unit.owner === owner));
  if (alive[0] && alive[1]) return null;
  return alive[0] ? 0 : alive[1] ? 1 : 'draw';
}
