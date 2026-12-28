import { CONFIG } from '../config';

/** What the player meant, once we can tell. Positions are CSS pixels, times are milliseconds. */
export type Intent =
  | { kind: 'tap'; x: number; y: number; t: number }
  /** Where the finger first landed, not where the drag was recognised. */
  | { kind: 'panStart'; x: number; y: number }
  | { kind: 'pan'; dx: number; dy: number }
  | { kind: 'panEnd'; vx: number; vy: number }
  | { kind: 'pinch'; x: number; y: number; dx: number; dy: number; scale: number }
  | { kind: 'boxArmed' }
  | { kind: 'boxMove'; box: Box }
  | { kind: 'boxEnd'; box: Box }
  | { kind: 'boxCancel' };

export interface Box {
  startX: number;
  startY: number;
  x: number;
  y: number;
}

interface Finger {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  startT: number;
  moved: boolean;
  /** False for two fingers that landed together: that was a pinch, even if they lift without moving. */
  canTap: boolean;
}

/**
 * press  finger down, could still become anything
 * armed  held long enough: a drag now draws a box
 * rest   a thumb parked on the glass while the other hand worked: it may pan, but lifting it does nothing
 */
type Mode = 'idle' | 'press' | 'armed' | 'box' | 'pan' | 'pinch' | 'rest';

const C = CONFIG.controls;

/**
 * Turns raw finger events into intents. No DOM and no clock: the caller passes times in,
 * so tests can replay any gesture exactly.
 */
export class Gestures {
  private mode: Mode = 'idle';
  private first: Finger | null = null;
  private second: Finger | null = null;
  private trail: { x: number; y: number; t: number }[] = [];

  constructor(private readonly emit: (intent: Intent) => void) {}

  /** How far through the long-press the finger is, for drawing the ring. Null when not holding. */
  hold(t: number): { x: number; y: number; progress: number } | null {
    if (!this.first || (this.mode !== 'press' && this.mode !== 'armed') || this.second) return null;
    const held = t - this.first.startT;
    if (held < C.holdHintMs) return null;
    const progress = Math.min(1, (held - C.holdHintMs) / (C.longPressMs - C.holdHintMs));
    return { x: this.first.startX, y: this.first.startY, progress };
  }

  down(id: number, x: number, y: number, t: number): void {
    const finger: Finger = { id, x, y, startX: x, startY: y, startT: t, moved: false, canTap: true };
    if (!this.first) {
      this.first = finger;
      this.mode = 'press';
    } else if (!this.second && this.mode !== 'box' && this.mode !== 'armed') {
      this.second = finger;
      if (t - this.first.startT <= C.pinchLandingMs) this.first.canTap = finger.canTap = false;
    }
    // A third finger, or a stray palm while drawing a box, is ignored.
  }

  move(id: number, x: number, y: number, t: number): void {
    const finger = this.find(id);
    if (!finger) return;
    const before = this.mode === 'pinch' ? this.span() : null;
    const dx = x - finger.x;
    const dy = y - finger.y;
    finger.x = x;
    finger.y = y;
    if (Math.hypot(x - finger.startX, y - finger.startY) > C.slopPx) finger.moved = true;

    if (before) {
      const after = this.span();
      this.emit({
        kind: 'pinch',
        x: after.x,
        y: after.y,
        dx: after.x - before.x,
        dy: after.y - before.y,
        scale: after.distance / before.distance,
      });
      return;
    }

    if (this.second) {
      // Two fingers landing together is a pinch as soon as either moves. If the first was already
      // panning, the second must move or linger: a quick touch is the other thumb tapping.
      const bothFresh = this.mode === 'press' || this.mode === 'rest';
      if (this.second.moved || (bothFresh && finger.moved)) {
        this.startPinch();
        return;
      }
    }

    if (finger !== this.first) return;
    if (this.mode === 'armed' && finger.moved) this.mode = 'box';
    if (this.mode === 'box') {
      this.emit({ kind: 'boxMove', box: this.box(finger) });
    } else if (this.mode === 'pan') {
      this.emit({ kind: 'pan', dx, dy });
      this.remember(finger, t);
    } else if ((this.mode === 'press' || this.mode === 'rest') && finger.moved) {
      this.startPan(finger, t);
    }
  }

