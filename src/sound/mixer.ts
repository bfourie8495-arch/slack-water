import { CONFIG } from '../config';
import type { Point } from '../sim/world';
import { SOUNDS, type SoundName } from './sounds';
import { hiss, strike, waves } from './synth';

const S = CONFIG.sound;

/** Where you're looking, in tiles and pixels. The camera will do. */
interface Ear extends Point {
  zoom: number;
  width: number;
  height: number;
}
export interface Placed {
  volume: number;
  /** From -1, all left, to 1, all right. */
  pan: number;
}

/** How something on the map sounds from where you're looking: full volume on screen, fading with distance beyond it. */
export function hear(ear: Ear, at: Point): Placed {
  const [halfWidth, halfHeight] = [ear.width / 2 / ear.zoom, ear.height / 2 / ear.zoom];
  const [dx, dy] = [at.x - ear.x, at.y - ear.y];
  const beyond = Math.hypot(Math.max(0, Math.abs(dx) - halfWidth), Math.max(0, Math.abs(dy) - halfHeight));
  return { volume: Math.max(0, 1 - beyond / S.earshot), pan: Math.min(1, Math.max(-1, dx / halfWidth)) * S.stereo };
}

/** Decides what's worth playing. Twenty guns going off together are one gun, at the volume of the nearest. */
export class Queue {
  private readonly wanted = new Map<SoundName, Placed | null>();
  private readonly playedAt = new Map<SoundName, number>();

  /** Null means it isn't anywhere on the map: it's the game talking to you. */
  ask(name: SoundName, placed: Placed | null): void {
    if (placed && placed.volume <= 0) return;
    const already = this.wanted.get(name);
    if (already === undefined || (placed && already && already.volume < placed.volume)) this.wanted.set(name, placed);
  }

  /** What to play now. Everything else that was asked for is dropped, not saved up. */
  take(nowMs: number): [SoundName, Placed | null][] {
    const due = [...this.wanted].filter(([name]) => nowMs - (this.playedAt.get(name) ?? -Infinity) >= S.gapMs);
    this.wanted.clear();
    for (const [name] of due) this.playedAt.set(name, nowMs);
    return due;
  }
}

/** The game's sound. It costs nothing until the first touch, and nothing at all while it's off. */
export class Mixer {
  private readonly queue = new Queue();
  private gear: { ctx: AudioContext; out: AudioNode; noise: AudioBuffer; sea: GainNode } | null = null;
  private flooded = false;
  private paused = false;

  constructor(private off: boolean) {}

  get isOff(): boolean {
    return this.off;
  }

  setOff(off: boolean): void {
    this.off = off;
    this.settle();
  }

  /** Browsers refuse to make a sound until you've touched the page, so this is called on every touch. */
  wake(): void {
    if (!this.off) this.gear ??= setUp();
    this.settle();
  }

  /** Hold everything, sea included, while the game is paused or out of sight. */
  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    this.settle();
  }

  play(name: SoundName, placed: Placed | null = null): void {
    this.queue.ask(name, placed);
  }

  setFlooded(flooded: boolean): void {
    if (flooded === this.flooded) return;
    this.flooded = flooded;
    this.settle();
  }

  /** Once a frame. */
  update(nowMs: number): void {
    const due = this.queue.take(nowMs);
    if (!this.gear || this.gear.ctx.state !== 'running') return;
    const { ctx, out, noise } = this.gear;
    for (const [name, placed] of due) {
      if (!placed) {
        strike(ctx, out, noise, SOUNDS[name]);
        continue;
      }
      const spot = new StereoPannerNode(ctx, { pan: placed.pan });
      spot.connect(new GainNode(ctx, { gain: placed.volume })).connect(out);
      strike(ctx, spot, noise, SOUNDS[name], 1 + (Math.random() - 0.5) * S.waver);
    }
  }

  private settle(): void {
    if (!this.gear) return;
    const { ctx, sea } = this.gear;
    const quiet = this.off || this.paused;
    if (quiet && ctx.state === 'running') void ctx.suspend();
    if (!quiet && ctx.state !== 'running') void ctx.resume();
    sea.gain.setTargetAtTime(this.flooded ? S.sea : 0, ctx.currentTime, 1);
  }
}

function setUp() {
  const ctx = new AudioContext();
  // A big fight is far louder than one gun. This holds it down so it can't crackle.
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -16, knee: 12, ratio: 10, attack: 0.003, release: 0.2 });
  const out = new GainNode(ctx, { gain: S.level });
  out.connect(limiter).connect(ctx.destination);
  const noise = hiss(ctx);
  return { ctx, out, noise, sea: waves(ctx, out, noise) };
}
