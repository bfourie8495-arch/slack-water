import { createRival, rivalOrders } from './ai/rival';
import { BuildBar, explain, NAMES, pressable, type Item } from './bar';
import { CONFIG } from './config';
import { Controller, type View, type ViewUnit } from './input/controller';
import { Gestures } from './input/gestures';
import { FixedStep } from './loop';
import { Camera } from './render/camera';
import { Effects } from './render/effects';
import { Renderer } from './render/renderer';
import { canPlace, nearestSite, obstacleTo, openGround, power } from './sim/buildings';
import { isDrowning } from './sim/combat';
import { baseOf, cutOff } from './sim/haulers';
import { basinMap, HIGH, STARTS, terrainAt, type GameMap } from './sim/map';
import { createCrowd, createMatch, winner } from './sim/match';
import { angleDelta } from './sim/movement';
import { step } from './sim/step';
import { tideAt, type Tide } from './sim/tide';
import type { Command, Point, SimEvent, Unit } from './sim/world';

const PLAYER = 0;
const RIVAL = 1;
const TICKS = CONFIG.sim.ticksPerSecond;
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = byId<HTMLCanvasElement>('game');
const clearButton = byId<HTMLButtonElement>('clear');
const crowdButton = byId<HTMLButtonElement>('crowd');
const menuPanel = byId('menu-panel');
const resultPanel = byId('result');

const debug = new URLSearchParams(location.search).has('debug');

/** The bare seabed, for drawing. The world has its own copy with the wrecks and buildings stamped on it. */
const map = basinMap();
let crowd = false;
let round = 0;
/** A different match every time. Automated checks need the same ones again. */
const newSeed = () => (debug ? CONFIG.sim.seed + round : Math.floor(Math.random() * 2 ** 31));
let world = createMatch(newSeed());
let rival = createRival(RIVAL, newSeed());
let outcome: ReturnType<typeof winner> = null;
let losses = [0, 0];
/** Orders each side has given. */
let given = [0, 0];
let commands: Command[] = [];
let view: View = { units: [], buildings: [], wrecks: [] };
let note = { text: '', until: 0 };

const say = (text: string) => {
  note = { text, until: performance.now() + CONFIG.render.noteMs };
};

/** Trouble somewhere you can't see. It's a button: tap it to go there. */
let alarm = { text: '', at: { x: 0, y: 0 }, until: -Infinity };
function raise(text: string, at: Point): void {
  const now = performance.now();
  if (now < alarm.until + CONFIG.render.alarmMs || camera.sees(at.x, at.y, 0)) return;
  alarm = { text: `${text}. Tap to look`, at, until: now + CONFIG.render.alarmMs };
  navigator.vibrate?.([40, 40, 40]);
}

const camera = new Camera();
const effects = new Effects();
const renderer = new Renderer(canvas, camera);
const controller = new Controller(PLAYER, camera, {
  view: () => view,
  issue: (command) => commands.push(command),
  site: (type, near) => nearestSite(world, PLAYER, type, near),
  cutOff: (wreck) => {
    const base = baseOf(world, PLAYER);
    return base !== undefined && cutOff(world, wreck, base);
  },
  say,
  buzz: () => navigator.vibrate?.(12),
});
const gestures = new Gestures((intent) => controller.handle(intent));

/** One simulation tick, with the rival giving orders through the same door as the player. */
function tick(): void {
  const orders = [...commands, ...rivalOrders(rival, world)];
  for (const { player } of orders) given[player]!++;
  const events = step(world, orders);
  commands = [];
  effects.add(events.filter((event) => event.kind !== 'banked' || event.owner === PLAYER), performance.now());
  for (const event of events) report(event);
  // Was the tick just played the first of the warning?
  if (tideAt(world.tick - 1).phase === 'warning' && tideAt(world.tick - 2).phase === 'dry') {
    navigator.vibrate?.([70, 60, 70]);
    const sheltering = world.units.some(
      ({ owner, order }) => owner === PLAYER && order?.kind === 'gather' && order.stage === 'shelter',
    );
    if (sheltering) say('Haulers are heading home. Some wrecks are safe in a flood');
  }
  if (outcome === null) {
    outcome = winner(world);
    if (outcome !== null) showResult();
  }
}
const clock = new FixedStep(tick);

/** Put into words anything you'd want to know about even if you were looking the other way. */
function report(event: SimEvent): void {
  switch (event.kind) {
    case 'lost':
      losses[event.owner]!++;
      if (event.owner !== PLAYER) return;
      if (event.drowned) say(`The tide took a ${NAMES[event.type]}`);
      else raise(`${NAMES[event.type]} destroyed`, event.at);
      return;
    case 'struck':
      if (event.owner === PLAYER) raise(`${NAMES[event.type]} under attack`, event.at);
      return;
    case 'built':
      if (event.owner === PLAYER) say(`${NAMES[event.type]} ready`);
      return;
    case 'razed':
      say(event.owner === PLAYER ? `Your ${NAMES[event.type]} has been destroyed` : `Enemy ${NAMES[event.type]} destroyed`);
      return;
    case 'emptied': {
      const working = world.units.some(
        ({ owner, order }) => owner === PLAYER && order?.kind === 'gather' && order.wreckId === event.wreckId,
      );
      if (working) say('A wreck has run out. Haulers are moving on');
      return;
    }
    case 'washedUp':
      say(`The tide has washed up ${event.amount} scrap on the middle island`);
  }
}

