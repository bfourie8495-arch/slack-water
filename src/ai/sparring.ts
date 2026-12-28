import { CONFIG, type BuildingType, type UnitType } from '../config';
import { nearestSite, obstacleTo, power } from '../sim/buildings';
import { gapTo, middleOf } from '../sim/footprint';
import { baseOf } from '../sim/haulers';
import { HIGH, tileIndex, type GameMap } from '../sim/map';
import { flowField, travelOf } from '../sim/paths';
import { tideAt } from '../sim/tide';
import type { Building, Command, Point, Unit, World } from '../sim/world';

// A stand-in opponent for milestone 3, not the real AI. It follows a fixed routine: build up, then attack
// whenever it has enough fighters. Like you, it can only give orders. Milestone 4 replaces it.

/** The mix of fighters it aims for. */
const MIX = { skimmer: 3, bulwark: 2, lobber: 2 } as const;

/** Call once a second. */
export function sparringOrders(world: World, player: number): Command[] {
  const base = baseOf(world, player);
  if (!base) return [];
  return [...grow(world, player, base), ...fight(world, player, base)];
}

const S = CONFIG.sparring;
const secondsIn = (world: World) => world.tick / CONFIG.sim.ticksPerSecond;

/** Decide on one thing to buy, and wait until it can pay for it. */
function grow(world: World, player: number, base: Building): Command[] {
  if (Math.floor(secondsIn(world)) % S.thinkSeconds !== 0) return [];
  const buildings = world.buildings.filter(({ owner }) => owner === player);
  const have = (type: BuildingType) => buildings.filter((building) => building.type === type).length;
  const onOrder = buildings.flatMap(({ queue }) => queue.map(({ type }) => type));
  const count = (type: UnitType) =>
    world.units.filter((unit) => unit.owner === player && unit.type === type).length +
    onOrder.filter((ordered) => ordered === type).length;
  const { running, ordered, limit } = power(world, player);
  const coming = buildings.some(({ type, toBuild }) => type === 'generator' && toBuild > 0);

  const buildAt = (type: BuildingType, dx: number, dy: number): Command[] => {
    if (obstacleTo(world, player, type)) return [];
    // Both sides build in the same places, turned upside down.
    const way = base.left < world.map.width / 2 ? 1 : -1;
    const middle = middleOf(base);
    const site = nearestSite(world, player, type, { x: middle.x + dx * way, y: middle.y + dy * way });
    return site ? [{ kind: 'build', player, type, ...site }] : [];
  };
  const make = (type: UnitType): Command[] => (obstacleTo(world, player, type) ? [] : [{ kind: 'make', player, type }]);

  if (have('workshop') === 0) return buildAt('workshop', 0, 6);
  if (running + ordered >= limit - 2 && limit < CONFIG.economy.maxPower && !coming) return buildAt('generator', -5, 6);
  if (count('hauler') < Math.min(S.haulers, 5 + secondsIn(world) / 60) && !onOrder.includes('hauler')) return make('hauler');
  if (have('workshop') < 2 && world.scrap[player]! >= 350) return buildAt('workshop', 6, 6);
  if (onOrder.length > have('workshop')) return [];
  const [scarcest] = (Object.keys(MIX) as (keyof typeof MIX)[]).sort((a, b) => count(a) / MIX[a] - count(b) / MIX[b]);
  return make(scarcest!);
}

/** Find something for idle fighters to do. How they fight is up to the rules, the same as for your units. */
function fight(world: World, player: number, base: Building): Command[] {
  const tide = tideAt(world.tick);
  const armed = ({ type }: Unit) => CONFIG.units[type].weapon !== null;
  const fighters = world.units.filter((unit) => unit.owner === player && armed(unit));
  const foes = world.units.filter((unit) => unit.owner !== player && armed(unit));
  const theirs = world.buildings.filter(({ owner }) => owner !== player);
  const ours = world.buildings.filter(({ owner }) => owner === player);
  const theirBase = theirs.find(({ type }) => type === 'base');
  if (!theirBase) return [];

  const raiders = foes.filter((foe) => ours.some((building) => gapTo(building, foe) < 9));
  // Go with a big enough group, whenever the other side is clearly weaker, or once there's nothing left to wait for.
  const strong = fighters.length >= Math.min(16, S.attackGroup + secondsIn(world) / 60);
  const spent = world.wrecks.every(({ scrap }) => scrap === 0);
  const ready = secondsIn(world) >= S.firstAttackSeconds && (strong || spent || fighters.length > foes.length * 2 + 2);

  const orders: Command[] = [];
  for (const unit of fighters) {
    if (tide.phase !== 'dry' && travelOf(unit.type) === 'ground') {
      const onHigh = world.map.tiles[tileIndex(world.map, unit.x, unit.y)] === HIGH;
      if (!onHigh && unit.order?.kind !== 'move') {
        const shelter = nearestShelter(world.map, unit);
        if (shelter) orders.push({ kind: 'move', player, unitIds: [unit.id], ...shelter });
      }
      continue;
    }
    if (unit.order?.kind === 'attack') continue;
    // Once a group has set off it doesn't turn back: anyone nearer their Base than ours is committed.
    const committed = gapTo(theirBase, unit) < gapTo(base, unit);
    const target =
      raiders.length > 0 && !committed
        ? closest(raiders, (raider) => Math.hypot(raider.x - unit.x, raider.y - unit.y))
        : committed || ready
          ? closest(theirs, (building) => gapTo(building, unit))
          : null;
    if (target) orders.push({ kind: 'attack', player, unitIds: [unit.id], targetId: target.id });
  }
  return orders;
}

const closest = <T>(list: readonly T[], distance: (item: T) => number): T =>
  list.reduce((best, item) => (distance(item) < distance(best) ? item : best));

/** The closest high ground by dry route, a tile in from the edge so there's room to stand. */
function nearestShelter(map: GameMap, unit: Unit): Point | null {
  const { cost } = flowField(map, 'ground', false, tileIndex(map, unit.x, unit.y));
  let best = -1;
  for (let tile = 0; tile < map.tiles.length; tile++) {
    if (map.tiles[tile] !== HIGH || (best !== -1 && cost[tile]! >= cost[best]!)) continue;
    const x = tile % map.width;
    if (x < 1 || x >= map.width - 1 || tile < map.width || tile >= map.tiles.length - map.width) continue;
    if ([1, -1, map.width, -map.width].every((offset) => map.tiles[tile + offset] === HIGH)) best = tile;
  }
  return best === -1 ? null : { x: (best % map.width) + 0.5, y: Math.floor(best / map.width) + 0.5 };
}
