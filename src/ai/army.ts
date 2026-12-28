import { CONFIG } from '../config';
import { power } from '../sim/buildings';
import { gapTo, middleOf } from '../sim/footprint';
import type { Building, Command, Point, Unit } from '../sim/world';
import { workplace } from './economy';
import type { Mission, Rival } from './rival';
import {
  apart, centreOf, doorstep, isGround, might, mightOf, nearestShelter, nearestTo, onLowGround, tripTime, underGun,
  type Scene,
} from './sight';

// The half of its attention that runs the army.

const R = CONFIG.rival;

const idsOf = (units: readonly Unit[]) => units.map(({ id }) => id);
const attack = ({ player }: Scene, units: readonly Unit[], target: Unit | Building): Command => ({
  kind: 'attack', player, unitIds: idsOf(units), targetId: target.id,
});
const move = ({ player }: Scene, units: readonly Unit[], { x, y }: Point): Command => ({
  kind: 'move', player, unitIds: idsOf(units), x, y,
});
/** On its way to where it was told, not going back to its post after a chase. */
const isMoving = ({ order }: Unit) => order?.kind === 'move' && !order.returning;

/** When the warning sounds, slow units out on the flats make for the nearest high ground. Before anything else. */
export function escapeTide(scene: Scene): Command | null {
  const { world: { map }, tide, fighters } = scene;
  if (tide.phase === 'dry') return null;
  const caught = fighters.filter(
    (unit) => isGround(unit) && onLowGround(map, unit) && !(unit.order?.kind === 'move' && !onLowGround(map, unit.order)),
  );
  const [first] = caught;
  const shelter = first && nearestShelter(map, first);
  return shelter ? move(scene, caught.filter((unit) => apart(unit, first) < 8), shelter) : null;
}

export function leadArmy(rival: Rival, scene: Scene): Command | null {
  rival.mission = review(rival, scene);
  return defend(rival, scene) ?? pressOn(rival, scene) ?? takePost(rival, scene);
}

const partyOf = ({ mission }: Rival, { fighters }: Scene) => fighters.filter(({ id }) => mission?.party.includes(id));
const guardsOf = ({ mission }: Rival, { fighters }: Scene) => fighters.filter(({ id }) => !mission?.party.includes(id));

/** Their fighters close enough to our buildings or our Haulers to be trouble. */
function intruders({ world, player, foes, haulers }: Scene): Unit[] {
  const ours = world.buildings.filter(({ owner }) => owner === player);
  return foes.filter(
    (foe) => ours.some((building) => gapTo(building, foe) < R.guardRange) || haulers.some((hauler) => apart(hauler, foe) < 5),
  );
}

// --- Guarding ----------------------------------------------------------------------------------

/** Guards who aren't already fighting go for the nearest intruder, as many as it takes. */
function defend(rival: Rival, scene: Scene): Command | null {
  const trouble = intruders(scene);
  if (trouble.length === 0) return null;
  const guards = guardsOf(rival, scene);
  const free = guards.filter((unit) => unit.order?.kind !== 'attack' && unit.targetId === null);
  if (free.length === 0) return null;
  const at = centreOf(free);
  const target = nearestTo(trouble, (foe) => apart(foe, at))!;
  // Outnumbered out in the open is a lost fight: stay by the Base and make them come to its gun.
  const behind = scene.foes.filter((foe) => apart(foe, target) < 12);
  if (!underGun(scene.base, target) && mightOf(guards) < mightOf(behind) * R.holdOdds) return null;
  const able = free.filter((unit) => tripTime(scene, unit, target) < Infinity).sort((a, b) => apart(a, target) - apart(b, target));
  // One Skimmer isn't worth emptying the Base for.
  const enough = able.filter((_, i) => mightOf(able.slice(0, i)) < mightOf(behind) * R.overkill);
  return enough.length > 0 ? attack(scene, enough, target) : null;
}

/** Send guards back to where they should be standing. */
function takePost(rival: Rival, scene: Scene): Command | null {
  const { home, front } = postsFor(rival, scene);
  const trouble = idsOf(intruders(scene));
  // Anyone chasing a raider who has left is called off, or one Skimmer could lead the whole army into your guns.
  const idle = guardsOf(rival, scene).filter(({ order, targetId }) =>
    order?.kind === 'attack' ? !trouble.includes(order.targetId) : targetId === null && (order?.kind !== 'move' || order.returning),
  );
  const astray = (units: Unit[], post: Point) =>
    units.filter((unit) => apart(unit, post) > R.postRange && tripTime(scene, unit, post) < Infinity);
  // Skimmers lose any stand-up fight, so they stay on the doorstep until there's a raid.
  const [slow, fast] = [idle.filter(isGround), idle.filter((unit) => !isGround(unit))];
  const forward = front ? astray(slow, front) : [];
  // Nobody walks to the front alone: they'd be picked off one at a time.
  if (front && forward.length >= R.marchTogether) return move(scene, forward, front);
  const atFront = (unit: Unit) => front !== null && apart(unit, front) <= R.postRange;
  const strays = [...astray(slow.filter((unit) => !atFront(unit)), home), ...astray(fast, home)];
  return strays.length > 0 ? move(scene, strays, home) : null;
}

