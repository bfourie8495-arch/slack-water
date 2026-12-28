import { CONFIG } from './config';

/**
 * Turns uneven frame times into whole 20-per-second simulation ticks.
 * What's left over becomes `alpha`: how far to blend from the previous tick to the current one.
 */
export class FixedStep {
  private readonly tickMs = 1000 / CONFIG.sim.ticksPerSecond;
  private owed = 0;

  constructor(private readonly tick: () => void) {}

  advance(elapsedMs: number): number {
    this.owed = Math.min(this.owed + elapsedMs, this.tickMs * CONFIG.sim.maxCatchUpTicks);
    while (this.owed >= this.tickMs) {
      this.tick();
      this.owed -= this.tickMs;
    }
    return this.owed / this.tickMs;
  }
}
