import { CONFIG } from './config';
import { Controller, type ViewUnit } from './input/controller';
import { Gestures } from './input/gestures';
import { FixedStep } from './loop';
import { Camera } from './render/camera';
import { Renderer } from './render/renderer';
import { angleDelta } from './sim/movement';
import { createTrialWorld, step, type Command, type Unit } from './sim/world';

const PLAYER = 0;
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = byId<HTMLCanvasElement>('game');
const clearButton = byId<HTMLButtonElement>('clear');
const crewButton = byId<HTMLButtonElement>('crew');
const fpsReadout = byId('fps');

let world = createTrialWorld(CONFIG.sim.seed, CONFIG.trial.small);
let commands: Command[] = [];
let view: ViewUnit[] = [];

const camera = new Camera();
const renderer = new Renderer(canvas, camera);
const controller = new Controller(
  PLAYER,
  camera,
  () => view,
  (command) => commands.push(command),
  () => navigator.vibrate?.(12),
);
const gestures = new Gestures((intent) => controller.handle(intent));
const clock = new FixedStep(() => {
  step(world, commands);
  commands = [];
});

function blend(unit: Unit, alpha: number): ViewUnit {
  return {
    id: unit.id,
    owner: unit.owner,
    type: unit.type,
    x: unit.prevX + (unit.x - unit.prevX) * alpha,
    y: unit.prevY + (unit.y - unit.prevY) * alpha,
    heading: unit.prevHeading + angleDelta(unit.prevHeading, unit.heading) * alpha,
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

crewButton.addEventListener('click', () => {
  const { small, large } = CONFIG.trial;
  const next = world.units.length === small ? large : small;
  world = createTrialWorld(CONFIG.sim.seed, next);
  commands = [];
  controller.clearSelection();
  crewButton.textContent = next === small ? `Try ${large} units` : `Back to ${small}`;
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

// --- Frame loop --------------------------------------------------------------------------------

const resize = () => renderer.resize(window.innerWidth, window.innerHeight);
window.addEventListener('resize', resize);
resize();

let last = performance.now();
let shownSelection = -1;
const meter = { since: last, frames: 0, slowest: 0 };

function frame(now: number): void {
  const elapsed = Math.max(0, now - last);
  last = now;

  gestures.tick(now);
  controller.update(Math.min(elapsed, 50));
  const alpha = clock.advance(elapsed);
  view = world.units.map((unit) => blend(unit, alpha));
  renderer.draw({ units: view, controller, hold: gestures.hold(now), now });

  if (controller.selection.size !== shownSelection) {
    shownSelection = controller.selection.size;
    clearButton.hidden = shownSelection === 0;
    clearButton.textContent = `${shownSelection} selected  ✕`;
  }

  meter.frames++;
  meter.slowest = Math.max(meter.slowest, elapsed);
  if (now - meter.since >= 1000) {
    const fps = Math.round((meter.frames * 1000) / (now - meter.since));
    fpsReadout.textContent = `${fps} fps, slowest ${Math.round(meter.slowest)} ms`;
    Object.assign(meter, { since: now, frames: 0, slowest: 0 });
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Read-only peek for automated browser checks. Only there when the address ends in ?debug.
if (new URLSearchParams(location.search).has('debug')) {
  Object.assign(window, { slackWater: { world: () => world, view: () => view, camera, controller, renderer } });
}
