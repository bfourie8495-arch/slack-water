import type { GameMap } from '../sim/map';

type Point = [number, number];

/**
 * Trace the outline of every patch of matching tiles and round off the corners, so the ground looks
 * natural although the rules work in squares. The drawn edge stays within about half a tile of the real one.
 */
export function outlines(map: GameMap, matches: (terrain: number) => boolean): Point[][] {
  const { width, height, tiles } = map;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && matches(tiles[y * width + x]!);

  // Every border between a matching tile and a non-matching one, walked with the patch on the right.
  const onward = new Map<number, Point[]>();
  const key = ([x, y]: Point) => y * (width + 1) + x;
  const link = (from: Point, to: Point) => {
    const list = onward.get(key(from));
    if (list) list.push(to);
    else onward.set(key(from), [to]);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!inside(x, y)) continue;
      if (!inside(x, y - 1)) link([x, y], [x + 1, y]);
      if (!inside(x + 1, y)) link([x + 1, y], [x + 1, y + 1]);
      if (!inside(x, y + 1)) link([x + 1, y + 1], [x, y + 1]);
      if (!inside(x - 1, y)) link([x, y + 1], [x, y]);
    }
  }

  const loops: Point[][] = [];
  for (const [startKey, list] of onward) {
    while (list.length > 0) {
      const start: Point = [startKey % (width + 1), Math.floor(startKey / (width + 1))];
      const loop: Point[] = [start];
      for (let at = list.pop()!; key(at) !== startKey; at = onward.get(key(at))!.pop()!) loop.push(at);
      loops.push(cutCorners(cutCorners(relax(relax(loop)))));
    }
  }
  return loops;
}

/** Pull each point towards its neighbours, which flattens staircases into slopes. */
function relax(loop: readonly Point[]): Point[] {
  return loop.map(([x, y], i) => {
    const [ax, ay] = loop[(i + loop.length - 1) % loop.length]!;
    const [bx, by] = loop[(i + 1) % loop.length]!;
    return [x / 2 + (ax + bx) / 4, y / 2 + (ay + by) / 4];
  });
}

/** Chaikin's method: replace every corner with two points a quarter of the way along its sides. */
function cutCorners(loop: readonly Point[]): Point[] {
  return loop.flatMap(([x, y], i) => {
    const [nx, ny] = loop[(i + 1) % loop.length]!;
    return [
      [x * 0.75 + nx * 0.25, y * 0.75 + ny * 0.25],
      [x * 0.25 + nx * 0.75, y * 0.25 + ny * 0.75],
    ] as Point[];
  });
}

export function outlinePath(map: GameMap, matches: (terrain: number) => boolean): Path2D {
  const path = new Path2D();
  for (const loop of outlines(map, matches)) {
    loop.forEach(([x, y], i) => (i === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
    path.closePath();
  }
  return path;
}
