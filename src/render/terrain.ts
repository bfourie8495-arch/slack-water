import { CONFIG } from '../config';
import { HIGH, LOW, ROCK, SILT, terrainAt, type GameMap } from '../sim/map';
import { createRng, nextRandom } from '../sim/rng';
import type { Tide } from '../sim/tide';
import type { Camera } from './camera';
import { outlinePath } from './contour';
import { PALETTE } from './palette';

interface Mark {
  x: number;
  y: number;
  size: number;
}

type Ctx = CanvasRenderingContext2D;

/** Draws the seabed and the sea. All shapes are in tiles and worked out once per map. */
export class Terrain {
  private readonly high: Path2D;
  private readonly silt: Path2D;
  private readonly rock: Path2D;
  private readonly ripples: Mark[];
  private readonly grit: Mark[];
  private readonly specks: Mark[];

  constructor(readonly map: GameMap) {
    this.high = outlinePath(map, (terrain) => terrain === HIGH);
    this.silt = outlinePath(map, (terrain) => terrain === SILT);
    this.rock = outlinePath(map, (terrain) => terrain === ROCK);
    this.ripples = scatter(map, LOW, 3, 90, 0.5, 1.1);
    this.specks = scatter(map, HIGH, 2, 110, 0.08, 0.2);
    this.grit = scatter(map, SILT, 4, 260, 0.07, 0.13);
  }

  draw(ctx: Ctx, camera: Camera, ratio: number, tide: Tide, now: number): void {
    const { width, height } = this.map;
    ctx.fillStyle = PALETTE.trench;
    ctx.fillRect(0, 0, camera.width, camera.height);

    ctx.save();
    const scale = camera.zoom * ratio;
    ctx.setTransform(scale, 0, 0, scale, camera.toScreenX(0) * ratio, camera.toScreenY(0) * ratio);
    ctx.fillStyle = PALETTE.shelf;
    ctx.beginPath();
    ctx.roundRect(-0.35, -0.35, width + 0.7, height + 1, 1.5);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, 1.2);
    ctx.clip();

    ctx.fillStyle = PALETTE.low;
    ctx.fillRect(0, 0, width, height);
    this.drawRipples(ctx, camera, PALETTE.lowMark, 0);
    ctx.fillStyle = PALETTE.silt;
    ctx.fill(this.silt);
    this.dots(ctx, camera, this.grit, PALETTE.siltMark);
    this.drawWater(ctx, camera, tide, now);

    // High ground: a darker copy just below it makes the edge read as a step up.
    ctx.translate(0, 0.28);
    ctx.fillStyle = PALETTE.shelf;
    ctx.fill(this.high);
    ctx.translate(0, -0.28);
    ctx.fillStyle = PALETTE.high;
    ctx.fill(this.high);
    this.dots(ctx, camera, this.specks, PALETTE.highMark);

    ctx.lineJoin = 'round';
    ctx.lineWidth = 0.14;
    ctx.strokeStyle = PALETTE.ink;
    ctx.fillStyle = PALETTE.rock;
    ctx.fill(this.rock);
    ctx.stroke(this.rock);
    ctx.save();
    ctx.clip(this.rock);
    ctx.translate(-0.16, -0.3);
    ctx.fillStyle = PALETTE.rockTop;
    ctx.fill(this.rock);
    ctx.restore();
    ctx.restore();
  }

  private drawWater(ctx: Ctx, camera: Camera, tide: Tide, now: number): void {
    if (tide.phase === 'warning') {
      // Mark where the water will reach before it comes: a pulsing line round every safe bank.
      const pulse = 0.5 + 0.5 * Math.sin(now / 200);
      ctx.globalAlpha = 0.45 + 0.55 * pulse;
      ctx.lineWidth = 0.55;
      ctx.strokeStyle = PALETTE.water;
      ctx.stroke(this.high);
      ctx.globalAlpha = 1;
    }
    if (tide.level === 0) return;
    ctx.globalAlpha = 0.84 * tide.level;
    ctx.fillStyle = PALETTE.water;
    ctx.fillRect(0, 0, this.map.width, this.map.height);
    ctx.globalAlpha = 0.5 * tide.level;
    this.drawRipples(ctx, camera, PALETTE.foam, Math.sin(now / 900) * 0.35);
    ctx.globalAlpha = 0.9 * tide.level;
    ctx.lineWidth = 0.5 + 0.14 * Math.sin(now / 450);
    ctx.strokeStyle = PALETTE.foam;
    ctx.stroke(this.high);
    ctx.globalAlpha = 1;
  }

  /** One path and one stroke for all of them: far cheaper than a stroke each. */
  private drawRipples(ctx: Ctx, camera: Camera, colour: string, drift: number): void {
    ctx.beginPath();
    for (const { x: baseX, y, size } of this.ripples) {
      if (!camera.sees(baseX, y, size + 0.5)) continue;
      const x = baseX + drift;
      for (let line = -1; line <= 1; line++) {
        const lineY = y + line * size * 0.42;
        const half = size * (line === 0 ? 1 : 0.68);
        ctx.moveTo(x - half, lineY);
        ctx.quadraticCurveTo(x - half / 2, lineY - size * 0.26, x, lineY);
        ctx.quadraticCurveTo(x + half / 2, lineY + size * 0.26, x + half, lineY);
      }
    }
    ctx.lineWidth = Math.max(0.07, 1 / camera.zoom);
    ctx.lineCap = 'round';
    ctx.strokeStyle = colour;
    ctx.stroke();
  }

  private dots(ctx: Ctx, camera: Camera, marks: readonly Mark[], colour: string): void {
    ctx.beginPath();
    for (const { x, y, size } of marks) {
      if (camera.sees(x, y, size)) ctx.rect(x - size, y - size * 0.6, size * 2, size * 1.2);
    }
    ctx.fillStyle = colour;
    ctx.fill();
  }
}

/** Decoration, kept to one kind of ground. Its own seed means it can't disturb the simulation's. */
function scatter(map: GameMap, terrain: number, seed: number, count: number, smallest: number, largest: number): Mark[] {
  const rng = createRng(seed);
  const marks: Mark[] = [];
  for (let tries = 0; tries < count * 12 && marks.length < count; tries++) {
    const x = nextRandom(rng) * CONFIG.map.width;
    const y = nextRandom(rng) * CONFIG.map.height;
    const size = smallest + nextRandom(rng) * (largest - smallest);
    if ([-size, 0, size].every((offset) => terrainAt(map, x + offset, y) === terrain)) marks.push({ x, y, size });
  }
  return marks;
}
