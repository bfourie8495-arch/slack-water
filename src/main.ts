import { createRival, rivalOrders, type PlanName } from './ai/rival';
import { BuildBar, explain, NAMES, pressable, purpose, type Item } from './bar';
import { CONFIG } from './config';
import { Controller, type View, type ViewUnit } from './input/controller';
import { Gestures } from './input/gestures';
import { FixedStep } from './loop';
import { fetchNewest, offerInstall, VERSION } from './offline';
import { Camera } from './render/camera';
import { Effects } from './render/effects';
import { Renderer } from './render/renderer';
import { dropMatch, lastPlan, nextChart, nextRung, recall, recordResult, remember, saveMatch, takeMatch } from './save';
import { canPlace, nearestSite, obstacleTo, openGround, power } from './sim/buildings';
import { CHARTS, seabed, type ChartName } from './sim/charts';
import { isDrowning } from './sim/combat';
import { baseOf, cutOff } from './sim/haulers';
import { HIGH, terrainAt, type GameMap } from './sim/map';
import { createCrowd, createMatch, winner } from './sim/match';
import { angleDelta } from './sim/movement';
import { step } from './sim/step';
import { tideAt, type Tide } from './sim/tide';
import type { Command, Point, SimEvent, Unit, World } from './sim/world';
import { hear, Mixer } from './sound/mixer';
import type { SoundName } from './sound/sounds';

const PLAYER = 0;
const RIVAL = 1;
const TICKS = CONFIG.sim.ticksPerSecond;
const RUNGS = CONFIG.rival.rungs.length;
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = byId<HTMLCanvasElement>('game');
const clearButton = byId<HTMLButtonElement>('clear');
const crowdButton = byId<HTMLButtonElement>('crowd');
const menuPanel = byId('menu-panel');
const resultPanel = byId('result');

const debug = new URLSearchParams(location.search).has('debug');

/** What to call each map, how it works, and what to say when its tide brings scrap. */
const MAPS: Record<ChartName, { name: string; tip: string; washUp: string }> = {
  basin: {
    name: 'Basin',
    tip: 'Tap a Hauler, then a wreck. The richest wrecks are where the tide comes in.',
    washUp: 'The tide has washed up {} scrap on the middle island',
  },
  ridge: {
    name: 'Ridge',
    tip: 'The high road never floods. Each tide brings scrap to the wreck halfway along it, so have Haulers and an escort there when the warning sounds.',
    washUp: 'The tide is bringing {} scrap to the middle of the road',
  },
};
const otherChart = (): ChartName => (world.chart === 'basin' ? 'ridge' : 'basin');

let crowd = false;
let round = 0;
/** A different match every time. Automated checks need the same ones again. */
const newSeed = () => (debug ? CONFIG.sim.seed + round : Math.floor(Math.random() * 2 ** 31));
let world = createMatch(newSeed(), nextChart());
/** The bare seabed, for drawing. The world has its own copy with the wrecks and buildings stamped on it. */
let ground = seabed(world.chart);
let rival = createRival(RIVAL, newSeed(), lastPlan(), nextRung());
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
  mixer.play('alarm');
}
/** Say why not, with a sound to match. */
const refuse = (text: string) => {
  say(text);
  mixer.play('refuse');
};

const camera = new Camera();
const effects = new Effects();
const mixer = new Mixer(recall('sound-off') === true);
const renderer = new Renderer(canvas, camera);
const controller = new Controller(PLAYER, camera, {
  view: () => view,
  issue: (command) => {
    commands.push(command);
    mixer.play(command.kind === 'attack' ? 'charge' : command.kind === 'build' ? 'buy' : 'send');
  },
  site: (type, near) => nearestSite(world, PLAYER, type, near),
  cutOff: (wreck) => {
    const base = baseOf(world, PLAYER);
    return base !== undefined && cutOff(world, wreck, base);
  },
  say,
  buzz: () => navigator.vibrate?.(12),
  picked: () => mixer.play('pick'),
});
const gestures = new Gestures((intent) => controller.handle(intent));

