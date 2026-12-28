import { CONFIG, type UnitType } from '../config';
import { HIGH, isSolid, LOW, SILT, tileIndex, type GameMap } from './map';

export type Travel = 'ground' | 'skim';

export const travelOf = (type: UnitType): Travel => (CONFIG.units[type].skims ? 'skim' : 'ground');

/**
 * Tiles a unit won't step onto but may already be standing on, such as flooded ground. They are
 * passable at a heavy price, so a unit caught in the water takes the quickest way out.
 */
const HAZARD = 60;

export function tileCost(terrain: number, travel: Travel, flooded: boolean): number {
  if (isSolid(terrain)) return Infinity;
  if (terrain === HIGH) return 1;
  if (terrain === LOW) return flooded && travel === 'ground' ? HAZARD : 1;
  return flooded && travel === 'skim' ? 1 : HAZARD;
}

/** Could this unit ever go here, at some state of the tide? */
export function everPassable(terrain: number, travel: Travel): boolean {
  return terrain === LOW || terrain === HIGH || (terrain === SILT && travel === 'skim');
}

export interface FlowField {
  /** For every tile, the next tile on the cheapest route to the goal. -1 at the goal or if cut off. */
  next: Int32Array;
  /** The cost of that route. */
  cost: Float64Array;
}

// Objects, not [dx, dy, length] lists: unpacking a list in the inner loop took most of the time.
const NEIGHBOURS = [
  { dx: 1, dy: 0, length: 1 },
  { dx: -1, dy: 0, length: 1 },
  { dx: 0, dy: 1, length: 1 },
  { dx: 0, dy: -1, length: 1 },
  { dx: 1, dy: 1, length: Math.SQRT2 },
  { dx: 1, dy: -1, length: Math.SQRT2 },
  { dx: -1, dy: 1, length: Math.SQRT2 },
  { dx: -1, dy: -1, length: Math.SQRT2 },
];

const MAX_FIELDS = 96;
const caches = new WeakMap<GameMap, Map<string, FlowField>>();

/**
 * One table answers "which way?" for every unit heading to the same tile. The key includes the tide,
 * so when it turns, units pick up a field worked out for the new conditions.
 */
export function flowField(map: GameMap, travel: Travel, flooded: boolean, goal: number): FlowField {
  let cache = caches.get(map);
  if (!cache) caches.set(map, (cache = new Map()));
  const key = `${travel}:${flooded}:${goal}`;
  let field = cache.get(key);
  if (field) {
    // Put it to the back of the queue, so the least recently used is dropped first.
    cache.delete(key);
  } else {
    field = buildField(map, travel, flooded, goal);
    if (cache.size >= MAX_FIELDS) cache.delete(cache.keys().next().value!);
  }
  cache.set(key, field);
  return field;
}

/**
 * Dijkstra's algorithm, run outwards from the goal. The goal can be inside a building or a wreck:
 * the search spreads through that one for nothing, so the route leads to whichever side is nearest.
 */
function buildField(map: GameMap, travel: Travel, flooded: boolean, goal: number): FlowField {
  const { width, height, tiles } = map;
  const next = new Int32Array(tiles.length).fill(-1);
  const cost = new Float64Array(tiles.length).fill(Infinity);
  const price = tiles.map((terrain) => tileCost(terrain, travel, flooded));
  if (isSolid(tiles[goal]!)) openUp(map, goal, price);
  const heap = new Heap();
  cost[goal] = 0;
  heap.push(goal, 0);

  for (let tile = heap.pop(cost); tile >= 0; tile = heap.pop(cost)) {
    const x = tile % width;
    const y = (tile - x) / width;
    for (const { dx, dy, length } of NEIGHBOURS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const neighbour = ny * width + nx;
      if (price[neighbour] === Infinity) continue;
      // Don't squeeze diagonally between rocks, or clip the corner of a hazard.
      if (dx !== 0 && dy !== 0) {
        const dearest = Math.max(price[y * width + nx]!, price[ny * width + x]!);
        if (dearest > Math.max(price[tile]!, price[neighbour]!)) continue;
      }
      const total = cost[tile]! + (length * (price[tile]! + price[neighbour]!)) / 2;
      if (total < cost[neighbour]! - 1e-9) {
        cost[neighbour] = total;
        next[neighbour] = tile;
        heap.push(neighbour, total);
      }
    }
  }
  return { next, cost };
}

