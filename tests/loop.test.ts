import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { FixedStep } from '../src/loop';

describe('fixed timestep', () => {
  it.each([30, 60, 120])('runs 20 ticks a second on a %i Hz screen', (hz) => {
    let ticks = 0;
    const clock = new FixedStep(() => ticks++);
    for (let i = 0; i < hz * 10; i++) {
      const alpha = clock.advance(1000 / hz);
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThan(1);
    }
    expect(Math.abs(ticks - CONFIG.sim.ticksPerSecond * 10)).toBeLessThanOrEqual(1);
  });

  it('skips time after a long stall instead of fast-forwarding', () => {
    let ticks = 0;
    new FixedStep(() => ticks++).advance(60_000);
    expect(ticks).toBe(CONFIG.sim.maxCatchUpTicks);
  });
});
