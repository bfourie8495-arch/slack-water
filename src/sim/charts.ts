import { CONFIG, type WreckKind } from '../config';
import { HIGH, LOW, ROCK, SILT, type GameMap } from './map';

// The maps to play on. Everything that makes one different from another is here.

type Point = readonly [x: number, y: number];
type Shape = (x: number, y: number) => boolean;
type Paint = (terrain: number, shape: Shape) => void;

export interface Chart {
  /** The middle of each Base. Every map is the same turned upside down, so neither side has an advantage. */
  starts: readonly [Point, Point];
  /** The long way round to the other Base, for an attack nobody is watching for. One on each side. */
  backRoads: readonly { x: number; y: number }[];
  /** The top left corner of each wreck. Each has a twin on the other side, except one in the middle. */
  wrecks: readonly { kind: WreckKind; left: number; top: number }[];
  /** Everything that isn't low ground. Each shape is painted twice, the second time turned upside down. */
  draw: (paint: Paint) => void;
}

const oval = (cx: number, cy: number, rx: number, ry: number): Shape => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const band = (points: readonly Point[], halfWidth: number): Shape => (x, y) =>
  points.some((point, i) => i > 0 && distanceToLine([x, y], points[i - 1]!, point) <= halfWidth);

export const CHARTS = {
  /**
   * A low basin in the middle is the short way across, and floods. Two high causeways run round the outside: longer,
   * always dry. Each home bank meets the basin at one ramp, with rock on one side of it and silt on the other, so a
   * flood shuts the ramp and opens the silt to Skimmers.
   */
  basin: {
    starts: [[12, 29], [52, 11]],
    // The far corners of the causeways.
    backRoads: [{ x: 12, y: 5.5 }, { x: 52, y: 34.5 }],
    wrecks: [
      { kind: 'home', left: 2, top: 28 },
      { kind: 'basin', left: 23, top: 22 },
      { kind: 'causeway', left: 28, top: 35 },
      { kind: 'island', left: 30, top: 19 },
    ],
    draw(paint) {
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
    },
  },

  /**
   * The Basin turned inside out. A high road runs straight from Base to Base and the flats either side of it flood, with
   * the richest wrecks out on them. Each flood brings its scrap to the middle of the road, and while the water is in
   * that's the only wreck worth reaching. So low tide spreads everyone out, and high tide brings them together.
   */
  ridge: {
    starts: [[12, 11], [52, 29]],
    // Across the open flats, above the ridge and below it.
    backRoads: [{ x: 35, y: 4 }, { x: 29, y: 36 }],
    wrecks: [
      { kind: 'home', left: 2, top: 10 },
      { kind: 'inshore', left: 9, top: 27 },
      { kind: 'offshore', left: 29, top: 3 },
      { kind: 'ridge', left: 30, top: 19 },
    ],
    draw(paint) {
      const road = [[14, 12.5], [20, 14], [26, 18], [32, 20]] as const;
      // Soft ground first, all along both sides of the road. Nobody gets on or off it between the home banks, until a
      // flood lets Skimmers over.
      paint(SILT, band(road, 5));
      paint(SILT, oval(32, 20, 10.5, 8));

      // Home bank, with room to build off to one side of the road. The road, and room for a battle in the middle of it.
      paint(HIGH, oval(9, 11, 9, 8));
      paint(HIGH, oval(15, 6.5, 5.5, 4.5));
      paint(HIGH, band(road, 2.5));
      paint(HIGH, oval(32, 20, 7.5, 5));

      // Ribs of rock out on the flats.
      paint(ROCK, band([[22, 3], [23.5, 6]], 0.9));
      paint(ROCK, band([[39, 5], [42, 9]], 0.9));
      paint(ROCK, band([[14, 24.5], [17.5, 26]], 0.9));
    },
  },
} satisfies Record<string, Chart>;

export type ChartName = keyof typeof CHARTS;

/** The bare seabed, with no wrecks or buildings on it yet. */
export function seabed(name: ChartName): GameMap {
  const { width, height } = CONFIG.map;
  const tiles = new Array<number>(width * height).fill(LOW);
  const chart: Chart = CHARTS[name];
  chart.draw((terrain, shape) => {
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const [x, y] = [column + 0.5, row + 0.5];
        if (shape(x, y) || shape(width - x, height - y)) tiles[row * width + column] = terrain;
      }
    }
  });
  return { width, height, tiles };
}

function distanceToLine([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const along = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - dx * along, py - ay - dy * along);
}
