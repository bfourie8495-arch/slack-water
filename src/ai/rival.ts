import { CONFIG } from '../config';
import { createRng, nextRandom, type Rng } from '../sim/rng';
import type { Command, World } from '../sim/world';
import { escapeTide, leadArmy } from './army';
import { avoidDanger, runBase } from './economy';
import { survey } from './sight';

// The opponent. It plays the way a person does: look round, give one order, take a moment, look again.
// It plays by your rules through the same commands, knows only what you could see, and gets no more hands than you.

export interface Mission {
  kind: 'attack' | 'raid' | 'retreat';
  /** Who's on it. Everyone else is a guard. */
  party: number[];
  /** The Haulers you had when a raid set out. It goes home happy once a few of them are gone. */
  quarry?: number[];
}

/** What it has to remember between looks. Plain data, so it saves along with the match. */
export interface Rival {
  player: number;
  /** The tick it can next give an order. */
  readyAt: number;
  /** Orders given so far. Its attention swings between the army and the base. */
  orders: number;
  /** Its own dice: it must never touch the world's. */
  rng: Rng;
  /** From 0, eager, to 1, patient. New each match, so there's no timetable to learn. */
  patience: number;
  /** One at a time, however well it's doing. */
  mission: Mission | null;
  /** No raids before this tick: it gives you time to breathe between them. */
  raidAfter: number;
  /** No attack on your base before this tick. It makes one for each tide at most. */
  attackAfter: number;
  /** Wrecks it was driven off, and the tick it will think about them again. */
  shunned: Record<number, number>;
}

export function createRival(player: number, seed: number): Rival {
  const rng = createRng(seed);
  return { player, readyAt: 0, orders: 0, rng, patience: nextRandom(rng), mission: null, raidAfter: 0, attackAfter: 0, shunned: {} };
}

/** Call every tick. Mostly it's still busy with its last order and nothing comes back. */
export function rivalOrders(rival: Rival, world: World): Command[] {
  if (world.tick < rival.readyAt) return [];
  const scene = survey(world, rival.player);
  if (!scene) return [];
  avoidDanger(rival, scene);
  const duties = [leadArmy, runBase];
  // It watches a raid closely while it lasts. Otherwise the army and the base take turns.
  if (rival.orders % 2 === 1 && rival.mission?.kind !== 'raid') duties.reverse();
  const order = escapeTide(scene) ?? duties[0]!(rival, scene) ?? duties[1]!(rival, scene);
  if (order) rival.orders++;
  const { secondsPerOrder, lookSeconds } = CONFIG.rival;
  // Nobody gives orders to a metronome.
  const pause = order ? secondsPerOrder * (0.6 + 0.8 * nextRandom(rival.rng)) : lookSeconds;
  rival.readyAt = world.tick + Math.round(pause * CONFIG.sim.ticksPerSecond);
  return order ? [order] : [];
}