function restart(): void {
  round++;
  world = crowd ? createCrowd(newSeed()) : createMatch(newSeed());
  rival = createRival(RIVAL, newSeed());
  outcome = null;
  losses = [0, 0];
  given = [0, 0];
  commands = [];
  alarm.until = -Infinity;
  effects.clear();
  controller.clearSelection();
  controller.cancelPlan();
  resultPanel.hidden = true;
  menuPanel.hidden = true;
  camera.centreOn(...STARTS[PLAYER]!);
  say('Your Haulers are at work. Build a Workshop to make fighters');
}

function showResult(): void {
  byId('verdict').textContent = outcome === PLAYER ? 'You won' : outcome === RIVAL ? 'You lost' : 'Nobody left';
  byId('tally').textContent = `${clockFace(world.tick / TICKS)} played. You lost ${losses[PLAYER]} units, they lost ${losses[RIVAL]}`;
  byId('orders').textContent = `You gave ${given[PLAYER]} orders, they gave ${given[RIVAL]}`;
  controller.cancelPlan();
  resultPanel.hidden = false;
}

function blend(unit: Unit, alpha: number, flooded: boolean): ViewUnit {
  return {
    id: unit.id,
    owner: unit.owner,
    type: unit.type,
    x: unit.prevX + (unit.x - unit.prevX) * alpha,
    y: unit.prevY + (unit.y - unit.prevY) * alpha,
    heading: unit.prevHeading + angleDelta(unit.prevHeading, unit.heading) * alpha,
    hp: unit.hp,
    waiting: unit.waiting,
    drowning: isDrowning(world, unit, flooded),
    laden: unit.cargo > 0,
  };
}

// --- Input -------------------------------------------------------------------------------------

canvas.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  controller.stopGlide();
  gestures.down(event.pointerId, event.clientX, event.clientY, event.timeStamp);
});
canvas.addEventListener('pointermove', (event) => {
  gestures.move(event.pointerId, event.clientX, event.clientY, event.timeStamp);
});
canvas.addEventListener('pointerup', (event) => {
  gestures.up(event.pointerId, event.clientX, event.clientY, event.timeStamp);
});
canvas.addEventListener('pointercancel', (event) => gestures.cancel(event.pointerId));
canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    camera.zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.0015));
  },
  { passive: false },
);
// Android's long-press menu and iPhone's page zoom would both fight the game's own gestures.
document.addEventListener('contextmenu', (event) => event.preventDefault());
document.addEventListener('gesturestart', (event) => event.preventDefault());

// --- Buttons -----------------------------------------------------------------------------------

/** Buy a unit, or start choosing where a building goes. */
function buy(item: Item): void {
  const obstacle = obstacleTo(world, PLAYER, item);
  if (obstacle) return say(explain(world, PLAYER, item, obstacle));
  if (item === 'base') return;
  if (item === 'workshop' || item === 'generator') controller.startPlan(item);
  else commands.push({ kind: 'make', player: PLAYER, type: item });
}

function takeBack(item: Item): void {
  if (item === 'base' || item === 'workshop' || item === 'generator') return buy(item);
  const waiting = world.buildings.some(({ owner, queue }) => owner === PLAYER && queue.some(({ type }) => type === item));
  if (!waiting) return say(`No ${NAMES[item]} on order to take back`);
  commands.push({ kind: 'cancel', player: PLAYER, type: item });
  navigator.vibrate?.(12);
  say(`${NAMES[item]} cancelled and refunded`);
}

function confirmPlan(): void {
  const { plan } = controller;
  if (!plan) return;
  const obstacle = obstacleTo(world, PLAYER, plan.type);
  if (obstacle) return say(explain(world, PLAYER, plan.type, obstacle));
  if (canPlace(world, PLAYER, plan.type, plan.left, plan.top)) return controller.confirmPlan();
  controller.cancelPlan();
  say('You can’t build there any more');
}

const bar = new BuildBar(byId('bar'), buy, takeBack);
pressable(byId<HTMLButtonElement>('plan-yes'), confirmPlan);
pressable(byId<HTMLButtonElement>('plan-no'), () => controller.cancelPlan());
pressable(clearButton, () => controller.clearSelection());
pressable(byId<HTMLButtonElement>('alarm'), () => {
  camera.centreOn(alarm.at.x, alarm.at.y);
  alarm.until = performance.now();
});
byId('menu').addEventListener('click', () => (menuPanel.hidden = false));
byId('resume').addEventListener('click', () => (menuPanel.hidden = true));
byId('restart').addEventListener('click', restart);
byId('again').addEventListener('click', restart);
crowdButton.addEventListener('click', () => {
  crowd = !crowd;
  crowdButton.textContent = crowd ? 'Normal match' : '60-unit test';
  restart();
});

