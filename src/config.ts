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
      cost: 50, // scrap
      buildSeconds: 8,
      madeBy: 'base',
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
      cost: 60,
      buildSeconds: 9,
      madeBy: 'workshop',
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
      cost: 100,
      buildSeconds: 14,
      madeBy: 'workshop',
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
        damage: 36, // at 22, spending the same on nothing but Bulwarks beat every mixed army (there's a test)
        range: 8.5,
        minRange: 4, // can't hit anything closer than this: must exceed a Skimmer's range
        reload: 2.4,
        setUp: 0.7, // must stand still this long before firing
        shell: { speed: 7, blast: 1 }, // lands where the target was, so moving units can dodge
      },
    },
    bulwark: {
      cost: 110,
      buildSeconds: 15,
      madeBy: 'workshop',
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

  buildings: {
    // `size` is the length of each side in tiles. `power` is how many units it can keep running.
    base: {
      size: 4,
      hp: 5000,
      cost: 0,
      buildSeconds: 0,
      power: 10,
      // Sees off a raider or two while you're busy elsewhere, but not an army. Lobbers outrange it.
      weapon: { damage: 12, range: 6.5, reload: 0.6 },
    },
    workshop: { size: 3, hp: 1200, cost: 150, buildSeconds: 20, power: 0, weapon: null },
    generator: { size: 2, hp: 600, cost: 100, buildSeconds: 15, power: 10, weapon: null },
  },

  /**
   * `load` is what one Hauler carries home. The trips get longer too, so what matters is scrap per Hauler per
   * minute, floods included: home 63, causeway 74, basin 88 and island 85. While it's dry the last two pay about
   * 120. Leaving safety has to be worth it (there's a test).
   * `washUp` is what each flood leaves behind there, up to what it started with. Without it both sides could run
   * out of scrap with neither able to win.
   */
  wrecks: {
    home: { width: 3, height: 2, scrap: 1000, load: 8, washUp: 0 },
    causeway: { width: 3, height: 2, scrap: 1200, load: 20, washUp: 0 },
    basin: { width: 4, height: 2, scrap: 2000, load: 30, washUp: 0 },
    island: { width: 4, height: 2, scrap: 3000, load: 44, washUp: 1800 },
  },

  economy: {
    startScrap: 300,
    loadSeconds: 4,
    /** However many Generators you have. 30 a side keeps a match to the 60 units the game is built for. */
    maxPower: 30,
    /** Units waiting at one building. */
    queueLimit: 5,
    /** New buildings go up within this distance of one you already have. */
    buildReach: 8,
    /** Clear tiles left round every building, so the widest unit always fits and nobody can wall a base in. */
    clearance: 2,
    /** A building starts with this share of its health and gains the rest as it goes up. */
    scaffoldHp: 0.1,
  },

  combat: {
    /** After a chase, an idle unit goes back if it is further than this from its post. */
    postSlack: 1,
    /** Units sent at a building will leave their way by this much to deal with someone armed. */
    detour: 4,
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
    /** Hold a button in the build bar this long to take back the last one ordered. */
    holdToCancelMs: 450,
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
    /** How long a message stays under the tide clock. */
    noteMs: 3500,
    /** How long a warning about somewhere off screen stays up, and then how long before there can be another. */
    alarmMs: 6000,
  },

  sound: {
    /** Overall loudness. The phone's own volume buttons do the rest. */
    level: 0.8,
    /** Things this many tiles past the edge of the screen can't be heard. */
    earshot: 18,
    /** How far a sound leans to the side it comes from. 1 is all the way. */
    stereo: 0.6,
    /** The same sound again within this time is dropped, so a big fight doesn't turn to mush. */
    gapMs: 60,
    /** How much the pitch of a sound on the map varies, so the same gun twice isn't identical. */
    waver: 0.12,
    /** The waves, for as long as the tide's in. */
    sea: 0.16,
  },

  save: {
    /** It also saves whenever you leave. This is for when the phone dies. */
    everySeconds: 15,
  },

  /** The opponent. It has your rules and your prices, and only what's here holds it back. */
  rival: {
    /** It gives one order, then needs this long. Telling a whole group one thing is one order, the same as for you. */
    secondsPerOrder: 3.5,
    /** With nothing to do, it looks again this often. */
    lookSeconds: 1,
    /** No attack before this. It falls between the first two floods, once you've had time to build something. */
    firstAttackSeconds: 315,
    /** The most fighters it sends at once: this many at first, then more for every minute after that. */
    wave: { first: 7, perMinute: 1.5 },
    /** How many Haulers it wants. */
    haulers: { eager: 5, patient: 6.5 },
    /** It adds a Generator when there's room for only this many more units... */
    powerSpare: 3,
    /** ...and a second Workshop once it has this much scrap lying idle. */
    scrapSpare: 350,
    /** What its army is made of, by head. */
    army: { bulwark: 4, lobber: 3, skimmer: 3 },
    /** How strong it wants to be before attacking, as a share of your army and your Base's gun together. */
    nerve: { eager: 0.3, patient: 0.45, atWorst: 0.7 },
    /** It pulls back once it's weaker than this share of what it's facing. */
    giveUp: 0.45,
    /** It starts nothing while this share of its own strength is over on its side of the map. */
    stayHome: 0.3,
    /** Guards stand their ground in the open with at least this share of what's coming. */
    holdOdds: 1.1,
    /** Its slow units go and stand in front of its Haulers at this many times the strength of your whole army. */
    frontOdds: { go: 1.2, stay: 0.8 },
    /** Skimmers needed for a raid, and how much stronger than the Haulers' guards they must be. */
    raidParty: 3,
    raidOdds: 1.3,
    /** A raid goes home after this many Haulers: a sting, not a knockout. */
    raidToll: 2,
    /** Time between raids, so it isn't one long nuisance. */
    raidRestSeconds: 60,
    /** Slow units go forward at least this many at a time. */
    marchTogether: 3,
    /** Anyone this close to its buildings, or to a wreck it's working, is trouble. */
    guardRange: 9,
    /** Fighters of its own this close to a place can get there in time to look after it. */
    coverRange: 14,
    /** How many times a raider's strength it sends to deal with it. The rest stay at home. */
    overkill: 2.5,
    /** Guards this far from their post are sent back to it. */
    postRange: 5,
    /** Its doorstep post is this many tiles in from the edge of the high ground. */
    stepsBack: 3,
    /** Slow units don't set out across low ground unless they'll be over this many seconds before the water. */
    tideMargin: 4,
    /** It won't send Haulers across low ground with less than this to go before the warning. */
    lastTripSeconds: 20,
    /** After trouble at a wreck or on the road to it, it leaves that wreck alone for this long. */
    shunSeconds: 20,
    /** Another wreck has to pay this many times as much before the crew moves. */
    worthMoving: 1.15,
  },

  match: {
    crew: { hauler: 4, skimmer: 2, bulwark: 1 },
    /** For checking the frame rate: every unit the two sides could ever have. */
    crowd: { hauler: 6, skimmer: 10, lobber: 7, bulwark: 7 },
  },
} as const;

export type UnitType = keyof typeof CONFIG.units;
export type BuildingType = keyof typeof CONFIG.buildings;
export type WreckKind = keyof typeof CONFIG.wrecks;
export const UNIT_TYPES = Object.keys(CONFIG.units) as UnitType[];
