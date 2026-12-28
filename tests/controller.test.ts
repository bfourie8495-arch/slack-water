import { beforeEach, describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { Controller, type ViewUnit } from '../src/input/controller';
import { Camera } from '../src/render/camera';
import type { Command } from '../src/sim/world';

let camera: Camera;
let units: ViewUnit[];
let orders: Command[];
let controller: Controller;

const unit = (id: number, type: ViewUnit['type'], x: number, y: number, owner = 0): ViewUnit => ({
  id,
  owner,
  type,
  x,
  y,
  heading: 0,
  hp: 1,
  waiting: false,
  drowning: false,
});
const selected = () => [...controller.selection].sort((a, b) => a - b);
/** Tap `offset` pixels to the right of a unit. */
function tapUnit(target: ViewUnit, t: number, offset = 0): void {
  controller.handle({ kind: 'tap', x: camera.toScreenX(target.x) + offset, y: camera.toScreenY(target.y), t });
}
const tapGround = (x: number, y: number, t: number) =>
  controller.handle({ kind: 'tap', x: camera.toScreenX(x), y: camera.toScreenY(y), t });

beforeEach(() => {
  camera = new Camera();
  camera.resize(844, 390);
  units = [
    unit(1, 'skimmer', 30, 20),
    unit(2, 'skimmer', 35, 20),
    unit(3, 'bulwark', 32, 23),
    unit(4, 'skimmer', 2, 2), // off screen
    unit(5, 'skimmer', 28, 20, 1), // the other crew's
  ];
  orders = [];
  controller = new Controller(0, camera, () => units, (command) => orders.push(command));
});

describe('selecting', () => {
  it('gives small units a 44px target even when zoomed right out', () => {
    camera.zoomAt(422, 195, 0.01);
    expect(CONFIG.units.skimmer.radius * camera.zoom).toBeLessThan(10);
    tapUnit(units[0]!, 0, 21);
    expect(selected()).toEqual([1]);
  });

  it('takes the nearest unit when two targets overlap', () => {
    units = [unit(1, 'skimmer', 30, 20), unit(2, 'skimmer', 30.9, 20)];
    tapUnit(units[1]!, 0, -4);
    expect(selected()).toEqual([2]);
  });

  it('double-tap takes every unit of that type on screen, and only those', () => {
    tapUnit(units[0]!, 0);
    tapUnit(units[0]!, 200);
    expect(selected()).toEqual([1, 2]);
  });

  it('double-tap still works if the unit drove off between taps', () => {
    tapUnit(units[0]!, 0);
    const { x, y } = units[0]!;
    units[0]!.x += 2;
    tapGround(x, y, 250);
    expect(selected()).toEqual([1, 2]);
    expect(orders).toEqual([]);
  });

  it("can't select the other crew", () => {
    tapUnit(units[4]!, 0);
    expect(selected()).toEqual([]);
  });

  it('box takes what it touches, and an empty box keeps the old selection', () => {
    const box = {
      startX: camera.toScreenX(34),
      startY: camera.toScreenY(24),
      x: camera.toScreenX(30.2),
      y: camera.toScreenY(19),
    };
    controller.handle({ kind: 'boxMove', box });
    expect(controller.boxed.map((u) => u.id)).toEqual([1, 3]);
    controller.handle({ kind: 'boxEnd', box });
    expect(selected()).toEqual([1, 3]);
    controller.handle({ kind: 'boxEnd', box: { startX: 0, startY: 0, x: 20, y: 20 } });
    expect(selected()).toEqual([1, 3]);
    expect(controller.box).toBeNull();
  });
});

describe('ordering', () => {
  it('sends the selection to the ground you tapped', () => {
    tapUnit(units[2]!, 0);
    tapGround(38, 17, 900);
    expect(orders).toEqual([
      { kind: 'move', player: 0, unitIds: [3], x: expect.closeTo(38, 5), y: expect.closeTo(17, 5) },
    ]);
  });

  it('attacks an enemy you tap, keeping the selection for the next order', () => {
    tapUnit(units[2]!, 0);
    tapUnit(units[4]!, 900, 20);
    expect(orders).toEqual([{ kind: 'attack', player: 0, unitIds: [3], targetId: 5 }]);
    expect(selected()).toEqual([3]);
  });

  it('drops lost units from the selection', () => {
    tapUnit(units[0]!, 0);
    tapUnit(units[0]!, 200);
    units = units.filter((u) => u.id !== 1);
    controller.prune();
    expect(selected()).toEqual([2]);
  });

  it('gives no order when nothing is selected', () => {
    tapGround(38, 17, 0);
    expect(orders).toEqual([]);
  });

  it('a tap just beside a selected unit is a move, not a reselect', () => {
    tapUnit(units[0]!, 0);
    tapUnit(units[0]!, 900, CONFIG.units.skimmer.radius * camera.zoom + 7);
    expect(orders).toHaveLength(1);
    expect(selected()).toEqual([1]);
  });
});

describe('camera', () => {
  it('pinching keeps the ground under your fingers', () => {
    const before = [camera.toWorldX(300), camera.toWorldY(150)];
    controller.handle({ kind: 'pinch', x: 320, y: 160, dx: 20, dy: 10, scale: 1.3 });
    expect(camera.toWorldX(320)).toBeCloseTo(before[0]!, 5);
    expect(camera.toWorldY(160)).toBeCloseTo(before[1]!, 5);
  });

  it('stays within its zoom limits and never loses the map', () => {
    controller.handle({ kind: 'pinch', x: 0, y: 0, dx: 0, dy: 0, scale: 100 });
    expect(camera.zoom).toBe(CONFIG.camera.maxZoom);
    controller.handle({ kind: 'pan', dx: -99999, dy: 99999 });
    expect(camera.toScreenX(CONFIG.map.width)).toBeGreaterThan(camera.width * 0.5);
    expect(camera.toScreenY(0)).toBeLessThan(camera.height * 0.5);
  });

  it('can bring a corner unit clear of the thumbs', () => {
    controller.handle({ kind: 'pan', dx: 99999, dy: 99999 });
    expect(camera.toScreenX(0)).toBeGreaterThan(camera.width * 0.25);
    expect(camera.toScreenY(0)).toBeGreaterThan(camera.height * 0.25);
  });

  it('glides after a flick, then stops', () => {
    const start = camera.x;
    controller.handle({ kind: 'panEnd', vx: -1, vy: 0 });
    for (let i = 0; i < 120; i++) controller.update(16);
    const rest = camera.x;
    expect(rest).toBeGreaterThan(start + 2);
    controller.update(16);
    expect(camera.x).toBe(rest);
  });
});