/** One simulation tick, with the rival giving orders through the same door as the player. */
function tick(): void {
  const orders = [...commands, ...rivalOrders(rival, world)];
  for (const { player } of orders) given[player]!++;
  const events = step(world, orders);
  commands = [];
  effects.add(events.filter((event) => event.kind !== 'banked' || event.owner === PLAYER), performance.now());
  const [was, now] = [tideAt(world.tick - 2).phase, tideAt(world.tick - 1).phase];
  if (now !== was) turnOfTide(now);
  for (const event of events) {
    voice(event);
    report(event);
  }
  if (outcome === null) {
    outcome = winner(world);
    if (outcome !== null) showResult();
  }
}
const clock = new FixedStep(tick);

function turnOfTide(phase: Tide['phase']): void {
  mixer.play(phase === 'dry' ? 'ebb' : phase);
  if (phase !== 'warning') return;
  navigator.vibrate?.([70, 60, 70]);
  const sheltering = world.units.some(
    ({ owner, order }) => owner === PLAYER && order?.kind === 'gather' && order.stage === 'shelter',
  );
  if (sheltering) say('Haulers are heading home. Some wrecks are safe in a flood');
}

/** What each thing that happens sounds like from here. */
function voice(event: SimEvent): void {
  const at = (name: SoundName, place: Point) => mixer.play(name, hear(camera, place));
  switch (event.kind) {
    case 'shot':
      // Lobbers have a sound for the throw and another for the landing. Haulers aren't armed.
      if (event.type === 'skimmer' || event.type === 'bulwark' || event.type === 'base') at(event.type, event.from);
      return;
    case 'lob':
      return at('lob', event.from);
    case 'blast':
      return at('blast', event.at);
    case 'lost':
      return at(event.drowned ? 'drowned' : 'wrecked', event.at);
    case 'razed':
      return at('razed', event.at);
    case 'banked':
    case 'built':
    case 'made':
      if (event.owner === PLAYER) at(event.kind, event.at);
      return;
    case 'washedUp':
      return mixer.play('washedUp');
  }
}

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
      say(MAPS[world.chart].washUp.replace('{}', String(event.amount)));
  }
}

/** Put the match away, to carry on from later. Never the speed test, and nothing once it's been won or lost. */
function keepMatch(): void {
  if (!running || leaving || crowd || outcome !== null) return;
  saveMatch({ world, rival, losses, given, look: { x: camera.x, y: camera.y, zoom: camera.zoom } });
}

function openMenu(): void {
  const { name, tip } = MAPS[world.chart];
  byId('paused').textContent = `${crowd ? 'Speed test' : `The ${name}`}, paused at ${clockFace(world.tick / TICKS)}`;
  byId('map-tip').textContent = tip;
  byId('rung-tip').textContent = `Rung ${rival.rung} of ${RUNGS}. Win and you go up one, lose and you drop two. Higher up, they run more Haulers and give orders faster.`;
  byId('switch').textContent = `Go to the ${MAPS[otherChart()].name}`;
  menuPanel.hidden = false;
  keepMatch();
}

/** How to begin if this is your first match, and how hard it'll be if it isn't. */
function welcome(): void {
  const isNew = crowd || !lastPlan();
  const { name } = MAPS[world.chart];
  say(isNew ? 'Your Haulers are at work. Build a Workshop to make fighters' : `The ${name}, rung ${rival.rung} of ${RUNGS}. Your Haulers are at work`);
}

/** Bring a match on screen, whether it's new or one you left. */
function enter(match: World): void {
  world = match;
  ground = seabed(match.chart);
}

function restart(chart: ChartName): void {
  round++;
  dropMatch();
  enter(crowd ? createCrowd(newSeed()) : createMatch(newSeed(), chart));
  rival = createRival(RIVAL, newSeed(), rival.plan, nextRung());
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
  camera.centreOn(...CHARTS[world.chart].starts[PLAYER]);
  welcome();
}

