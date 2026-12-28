import { CONFIG, type UnitType } from '../config';
import { HIGH, tileIndex, type GameMap } from '../sim/map';
import { flowField, travelOf } from '../sim/paths';
import { tideAt } from '../sim/tide';
import type { Command, Unit, World } from '../sim/world';

/** Who each unit would rather fight: the match-ups it wins. */
const PREY: Partial<Record<UnitType, UnitType>> = { skimmer: 'lobber', lobber: 'bulwark', bulwark: 'skimmer' };

/**
 * A stand-in opponent for milestone 2, not the real AI. It goes for you when the ground is dry and gets
 * its slow units out of the way when the tide is due. Like you, it can only give orders.
 * Call it once a second.
 */
export function sparringOrders(world: World, player: number): Command[] {
  if (world.tick < CONFIG.battle.graceSeconds * CONFIG.sim.ticksPerSecond) return [];
  const tide = tideAt(world.tick);
  const mine = world.units.filter((unit) => unit.owner === player);
  const foes = world.units.filter((unit) => unit.owner !== player);
  if (foes.length === 0) return [];

  // Skimmers are twice as fast. Unless a flood gives them the run of the map, they wait for the heavies.
  const slow = mine.filter((unit) => unit.type !== 'skimmer');
  const contact = slow.length === 0 || tide.phase === 'flood' || slow.some((unit) => distanceToNearest(unit, foes) < 11);

  const orders: Command[] = [];
  for (const unit of mine) {
    if (tide.phase !== 'dry' && travelOf(unit.type) === 'ground') {
      const onHigh = world.map.tiles[tileIndex(world.map, unit.x, unit.y)] === HIGH;
      if (!onHigh && unit.order?.kind !== 'move') {
        const shelter = nearestShelter(world.map, unit);
        if (shelter) orders.push({ kind: 'move', player, unitIds: [unit.id], ...shelter });
      }
      continue;
    }
    if (unit.type === 'skimmer' && !contact) continue;
    if (unit.order?.kind === 'attack') continue;
    const target = choose(unit, foes);
    orders.push({ kind: 'attack', player, unitIds: [unit.id], targetId: target.id });
  }
  return orders;
}

const distance = (a: Unit, b: Unit) => Math.hypot(a.x - b.x, a.y - b.y);
const distanceToNearest = (unit: Unit, foes: readonly Unit[]) => Math.min(...foes.map((foe) => distance(unit, foe)));

/** The nearest enemy, with preferred prey counted as a bit closer than it is. */
function choose(unit: Unit, foes: readonly Unit[]): Unit {
  const appeal = (foe: Unit) => distance(unit, foe) - (PREY[unit.type] === foe.type ? 5 : 0);
  return foes.reduce((best, foe) => (appeal(foe) < appeal(best) ? foe : best));
}

/** The closest high ground by dry route, a tile in from the edge so there's room to stand. */
function nearestShelter(map: GameMap, unit: Unit): { x: number; y: number } | null {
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
