import type { UnitType } from '../config';
import { PALETTE, type Crew } from './palette';
import { sprite } from './sprites';

type Ctx = CanvasRenderingContext2D;

// Each unit is drawn facing right in a space where its collision radius is 1.
// The outlines are deliberately different shapes, so you can tell them apart by silhouette alone:
// box, dart, wheel with a boom, and wide curved shield.

function polygon(ctx: Ctx, points: readonly (readonly [number, number])[]): void {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
}

function paint(ctx: Ctx, fill: string): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.stroke();
}

function hauler(ctx: Ctx, crew: Crew): void {
  // Two treads, a cab at the front and an open hopper behind.
  ctx.beginPath();
  ctx.roundRect(-0.95, -0.82, 1.8, 0.4, 0.14);
  ctx.roundRect(-0.95, 0.42, 1.8, 0.4, 0.14);
  paint(ctx, PALETTE.ink);
  ctx.beginPath();
  ctx.roundRect(-0.9, -0.56, 1.75, 1.12, 0.16);
  paint(ctx, crew.hull);
  ctx.beginPath();
  ctx.roundRect(-0.72, -0.36, 0.86, 0.72, 0.08);
  paint(ctx, crew.dark);
  ctx.beginPath();
  ctx.roundRect(0.36, -0.34, 0.3, 0.68, 0.08);
  ctx.fillStyle = crew.deck;
  ctx.fill();
}

/** The same with its hopper heaped full, so you can see which way the scrap is going. */
function ladenHauler(ctx: Ctx, crew: Crew): void {
  hauler(ctx, crew);
  polygon(ctx, [
    [-0.86, -0.16],
    [-0.56, -0.5],
    [-0.1, -0.42],
    [0.2, -0.08],
    [0.12, 0.36],
    [-0.3, 0.5],
    [-0.74, 0.36],
  ]);
  paint(ctx, PALETTE.scrap);
  polygon(ctx, [
    [-0.58, -0.1],
    [-0.28, -0.26],
    [-0.08, 0],
    [-0.36, 0.18],
  ]);
  ctx.fillStyle = PALETTE.scrapLight;
  ctx.fill();
}

function skimmer(ctx: Ctx, crew: Crew): void {
  // Dart hull between two floats.
  ctx.beginPath();
  ctx.moveTo(-0.1, -0.8);
  ctx.lineTo(-0.1, 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(-0.8, -0.98, 1.15, 0.32, 0.16);
  ctx.roundRect(-0.8, 0.66, 1.15, 0.32, 0.16);
  paint(ctx, crew.deck);
  polygon(ctx, [
    [1.3, 0],
    [-0.45, -0.52],
    [-0.85, 0],
    [-0.45, 0.52],
  ]);
  paint(ctx, crew.hull);
}

function lobber(ctx: Ctx, crew: Crew): void {
  // Turntable with a long throwing boom and a bucket on the end.
  ctx.beginPath();
  ctx.arc(0, 0, 0.88, 0, Math.PI * 2);
  paint(ctx, crew.hull);
  ctx.beginPath();
  ctx.arc(0, 0, 0.52, 0, Math.PI * 2);
  ctx.fillStyle = crew.dark;
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-0.62, -0.17, 1.9, 0.34, 0.1);
  paint(ctx, crew.deck);
  ctx.beginPath();
  ctx.arc(1.32, 0, 0.3, 0, Math.PI * 2);
  paint(ctx, crew.dark);
}

function bulwark(ctx: Ctx, crew: Crew): void {
  // Squat body behind a broad curved shield.
  ctx.beginPath();
  ctx.roundRect(-0.85, -0.66, 1.3, 1.32, 0.2);
  paint(ctx, crew.dark);
  ctx.beginPath();
  ctx.roundRect(-0.6, -0.3, 0.7, 0.6, 0.12);
  ctx.fillStyle = crew.deck;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0.18, -1.12);
  ctx.quadraticCurveTo(1.45, 0, 0.18, 1.12);
  ctx.lineTo(0, 0.86);
  ctx.quadraticCurveTo(0.72, 0, 0, -0.86);
  ctx.closePath();
  paint(ctx, crew.hull);
}

const SHAPES: Record<UnitType, (ctx: Ctx, crew: Crew) => void> = { hauler, skimmer, lobber, bulwark };

/** Room around the collision circle for booms, shields and outlines, as a multiple of the radius. */
const REACH = 1.8;

/** `ratio` is device pixels per CSS pixel: sprites are made at the screen's real resolution. */
export function drawUnit(
  ctx: Ctx,
  { type, owner, heading, laden }: { type: UnitType; owner: number; heading: number; laden: boolean },
  x: number,
  y: number,
  radius: number,
  ratio: number,
): void {
  const { image, shrink } = sprite(`${type}:${owner}:${laden}`, radius * ratio, REACH, (brush, unitPx) => {
    brush.lineWidth = Math.max(0.12, 3 / unitPx);
    brush.strokeStyle = PALETTE.ink;
    (laden ? ladenHauler : SHAPES[type])(brush, PALETTE.crews[owner % PALETTE.crews.length]!);
  });
  const size = (image.width * shrink) / ratio;
  const cos = Math.cos(heading) * ratio;
  const sin = Math.sin(heading) * ratio;
  ctx.setTransform(cos, sin, -sin, cos, x * ratio, y * ratio);
  ctx.drawImage(image, -size / 2, -size / 2, size, size);
}