/** Told once it's over, so the next one is easier to spot. */
const THEIR_PLAN: Record<PlanName, string> = {
  rush: 'strike early',
  raid: 'raid your Haulers',
  siege: 'shell your Base',
  hoard: 'one huge army',
};

/** A bar for each rung, and where this match has moved you. */
function showLadder(from: number, to: number): void {
  const bars = CONFIG.rival.rungs.map((_, i) => {
    const bar = document.createElement('i');
    bar.style.height = `${8 + i * 2}px`;
    if (i < to) bar.className = i < from ? 'held' : 'gained';
    else if (i < from) bar.className = 'lost';
    return bar;
  });
  const way = to > from ? 'Up to' : to < from ? 'Down to' : 'Still on';
  byId('ladder').replaceChildren(...bars, `${way} rung ${to} of ${RUNGS}`);
}

function showResult(): void {
  byId('verdict').textContent = outcome === PLAYER ? 'You won' : outcome === RIVAL ? 'You lost' : 'Nobody left';
  byId('tally').textContent = `The ${MAPS[world.chart].name}, ${clockFace(world.tick / TICKS)}. You lost ${losses[PLAYER]} units, they lost ${losses[RIVAL]}`;
  byId('orders').textContent = `Their plan: ${THEIR_PLAN[rival.plan]}. Orders: you ${given[PLAYER]}, them ${given[RIVAL]}`;
  byId('record').textContent = '';
  byId('ladder').hidden = crowd;
  if (!crowd) {
    dropMatch();
    const from = nextRung();
    const { won, lost, usualSeconds } = recordResult({
      won: outcome === PLAYER,
      seconds: world.tick / TICKS,
      plan: rival.plan,
      chart: world.chart,
    });
    byId('record').textContent = `So far: won ${won}, lost ${lost}. A usual match is ${clockFace(usualSeconds)}`;
    showLadder(from, nextRung());
  }
  byId('again').textContent = crowd ? 'Play again' : `Play on the ${MAPS[nextChart()].name}`;
  mixer.play(outcome === PLAYER ? 'won' : 'lost');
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
  if (obstacle) return refuse(explain(world, PLAYER, item, obstacle));
  if (item === 'base') return;
  mixer.play('buy');
  if (item === 'workshop' || item === 'generator') {
    say(purpose(world, PLAYER, item));
    controller.startPlan(item);
  } else {
    commands.push({ kind: 'make', player: PLAYER, type: item });
  }
}

function takeBack(item: Item): void {
  if (item === 'base' || item === 'workshop' || item === 'generator') return buy(item);
  const waiting = world.buildings.some(({ owner, queue }) => owner === PLAYER && queue.some(({ type }) => type === item));
  if (!waiting) return refuse(`No ${NAMES[item]} on order to take back`);
  commands.push({ kind: 'cancel', player: PLAYER, type: item });
  navigator.vibrate?.(12);
  mixer.play('undo');
  say(`${NAMES[item]} cancelled and refunded`);
}

function confirmPlan(): void {
  const { plan } = controller;
  if (!plan) return;
  const obstacle = obstacleTo(world, PLAYER, plan.type);
  if (obstacle) return refuse(explain(world, PLAYER, plan.type, obstacle));
  if (canPlace(world, PLAYER, plan.type, plan.left, plan.top)) return controller.confirmPlan();
  controller.cancelPlan();
  refuse('You can’t build there any more');
}

const bar = new BuildBar(byId('bar'), buy, takeBack);
pressable(byId<HTMLButtonElement>('plan-yes'), confirmPlan);
pressable(byId<HTMLButtonElement>('plan-no'), () => controller.cancelPlan());
pressable(clearButton, () => controller.clearSelection());
pressable(byId<HTMLButtonElement>('alarm'), () => {
  camera.centreOn(alarm.at.x, alarm.at.y);
  alarm.until = performance.now();
});
byId('menu').addEventListener('click', openMenu);
byId('resume').addEventListener('click', () => (menuPanel.hidden = true));
byId('restart').addEventListener('click', () => restart(world.chart));
byId('switch').addEventListener('click', () => restart(otherChart()));
byId('again').addEventListener('click', () => restart(nextChart()));
crowdButton.addEventListener('click', () => {
  crowd = !crowd;
  crowdButton.textContent = crowd ? 'Normal match' : '60-unit test';
  restart(nextChart());
});

