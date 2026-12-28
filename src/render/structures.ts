import { CONFIG, type BuildingType } from '../config';
import { middleOf, type Footprint } from '../sim/footprint';
import type { Building, Wreck } from '../sim/world';
import type { Camera } from './camera';
import { PALETTE, type Crew } from './palette';
import { sprite } from './sprites';

type Ctx = CanvasRenderingContext2D;

// Buildings are drawn in a space where the footprint runs from -1 to 1. Their outlines differ at a glance:
// a square deck with a crane, a striped roof, and a round drum with a turning rotor.

function box(ctx: Ctx, x: number, y: number, width: number, height: number, round: number, fill: string): void {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, round);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.stroke();
}

function disc(ctx: Ctx, x: number, y: number, radius: number, fill: string): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.stroke();
}

function base(ctx: Ctx, crew: Crew): void {
  box(ctx, -0.95, -0.95, 1.9, 1.9, 0.2, crew.hull);
  box(ctx, -0.7, -0.7, 1.4, 1.4, 0.1, crew.deck);
  // The hold, where the scrap goes.
  box(ctx, -0.5, 0.02, 0.78, 0.5, 0.06, crew.dark);
  ctx.fillStyle = PALETTE.scrap;
  ctx.beginPath();
  ctx.roundRect(-0.4, 0.12, 0.58, 0.3, 0.05);
  ctx.fill();
  // A crane standing over it.
  ctx.save();
  ctx.translate(0.3, -0.24);
  ctx.rotate(-0.62);
  box(ctx, -0.34, -0.09, 1.16, 0.18, 0.05, crew.hull);
  box(ctx, -0.5, -0.16, 0.26, 0.32, 0.05, crew.dark);
  ctx.restore();
  disc(ctx, 0.3, -0.24, 0.21, crew.dark);
}

function workshop(ctx: Ctx, crew: Crew): void {
  box(ctx, -0.92, -0.92, 1.84, 1.84, 0.14, crew.hull);
  for (const y of [-0.74, -0.24, 0.26]) {
    box(ctx, -0.74, y, 1.48, 0.2, 0.03, crew.deck);
    box(ctx, -0.74, y + 0.2, 1.48, 0.2, 0.03, crew.dark);
  }
  disc(ctx, 0.52, -0.54, 0.19, crew.hull);
}

function generator(ctx: Ctx, crew: Crew): void {
  disc(ctx, 0, 0, 0.92, crew.dark);
  disc(ctx, 0, 0, 0.7, crew.hull);
}

/** Drawn separately, because it turns. */
function rotor(ctx: Ctx, crew: Crew): void {
  ctx.beginPath();
  for (let blade = 0; blade < 3; blade++) {
    const angle = (blade * Math.PI * 2) / 3;
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(angle - 0.34) * 0.6, Math.sin(angle - 0.34) * 0.6);
    ctx.lineTo(Math.cos(angle + 0.34) * 0.6, Math.sin(angle + 0.34) * 0.6);
    ctx.closePath();
  }
  ctx.fillStyle = crew.deck;
  ctx.fill();
  ctx.stroke();
  disc(ctx, 0, 0, 0.17, crew.dark);
}

const SHAPES: Record<BuildingType | 'rotor', (ctx: Ctx, crew: Crew) => void> = { base, workshop, generator, rotor };
const REACH = 1.12;

function stampShape(ctx: Ctx, shape: keyof typeof SHAPES, owner: number, x: number, y: number, half: number, ratio: number): void {
  const { image, shrink } = sprite(`${shape}:${owner}`, half * ratio, REACH, (brush, unitPx) => {
    brush.lineWidth = Math.max(0.05, 3 / unitPx);
    brush.strokeStyle = PALETTE.ink;
    SHAPES[shape](brush, PALETTE.crews[owner % PALETTE.crews.length]!);
  });
  const size = (image.width * shrink) / ratio;
  ctx.drawImage(image, x - size / 2, y - size / 2, size, size);
}

/** How long a Generator's rotor takes to go round once, in milliseconds. */
const SPIN_MS = 2600;

export function drawBuilding(ctx: Ctx, type: BuildingType, owner: number, x: number, y: number, half: number, ratio: number, now: number): void {
  stampShape(ctx, type, owner, x, y, half, ratio);
  if (type !== 'generator') return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(((now % SPIN_MS) / SPIN_MS) * Math.PI * 2);
  stampShape(ctx, 'rotor', owner, 0, 0, half, ratio);
  ctx.restore();
}

/** Every building on screen, with its shadow. One going up rises out of its foundations. */
export function drawBuildings(ctx: Ctx, camera: Camera, buildings: readonly Building[], ratio: number, now: number): void {
  for (const building of buildings) {
    const middle = middleOf(building);
    if (!camera.sees(middle.x, middle.y, building.width)) continue;
    const half = (building.width / 2) * camera.zoom;
    const [x, y] = [camera.toScreenX(middle.x), camera.toScreenY(middle.y)];
    ctx.beginPath();
    ctx.roundRect(x - half * 0.86, y - half * 0.72, half * 1.94, half * 1.94, half * (building.type === 'generator' ? 0.97 : 0.2));
    ctx.fillStyle = PALETTE.shadow;
    ctx.fill();
    if (building.toBuild === 0) {
      drawBuilding(ctx, building.type, building.owner, x, y, half, ratio, now);
      continue;
    }
    drawFoundations(ctx, building, camera);
    const risen = 1 - building.toBuild / (CONFIG.buildings[building.type].buildSeconds * CONFIG.sim.ticksPerSecond);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - half * 1.2, y + half * (1.2 - 2.4 * risen), half * 2.4, half * 2.4 * risen);
    ctx.clip();
    drawBuilding(ctx, building.type, building.owner, x, y, half, ratio, 0);
    ctx.restore();
  }
}

