// Every stat and timing in the game lives here.
// Units of measure: distance = tiles, time = seconds, screen = CSS pixels.
// Names say so where it isn't obvious (…Ms = milliseconds, …Px = pixels).

export const CONFIG = {
  sim: {
    ticksPerSecond: 20,
    /** After a stall (tab hidden, phone call) skip time rather than fast-forwarding it. */
    maxCatchUpTicks: 5,
    seed: 20261228,
  },

  map: { width: 64, height: 40 },

  units: {
    //         collision   tiles/s     heavier units    how fast the body
    //         radius                  shove lighter    turns (radians/s)
    hauler: { radius: 0.5, speed: 2.4, mass: 2, turnRate: 7 },
    skimmer: { radius: 0.4, speed: 4.2, mass: 1, turnRate: 12 },
    lobber: { radius: 0.52, speed: 1.7, mass: 2.5, turnRate: 5 },
    bulwark: { radius: 0.64, speed: 1.9, mass: 6, turnRate: 5 },
  },

  movement: {
    /** Close enough to call it arrived. */
    arriveDistance: 0.06,
    /** Gap between neighbours when a group stops. */
    formationGap: 0.16,
    /** Crowded out of its spot for this long, a unit settles where it is. */
    patienceSeconds: 0.8,
    /** ...but only if it is already this close. Further out it keeps trying. */
    settleDistance: 2.5,
    /** Contact pushes are twisted by this angle, so units meeting head-on slide past. */
    sidestepRadians: 0.5,
  },

  controls: {
    /** Smallest touch target, across. Small units get an invisible halo this big. */
    touchTargetPx: 44,
    /** How far a finger may wobble before a tap becomes a drag. */
    slopPx: 12,
    /** Hold still this long to start a box-select. */
    longPressMs: 280,
    /** The hold ring appears after this, so quick taps don't flash it. */
    holdHintMs: 110,
    /** A hold released without dragging still counts as a tap, up to this long. */
    slowTapMs: 600,
    /** While one thumb pans, a second finger down for less than this is a tap, not a pinch. */
    secondFingerTapMs: 200,
    /** Two fingers landing within this of each other are always a pinch, never two taps. */
    pinchLandingMs: 80,
    doubleTapMs: 350,
    doubleTapPx: 44,
    /** Extra reach around a unit that is already selected (see DECISIONS.md, "Tap near your own units"). */
    selectedReachPx: 4,
    /** Flick-to-glide: time for the glide to lose about two thirds of its speed. */
    glideMs: 180,
    glideMinPxPerMs: 0.25,
  },

  camera: {
    // Pixels per tile.
    minZoom: 16,
    startZoom: 34,
    maxZoom: 80,
    /** How far past the map edge you can pan, as a share of the screen, so edge units clear your thumbs. */
    overscroll: 0.3,
  },

  render: {
    /** Above 2 the extra pixels cost frames and are hard to see. */
    maxPixelRatio: 2,
    markerMs: 450,
  },

  /** Milestone 1 only: crew sizes the test button switches between. */
  trial: { small: 20, large: 60 },
} as const;

export type UnitType = keyof typeof CONFIG.units;
export const UNIT_TYPES = Object.keys(CONFIG.units) as UnitType[];
