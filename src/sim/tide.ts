import { CONFIG } from '../config';

export interface Tide {
  phase: 'dry' | 'warning' | 'flood';
  /** Seconds until the water arrives, or until it goes if it's here. */
  secondsLeft: number;
  /** 0 is bone dry, 1 is full. For drawing only: the rules go by `phase`. */
  level: number;
}

/** The tide depends only on the clock, so it needs no saved state and can't drift. */
export function tideAt(tick: number): Tide {
  const { firstFloodSeconds, cycleSeconds, floodSeconds, warningSeconds, creepSeconds } = CONFIG.tide;
  const sinceFirst = tick / CONFIG.sim.ticksPerSecond - firstFloodSeconds;
  // Seconds since the latest flood began. Negative before the first one.
  const since = sinceFirst < 0 ? sinceFirst : sinceFirst % cycleSeconds;
  if (since >= 0 && since < floodSeconds) return { phase: 'flood', secondsLeft: floodSeconds - since, level: 1 };

  const until = since < 0 ? -since : cycleSeconds - since;
  const rising = 1 - until / creepSeconds;
  const falling = since < 0 ? 0 : 1 - (since - floodSeconds) / creepSeconds;
  return {
    phase: until <= warningSeconds ? 'warning' : 'dry',
    secondsLeft: until,
    level: Math.min(1, Math.max(0, rising, falling)),
  };
}