/** The doorstep, and a place in front of the Haulers if the crew is out in the open and the guards can hold it. */
function postsFor(rival: Rival, scene: Scene): { home: Point; front: Point | null } {
  const { world, base, theirBase, foes, tide } = scene;
  const home = doorstep(scene);
  const wreck = workplace(scene);
  if (!wreck) return { home, front: null };
  const at = middleOf(wreck);
  const enemy = middleOf(theirBase);
  const far = apart(at, enemy);
  const front = { x: at.x + ((enemy.x - at.x) / far) * 3, y: at.y + ((enemy.y - at.y) / far) * 3 };
  if (underGun(base, at) || (tide.phase !== 'dry' && onLowGround(world.map, front))) return { home, front: null };
  // Count everyone they could bring, not only who's there now: the whole map is in plain sight. Going out takes
  // better odds than staying out, or it would march to and fro every time somebody finished a unit.
  const slow = guardsOf(rival, scene).filter(isGround);
  const out = slow.filter((unit) => apart(unit, front) <= R.postRange).length > slow.length / 2;
  const canHold = mightOf(slow) >= mightOf(foes) * (out ? R.frontOdds.stay : R.frontOdds.go);
  return { home, front: canHold ? front : null };
}

// --- Missions ----------------------------------------------------------------------------------

/** Is the mission still a good idea? With none under way, is it time for one? */
function review(rival: Rival, scene: Scene): Mission | null {
  const { mission } = rival;
  const { base, theirBase, theirHaulers, foes } = scene;
  const party = partyOf(rival, scene);
  if (!mission || party.length === 0) return choose(rival, scene);
  const at = centreOf(party);
  if (mission.kind === 'retreat') {
    const home = doorstep(scene);
    return party.every((unit) => apart(unit, home) < R.postRange * 2) ? null : mission;
  }
  const retreat: Mission = { ...mission, kind: 'retreat' };
  const strength = mightOf(party);
  const danger = mightOf(foes.filter((foe) => apart(foe, at) < 10)) + (underGun(theirBase, at) ? might(theirBase) : 0);
  if (mission.kind === 'raid') {
    const taken = (mission.quarry ?? []).filter((id) => !theirHaulers.some((hauler) => hauler.id === id)).length;
    if (danger < strength && taken < R.raidToll && prey(scene, party, 1).length > 0) return mission;
    rival.raidAfter = scene.world.tick + R.raidRestSeconds * CONFIG.sim.ticksPerSecond;
    return retreat;
  }
  // Come back if home is about to fall and they aren't nearly there.
  const home = mightOf(intruders(scene)) > mightOf(guardsOf(rival, scene)) + might(base) / 2;
  if (home && apart(at, middleOf(base)) < apart(at, middleOf(theirBase))) return retreat;
  return danger > 0 && strength < danger * R.giveUp ? retreat : mission;
}

