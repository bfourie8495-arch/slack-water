import { beforeEach, describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { Controller, type ViewUnit } from '../src/input/controller';
import { Camera } from '../src/render/camera';
import { addBuilding, canPlace, nearestSite } from '../src/sim/buildings';
import { flatMap } from '../src/sim/map';
import { addWreck } from '../src/sim/match';
import { createWorld, type Building, type Command, type World, type Wreck } from '../src/sim/world';

let camera: Camera;
let units: ViewUnit[];
let world: World;
let orders: Command[];
let said: string[];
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
  laden: false,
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
  world = createWorld(1, flatMap());
  world.nextId = 100;
  orders = [];
  said = [];
  controller = new Controller(0, camera, {
    view: () => ({ units, buildings: world.buildings, wrecks: world.wrecks }),
    issue: (command) => orders.push(command),
    site: (type, near) => nearestSite(world, 0, type, near),
    cutOff: (wreck) => wreck.kind === 'basin',
    say: (text) => said.push(text),
    buzz: () => {},
    picked: () => {},
  });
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

describe('wrecks and buildings', () => {
  let wreck: Wreck;
  let home: Building;
  let away: Building;
  beforeEach(() => {
    wreck = addWreck(world, { kind: 'home', left: 38, top: 17, width: 3, height: 2 });
    home = addBuilding(world, 0, 'base', 24, 22);
    away = addBuilding(world, 1, 'workshop', 38, 22);
    units = [unit(1, 'hauler', 30, 18), unit(2, 'bulwark', 33, 18), unit(3, 'hauler', 30, 24)];
  });

  it('sends Haulers to work on a wreck, and everyone else to stand by it', () => {
    [1, 2].forEach((id) => controller.selection.add(id));
    tapGround(39.5, 18, 0);
    expect(orders).toEqual([
      { kind: 'move', player: 0, unitIds: [2], x: 39.5, y: 18 },
      { kind: 'gather', player: 0, unitIds: [1], wreckId: wreck.id },
    ]);
  });

  it('sends them to wait at a wreck the tide will fill, but not at one that’s used up', () => {
    const middle = addWreck(world, { kind: 'ridge', left: 30, top: 27, width: 4, height: 2 });
    tapGround(32, 28, 0);
    controller.selection.add(1);
    tapGround(32, 28, 500);
    expect(orders).toEqual([{ kind: 'gather', player: 0, unitIds: [1], wreckId: middle.id }]);
    wreck.scrap = 0;
    tapGround(39.5, 18, 1000);
    expect(orders).toHaveLength(1);
    expect(said).toEqual([
      'Empty. The tide fills it when the warning sounds',
      'Empty until the next warning. They’ll wait there',
      'Nothing left in this wreck',
    ]);
  });

  it('attacks an enemy building with the fighters only', () => {
    [1, 2].forEach((id) => controller.selection.add(id));
    tapGround(39, 23, 0);
    expect(orders).toEqual([{ kind: 'attack', player: 0, unitIds: [2], targetId: away.id }]);
    expect(controller.marker).toMatchObject({ x: 39.5, y: 23.5, hostile: true });
  });

  it('says so when only Haulers are told to attack', () => {
    controller.selection.add(1);
    tapGround(39, 23, 0);
    expect(orders).toEqual([]);
    expect(said).toEqual(['Haulers can’t fight']);
  });

  it('treats your own building as a place to go', () => {
    controller.selection.add(2);
    tapGround(26, 24, 0);
    expect(orders).toEqual([expect.objectContaining({ kind: 'move', unitIds: [2] })]);
  });

  it('with nobody selected, a tap says what the thing is for and orders nothing', () => {
    tapGround(39.5, 18, 0);
    tapGround(26, 24, 500);
    tapGround(39, 23, 1000);
    expect(said).toEqual([
      `${CONFIG.wrecks.home.scrap.toLocaleString('en-GB')} scrap left, 8 a load. Safe in a flood`,
      'Base: makes Haulers, takes in scrap and shoots raiders',
      'Enemy Workshop',
    ]);
    expect(orders).toEqual([]);
    expect(home.queue).toEqual([]);
  });

  it('a finger on a wall means the building, but a finger on a unit in front of it means the unit', () => {
    units.push(unit(4, 'skimmer', 37.7, 23.5, 1));
    controller.selection.add(2);
    tapGround(38.2, 23.5, 0);
    tapGround(37.8, 23.5, 900);
    expect(orders.map((order) => order.kind === 'attack' && order.targetId)).toEqual([away.id, 4]);
  });

  it('gives a small wreck a 44px target when zoomed right out', () => {
    camera.zoomAt(422, 195, 0.01);
    controller.selection.add(1);
    const edge = camera.toScreenY(wreck.top);
    controller.handle({ kind: 'tap', x: camera.toScreenX(39.5), y: edge - 5, t: 0 });
    expect(orders).toEqual([expect.objectContaining({ kind: 'gather' })]);
  });
});

describe('placing a building', () => {
  beforeEach(() => {
    addBuilding(world, 0, 'base', 28, 18);
    units = [unit(1, 'bulwark', 36, 20)];
    camera.centreOn(35, 20);
  });
  const middle = () => {
    const { size } = CONFIG.buildings[controller.plan!.type];
    return { x: controller.plan!.left + size / 2, y: controller.plan!.top + size / 2 };
  };
  const allowed = () => canPlace(world, 0, controller.plan!.type, controller.plan!.left, controller.plan!.top);
  const at = (x: number, y: number) => ({ x: camera.toScreenX(x), y: camera.toScreenY(y) });

  it('starts somewhere allowed, near the middle of the screen, so two taps are enough', () => {
    controller.startPlan('workshop');
    expect(allowed()).toBe(true);
    expect(Math.hypot(middle().x - 35, middle().y - 20)).toBeLessThan(1);
    const { left, top } = controller.plan!;
    controller.confirmPlan();
    expect(orders).toEqual([{ kind: 'build', player: 0, type: 'workshop', left, top }]);
    expect(controller.plan).toBeNull();
  });

  it('brings the place into view if you were looking elsewhere', () => {
    camera.centreOn(60, 5);
    controller.startPlan('generator');
    const { x, y } = middle();
    expect(camera.sees(x, y, 0)).toBe(true);
    expect(allowed()).toBe(true);
  });

  it('a tap moves it, and only to where it’s allowed. It never selects or orders units', () => {
    controller.selection.add(1);
    controller.startPlan('generator');
    tapGround(36, 23, 0);
    expect(middle()).toEqual({ x: 36, y: 23 });
    tapGround(30, 20, 500); // on top of the Base
    expect(allowed()).toBe(true);
    tapGround(36, 20, 1000); // on the Bulwark
    expect(orders).toEqual([]);
    expect(selected()).toEqual([1]);
  });

  it('dragging it moves it, dragging anywhere else pans', () => {
    controller.startPlan('generator');
    const start = middle();
    const before = camera.x;
    controller.handle({ kind: 'panStart', ...at(start.x + 0.5, start.y) });
    for (let i = 0; i < 10; i++) controller.handle({ kind: 'pan', dx: 0, dy: camera.zoom * 0.3 });
    controller.handle({ kind: 'panEnd', vx: 0, vy: 2 });
    controller.update(16);
    expect(middle()).toEqual({ x: start.x, y: start.y + 3 });
    expect(camera.x).toBe(before);

    controller.handle({ kind: 'panStart', ...at(start.x + 6, start.y) });
    controller.handle({ kind: 'pan', dx: 34, dy: 0 });
    controller.handle({ kind: 'panEnd', vx: 0, vy: 0 });
    expect(middle()).toEqual({ x: start.x, y: start.y + 3 });
    expect(camera.x).toBeCloseTo(before - 1, 5);
  });

  it('press, pause, then drag does the same, and never draws a selection box', () => {
    controller.startPlan('generator');
    const start = middle();
    const from = at(start.x, start.y);
    const to = at(start.x, start.y + 4);
    const box = { startX: from.x, startY: from.y, x: to.x, y: to.y };
    controller.handle({ kind: 'boxArmed' });
    controller.handle({ kind: 'boxMove', box });
    expect(controller.box).toBeNull();
    controller.handle({ kind: 'boxEnd', box });
    expect(middle()).toEqual({ x: start.x, y: start.y + 4 });
    expect(selected()).toEqual([]);
  });

  it('says so when there’s no room at all', () => {
    world.buildings = [];
    controller.startPlan('workshop');
    expect(controller.plan).toBeNull();
    expect(said).toHaveLength(1);
  });
});