function drawFoundations(ctx: Ctx, place: Footprint, camera: Camera): void {
  const inset = 0.08;
  ctx.beginPath();
  ctx.roundRect(
    camera.toScreenX(place.left + inset),
    camera.toScreenY(place.top + inset),
    (place.width - inset * 2) * camera.zoom,
    (place.height - inset * 2) * camera.zoom,
    camera.zoom * 0.2,
  );
  ctx.fillStyle = PALETTE.shelf;
  ctx.fill();
  ctx.setLineDash([8, 6]);
  ctx.lineWidth = 3;
  ctx.strokeStyle = PALETTE.ink;
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Where a building would go: the ground it could stand on, then the building itself. */
export function drawPlan(
  ctx: Ctx,
  camera: Camera,
  plan: { type: BuildingType; left: number; top: number; open: readonly { x: number; y: number }[] },
  owner: number,
  ratio: number,
  now: number,
): void {
  const { zoom } = camera;
  ctx.beginPath();
  for (const { x, y } of plan.open) {
    if (camera.sees(x + 0.5, y + 0.5, 1)) ctx.rect(camera.toScreenX(x) + 1, camera.toScreenY(y) + 1, zoom - 2, zoom - 2);
  }
  ctx.fillStyle = 'rgba(251, 244, 230, 0.55)';
  ctx.fill();

  const { size } = CONFIG.buildings[plan.type];
  const half = (size / 2) * zoom;
  const [x, y] = [camera.toScreenX(plan.left + size / 2), camera.toScreenY(plan.top + size / 2)];
  drawBuilding(ctx, plan.type, owner, x, y, half, ratio, now);
  ctx.beginPath();
  ctx.roundRect(x - half - 5, y - half - 5, half * 2 + 10, half * 2 + 10, 10);
  ctx.lineWidth = 7;
  ctx.strokeStyle = PALETTE.ink;
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.strokeStyle = PALETTE.cream;
  ctx.stroke();
}

// --- Wrecks ------------------------------------------------------------------------------------

/** Lengths of hull still plated over. They go one at a time as the scrap does. */
const PLATES = 5;

/** A ship from above, bow to the right, in tiles. Stripped lengths show bare ribs. */
function hull(ctx: Ctx, width: number, height: number, plates: number): void {
  const [w, h] = [width / 2, height / 2];
  const outline = () => {
    ctx.beginPath();
    ctx.moveTo(-w * 0.97, -h * 0.62);
    ctx.quadraticCurveTo(-w * 0.2, -h * 1.08, w * 0.42, -h * 0.84);
    ctx.quadraticCurveTo(w * 0.8, -h * 0.6, w, 0);
    ctx.quadraticCurveTo(w * 0.8, h * 0.6, w * 0.42, h * 0.84);
    ctx.quadraticCurveTo(-w * 0.2, h * 1.08, -w * 0.97, h * 0.62);
    ctx.closePath();
  };
  outline();
  ctx.fillStyle = PALETTE.scrapDark;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const length = width / PLATES;
  for (let i = 0; i < PLATES; i++) {
    const x = -w + i * length;
    if (i < plates) {
      ctx.fillStyle = PALETTE.scrap;
      ctx.fillRect(x, -h, length, height);
      ctx.fillStyle = PALETTE.scrapLight;
      ctx.fillRect(x + length * 0.2, -h * 0.34, length * 0.6, h * 0.68);
    }
    ctx.beginPath();
    ctx.moveTo(x, -h);
    ctx.lineTo(x, h);
    ctx.strokeStyle = i <= plates ? PALETTE.ink : PALETTE.scrap;
    ctx.stroke();
  }
  ctx.restore();
  outline();
  ctx.strokeStyle = PALETTE.ink;
  ctx.stroke();
}

export function drawWrecks(ctx: Ctx, camera: Camera, wrecks: readonly Wreck[], ratio: number): void {
  for (const wreck of wrecks) {
    const { x, y } = middleOf(wreck);
    if (!camera.sees(x, y, wreck.width)) continue;
    const plates = Math.ceil((wreck.scrap / CONFIG.wrecks[wreck.kind].scrap) * PLATES);
    const reach = wreck.width / 2 + 0.2;
    const { image, shrink } = sprite(`wreck:${wreck.kind}:${plates}`, camera.zoom * ratio, reach, (brush, unitPx) => {
      brush.lineWidth = Math.max(0.09, 3 / unitPx);
      hull(brush, wreck.width, wreck.height, plates);
    });
    const size = (image.width * shrink) / ratio;
    const [left, top] = [camera.toScreenX(x), camera.toScreenY(y)];
    ctx.beginPath();
    ctx.ellipse(left + camera.zoom * 0.1, top + camera.zoom * 0.28, (wreck.width / 2) * camera.zoom, (wreck.height / 2) * camera.zoom, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.shadow;
    ctx.fill();
    // Twins face opposite ways, like everything else on the map.
    ctx.save();
    ctx.translate(left, top);
    if (x > CONFIG.map.width / 2) ctx.scale(-1, 1);
    ctx.drawImage(image, -size / 2, -size / 2, size, size);
    ctx.restore();
  }
}