/** Make the building or wreck round this tile free to cross. Two never touch, so it can't spread to another. */
function openUp({ width, height, tiles }: GameMap, tile: number, price: number[]): void {
  const queue = [tile];
  price[tile] = 0;
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    const x = next % width;
    const y = (next - x) / width;
    for (const { dx, dy } of NEIGHBOURS.slice(0, 4)) {
      const neighbour = next + dy * width + dx;
      if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
      if (tiles[neighbour] !== tiles[tile] || price[neighbour] === 0) continue;
      price[neighbour] = 0;
      queue.push(neighbour);
    }
  }
}

/**
 * A small binary heap, cheapest tile first. Two flat arrays rather than a list of objects, because every
 * route table goes through it thousands of times and a new building means redoing a dozen tables at once.
 * Stale entries are skipped on the way out, which is simpler than updating them.
 */
class Heap {
  private readonly tiles: number[] = [];
  private readonly costs: number[] = [];

  push(tile: number, cost: number): void {
    const { tiles, costs } = this;
    let hole = tiles.length;
    while (hole > 0) {
      const parent = (hole - 1) >> 1;
      if (costs[parent]! <= cost) break;
      tiles[hole] = tiles[parent]!;
      costs[hole] = costs[parent]!;
      hole = parent;
    }
    tiles[hole] = tile;
    costs[hole] = cost;
  }

  pop(best: Float64Array): number {
    const { tiles, costs } = this;
    while (tiles.length > 0) {
      const topTile = tiles[0]!;
      const topCost = costs[0]!;
      const tile = tiles.pop()!;
      const cost = costs.pop()!;
      const size = tiles.length;
      if (size > 0) {
        let hole = 0;
        for (let child = 1; child < size; child = hole * 2 + 1) {
          if (child + 1 < size && costs[child + 1]! < costs[child]!) child++;
          if (costs[child]! >= cost) break;
          tiles[hole] = tiles[child]!;
          costs[hole] = costs[child]!;
          hole = child;
        }
        tiles[hole] = tile;
        costs[hole] = cost;
      }
      if (topCost <= best[topTile]!) return topTile;
    }
    return -1;
  }
}

/** Can a body this wide go straight from a to b without touching rock or stepping into a hazard? */
export function clearLine(
  map: GameMap,
  travel: Travel,
  flooded: boolean,
  radius: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const distance = Math.hypot(dx, dy);
  if (distance < 1e-6) return true;
  const sideX = (-dy / distance) * radius * 0.85;
  const sideY = (dx / distance) * radius * 0.85;
  const steps = Math.ceil(distance / 0.4);
  const open = (x: number, y: number) => tileCost(map.tiles[tileIndex(map, x, y)]!, travel, flooded) === 1;
  for (let i = 0; i <= steps; i++) {
    const x = ax + (dx * i) / steps;
    const y = ay + (dy * i) / steps;
    // The first step is where the unit already stands: a shoulder over the edge there is fine.
    if (!open(x, y) || (i > 0 && (!open(x + sideX, y + sideY) || !open(x - sideX, y - sideY)))) return false;
  }
  return true;
}

/**
 * A shared tile near a moving target. Chasers steer by the route to this until they are close, so a
 * target crossing from tile to tile doesn't need a new flow field at every step.
 */
export function landmark(map: GameMap, travel: Travel, flooded: boolean, target: { x: number; y: number }): number {
  const block = 4;
  const left = Math.floor(target.x / block) * block;
  const top = Math.floor(target.y / block) * block;
  for (const [dx, dy] of [[2, 2], [1, 1], [2, 1], [1, 2], [0, 0], [3, 3], [3, 0], [0, 3]] as const) {
    const tile = tileIndex(map, left + dx, top + dy);
    if (tileCost(map.tiles[tile]!, travel, flooded) === 1) return tile;
  }
  return tileIndex(map, target.x, target.y);
}
