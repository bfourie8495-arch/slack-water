/** One strand of a sound: a tone, or a rush of noise through a filter. It slides in pitch as it fades. */
export interface Strand {
  /** The shape of a tone. Left out, it's noise. */
  wave?: 'sine' | 'triangle' | 'square' | 'sawtooth';
  /** Pitch at the start, and at the end if it slides. For noise, how bright it is. In hertz. */
  from: number;
  to?: number;
  /** Seconds. `at` is how long after the start of the sound this strand comes in. */
  lasts: number;
  at?: number;
  /** Seconds to reach full loudness. A knock is quick, a wave is slow. */
  rise?: number;
  /** From 0 to 1. */
  loud: number;
}

/** A short run of notes, evenly spaced. */
const notes = (pitches: readonly number[], every: number, strand: Omit<Strand, 'from' | 'at'>): Strand[] =>
  pitches.map((from, i) => ({ ...strand, from, at: i * every }));

/** A struck bell: the overtones are deliberately not in tune with each other. */
const bell = (pitch: number, at: number, loud: number): Strand[] =>
  [1, 2.02, 2.76, 4.1].map((overtone, i) => ({
    wave: 'sine', from: pitch * overtone, at, lasts: 1.6 / (1 + i * 0.7), loud: loud / (1 + i * 0.6),
  }));

/**
 * Every sound in the game, as data. Phone speakers can't make much below 400 Hz, so anything meant to feel heavy
 * also has a strand above that.
 */
export const SOUNDS = {
  // Each weapon has its own voice, so you can follow a fight by ear.
  skimmer: [{ wave: 'square', from: 1250, to: 560, lasts: 0.055, loud: 0.12 }],
  bulwark: [
    { from: 2400, to: 500, lasts: 0.08, loud: 0.42 },
    { wave: 'triangle', from: 420, to: 130, lasts: 0.13, loud: 0.42 },
  ],
  base: [
    { wave: 'square', from: 620, to: 190, lasts: 0.09, loud: 0.13 },
    { from: 3000, to: 700, lasts: 0.05, loud: 0.22 },
  ],
  lob: [
    { wave: 'triangle', from: 520, to: 140, lasts: 0.2, loud: 0.42 },
    { from: 1400, to: 300, lasts: 0.14, loud: 0.26 },
  ],
  blast: [
    { from: 2600, to: 130, lasts: 0.45, loud: 0.7 },
    { wave: 'sine', from: 150, to: 45, lasts: 0.35, loud: 0.6 },
  ],
  wrecked: [
    { from: 4200, to: 260, lasts: 0.34, loud: 0.5 },
    { wave: 'sawtooth', from: 520, to: 90, lasts: 0.3, loud: 0.17 },
  ],
  drowned: [
    { wave: 'sine', from: 380, to: 900, lasts: 0.1, loud: 0.3 },
    { wave: 'sine', from: 320, to: 760, lasts: 0.11, at: 0.12, loud: 0.26 },
    { wave: 'sine', from: 430, to: 1050, lasts: 0.09, at: 0.26, loud: 0.2 },
  ],
  razed: [
    { from: 2200, to: 70, lasts: 1.3, loud: 0.8 },
    { wave: 'sine', from: 110, to: 32, lasts: 1.1, loud: 0.7 },
    { from: 4200, to: 400, lasts: 0.6, at: 0.2, loud: 0.35 },
  ],

  // Work going well.
  banked: notes([1568, 2093], 0.05, { wave: 'triangle', lasts: 0.09, loud: 0.09 }),
  made: notes([523, 784], 0.08, { wave: 'triangle', lasts: 0.16, loud: 0.22 }),
  built: [
    ...notes([523, 659, 784], 0.09, { wave: 'triangle', lasts: 0.22, loud: 0.24 }),
    { from: 3200, to: 900, lasts: 0.07, loud: 0.2 },
  ],

  // The sea.
  warning: [...bell(587, 0, 0.2), ...bell(587, 0.7, 0.2), ...bell(587, 1.4, 0.2)],
  flood: [
    { from: 500, to: 2600, lasts: 3.6, rise: 1.7, loud: 0.42 },
    { from: 250, to: 700, lasts: 4.4, rise: 2.2, loud: 0.5 },
  ],
  ebb: [{ from: 2000, to: 300, lasts: 3.2, rise: 0.5, loud: 0.3 }],
  washedUp: notes([1175, 988, 1319], 0.13, { wave: 'sine', lasts: 0.4, loud: 0.14 }),

  // Answers to your fingers. Short and quiet, because you'll hear them hundreds of times.
  pick: [{ wave: 'sine', from: 990, lasts: 0.04, loud: 0.14 }],
  send: [{ wave: 'triangle', from: 494, to: 659, lasts: 0.07, loud: 0.2 }],
  charge: [{ wave: 'triangle', from: 659, to: 440, lasts: 0.1, loud: 0.26 }],
  buy: notes([659, 880], 0.045, { wave: 'triangle', lasts: 0.07, loud: 0.18 }),
  undo: notes([880, 659], 0.045, { wave: 'triangle', lasts: 0.07, loud: 0.18 }),
  refuse: notes([247, 208], 0.09, { wave: 'square', lasts: 0.09, loud: 0.1 }),

  alarm: notes([784, 587, 784, 587], 0.13, { wave: 'square', lasts: 0.13, loud: 0.13 }),
  won: notes([392, 523, 659, 784, 1047], 0.14, { wave: 'triangle', lasts: 0.55, loud: 0.3 }),
  lost: notes([523, 466, 392, 294], 0.24, { wave: 'triangle', lasts: 0.6, loud: 0.3 }),
} as const satisfies Record<string, readonly Strand[]>;

export type SoundName = keyof typeof SOUNDS;
