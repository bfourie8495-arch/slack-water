import { CONFIG, type BuildingType, type UnitType } from '../config';
import { nearestSite, obstacleTo, power } from '../sim/buildings';
import { middleOf } from '../sim/footprint';
import { cutOff, wayTo } from '../sim/haulers';
import { isSolid, tileIndex } from '../sim/map';
import { flowField } from '../sim/paths';
import type { Command, Point, Unit, Wreck } from '../sim/world';
import { planAt, rungOf, type Rival } from './rival';
import { nearestTo, outmatched, underGun, type Scene } from './sight';

// The half of its attention that runs the base: where the Haulers work, and what to buy.

const R = CONFIG.rival;

export const runBase = (rival: Rival, scene: Scene): Command | null => sendHaulers(rival, scene) ?? shop(rival, scene);

// --- Haulers -----------------------------------------------------------------------------------

const worksAt = (wreck: Wreck) => (hauler: Unit) => hauler.order?.kind === 'gather' && hauler.order.wreckId === wreck.id;

/** The wreck most of its crew is on. */
export function workplace({ world, haulers }: Scene): Wreck | undefined {
  const crew = (wreck: Wreck) => haulers.filter(worksAt(wreck)).length;
  const busiest = nearestTo(world.wrecks, (wreck) => -crew(wreck));
  return busiest && crew(busiest) > 0 ? busiest : undefined;
}

/** Keep the crew together on whichever wreck pays best for this state of the tide. */
function sendHaulers(rival: Rival, scene: Scene): Command | null {
  const { player, haulers } = scene;
  const best = bestWreck(rival, scene);
  if (!best) return callHome(scene);
  const current = workplace(scene);
  // Moving everyone costs a trip, so it has to be clearly worth it.
  const stay = current && isOpen(rival, scene, current) && pay(scene, current) * R.worthMoving > pay(scene, best);
  const wreck = stay ? current : best;
  const unitIds = haulers.filter((hauler) => !worksAt(wreck)(hauler)).map(({ id }) => id);
  return unitIds.length > 0 ? { kind: 'gather', player, unitIds, wreckId: wreck.id } : null;
}

/** With nowhere safe to work, wait behind the Base. */
function callHome({ world, player, base, haulers }: Scene): Command | null {
  const out = haulers.filter(({ order }) => order?.kind === 'gather' && order.stage !== 'shelter');
  if (out.length === 0) return null;
  const { x, y } = middleOf(base);
  const behind = x < world.map.width / 2 ? -1 : 1;
  return { kind: 'move', player, unitIds: out.map(({ id }) => id), x: x + behind * (base.width / 2 + 1.5), y };
}

function bestWreck(rival: Rival, scene: Scene): Wreck | undefined {
  const open = scene.world.wrecks.filter((wreck) => isOpen(rival, scene, wreck));
  // What the tide brings in goes to whoever is there first.
  const washedUp = open.find(({ kind }) => CONFIG.wrecks[kind].tidal);
  const safe = R.on[scene.world.chart].homeFirst && open.find((wreck) => underGun(scene.base, middleOf(wreck)));
  return washedUp || safe || nearestTo(open, (wreck) => -pay(scene, wreck));
}

/** Something left, a safe road there, and the sea not about to cut it off. */
function isOpen(rival: Rival, scene: Scene, wreck: Wreck): boolean {
  const { world, base, tide } = scene;
  if (wreck.scrap <= 0 || (rival.shunned[wreck.id] ?? 0) > world.tick) return false;
  if (!cutOff(world, wreck, base)) return true;
  // Not worth setting out if they'd be called straight back.
  const time = tide.secondsLeft - CONFIG.tide.warningSeconds;
  return tide.phase === 'dry' && (workplace(scene) === wreck || time > R.lastTripSeconds);
}