  up(id: number, x: number, y: number, t: number): void {
    this.move(id, x, y, t);
    const finger = this.find(id);
    if (!finger) return;
    const held = t - finger.startT;

    if (finger === this.second) {
      this.second = null;
      if (this.mode === 'pinch') {
        this.startPan(this.first!, t);
      } else {
        if (finger.canTap && !finger.moved && held <= C.slowTapMs) this.emit({ kind: 'tap', x: finger.startX, y: finger.startY, t });
        if (this.mode === 'press') this.mode = 'rest';
      }
      return;
    }

    const mode = this.mode;
    this.first = this.second;
    this.second = null;
    this.mode = !this.first ? 'idle' : this.first.canTap ? 'press' : 'rest';

    if (mode === 'press' || mode === 'armed') {
      if (mode === 'armed') this.emit({ kind: 'boxCancel' });
      if (finger.canTap && held <= C.slowTapMs) this.emit({ kind: 'tap', x: finger.startX, y: finger.startY, t });
    } else if (mode === 'box') {
      this.emit({ kind: 'boxEnd', box: this.box(finger) });
    } else if (mode === 'pan') {
      this.emit({ kind: 'panEnd', ...this.velocity(finger, t) });
    } else if (mode === 'pinch' && this.first) {
      this.startPan(this.first, t);
    }
  }

  /** The browser took the touch away (notification shade, system gesture). Never act on it. */
  cancel(id: number): void {
    if (!this.find(id)) return;
    if (this.mode === 'box' || this.mode === 'armed') this.emit({ kind: 'boxCancel' });
    if (this.mode === 'pan') this.emit({ kind: 'panEnd', vx: 0, vy: 0 });
    this.first = this.second = null;
    this.mode = 'idle';
  }

  /** Call every frame. Some gestures are defined by nothing happening. */
  tick(t: number): void {
    if (this.second) {
      if (this.mode === 'pan' && t - this.second.startT > C.secondFingerTapMs) this.startPinch();
    } else if (this.mode === 'press' && t - this.first!.startT >= C.longPressMs) {
      this.mode = 'armed';
      this.emit({ kind: 'boxArmed' });
    }
  }

  private find(id: number): Finger | null {
    if (this.first?.id === id) return this.first;
    if (this.second?.id === id) return this.second;
    return null;
  }

  private startPan(finger: Finger, t: number): void {
    this.mode = 'pan';
    this.trail = [];
    this.remember(finger, t);
    this.emit({ kind: 'panStart', x: finger.startX, y: finger.startY });
  }

  private startPinch(): void {
    if (this.mode === 'pan') this.emit({ kind: 'panEnd', vx: 0, vy: 0 });
    this.mode = 'pinch';
  }

  private span(): { x: number; y: number; distance: number } {
    const a = this.first!;
    const b = this.second!;
    // The floor stops fingers that nearly touch from causing a wild jump in zoom.
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(30, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  private box(finger: Finger): Box {
    return { startX: finger.startX, startY: finger.startY, x: finger.x, y: finger.y };
  }

  private remember(finger: Finger, t: number): void {
    this.trail.push({ x: finger.x, y: finger.y, t });
    while (this.trail.length > 2 && t - this.trail[0]!.t > 80) this.trail.shift();
  }

  /** Speed over the last moments of the drag. A finger that paused before lifting has none. */
  private velocity(finger: Finger, t: number): { vx: number; vy: number } {
    const recent = this.trail.find((point) => t - point.t <= 80);
    if (!recent || t - recent.t < 8) return { vx: 0, vy: 0 };
    return { vx: (finger.x - recent.x) / (t - recent.t), vy: (finger.y - recent.y) / (t - recent.t) };
  }
}
