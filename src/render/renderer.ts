import { CONFIG } from '../config';
import type { Controller, ViewUnit } from '../input/controller';
import type { GameMap } from '../sim/map';
import type { Tide } from '../sim/tide';
import type { Shell } from '../sim/world';
import type { Camera } from './camera';
import { drawShells, type Effects } from './effects';
import { PALETTE } from './palette';
import { Terrain } from './terrain';
import { drawUnit } from './units';

export interface Scene {
  map: GameMap;
  units: readonly ViewUnit[];
  shells: readonly Shell[];
  effects: Effects;
  /** Simulation time including the part-tick since the last one, for anything drawn from tick numbers. */
  tick: number;
  tide: Tide;
  controller: Controller;
  hold: { x: number; y: number; progress: number } | null;
  now: number;
}

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private ratio = 1;
  private terrain: Terrain | null = null;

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

  draw(scene: Scene): void {
    const { ctx, camera, ratio } = this;
    const { controller, now } = scene;
    if (this.terrain?.map !== scene.map) this.terrain = new Terrain(scene.map);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.terrain.draw(ctx, camera, ratio, scene.tide, now);

    const lit = controller.box ? new Set(controller.boxed.map((unit) => unit.id)) : controller.selection;
    const seen = scene.units.filter((unit) => camera.sees(unit.x, unit.y, 2));
    this.drawShadows(seen);
    this.drawDrowning(seen, now);
    this.drawRings(seen.filter((unit) => lit.has(unit.id)));
    for (const unit of seen) {
      const radius = CONFIG.units[unit.type].radius * camera.zoom;
      const x = camera.toScreenX(unit.x);
      const y = camera.toScreenY(unit.y);
      drawUnit(ctx, unit.type, unit.owner, x, y, radius, unit.heading, ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    drawShells(ctx, camera, scene.shells, scene.tick);
    scene.effects.draw(ctx, camera, now);
    this.drawHealth(seen, lit);
    this.drawWaiting(seen.filter((unit) => unit.waiting && unit.owner === controller.player));
    this.drawMarker(controller, scene.units, now);
    this.drawBox(controller);
    if (scene.hold && !controller.box) this.drawHold(scene.hold);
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
    this.circles(units, 1.28, 2, 0);
    this.outlined(6, 3, PALETTE.cream);
  }

  private drawDrowning(units: readonly ViewUnit[], now: number): void {
    const { ctx } = this;
    const beat = (now % 700) / 700;
    this.circles(units.filter((unit) => unit.drowning), 1.1 + beat * 0.7, 0, 0);
    ctx.globalAlpha = 1 - beat;
    ctx.lineWidth = 4;
    ctx.strokeStyle = PALETTE.foam;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /** Stroke the current path in a colour with a dark edge, so it shows on any ground. */
  private outlined(outer: number, inner: number, colour: string): void {
    const { ctx } = this;
    ctx.lineWidth = outer;
    ctx.strokeStyle = PALETTE.ink;
    ctx.stroke();
    ctx.lineWidth = inner;
    ctx.strokeStyle = colour;
    ctx.stroke();
  }

  /** Bars show only for units that are hurt or selected, to keep the field uncluttered. */
  private drawHealth(units: readonly ViewUnit[], lit: ReadonlySet<number>): void {
    const { ctx, camera } = this;
    const shown = units.filter((unit) => lit.has(unit.id) || unit.hp < CONFIG.units[unit.type].hp);
    const box = (unit: ViewUnit) => {
      const radius = CONFIG.units[unit.type].radius * camera.zoom;
      const width = Math.max(22, radius * 1.9);
      return { x: camera.toScreenX(unit.x) - width / 2, y: camera.toScreenY(unit.y) - radius * 1.35 - 9, width };
    };
    ctx.beginPath();
    for (const unit of shown) {
      const { x, y, width } = box(unit);
      ctx.rect(x - 1.5, y - 1.5, width + 3, 8);
    }
    ctx.fillStyle = PALETTE.ink;
    ctx.fill();
    for (const low of [false, true]) {
      ctx.beginPath();
      for (const unit of shown) {
        const share = Math.max(0, unit.hp / CONFIG.units[unit.type].hp);
        if (share < 0.35 !== low) continue;
        const { x, y, width } = box(unit);
        ctx.rect(x, y, width * share, 5);
      }
      ctx.fillStyle = low ? PALETTE.alarm : PALETTE.cream;
      ctx.fill();
    }
  }

  /** A small wave beside your units that are held up by the tide, so waiting doesn't look like ignoring you. */
  private drawWaiting(units: readonly ViewUnit[]): void {
    const { ctx, camera } = this;
    for (const unit of units) {
      const x = camera.toScreenX(unit.x) + CONFIG.units[unit.type].radius * camera.zoom * 0.9;
      const y = camera.toScreenY(unit.y) - CONFIG.units[unit.type].radius * camera.zoom * 0.9;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.water;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = PALETTE.ink;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 5, y);
      ctx.quadraticCurveTo(x - 2.5, y - 5, x, y);
      ctx.quadraticCurveTo(x + 2.5, y + 5, x + 5, y);
      ctx.strokeStyle = PALETTE.foam;
      ctx.stroke();
    }
  }

  /** Confirms an order landed. It closes in on the spot, so it still shows once your finger lifts. */
  private drawMarker(controller: Controller, units: readonly ViewUnit[], now: number): void {
    const { marker } = controller;
    if (!marker) return;
    const age = (now - marker.t) / CONFIG.render.markerMs;
    const target = marker.targetId === null ? marker : units.find((unit) => unit.id === marker.targetId);
    if (age >= 1 || !target) {
      controller.marker = null;
      return;
    }
    const { ctx, camera } = this;
    ctx.beginPath();
    ctx.arc(camera.toScreenX(target.x), camera.toScreenY(target.y), 34 * (1 - age) + (marker.targetId === null ? 5 : 18), 0, Math.PI * 2);
    this.outlined(7, 4, marker.targetId === null ? PALETTE.cream : PALETTE.alarm);
  }

  private drawBox(controller: Controller): void {
    const { box, boxed } = controller;
    if (!box) return;
    const { ctx, camera } = this;
    const left = Math.min(box.startX, box.x);
    const top = Math.min(box.startY, box.y);
    const width = Math.abs(box.x - box.startX);
    const height = Math.abs(box.y - box.startY);
    ctx.fillStyle = 'rgba(251, 244, 230, 0.25)';
    ctx.fillRect(left, top, width, height);
    ctx.beginPath();
    ctx.rect(left, top, width, height);
    this.outlined(5, 2.5, PALETTE.cream);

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
    ctx.lineCap = 'round';
    this.outlined(progress === 1 ? 9 : 7, progress === 1 ? 5 : 3, PALETTE.cream);
  }
}
