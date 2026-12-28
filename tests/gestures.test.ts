import { beforeEach, describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { Gestures, type Intent } from '../src/input/gestures';

const C = CONFIG.controls;
let intents: Intent[];
let g: Gestures;
beforeEach(() => {
  intents = [];
  g = new Gestures((intent) => intents.push(intent));
});
const kinds = () => intents.map((intent) => intent.kind);
const count = (kind: Intent['kind']) => kinds().filter((k) => k === kind).length;

/** Drag a finger in 10 steps, ticking as a real frame loop would. */
function drag(id: number, from: [number, number], to: [number, number], start: number, duration: number): void {
  for (let i = 1; i <= 10; i++) {
    const t = start + (duration * i) / 10;
    g.move(id, from[0] + ((to[0] - from[0]) * i) / 10, from[1] + ((to[1] - from[1]) * i) / 10, t);
    g.tick(t);
  }
}

describe('one finger', () => {
  it('taps at the point it landed, even if it rolls a little', () => {
    g.down(1, 100, 100, 0);
    g.move(1, 106, 104, 40);
    g.up(1, 107, 105, 80);
    expect(intents).toEqual([{ kind: 'tap', x: 100, y: 100, t: 80 }]);
  });

  it('pans, without also tapping', () => {
    g.down(1, 100, 100, 0);
    drag(1, [100, 100], [200, 100], 0, 150);
    g.up(1, 200, 100, 150);
    expect(count('pan')).toBeGreaterThan(5);
    expect(count('tap')).toBe(0);
    expect(count('boxMove')).toBe(0);
  });

  it('reports flick speed, but none if the finger paused first', () => {
    g.down(1, 100, 100, 0);
    drag(1, [100, 100], [200, 100], 0, 100);
    g.up(1, 200, 100, 102);
    expect(intents.at(-1)).toMatchObject({ kind: 'panEnd', vx: expect.closeTo(1, 0) });
    intents.length = 0;
    g.down(1, 100, 100, 1000);
    drag(1, [100, 100], [200, 100], 1000, 100);
    g.up(1, 200, 100, 1400);
    expect(intents.at(-1)).toEqual({ kind: 'panEnd', vx: 0, vy: 0 });
  });

  it('holds then drags to draw a box, never panning', () => {
    g.down(1, 50, 50, 0);
    g.tick(C.longPressMs);
    drag(1, [50, 50], [250, 150], C.longPressMs, 300);
    g.up(1, 250, 150, 700);
    expect(kinds()[0]).toBe('boxArmed');
    expect(count('pan')).toBe(0);
    expect(intents.at(-1)).toEqual({ kind: 'boxEnd', box: { startX: 50, startY: 50, x: 250, y: 150 } });
  });

  it('treats a slow press as a tap, but a parked thumb as nothing', () => {
    g.down(1, 50, 50, 0);
    g.tick(400);
    g.up(1, 50, 50, 400);
    expect(count('tap')).toBe(1);
    g.down(1, 50, 50, 1000);
    g.tick(2500);
    g.up(1, 50, 50, 2500);
    expect(count('tap')).toBe(1);
  });

  it('does nothing if the phone takes the touch away', () => {
    g.down(1, 50, 50, 0);
    g.tick(C.longPressMs);
    drag(1, [50, 50], [250, 150], C.longPressMs, 300);
    g.cancel(1);
    g.up(1, 250, 150, 700);
    expect(intents.at(-1)).toEqual({ kind: 'boxCancel' });
  });
});

describe('two fingers', () => {
  it('pinch: scales by the change in distance about the midpoint', () => {
    g.down(1, 100, 100, 0);
    g.down(2, 200, 100, 20);
    g.move(1, 50, 100, 60);
    g.move(2, 250, 100, 80);
    g.move(1, 0, 100, 100);
    g.move(2, 300, 100, 120);
    const scale = intents.reduce((all, i) => (i.kind === 'pinch' ? all * i.scale : all), 1);
    // The first move only establishes that it's a pinch, so scaling runs from 150px to 300px.
    expect(scale).toBeCloseTo(300 / 150, 5);
    expect(count('tap')).toBe(0);
  });

  it('lifting one finger after a pinch carries on as a pan with no tap', () => {
    g.down(1, 100, 100, 0);
    g.down(2, 200, 100, 20);
    g.move(2, 260, 100, 60);
    g.up(1, 100, 100, 100);
    g.move(2, 280, 100, 120);
    g.up(2, 280, 100, 400);
    expect(count('pan')).toBeGreaterThan(0);
    expect(count('tap')).toBe(0);
  });

  it('an aborted pinch is not two taps', () => {
    g.down(1, 100, 100, 0);
    g.down(2, 200, 100, 30);
    g.up(1, 100, 100, 120);
    g.tick(500);
    g.up(2, 200, 100, 510);
    expect(intents).toEqual([]);
  });

  it('one thumb can tap while the other pans, and the pan continues', () => {
    g.down(1, 100, 300, 0);
    drag(1, [100, 300], [160, 300], 0, 100);
    g.down(2, 600, 200, 110);
    drag(1, [160, 300], [180, 300], 110, 60);
    g.up(2, 601, 201, 180);
    drag(1, [180, 300], [240, 300], 180, 100);
    expect(count('tap')).toBe(1);
    expect(intents.find((i) => i.kind === 'tap')).toMatchObject({ x: 600, y: 200 });
    expect(count('pinch')).toBe(0);
    expect(intents.at(-1)!.kind).toBe('pan');
  });

  it('a second finger that stays down while panning becomes a pinch', () => {
    g.down(1, 100, 300, 0);
    drag(1, [100, 300], [160, 300], 0, 100);
    g.down(2, 600, 300, 110);
    g.tick(110 + C.secondFingerTapMs + 1);
    g.move(1, 200, 300, 340);
    expect(intents.at(-1)!.kind).toBe('pinch');
  });

  it('a resting thumb gives no order when it finally lifts, nor starts a box', () => {
    g.down(1, 100, 300, 0);
    g.down(2, 600, 200, 150);
    g.up(2, 600, 200, 230);
    g.tick(500);
    g.up(1, 100, 300, 520);
    expect(kinds()).toEqual(['tap']);
  });

  it('fast alternate thumb taps that overlap both count', () => {
    g.down(1, 100, 300, 0);
    g.down(2, 600, 200, 100);
    g.up(1, 100, 300, 140);
    g.up(2, 600, 200, 200);
    expect(kinds()).toEqual(['tap', 'tap']);
  });

  it('a stray touch does not spoil a box', () => {
    g.down(1, 50, 50, 0);
    g.tick(C.longPressMs);
    drag(1, [50, 50], [150, 150], C.longPressMs, 100);
    g.down(2, 700, 350, 400);
    g.up(2, 700, 350, 450);
    drag(1, [150, 150], [250, 150], 450, 100);
    g.up(1, 250, 150, 600);
    expect(intents.at(-1)!.kind).toBe('boxEnd');
    expect(count('tap')).toBe(0);
  });
});
