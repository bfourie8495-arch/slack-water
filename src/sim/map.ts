import { CONFIG } from '../config';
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
