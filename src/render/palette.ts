/** Wet silt, dry sand and signal flags. Crews differ in hue, and both are far darker than the ground. */
export const PALETTE = {
  trench: '#2d3f45',
  low: '#b59f89',
  lowMark: '#9c8671',
  high: '#dfceb4',
  highMark: '#cfbb9d',
  shelf: '#947d66',
  silt: '#7d6a69',
  siltMark: '#695756',
  rock: '#5b6170',
  rockTop: '#7d8495',
  water: '#2f8a99',
  foam: '#e6f4f1',
  ink: '#1f2430',
  cream: '#fbf4e6',
  alarm: '#ffb42e',
  // One hue for scrap wherever it is: in a wreck, on a Hauler, in the count at the top.
  scrap: '#c06a32',
  scrapDark: '#5a3423',
  scrapLight: '#e39a5c',
  shadow: 'rgba(31, 36, 48, 0.22)',
  crews: [
    { hull: '#e0452b', deck: '#fbf4e6', dark: '#8f2415' },
    { hull: '#34408f', deck: '#dfe4ff', dark: '#1d2560' },
  ],
} as const;

export type Crew = (typeof PALETTE.crews)[number];