async function goFullScreen(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    // Not in TypeScript's types. Android Chrome has it; iPhones don't.
    const orientation = screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> };
    await orientation.lock?.('landscape');
  } catch {
    // Refused or unsupported. The game still works, just with the browser's bars showing.
  }
}
const fullButtons = [byId<HTMLButtonElement>('full'), byId<HTMLButtonElement>('turn-full')];
const showFullButtons = () => {
  for (const button of fullButtons) button.hidden = !document.fullscreenEnabled || document.fullscreenElement !== null;
};
for (const button of fullButtons) button.addEventListener('click', () => void goFullScreen());
document.addEventListener('fullscreenchange', showFullButtons);
showFullButtons();

// --- Readouts ----------------------------------------------------------------------------------

/** Set text only when it changes: touching the page every frame would cost more than drawing the game. */
function setText(id: string, text: string): void {
  const element = byId(id);
  if (element.textContent !== text) element.textContent = text;
}

function clockFace(seconds: number): string {
  const whole = Math.ceil(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function showReadouts(tide: Tide, now: number): void {
  // How many of yours would be caught if the water came now.
  const exposed = view.units.filter(
    (unit) => unit.owner === PLAYER && !CONFIG.units[unit.type].skims && terrainAt(map, unit.x, unit.y) !== HIGH,
  ).length;
  setText('tide', `${tide.phase === 'flood' ? 'Flooded' : 'Tide in'} ${clockFace(tide.secondsLeft)}`);
  byId('tide').dataset.phase = tide.phase;
  byId('risk').hidden = exposed === 0 || tide.phase === 'dry';
  setText('risk', `${exposed} on low ground`);

  const { running, ordered, limit } = power(world, PLAYER);
  setText('scrap', String(world.scrap[PLAYER]));
  setText('units', `${running + ordered}/${limit}`);
  byId('units').classList.toggle('full', running + ordered >= limit);

  const { plan } = controller;
  byId('bar').hidden = plan !== null;
  byId('plan').hidden = plan === null;
  if (plan) setText('plan-yes', `Build ${NAMES[plan.type]}`);
  bar.update(world, PLAYER);

  byId('alarm').hidden = now >= alarm.until;
  setText('alarm', alarm.text);
  byId('note').hidden = now > note.until;
  setText('note', note.text);
  clearButton.hidden = controller.selection.size === 0;
  setText('clear', `${controller.selection.size} selected  ✕`);
}

// --- Frame loop --------------------------------------------------------------------------------

const resize = () => renderer.resize(window.innerWidth, window.innerHeight);
window.addEventListener('resize', resize);
resize();
camera.centreOn(...STARTS[PLAYER]!);
say('Your Haulers are at work. Build a Workshop to make fighters');

/** Hold the clock whenever a panel covers the game. Upright, that's the one asking you to turn your phone. */
const upright = window.matchMedia('(orientation: portrait) and (pointer: coarse)');
const paused = () => upright.matches || !menuPanel.hidden || outcome !== null;

/** The ground open to the building being placed. Only worked out again when that could have changed. */
let open: { map: GameMap | null; key: string; tiles: Point[] } = { map: null, key: '', tiles: [] };
function openTiles(): Point[] {
  const { plan } = controller;
  if (!plan) return [];
  // The map is replaced when a building goes up or comes down. Finishing one lets you build further out.
  const key = `${plan.type} ${world.buildings.filter(({ toBuild }) => toBuild === 0).length}`;
  if (open.map !== world.map || open.key !== key) {
    open = { map: world.map, key, tiles: openGround(world, PLAYER, plan.type) };
  }
  return open.tiles;
}

let last = performance.now();
const meter = { since: last, frames: 0, slowest: 0 };

function frame(now: number): void {
  const elapsed = Math.max(0, now - last);
  last = now;

  gestures.tick(now);
  controller.update(Math.min(elapsed, 50));
  const alpha = clock.advance(paused() ? 0 : elapsed);
  const tide = tideAt(world.tick);
  const { shells, buildings, wrecks } = world;
  view = { units: world.units.map((unit) => blend(unit, alpha, tide.phase === 'flood')), buildings, wrecks };
  controller.prune();
  renderer.draw({
    ...view,
    map,
    open: openTiles(),
    shells,
    effects,
    // The view shows the moment `alpha` of the way from the previous tick to the current one.
    tick: world.tick - 1 + alpha,
    tide,
    controller,
    hold: gestures.hold(now),
    now,
  });
  showReadouts(tide, now);

  meter.frames++;
  meter.slowest = Math.max(meter.slowest, elapsed);
  if (now - meter.since >= 1000) {
    const fps = Math.round((meter.frames * 1000) / (now - meter.since));
    setText('fps', `${fps} fps, slowest ${Math.round(meter.slowest)} ms`);
    Object.assign(meter, { since: now, frames: 0, slowest: 0 });
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For automated browser checks. Only there when the address ends in ?debug.
if (debug) {
  const skip = (seconds: number) => {
    for (let i = 0; i < seconds * TICKS; i++) tick();
  };
  Object.assign(window, { slackWater: { world: () => world, view: () => view, camera, controller, skip } });
}
