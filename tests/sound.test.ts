import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { hear, Queue } from '../src/sound/mixer';
import { SOUNDS, type Strand } from '../src/sound/sounds';

const S = CONFIG.sound;
/** A phone looking at the middle of the map, 20 tiles by 10. */
const ear = { x: 32, y: 20, zoom: 40, width: 800, height: 400 };

describe('hearing the map', () => {
  it('is at full volume for anything on screen, from the side it’s on', () => {
    expect(hear(ear, { x: 32, y: 20 })).toEqual({ volume: 1, pan: 0 });
    expect(hear(ear, { x: 41, y: 24 })).toMatchObject({ volume: 1 });
    expect(hear(ear, { x: 23, y: 20 }).pan).toBeLessThan(0);
    expect(hear(ear, { x: 41, y: 20 }).pan).toBeGreaterThan(0);
  });

  it('fades with distance past the edge of the screen, to nothing', () => {
    const at = (x: number) => hear(ear, { x, y: 20 }).volume;
    expect(at(42 + S.earshot / 2)).toBeCloseTo(0.5);
    expect(at(42 + S.earshot + 1)).toBe(0);
    expect(hear(ear, { x: 32, y: 25 + S.earshot / 2 }).volume).toBeCloseTo(0.5);
  });

  it('never leans further than it should', () => {
    expect(hear(ear, { x: 0, y: 20 }).pan).toBe(-S.stereo);
    expect(hear(ear, { x: 64, y: 20 }).pan).toBe(S.stereo);
  });
});

describe('a big fight', () => {
  const near = { volume: 1, pan: 0 };
  const far = { volume: 0.2, pan: 0.5 };

  it('plays twenty of the same gun as one, at the volume of the nearest', () => {
    const queue = new Queue();
    for (let i = 0; i < 20; i++) queue.ask('skimmer', i === 7 ? near : far);
    queue.ask('blast', far);
    expect(queue.take(0)).toEqual([['skimmer', near], ['blast', far]]);
  });

  it('drops repeats that come too soon, instead of saving them up', () => {
    const queue = new Queue();
    const heard: number[] = [];
    for (let now = 0; now < 1000; now += 10) {
      queue.ask('bulwark', near);
      if (queue.take(now).length > 0) heard.push(now);
    }
    expect(heard.length).toBeGreaterThan(10);
    for (let i = 1; i < heard.length; i++) expect(heard[i]! - heard[i - 1]!).toBeGreaterThanOrEqual(S.gapMs);
    expect(queue.take(5000)).toEqual([]);
  });

  it('ignores what’s out of earshot, but always tells you what it has to', () => {
    const queue = new Queue();
    queue.ask('blast', { volume: 0, pan: 0 });
    queue.ask('alarm', null);
    expect(queue.take(0)).toEqual([['alarm', null]]);
  });
});

describe('the sounds themselves', () => {
  it.each(Object.entries<readonly Strand[]>(SOUNDS))('%s can be played', (_, strands) => {
    expect(strands.length).toBeGreaterThan(0);
    for (const { from, to = from, lasts, rise = 0.004, loud } of strands) {
      // Web Audio refuses to slide to or from zero.
      expect(Math.min(from, to)).toBeGreaterThan(0);
      expect(rise).toBeLessThan(lasts);
      expect(loud).toBeGreaterThan(0.001);
      expect(loud).toBeLessThanOrEqual(1);
    }
  });
});
