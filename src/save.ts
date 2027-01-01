import type { PlanName, Rival } from './ai/rival';
import { CONFIG } from './config';
import { CHARTS, type ChartName } from './sim/charts';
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
const SHAPE = 4;

export const saveMatch = (save: Save): void => remember('match', { shape: SHAPE, ...save });
export const dropMatch = (): void => forget('match');

/**
 * The saved match, if there is one. It's taken off the shelf as it's handed over, so a save that somehow breaks the
 * game can only do it once.
 */
export function takeMatch(): Save | null {
  const save = recall('match') as (Save & { shape: number }) | null;
  dropMatch();
  if (!save || ![1, 2, 3, SHAPE].includes(save.shape)) return null;
  // Nobody should lose a match to an update. Before 2 the opponent had no plan, and any will do. Before 3 there was no
  // ladder, and it played as it does where the ladder starts. Before 4 there was only one map.
  const rival = { ...{ plan: 'siege' as const, rung: CONFIG.rival.firstRung }, ...save.rival };
  const world = { ...{ chart: 'basin' as const }, ...save.world };
  return { ...save, world, rival };
}

// --- How you've done ---------------------------------------------------------------------------

interface Result {
  won: boolean;
  seconds: number;
  /** What the opponent had in mind. Results from before it had plans don't say. */
  plan?: PlanName;
  /** The rung you were on. Results from before there was a ladder don't say. */
  rung?: number;
  /** Results from before there was a second map don't say. */
  chart?: ChartName;
}

function results(): Result[] {
  const known = recall('results');
  return Array.isArray(known) ? (known as Result[]) : [];
}

/** What it did in the last match you finished, so it does something else in the next, even if you've been away. */
export const lastPlan = (): PlanName | undefined => results().at(-1)?.plan;

/** The maps take turns. The first match you ever play is on the first of them. */
export function nextChart(): ChartName {
  const charts = Object.keys(CHARTS) as [ChartName, ...ChartName[]];
  const last = results().at(-1);
  return last ? charts[(charts.indexOf(last.chart ?? 'basin') + 1) % charts.length]! : charts[0];
}

/**
 * The rung your next match is on. It's worked out from your results, so the two can't disagree. Matches from before
 * there was a ladder count if they were against this opponent, and not if they were against the one before.
 */
export function nextRung(): number {
  const { rungs, firstRung, climb } = CONFIG.rival;
  let rung: number = firstRung;
  for (const { won, plan, rung: was = rung } of results()) {
    if (plan) rung = Math.min(rungs.length, Math.max(1, was + (won ? climb.won : climb.lost)));
  }
  return rung;
}

/** Add a finished match, and sum up every one so far. */
export function recordResult(result: Omit<Result, 'rung'>): { won: number; lost: number; usualSeconds: number } {
  // Each one remembers its rung, so it makes no difference when the oldest are forgotten.
  const all = [...results(), { ...result, rung: nextRung() }].slice(-100);
  remember('results', all);
  const lengths = all.map(({ seconds }) => seconds).sort((a, b) => a - b);
  const won = all.filter((each) => each.won).length;
  // The middle one, or halfway between the middle two. Picking one of the two would call the longer of two matches usual.
  const middle = (lengths.length - 1) / 2;
  const usualSeconds = (lengths[Math.floor(middle)]! + lengths[Math.ceil(middle)]!) / 2;
  return { won, lost: all.length - won, usualSeconds };
}
