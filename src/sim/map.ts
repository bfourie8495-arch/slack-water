import { CONFIG, type WreckKind } from '../config';
import type { Footprint } from './footprint';

/**
 * low   floods with the tide
 * high  always dry
 * silt  too soft to cross when dry; Skimmers float over it in a flood
 * rock  never passable
 * hulk  under a wreck, never passable
 * built under a building, passable again once it's gone
 */
export const LOW = 0;
export const HIGH = 1;
export const SILT = 2;
export const ROCK = 3;
export const HULK = 4;
export const BUILT = 5;

export const isSolid = (terrain: number) => terrain >= ROCK;

export interface GameMap {
  width: number;
  height: number;
  tiles: number[];
}

type Point = readonly [x: number, y: number];

export function flatMap(width: number = CONFIG.map.width, height: number = CONFIG.map.height): GameMap {
  return { width, height, tiles: new Array<number>(width * height).fill(HIGH) };
}

/**
 * The same map with something put up or taken away. Always a new map, never a change to the old one:
 * routes are remembered per map, so they can't outlive the ground they were worked out for.
 */
export function stamp(map: GameMap, { left, top, width, height }: Footprint, terrain: number): GameMap {
  const tiles = [...map.tiles];
  for (let row = top; row < top + height; row++) {
    for (let column = left; column < left + width; column++) tiles[row * map.width + column] = terrain;
  }
  return { ...map, tiles };
}

/** Build a map from text, for tests: . low, # high, ~ silt, X rock. */
export function parseMap(rows: readonly string[]): GameMap {
  const codes: Record<string, number> = { '.': LOW, '#': HIGH, '~': SILT, X: ROCK };
  return { width: rows[0]!.length, height: rows.length, tiles: rows.flatMap((row) => [...row].map((c) => codes[c]!)) };
}

export function tileIndex(map: GameMap, x: number, y: number): number {
  const column = Math.min(map.width - 1, Math.max(0, Math.floor(x)));
  const row = Math.min(map.height - 1, Math.max(0, Math.floor(y)));
  return row * map.width + column;
}

export function terrainAt(map: GameMap, x: number, y: number): number {
  return map.tiles[tileIndex(map, x, y)]!;
}

/** The middle of each Base. The map is the same turned upside down, so neither side has an advantage. */
export const STARTS: readonly Point[] = [
  [12, 29],
  [52, 11],
];

/** The far corners of the two causeways: the way round the back, for either side. */
export const BACK_ROADS: readonly { x: number; y: number }[] = [
  { x: 12, y: 5.5 },
  { x: 52, y: 34.5 },
];

/** The top left corner of each wreck. Each has a twin on the other side, except the one in the middle. */
export const WRECK_SITES: readonly { kind: WreckKind; left: number; top: number }[] = [
  { kind: 'home', left: 2, top: 28 },
  { kind: 'basin', left: 23, top: 22 },
  { kind: 'causeway', left: 28, top: 35 },
  { kind: 'island', left: 30, top: 19 },
];

/**
 * The one map. A low basin in the middle is the short way across and floods. Two high causeways
 * run round the outside: longer, always dry. Each home bank meets the basin at one ramp, with rock on
 * one side of it and silt on the other, so a flood shuts the ramp and opens the silt to Skimmers.
 */
export function basinMap(): GameMap {
  const { width, height } = CONFIG.map;
  const map: GameMap = { width, height, tiles: new Array<number>(width * height).fill(LOW) };

  const paint = (terrain: number, inside: (x: number, y: number) => boolean) => {
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const x = column + 0.5;
        const y = row + 0.5;
        // Every shape is painted twice, the second time turned upside down.
        if (inside(x, y) || inside(width - x, height - y)) map.tiles[row * width + column] = terrain;
      }
    }
  };
  const oval = (cx: number, cy: number, rx: number, ry: number) => (x: number, y: number) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  const band = (points: readonly Point[], halfWidth: number) => (x: number, y: number) =>
    points.some((point, i) => i > 0 && distanceToLine([x, y], points[i - 1]!, point) <= halfWidth);

  // Home bank and the causeway that leaves it.
  paint(HIGH, oval(9, 29, 9, 8));
  paint(HIGH, band([[6, 24], [5, 13], [12, 5.5], [28, 4.5], [46, 6]], 3.2));
  // Ramps from the causeway down into the basin, and the island in the middle.
  paint(HIGH, band([[24, 6], [26, 10]], 2));
  paint(HIGH, oval(32, 20, 4.6, 3.4));

  // The bank's edge: rock above the ramp, silt below it.
  paint(ROCK, band([[10.5, 19.6], [15.5, 21]], 1));
  paint(SILT, band([[19.5, 27.5], [21.5, 30.5]], 2.2));
  paint(ROCK, band([[18.4, 24.8], [19.6, 25.2]], 0.7));
  // Ribs of old hulls break up the basin, with silt between them.
  paint(ROCK, band([[21, 15.5], [23.5, 19.5]], 0.9));
  paint(ROCK, band([[27, 26.5], [31, 27.5]], 0.9));
  paint(SILT, oval(15.5, 13.5, 4, 2.8));
  return map;
}

function distanceToLine([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const along = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - dx * along, py - ay - dy * along);
}