function choose(rival: Rival, scene: Scene): Mission | null {
  const { world, base, theirBase, fighters, foes, theirHaulers, seconds, tide } = scene;
  if (fighters.length === 0 || intruders(scene).length > 0) return null;
  // Nobody leaves while a good part of an army is on its way here.
  const coming = foes.filter((foe) => apart(foe, middleOf(base)) < apart(foe, middleOf(theirBase)));
  if (mightOf(coming) > mightOf(fighters) * R.stayHome) return null;
  // Each wave can be bigger than the last. Whoever is standing nearest the rest goes; the others stay to guard.
  const most = R.wave.first + Math.max(0, (seconds - R.firstAttackSeconds) / 60) * R.wave.perMinute;
  const middle = centreOf(fighters);
  const wave = [...fighters].sort((a, b) => apart(a, middle) - apart(b, middle)).slice(0, Math.floor(most));
  const strong = mightOf(wave) >= nerveOf(rival, scene) * (mightOf(foes) + might(theirBase));
  const ready = seconds >= R.firstAttackSeconds && world.tick >= rival.attackAfter && wave.filter(isGround).length >= R.marchTogether;
  if (ready && strong && wave.every((unit) => tripTime(scene, unit, theirBase) < Infinity)) {
    // The next one has to wait until the sea has been and gone again.
    const { cycleSeconds, floodSeconds } = CONFIG.tide;
    const wait = tide.secondsLeft + (tide.phase === 'flood' ? cycleSeconds : floodSeconds);
    rival.attackAfter = world.tick + wait * CONFIG.sim.ticksPerSecond;
    return { kind: 'attack', party: idsOf(wave) };
  }
  if (world.tick < rival.raidAfter) return null;
  // Skimmers if they can manage it alone, since they get there first and the sea can't stop them. If not, a full wave.
  const fast = fighters.filter(({ type, hp }) => type === 'skimmer' && hp > CONFIG.units.skimmer.hp / 2);
  // It only sets out for Haulers at work on a wreck, who'll still be about when it gets there.
  const atWork = ({ x, y }: Unit) => world.wrecks.some((wreck) => gapTo(wreck, { x, y }) < 2);
  for (const party of [fast, wave]) {
    const target = party.length >= R.raidParty && prey(scene, party, R.raidOdds).find(atWork);
    if (target && party.every((unit) => tripTime(scene, unit, target) < Infinity)) {
      return { kind: 'raid', party: idsOf(party), quarry: idsOf(theirHaulers) };
    }
  }
  return null;
}

/**
 * How strong it wants to be, next to you and your Base's gun together, before it attacks. It gets bolder as the
 * scrap runs out, and when it has no room for more units: from there, waiting gains nothing.
 */
function nerveOf({ patience }: Rival, { world, player }: Scene): number {
  const { eager, patient, atWorst } = R.nerve;
  const found = world.wrecks.reduce((sum, { kind }) => sum + CONFIG.wrecks[kind].scrap, 0);
  const left = world.wrecks.reduce((sum, { scrap }) => sum + scrap, 0) / found;
  const full = power(world, player).running >= CONFIG.economy.maxPower;
  return (eager + (patient - eager) * patience) * (full ? atWorst : atWorst + (1 - atWorst) * left);
}

/** Haulers with next to nobody looking after them, starting with the one furthest from its Base's gun. */
function prey({ foes, theirBase, theirHaulers }: Scene, party: readonly Unit[], odds: number): Unit[] {
  const strength = mightOf(party);
  // Skimmers are gone again before help comes from far. Slow units aren't.
  const reach = party.some(isGround) ? 16 : 8;
  return theirHaulers
    .filter(
      (hauler) => !underGun(theirBase, hauler) && mightOf(foes.filter((foe) => apart(foe, hauler) < reach)) * odds < strength,
    )
    .sort((a, b) => gapTo(theirBase, b) - gapTo(theirBase, a));
}

/** The next order for whoever is away on the mission. */
function pressOn(rival: Rival, scene: Scene): Command | null {
  const { mission } = rival;
  if (!mission) return null;
  const party = partyOf(rival, scene);
  if (mission.kind === 'retreat') {
    const home = doorstep(scene);
    const away = party.filter((unit) => !isMoving(unit) && apart(unit, home) > R.postRange && tripTime(scene, unit, home) < Infinity);
    return away.length > 0 ? move(scene, away, home) : null;
  }
  const targets = mission.kind === 'raid' ? prey(scene, party, 1) : nextBuildings(scene, party);
  const [target] = targets;
  // Raiders don't follow a Hauler that makes it home: they turn on one that hasn't.
  const loose = party.filter(({ order }) => order?.kind !== 'attack' || !targets.some(({ id }) => id === order.targetId));
  if (!target || loose.length === 0) return null;
  // Skimmers wait for the slow ones to get nearly there, so everyone arrives together.
  const trip = (unit: Unit) => tripTime(scene, unit, target);
  const pace = Math.max(0, ...party.filter(isGround).map(trip));
  const time = loose.some((unit) => !isGround(unit) && trip(unit) >= pace - 1);
  const due = loose.filter((unit) => (isGround(unit) || time) && trip(unit) < Infinity);
  return due.length > 0 ? attack(scene, due, target) : null;
}

/** Whatever of theirs is nearest first: it's in the way, and it makes their army. */
function nextBuildings({ world, player }: Scene, party: readonly Unit[]): Building[] {
  const at = centreOf(party);
  return world.buildings.filter(({ owner }) => owner !== player).sort((a, b) => gapTo(a, at) - gapTo(b, at));
}