/** Scrap a second for one Hauler. */
function pay({ world, base }: Scene, wreck: Wreck): number {
  const road = wayTo(world, wreck, base, false).cost;
  return CONFIG.wrecks[wreck.kind].load / ((road * 2) / CONFIG.units.hauler.speed + CONFIG.economy.loadSeconds);
}

/** Keep off any wreck where the other side has the upper hand, there or anywhere on the road to it. */
export function avoidDanger(rival: Rival, scene: Scene): void {
  if (scene.foes.length === 0) return;
  for (const wreck of scene.world.wrecks) {
    if (wreck.scrap <= 0 || !roadTo(scene, wreck).some((at) => outmatched(scene, at))) continue;
    rival.shunned[wreck.id] = scene.world.tick + R.shunSeconds * CONFIG.sim.ticksPerSecond;
  }
}

/** Every third step of the way from a wreck back to the Base. */
function roadTo({ world, base, tide }: Scene, wreck: Wreck): Point[] {
  const { map } = world;
  const flooded = tide.phase === 'flood';
  const goal = middleOf(base);
  const { next } = flowField(map, 'ground', flooded, tileIndex(map, goal.x, goal.y));
  const road: Point[] = [];
  let { tile } = wayTo(world, wreck, base, flooded);
  for (let step = 0; tile !== -1 && !isSolid(map.tiles[tile]!); step++, tile = next[tile]!) {
    if (step % 3 === 0) road.push({ x: (tile % map.width) + 0.5, y: Math.floor(tile / map.width) + 0.5 });
  }
  return road;
}

// --- Shopping ----------------------------------------------------------------------------------

/** Settle on one thing to buy. If it can't pay yet, it saves up instead of buying something else. */
function shop(rival: Rival, scene: Scene): Command | null {
  const { world, player, base, haulers } = scene;
  const buildings = world.buildings.filter(({ owner }) => owner === player);
  const have = (type: BuildingType) => buildings.filter((building) => building.type === type).length;
  const onOrder = buildings.flatMap(({ queue }) => queue.map(({ type }) => type));
  const count = (type: UnitType) =>
    world.units.filter((unit) => unit.owner === player && unit.type === type).length +
    onOrder.filter((ordered) => ordered === type).length;
  const { running, ordered, limit } = power(world, player);

  const build = (type: BuildingType, dx: number, dy: number): Command | null => {
    if (obstacleTo(world, player, type)) return null;
    // Behind its Base, on the side away from the enemy.
    const middle = middleOf(base);
    const x = middle.x + (middle.x < world.map.width / 2 ? dx : -dx);
    const y = middle.y + (middle.y < world.map.height / 2 ? -dy : dy);
    const site = nearestSite(world, player, type, { x, y });
    return site && { kind: 'build', player, type, ...site };
  };
  const make = (type: UnitType): Command | null => (obstacleTo(world, player, type) ? null : { kind: 'make', player, type });

  const plan = planAt(rival, scene.seconds);
  const waiting = (madeBy: BuildingType) => onOrder.filter((type) => CONFIG.units[type].madeBy === madeBy).length;
  if (haulers.length === 0) return make('hauler');
  if (have('workshop') === 0) return build('workshop', 0, 6);
  if (count('hauler') < plan.haulers + rungOf(rival).moreHaulers && waiting('base') === 0) return make('hauler');
  const coming = buildings.some(({ type, toBuild }) => type === 'generator' && toBuild > 0);
  if (limit - running - ordered <= R.powerSpare && limit < CONFIG.economy.maxPower && !coming) return build('generator', -5, 6);
  if (have('workshop') < 2 && world.scrap[player]! >= R.scrapSpare) return build('workshop', 6, 6);
  if (waiting('workshop') >= have('workshop') * 2) return null;
  const wanted = Object.entries(plan.army) as [UnitType, number][];
  const [scarcest] = wanted.sort(([a, shareA], [b, shareB]) => count(a) / shareA - count(b) / shareB)[0]!;
  return make(scarcest);
}
