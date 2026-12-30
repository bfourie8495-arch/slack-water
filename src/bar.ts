import { CONFIG, type BuildingType, type UnitType } from './config';
import { keptCanvas } from './render/sprites';
import { drawBuilding } from './render/structures';
import { drawUnit } from './render/units';
import { obstacleTo, power, priceOf, type Obstacle } from './sim/buildings';
import type { World } from './sim/world';

export type Item = UnitType | BuildingType;

const ITEMS = ['hauler', 'skimmer', 'lobber', 'bulwark', 'workshop', 'generator'] as const satisfies readonly Item[];
export const NAMES: Record<Item, string> = {
  hauler: 'Hauler',
  skimmer: 'Skimmer',
  lobber: 'Lobber',
  bulwark: 'Bulwark',
  workshop: 'Workshop',
  generator: 'Generator',
  base: 'Base',
};
const isUnit = (item: Item): item is UnitType => item in CONFIG.units;

/** Why not, and what to do about it. */
export function explain(world: World, player: number, item: Item, obstacle: Obstacle): string {
  switch (obstacle) {
    case 'maker':
      return hasWorkshop(world, player) ? 'The Workshop isn’t ready yet' : 'Build a Workshop first';
    case 'queue':
      return 'That’s as many as can be on order';
    case 'power':
      return power(world, player).limit >= CONFIG.economy.maxPower
        ? `${CONFIG.economy.maxPower} units is the most you can run`
        : 'Not enough power: build a Generator';
    case 'scrap':
      return `Needs ${priceOf(world, player, item) - Math.floor(world.scrap[player]!)} more scrap`;
  }
}
/** What another one would do for you, said while you choose where it goes. */
export function purpose(world: World, player: number, type: 'workshop' | 'generator'): string {
  if (type === 'workshop') {
    return hasWorkshop(world, player)
      ? 'Each Workshop makes one fighter at a time, so more of them work faster'
      : 'Workshop: makes Skimmers, Lobbers and Bulwarks, one at a time';
  }
  const { maxPower } = CONFIG.economy;
  // Counting any still going up, which `power()` doesn't.
  const own = world.buildings.filter(({ owner }) => owner === player);
  const powered = own.reduce((sum, building) => sum + CONFIG.buildings[building.type].power, 0);
  return powered >= maxPower
    ? `This would only be a spare. You have power for ${maxPower} units, the most you can run`
    : `Generator: powers ${CONFIG.buildings.generator.power} more units, up to ${maxPower} in all`;
}

/** Finished or not. */
const hasWorkshop = (world: World, player: number) =>
  world.buildings.some(({ owner, type }) => owner === player && type === 'workshop');

/**
 * Everything you can buy, along the bottom between your thumbs. It's always there, so topping up an army
 * never means leaving the fight to go and find a building.
 */
export class BuildBar {
  private readonly buttons = new Map<Item, { button: HTMLButtonElement; cost: HTMLElement; count: HTMLElement; shown: string }>();

  constructor(root: HTMLElement, onTap: (item: Item) => void, onHold: (item: Item) => void) {
    for (const item of ITEMS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'item';
      if (item === 'workshop') button.classList.add('first-building');
      const cost = document.createElement('span');
      cost.className = 'cost';
      const count = document.createElement('span');
      count.className = 'count';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = NAMES[item];
      button.append(icon(item), name, cost, count);
      pressable(button, () => onTap(item), () => onHold(item));
      root.append(button);
      this.buttons.set(item, { button, cost, count, shown: '' });
    }
  }

  /** Touches the page only where something changed: doing it every frame would cost more than drawing the game. */
  update(world: World, player: number): void {
    const own = world.buildings.filter(({ owner }) => owner === player);
    for (const [item, entry] of this.buttons) {
      let waiting = 0;
      let done = 0;
      for (const { type, toBuild, queue, progress } of own) {
        if (isUnit(item)) {
          waiting += queue.filter((order) => order.type === item).length;
          if (queue[0]?.type === item) done = Math.max(done, progress / ticks(CONFIG.units[item].buildSeconds));
        } else if (type === item && toBuild > 0) {
          waiting++;
          done = Math.max(done, 1 - toBuild / ticks(CONFIG.buildings[item].buildSeconds));
        }
      }
      const price = priceOf(world, player, item);
      const blocked = obstacleTo(world, player, item) !== null;
      const share = Math.round(done * 20) * 5;
      const shown = `${price} ${waiting} ${share} ${blocked}`;
      if (shown === entry.shown) continue;
      entry.shown = shown;
      entry.cost.textContent = price === 0 ? 'Free' : String(price);
      entry.count.textContent = waiting > 0 ? String(waiting) : '';
      entry.button.style.setProperty('--done', `${share}%`);
      entry.button.classList.toggle('blocked', blocked);
    }
  }
}

const ticks = (seconds: number) => seconds * CONFIG.sim.ticksPerSecond;

/**
 * Acts on the finger lifting, or on it staying down. Not on `click`, which phones don't send for one thumb
 * while the other is on the map.
 */
export function pressable(button: HTMLButtonElement, onTap: () => void, onHold: () => void = onTap): void {
  let timer: number | undefined;
  const release = () => {
    clearTimeout(timer);
    const wasDown = timer !== undefined;
    timer = undefined;
    button.classList.remove('down');
    return wasDown;
  };
  button.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // A touch stays tied to whatever it landed on, here often the icon, so sliding off wouldn't count as leaving.
    (event.target as Element).releasePointerCapture(event.pointerId);
    button.classList.add('down');
    timer = window.setTimeout(() => {
      if (release()) onHold();
    }, CONFIG.controls.holdToCancelMs);
  });
  button.addEventListener('pointerup', () => {
    if (release()) onTap();
  });
  for (const lost of ['pointercancel', 'pointerleave'] as const) button.addEventListener(lost, release);
  // Keyboards do send a click, with no pointer behind it.
  button.addEventListener('click', (event) => {
    if (event.detail === 0) onTap();
  });
}

const ICON_PX = 30;

/** The same drawings as on the map, so the button and the thing it makes can't look different. */
function icon(item: Item): HTMLCanvasElement {
  const ratio = Math.min(window.devicePixelRatio || 1, CONFIG.render.maxPixelRatio);
  const ctx = keptCanvas(ICON_PX * ratio);
  ctx.canvas.style.width = ctx.canvas.style.height = `${ICON_PX}px`;
  const middle = ICON_PX / 2;
  if (isUnit(item)) {
    const heading = item === 'lobber' ? -0.7 : 0;
    drawUnit(ctx, { type: item, owner: 0, heading, laden: false }, middle, middle, ICON_PX * 0.33, ratio);
  } else {
    ctx.scale(ratio, ratio);
    drawBuilding(ctx, item, 0, middle, middle, ICON_PX * 0.44, ratio, 0);
  }
  return ctx.canvas;
}
