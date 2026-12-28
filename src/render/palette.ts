/** Wet silt and signal-flag colours. Crews differ in hue and are both much darker than the ground. */
export const PALETTE = {
  ground: '#cdbba6',
  damp: '#bfab95',
  salt: '#dccdba',
  ripple: '#ae9983',
  trench: '#2d3f45',
  shelf: '#8f7c69',
  ink: '#1f2430',
  cream: '#fbf4e6',
  shadow: 'rgba(31, 36, 48, 0.2)',
  crews: [
    { hull: '#e0452b', deck: '#fbf4e6', dark: '#8f2415' },
    { hull: '#34408f', deck: '#e8ecff', dark: '#1d2560' },
  ],
} as const;

export type Crew = (typeof PALETTE.crews)[number];
