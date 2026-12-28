import { CONFIG, type BuildingType, type UnitType } from '../config';
import type { Point, Shell, SimEvent } from '../sim/world';
import type { Camera } from './camera';
import { PALETTE } from './palette';

type Ctx = CanvasRenderingContext2D;

const LASTS = { shot: 110, blast: 320, lost: 650, banked: 1100, built: 600, razed: 1000 } as const;
type Shown = Extract<SimEvent, { kind: keyof typeof LASTS }>;
type Live = Shown & { bornAt: number };

const isShown = (event: SimEvent): event is Shown => event.kind in LASTS;

/** Short-lived visuals made from simulation events. Losing them all would change nothing in the game. */
export class Effects {
  private live: Live[] = [];

  add(events: readonly SimEvent[], now: number): void {
    for (const event of events) if (isShown(event)) this.live.push({ ...event, bornAt: now });
  }

  clear(): void {
    this.live = [];
  }

  draw(ctx: Ctx, camera: Camera, now: number): void {
    this.live = this.live.filter((effect) => now - effect.bornAt < LASTS[effect.kind]);
    for (const effect of this.live) {
      const age = Math.max(0, (now - effect.bornAt) / LASTS[effect.kind]);
      if (effect.kind === 'shot') drawShot(ctx, camera, effect.type, effect.from, effect.to, age);
      else if (effect.kind === 'blast') drawBlast(ctx, camera, effect.at, effect.radius, age);
      else if (effect.kind === 'banked') drawBanked(ctx, camera, effect.at, effect.amount, age);
      else if (effect.kind === 'built') drawBuilt(ctx, camera, effect.at, CONFIG.buildings[effect.type].size, age);
      else {
        const colour = effect.kind === 'lost' && effect.drowned ? PALETTE.foam : PALETTE.crews[effect.owner]!.hull;
        drawLoss(ctx, camera, effect.at, colour, effect.kind === 'razed' ? effect.size : 1, age);
      }
    }
  }
}

function drawShot(ctx: Ctx, camera: Camera, type: UnitType | BuildingType, from: Point, to: Point, age: number): void {
  const [ax, ay, bx, by] = [camera.toScreenX(from.x), camera.toScreenY(from.y), camera.toScreenX(to.x), camera.toScreenY(to.y)];
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (type === 'bulwark') {
    // A shove rather than a shot: short lines bursting out where the two meet.
    const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
    const reach = camera.zoom * (0.25 + 0.35 * age);
    for (let i = 0; i < 5; i++) {
      const angle = Math.atan2(by - ay, bx - ax) + (i - 2) * 0.6;
      ctx.moveTo(x + Math.cos(angle) * reach * 0.5, y + Math.sin(angle) * reach * 0.5);
      ctx.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
    }
  } else {
    const start = 0.25 + age * 0.4;
    ctx.moveTo(ax + (bx - ax) * start, ay + (by - ay) * start);
    ctx.lineTo(ax + (bx - ax) * Math.min(1, start + 0.45), ay + (by - ay) * Math.min(1, start + 0.45));
  }
  ctx.lineWidth = 5;
  ctx.strokeStyle = PALETTE.ink;
  ctx.stroke();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = PALETTE.alarm;
  ctx.stroke();
}

function drawBlast(ctx: Ctx, camera: Camera, at: Point, radius: number, age: number): void {
  const [x, y] = [camera.toScreenX(at.x), camera.toScreenY(at.y)];
  const reach = radius * camera.zoom;
  ctx.globalAlpha = 1 - age;
  ctx.beginPath();
  ctx.arc(x, y, reach * (0.5 + 0.5 * age), 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.alarm;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = PALETTE.ink;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** What a load was worth, floating up from where it was dropped off. */
function drawBanked(ctx: Ctx, camera: Camera, at: Point, amount: number, age: number): void {
  const size = Math.min(17, Math.max(11, camera.zoom * 0.5));
  ctx.font = `800 ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = Math.min(1, (1 - age) * 2.5);
  const [x, y] = [camera.toScreenX(at.x), camera.toScreenY(at.y) - size * (0.8 + 1.5 * age)];
  ctx.lineWidth = size * 0.3;
  ctx.strokeStyle = PALETTE.ink;
  ctx.strokeText(`+${amount}`, x, y);
  ctx.fillStyle = PALETTE.cream;
  ctx.fillText(`+${amount}`, x, y);
  ctx.globalAlpha = 1;
}

function drawBuilt(ctx: Ctx, camera: Camera, at: Point, size: number, age: number): void {
  const half = (size / 2) * camera.zoom * (1 + 0.35 * age);
  ctx.globalAlpha = 1 - age;
  ctx.beginPath();
  ctx.roundRect(camera.toScreenX(at.x) - half, camera.toScreenY(at.y) - half, half * 2, half * 2, camera.zoom * 0.4);
  ctx.lineWidth = 6;
  ctx.strokeStyle = PALETTE.cream;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** Bits flying off a lost unit, or a lot of bigger bits off a building. */
function drawLoss(ctx: Ctx, camera: Camera, at: Point, colour: string, scale: number, age: number): void {
  const [x, y] = [camera.toScreenX(at.x), camera.toScreenY(at.y)];
  const tiles = camera.zoom * Math.sqrt(scale);
  ctx.beginPath();
  for (let i = 0; i < 7 * scale; i++) {
    const angle = i * 0.9 + at.x;
    const far = tiles * (0.2 + (0.7 + (i % 3) * 0.25) * Math.sqrt(age));
    const size = tiles * 0.22 * (1 - age);
    const [px, py] = [x + Math.cos(angle) * far, y + Math.sin(angle) * far];
    ctx.moveTo(px + size, py);
    ctx.lineTo(px, py + size);
    ctx.lineTo(px - size, py);
    ctx.lineTo(px, py - size);
    ctx.closePath();
  }
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = PALETTE.ink;
  ctx.stroke();
}

/** Shells in flight, and a ring closing on each landing spot so there's a chance to dodge. */
export function drawShells(ctx: Ctx, camera: Camera, shells: readonly Shell[], tick: number): void {
  for (const shell of shells) {
    const flown = Math.min(1, Math.max(0, (tick - shell.firedAt) / (shell.landsAt - shell.firedAt)));
    const x = camera.toScreenX(shell.from.x + (shell.to.x - shell.from.x) * flown);
    const ground = camera.toScreenY(shell.from.y + (shell.to.y - shell.from.y) * flown);
    const lift = Math.sin(flown * Math.PI);

    ctx.beginPath();
    ctx.arc(camera.toScreenX(shell.to.x), camera.toScreenY(shell.to.y), shell.blast * camera.zoom * (1.5 - 0.5 * flown), 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.crews[shell.owner]!.hull;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, ground, camera.zoom * 0.16, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.shadow;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, ground - lift * camera.zoom * 1.6, camera.zoom * (0.18 + 0.1 * lift), 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.crews[shell.owner]!.dark;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = PALETTE.ink;
    ctx.stroke();
  }
}
