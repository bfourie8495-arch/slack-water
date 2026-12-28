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
    hauler: {
      radius: 0.5, // size of the body, in tiles
      speed: 2.4, // tiles a second
      mass: 2, // heavier units shove lighter ones aside
      turnRate: 7, // radians a second
      hp: 90,
      skims: false, // true: at home on water, and crosses silt when it floods
      braces: false, // true: enemies can't push it while it stands still
      sight: 0, // how far away an idle unit notices enemies
      leash: 0, // how far an idle unit will go from its post to fight. 0 holds the exact spot
      weapon: null,
    },
    skimmer: {
      radius: 0.4,
      speed: 4.2,
      mass: 1,
      turnRate: 12,
      hp: 80,
      skims: true,
      braces: false,
      sight: 7,
      leash: 9,
      weapon: { damage: 5, range: 1.6, minRange: 0, reload: 0.5, setUp: 0, shell: null },
    },
    lobber: {
      radius: 0.52,
      speed: 1.7,
      mass: 2.5,
      turnRate: 5,
      hp: 70,
      skims: false,
      braces: false,
      sight: 9,
      leash: 5,
      weapon: {
        damage: 22,
        range: 8.5,
        minRange: 4, // can't hit anything closer than this: must exceed a Skimmer's range
        reload: 2.4,
        setUp: 0.7, // must stand still this long before firing
        shell: { speed: 7, blast: 1 }, // lands where the target was, so moving units can dodge
      },
    },
    bulwark: {
      radius: 0.64,
      speed: 1.9,
      mass: 6,
      turnRate: 5,
      hp: 340,
      skims: false,
      braces: true,
      sight: 6,
      leash: 0,
      weapon: { damage: 15, range: 0.9, minRange: 0, reload: 0.8, setUp: 0, shell: null },
    },
  },

  combat: {
    /** After a chase, an idle unit goes back if it is further than this from its post. */
    postSlack: 1,
  },

  tide: {
    firstFloodSeconds: 90,
    cycleSeconds: 180,
    floodSeconds: 45,
    warningSeconds: 20,
    /** Water is seen creeping in before it bites, and lingers a little after it is safe. */
    creepSeconds: 3,
    /** Share of full health lost each second by units caught in the water. */
    drownPerSecond: 0.04,
    wadeSpeed: 0.45,
    /** A Skimmer left on silt when the water goes can still crawl off it. */
    mireSpeed: 0.3,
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

  /** Milestone 2 only: what each side starts with, and the size of the 60-unit stress test. */
  battle: {
    small: { bulwark: 4, lobber: 4, skimmer: 6 },
    large: { bulwark: 8, lobber: 8, skimmer: 14 },
    /** The other crew waits this long before setting off. */
    graceSeconds: 10,
    /** Stand-in for the economy: both sides get the same reinforcements at these times. */
    wave: { bulwark: 1, lobber: 1, skimmer: 2 },
    waveSeconds: [45, 80, 125, 170, 215, 260],
  },
} as const;

export type UnitType = keyof typeof CONFIG.units;
export const UNIT_TYPES = Object.keys(CONFIG.units) as UnitType[];
