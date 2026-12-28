import { CONFIG } from '../config';
import type { Controller, ViewUnit } from '../input/controller';
import { createRng, nextRandom } from '../sim/rng';
import type { Camera } from './camera';
import { PALETTE } from './palette';
import { drawUnit } from './units';

interface Mark {
  x: number;
  y: number;
  size: number;
  tilt: number;
}

export interface Scene {
  units: readonly ViewUnit[];
  controller: Controller;
  hold: { x: number; y: number; progress: number } | null;
  now: number;
}

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private ratio = 1;
  private readonly damp = scatter(1, 46, 1.2, 3.4);
  private readonly salt = scatter(2, 34, 0.5, 1.6);
  private readonly ripples = scatter(3, 170, 0.5, 1.2);

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: Camera,
  ) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  resize(width: number, height: number): void {
    this.ratio = Math.min(window.devicePixelRatio || 1, CONFIG.render.maxPixelRatio);
    this.canvas.width = Math.round(width * this.ratio);
    this.canvas.height = Math.round(height * this.ratio);
    this.camera.resize(width, height);
  }

  draw({ units, controller, hold, now }: Scene): void {
    const { ctx, camera } = this;
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    this.drawGround();
    this.drawMarker(controller, now);

    const lit = controller.box ? new Set(controller.boxed.map((unit) => unit.id)) : controller.selection;
    const seen = units.filter((unit) => this.visible({ x: unit.x, y: unit.y, size: 2 }));
    this.drawShadows(seen);
    this.drawRings(seen.filter((unit) => lit.has(unit.id)));
    for (const unit of seen) {
      const radius = CONFIG.units[unit.type].radius * camera.zoom;
      const x = camera.toScreenX(unit.x);
      const y = camera.toScreenY(unit.y);
      drawUnit(ctx, unit.type, unit.owner, x, y, radius, unit.heading, this.ratio);
    }
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);

    this.drawBox(controller);
    if (hold && !controller.box) this.drawHold(hold);
  }

  private drawGround(): void {
    const { ctx, camera } = this;
    const { width, height } = CONFIG.map;
    ctx.fillStyle = PALETTE.trench;
    ctx.fillRect(0, 0, camera.width, camera.height);

    const left = camera.toScreenX(0);
    const top = camera.toScreenY(0);
    const wide = width * camera.zoom;
    const tall = height * camera.zoom;
    const corner = 1.2 * camera.zoom;
    const lip = 0.35 * camera.zoom;
    ctx.fillStyle = PALETTE.shelf;
    ctx.beginPath();
    ctx.roundRect(left - lip, top - lip, wide + lip * 2, tall + lip * 2.6, corner + lip);
    ctx.fill();
    ctx.fillStyle = PALETTE.ground;
    ctx.beginPath();
    ctx.roundRect(left, top, wide, tall, corner);
    ctx.fill();

    this.blobs(this.damp, PALETTE.damp);
    this.blobs(this.salt, PALETTE.salt);

    // One path and one stroke for all the ripples: far cheaper than a stroke each.
    ctx.beginPath();
    for (const mark of this.ripples) {
      if (!this.visible(mark)) continue;
      const x = camera.toScreenX(mark.x);
      const y = camera.toScreenY(mark.y);
      const size = mark.size * camera.zoom;
      for (let line = -1; line <= 1; line++) {
        const lineY = y + line * size * 0.42;
        const half = size * (line === 0 ? 1 : 0.68);
        ctx.moveTo(x - half, lineY);
        ctx.quadraticCurveTo(x - half / 2, lineY - size * 0.26, x, lineY);
        ctx.quadraticCurveTo(x + half / 2, lineY + size * 0.26, x + half, lineY);
      }
    }
    ctx.lineWidth = Math.max(1, 0.07 * camera.zoom);
    ctx.lineCap = 'round';
    ctx.strokeStyle = PALETTE.ripple;
    ctx.stroke();
  }

  private blobs(marks: readonly Mark[], colour: string): void {
    const { ctx, camera } = this;
    ctx.beginPath();
    for (const mark of marks) {
      if (!this.visible(mark)) continue;
      const x = camera.toScreenX(mark.x);
      const y = camera.toScreenY(mark.y);
      const size = mark.size * camera.zoom;
      ctx.moveTo(x + size * Math.cos(mark.tilt), y + size * Math.sin(mark.tilt));
      ctx.ellipse(x, y, size, size * 0.55, mark.tilt, 0, Math.PI * 2);
    }
    ctx.fillStyle = colour;
    ctx.fill();
  }

  private visible(mark: { x: number; y: number; size: number }): boolean {
    const { camera } = this;
    const x = camera.toScreenX(mark.x);
    const y = camera.toScreenY(mark.y);
    const size = mark.size * camera.zoom;
    return x > -size && y > -size && x < camera.width + size && y < camera.height + size;
  }

  private circles(units: readonly ViewUnit[], scale: number, extraPx: number, offset: number): void {
    const { ctx, camera } = this;
    ctx.beginPath();
    for (const unit of units) {
      const tiles = CONFIG.units[unit.type].radius;
      const radius = tiles * camera.zoom * scale + extraPx;
      const x = camera.toScreenX(unit.x + tiles * offset * 0.5);
      const y = camera.toScreenY(unit.y + tiles * offset);
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
  }

  private drawShadows(units: readonly ViewUnit[]): void {
    this.circles(units, 1, 0, 0.22);
    this.ctx.fillStyle = PALETTE.shadow;
    this.ctx.fill();
  }

  private drawRings(units: readonly ViewUnit[]): void {
    const { ctx } = this;
    this.circles(units, 1.28, 2, 0);
    ctx.lineWidth = 6;
    ctx.strokeStyle = PALETTE.ink;
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.cream;
    ctx.stroke();
  }

  /** Confirms an order landed. It closes in on the spot, so it still shows once your finger lifts. */
  private drawMarker(controller: Controller, now: number): void {
    const { marker } = controller;
    if (!marker) return;
    const age = (now - marker.t) / CONFIG.render.markerMs;
    if (age >= 1) {
      controller.marker = null;
      return;
    }
    const { ctx, camera } = this;
    ctx.beginPath();
    ctx.arc(camera.toScreenX(marker.x), camera.toScreenY(marker.y), 34 * (1 - age) + 5, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.strokeStyle = PALETTE.ink;
    ctx.stroke();
  }

  private drawBox(controller: Controller): void {
    const { box, boxed } = controller;
    if (!box) return;
    const { ctx, camera } = this;
    const left = Math.min(box.startX, box.x);
    const top = Math.min(box.startY, box.y);
    const width = Math.abs(box.x - box.startX);
    const height = Math.abs(box.y - box.startY);
    ctx.fillStyle = 'rgba(251, 244, 230, 0.28)';
    ctx.fillRect(left, top, width, height);
    ctx.lineWidth = 5;
    ctx.strokeStyle = PALETTE.ink;
    ctx.strokeRect(left, top, width, height);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = PALETTE.cream;
    ctx.strokeRect(left, top, width, height);

    // The running count sits at the corner where the drag began, away from the finger.
    const x = Math.min(camera.width - 24, Math.max(24, box.startX));
    const y = Math.min(camera.height - 24, Math.max(24, box.startY));
    ctx.beginPath();
    ctx.arc(x, y, 17, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.ink;
    ctx.fill();
    ctx.fillStyle = PALETTE.cream;
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(boxed.length), x, y + 1);
  }

  /** A ring wider than a fingertip that fills up, then stays full to say "now drag". */
  private drawHold({ x, y, progress }: { x: number; y: number; progress: number }): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, 42, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.lineWidth = progress === 1 ? 9 : 7;
    ctx.lineCap = 'round';
    ctx.strokeStyle = PALETTE.ink;
    ctx.stroke();
    ctx.lineWidth = progress === 1 ? 5 : 3;
    ctx.strokeStyle = PALETTE.cream;
    ctx.stroke();
  }
}

/** Fixed decoration. It has its own seed so it can never disturb the simulation's random numbers. */
function scatter(seed: number, count: number, smallest: number, largest: number): Mark[] {
  const rng = createRng(seed);
  const { width, height } = CONFIG.map;
  return Array.from({ length: count }, () => {
    const size = smallest + nextRandom(rng) * (largest - smallest);
    return {
      size,
      x: size + nextRandom(rng) * (width - size * 2),
      y: size + nextRandom(rng) * (height - size * 2),
      tilt: (nextRandom(rng) - 0.5) * 0.7,
    };
  });
}
