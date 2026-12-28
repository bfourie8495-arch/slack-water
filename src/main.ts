import { sparringOrders } from './ai/sparring';
import { CONFIG } from './config';
import { Controller, type ViewUnit } from './input/controller';
import { Gestures } from './input/gestures';
import { FixedStep } from './loop';
import { Camera } from './render/camera';
import { Effects } from './render/effects';
import { Renderer } from './render/renderer';
import { createBattle, nextWave, reinforce, winner } from './sim/battle';
import { isDrowning } from './sim/combat';
import { basinMap, HIGH, STARTS, terrainAt } from './sim/map';
import { angleDelta } from './sim/movement';
import { tideAt, type Tide } from './sim/tide';
import { step, type Command, type Unit } from './sim/world';

const PLAYER = 0;
const RIVAL = 1;
const TICKS = CONFIG.sim.ticksPerSecond;
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = byId<HTMLCanvasElement>('game');
const clearButton = byId<HTMLButtonElement>('clear');
const sizeButton = byId<HTMLButtonElement>('size');
const resultPanel = byId('result');

const map = basinMap();
let size: 'small' | 'large' = 'small';
let round = 0;
let world = createBattle(CONFIG.sim.seed, map, CONFIG.battle.small);
let outcome: ReturnType<typeof winner> = null;
let losses = [0, 0];
let commands: Command[] = [];
let view: ViewUnit[] = [];

const camera = new Camera();
const effects = new Effects();
const renderer = new Renderer(canvas, camera);
const controller = new Controller(
  PLAYER,
  camera,
  () => view,
  (command) => commands.push(command),
  () => navigator.vibrate?.(12),
);
const gestures = new Gestures((intent) => controller.handle(intent));

const wavesLeft = () => (size === 'small' ? nextWave(world) : null);

/** One simulation tick, with the rival giving orders through the same door as the player. */
function tick(): void {
  if (size === 'small') reinforce(world);
  const before = tideAt(world.tick).phase;
  const orders = world.tick % TICKS === 0 ? sparringOrders(world, RIVAL) : [];
  const events = step(world, [...commands, ...orders]);
  commands = [];
  effects.add(events, performance.now());
  for (const event of events) if (event.kind === 'lost') losses[event.owner]!++;
  if (before === 'dry' && tideAt(world.tick).phase === 'warning') navigator.vibrate?.([70, 60, 70]);
  if (outcome === null) {
    outcome = winner(world, wavesLeft() !== null);
    if (outcome !== null) showResult();
  }
}
const clock = new FixedStep(tick);

function restart(): void {
  round++;
  world = createBattle(CONFIG.sim.seed + round, map, CONFIG.battle[size]);
  outcome = null;
  losses = [0, 0];
  commands = [];
  effects.clear();
  controller.clearSelection();
  resultPanel.hidden = true;
  camera.centreOn(...STARTS[PLAYER]!);
}

function showResult(): void {
  byId('verdict').textContent = outcome === PLAYER ? 'You won' : outcome === RIVAL ? 'You lost' : 'Nobody left';
  byId('tally').textContent = `You lost ${losses[PLAYER]} units, they lost ${losses[RIVAL]}`;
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

clearButton.addEventListener('click', () => controller.clearSelection());
byId('restart').addEventListener('click', restart);
byId('again').addEventListener('click', restart);
sizeButton.addEventListener('click', () => {
  size = size === 'small' ? 'large' : 'small';
  sizeButton.textContent = size === 'small' ? '60 units' : 'Normal';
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

const clockFace = (seconds: number) => {
  const whole = Math.ceil(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

function showReadouts(tide: Tide): void {
  // How many of yours would be caught if the water came now.
  const exposed = view.filter(
    (unit) => unit.owner === PLAYER && !CONFIG.units[unit.type].skims && terrainAt(world.map, unit.x, unit.y) !== HIGH,
  ).length;
  const atRisk = exposed > 0 ? `, ${exposed} on low ground` : '';
  const label = { dry: 'Tide in', warning: 'Tide in', flood: 'Flooded for' }[tide.phase];
  setText('tide', `${label} ${clockFace(tide.secondsLeft)}${tide.phase === 'dry' ? '' : atRisk}`);
  byId('tide').dataset.phase = tide.phase;

  const wave = wavesLeft();
  setText('wave', wave === null ? 'No more reinforcements' : `Reinforcements in ${clockFace(wave)}`);

  clearButton.hidden = controller.selection.size === 0;
  setText('clear', `${controller.selection.size} selected  ✕`);
}

// --- Frame loop --------------------------------------------------------------------------------

const resize = () => renderer.resize(window.innerWidth, window.innerHeight);
window.addEventListener('resize', resize);
resize();
camera.centreOn(...STARTS[PLAYER]!);

/** Upright, the "turn your phone" panel covers the game, so hold the clock. */
const upright = window.matchMedia('(orientation: portrait) and (pointer: coarse)');

let last = performance.now();
const meter = { since: last, frames: 0, slowest: 0 };

function frame(now: number): void {
  const elapsed = Math.max(0, now - last);
  last = now;

  gestures.tick(now);
  controller.update(Math.min(elapsed, 50));
  const alpha = clock.advance(upright.matches ? 0 : elapsed);
  const tide = tideAt(world.tick);
  view = world.units.map((unit) => blend(unit, alpha, tide.phase === 'flood'));
  controller.prune();
  const { shells } = world;
  renderer.draw({
    map,
    units: view,
    shells,
    effects,
    // The view shows the moment `alpha` of the way from the previous tick to the current one.
    tick: world.tick - 1 + alpha,
    tide,
    controller,
    hold: gestures.hold(now),
    now,
  });
  showReadouts(tide);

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
if (new URLSearchParams(location.search).has('debug')) {
  const skip = (seconds: number) => {
    for (let i = 0; i < seconds * TICKS; i++) tick();
  };
  Object.assign(window, { slackWater: { world: () => world, view: () => view, camera, controller, skip } });
}
