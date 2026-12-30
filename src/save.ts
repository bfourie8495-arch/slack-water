import type { PlanName, Rival } from './ai/rival';
import type { World } from './sim/world';

// What the phone remembers between visits. If the browser won't allow it, nothing is remembered and nothing breaks.

const PREFIX = 'slack-water-';

export function recall(name: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + name) ?? 'null');
  } catch {
    return null;
  }
}
export function remember(name: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(value));
  } catch {
    // Full or blocked.
  }
}
export function forget(name: string): void {
  try {
    localStorage.removeItem(PREFIX + name);
  } catch {
    // Blocked.
  }
}

// --- The match in progress ---------------------------------------------------------------------

/** Everything needed to carry on later as if you'd never left. */
export interface Save {
  world: World;
  rival: Rival;
  losses: number[];
  given: number[];
  look: { x: number; y: number; zoom: number };
}

/**
 * Raise this whenever a match gains, loses or renames anything. Older saves are then dropped, not misread, unless
 * takeMatch() can bring them up to date.
 */
const SHAPE = 2;

export const saveMatch = (save: Save): void => remember('match', { shape: SHAPE, ...save });
export const dropMatch = (): void => forget('match');

/**
 * The saved match, if there is one. It's taken off the shelf as it's handed over, so a save that somehow breaks the
 * game can only do it once.
 */
export function takeMatch(): Save | null {
  const save = recall('match') as (Save & { shape: number }) | null;
  dropMatch();
  // From before the opponent had plans. Any will do, and nobody should lose a match to an update.
  if (save?.shape === 1) return { ...save, rival: { ...save.rival, plan: 'siege' } };
  return save?.shape === SHAPE ? save : null;
}

// --- How you've done ---------------------------------------------------------------------------

interface Result {
  won: boolean;
  seconds: number;
  /** What the opponent had in mind. Results from before it had plans don't say. */
  plan?: PlanName;
}

function results(): Result[] {
  const known = recall('results');
  return Array.isArray(known) ? (known as Result[]) : [];
}

/** What it did in the last match you finished, so it does something else in the next, even if you've been away. */
export const lastPlan = (): PlanName | undefined => results().at(-1)?.plan;

/** Add a finished match, and sum up every one so far. */
export function recordResult(result: Result): { won: number; lost: number; usualSeconds: number } {
  const all = [...results(), result].slice(-100);
  remember('results', all);
  const lengths = all.map(({ seconds }) => seconds).sort((a, b) => a - b);
  const won = all.filter((each) => each.won).length;
  // The middle one, or halfway between the middle two. Picking one of the two would call the longer of two matches usual.
  const middle = (lengths.length - 1) / 2;
  const usualSeconds = (lengths[Math.floor(middle)]! + lengths[Math.ceil(middle)]!) / 2;
  return { won, lost: all.length - won, usualSeconds };
}