const soundButton = byId<HTMLButtonElement>('sound');
const nameSoundButton = () => (soundButton.textContent = `Sound: ${mixer.isOff ? 'off' : 'on'}`);
soundButton.addEventListener('click', () => {
  mixer.setOff(!mixer.isOff);
  remember('sound-off', mixer.isOff);
  nameSoundButton();
});
nameSoundButton();
for (const touch of ['pointerup', 'click', 'keydown'] as const) document.addEventListener(touch, () => mixer.wake(), true);

offerInstall(byId<HTMLButtonElement>('install'));
byId('version').textContent = `Version ${VERSION}`;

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
/** True for the installed game too, which opens that way. */
const isFull = window.matchMedia('(display-mode: fullscreen)');
const showFullButtons = () => {
  const hidden = !document.fullscreenEnabled || document.fullscreenElement !== null || isFull.matches;
  for (const button of fullButtons) button.hidden = hidden;
};
isFull.addEventListener('change', showFullButtons);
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
    (unit) => unit.owner === PLAYER && !CONFIG.units[unit.type].skims && terrainAt(ground, unit.x, unit.y) !== HIGH,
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
/** Set once a frame has been drawn. A match that can't be drawn mustn't be saved, or it would come straight back. */
let running = false;
/** Set on the way out to a newer version. Nothing is saved after this. */
let leaving = false;
const saved = takeMatch();
if (saved) {
  enter(saved.world);
  ({ rival, losses, given } = saved);
  camera.zoom = saved.look.zoom;
  camera.centreOn(saved.look.x, saved.look.y);
  openMenu();
} else {
  camera.centreOn(...CHARTS[world.chart].starts[PLAYER]);
  welcome();
}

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
  mixer.setPaused(upright.matches || !menuPanel.hidden);
  mixer.setFlooded(tide.phase === 'flood' && outcome === null);
  mixer.update(now);
  const { shells, buildings, wrecks } = world;
  view = { units: world.units.map((unit) => blend(unit, alpha, tide.phase === 'flood')), buildings, wrecks };
  controller.prune();
  renderer.draw({
    ...view,
    map: ground,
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
  if (!running) {
    running = true;
    keepMatch();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// --- Leaving and coming back -------------------------------------------------------------------

setInterval(() => {
  if (!paused()) keepMatch();
}, CONFIG.save.everySeconds * 1000);

/** If there's a newer version and nothing is going on, swap to it now. Otherwise it's there for next time. */
async function update(): Promise<void> {
  const [arrival] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  // While the site is being published it can hand out old and new in turn. This keeps that from going round for ever.
  const justSwapped = arrival?.type === 'reload' && performance.now() < CONFIG.update.settleSeconds * 1000;
  if (!(await fetchNewest()) || justSwapped) return;
  const untouched = given[PLAYER] === 0;
  if (!paused() && !untouched) return;
  keepMatch();
  leaving = true;
  // A match you've done nothing in isn't worth coming back to.
  if (untouched) dropMatch();
  location.reload();
}
void update();

// Leaving in the middle of a match, even for a phone call, pauses it and puts it away.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') return void update();
  if (outcome === null) openMenu();
  mixer.setPaused(true);
});

// For automated browser checks. Only there when the address ends in ?debug.
if (debug) {
  const skip = (seconds: number) => {
    for (let i = 0; i < seconds * TICKS; i++) tick();
  };
  Object.assign(window, { slackWater: { world: () => world, view: () => view, camera, controller, skip } });
}
