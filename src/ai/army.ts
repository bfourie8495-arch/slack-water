import { CONFIG } from '../config';
import { power } from '../sim/buildings';
import { CHARTS } from '../sim/charts';
import { gapTo, middleOf } from '../sim/footprint';
import { nextRandom } from '../sim/rng';
import type { Building, Command, Point, Unit } from '../sim/world';
import { workplace } from './economy';
import { planAt, type Mission, type Rival } from './rival';
import {
  apart, centreOf, doorstep, isGround, might, mightOf, nearestShelter, nearestTo, onLowGround, roadFor, tripTime, underGun,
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

/** Guards deal with whoever is bothering the Base or the Haulers: a few of them for a raider, everyone for an army. */
function defend(rival: Rival, scene: Scene): Command | null {
  const trouble = intruders(scene);
  const guards = guardsOf(rival, scene);
  if (trouble.length === 0 || guards.length === 0) return null;
  const at = centreOf(guards);
  const target = nearestTo(trouble, (foe) => apart(foe, at))!;
  const behind = scene.foes.filter((foe) => apart(foe, target) < 12);
  if (mightOf(behind) * R.overkill > mightOf(guards)) {
    // Outnumbered out in the open is a lost fight: let them come to the gun instead.
    const worthIt = isAtTheGate(scene, target) || mightOf(guards) >= mightOf(behind) * R.holdOdds;
    return worthIt ? fightAsOne(scene, guards, behind) : null;
  }
  // One Skimmer isn't worth emptying the Base for.
  const free = guards.filter((unit) => unit.order?.kind !== 'attack' && unit.targetId === null);
  const able = free.filter((unit) => tripTime(scene, unit, target) < Infinity).sort((a, b) => apart(a, target) - apart(b, target));
  const enough = able.filter((_, i) => mightOf(able.slice(0, i)) < mightOf(behind) * R.overkill);
  return enough.length > 0 ? attack(scene, enough, target) : null;
}

const isAtTheGate = ({ world, player }: Scene, foe: Unit) =>
  world.buildings.some((building) => building.owner === player && gapTo(building, foe) < R.guardRange);

/**
 * A battle. In bits it would lose to an army half its size, so the slow ones all go in together. Once they've met the
 * other side's front, the Skimmers slip past it to the Lobbers, which can't hit what's right beside them.
 */
function fightAsOne(scene: Scene, units: readonly Unit[], foes: readonly Unit[]): Command | null {
  const [slow, fast] = [units.filter(isGround), units.filter((unit) => !isGround(unit))];
  const isFighting = ({ order }: Unit) => order?.kind === 'attack' && foes.some(({ id }) => id === order.targetId);
  const loose = slow.filter((unit) => !isFighting(unit));
  const met = slow.length === 0 || slow.some((unit) => foes.some((foe) => apart(unit, foe) < R.contact));
  const at = centreOf(met && fast.length > 0 ? fast : slow);
  const byDistance = (a: Unit, b: Unit) => apart(a, at) - apart(b, at);
  // Nobody slow ever catches a Skimmer, so they go for the rest.
  const front = foes.filter(isGround).sort(byDistance);
  const charge = () => chase(scene, loose, front.length > 0 ? front : foes);
  if (!met || fast.length === 0) return charge();
  const lobbers = foes.filter(({ type }) => type === 'lobber').sort(byDistance);
  return chase(scene, fast, lobbers.length > 0 ? lobbers : [...foes].sort(byDistance)) ?? charge();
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
  // New units wait beside the Workshop until there are a few to send: every order costs it time.
  return strays.length >= R.marchTogether ? move(scene, strays, home) : null;
}

/** The doorstep, and a place in front of the Haulers if the crew is out in the open and the guards can hold it. */
function postsFor(rival: Rival, scene: Scene): { home: Point; front: Point | null } {
  const { world, base, theirBase, foes, tide } = scene;
  const guards = guardsOf(rival, scene);
  // Weaker than you, it waits on the far side of the Base, where you'd have to come past the gun to reach it. Coming
  // out again takes better odds than staying out, or it would march to and fro every time somebody finished a unit.
  const shelter = behindBase(scene);
  const hiding = guards.filter((unit) => apart(unit, shelter) <= R.postRange).length > guards.length / 2;
  const home = mightOf(guards) < mightOf(foes) * (hiding ? R.frontOdds.go : R.frontOdds.stay) ? shelter : doorstep(scene);
  const wreck = workplace(scene);
  if (!wreck) return { home, front: null };
  const at = middleOf(wreck);
  const enemy = middleOf(theirBase);
  const far = apart(at, enemy);
  const front = { x: at.x + ((enemy.x - at.x) / far) * 3, y: at.y + ((enemy.y - at.y) / far) * 3 };
  if (underGun(base, at) || (tide.phase !== 'dry' && onLowGround(world.map, front))) return { home, front: null };
  // Count everyone they could bring, not only who's there now: the whole map is in plain sight.
  const slow = guards.filter(isGround);
  const out = slow.filter((unit) => apart(unit, front) <= R.postRange).length > slow.length / 2;
  const canHold = mightOf(slow) >= mightOf(foes) * (out ? R.frontOdds.stay : R.frontOdds.go);
  return { home, front: canHold ? front : null };
}

function behindBase(scene: Scene): Point {
  const middle = middleOf(scene.base);
  const door = doorstep(scene);
  const away = (scene.base.width / 2 + 2) / apart(middle, door);
  return { x: middle.x + (middle.x - door.x) * away, y: middle.y + (middle.y - door.y) * away };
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
  const retreat: Mission = { ...mission, kind: 'retreat', via: null };
  const { raid } = planAt(rival, scene.seconds);
  const strength = mightOf(party);
  // Raiders are quick enough to slip past anyone they'd have slipped past when they set out.
  const reach = mission.kind === 'raid' ? R.wideBerth : 10;
  const danger = mightOf(foes.filter((foe) => apart(foe, at) < reach)) + (underGun(theirBase, at) ? might(theirBase) : 0);
  if (mission.kind === 'raid') {
    const { tick } = scene.world;
    const taken = (mission.quarry ?? []).filter((id) => !theirHaulers.some((hauler) => hauler.id === id)).length;
    const hopes = prey(scene, party, 1).length > 0 || (mission.ambush && tick < mission.ambush.until);
    if (danger < strength && taken < raid.toll && hopes) return mission;
    rival.raidAfter = tick + raid.rest * CONFIG.sim.ticksPerSecond;
    return retreat;
  }
  // Come back if home is about to fall and they aren't nearly there.
  const home = mightOf(intruders(scene)) > mightOf(guardsOf(rival, scene)) + might(base) / 2;
  if (home && apart(at, middleOf(base)) < apart(at, middleOf(theirBase))) return retreat;
  if (danger > 0 && strength < danger * R.giveUp) return retreat;
  // Round the back and gathered, or caught on the way: from here it goes straight for them.
  const slow = party.filter(isGround);
  const gathered = mission.via && (slow.length === 0 || apart(centreOf(slow), mission.via) < R.postRange);
  return gathered || (mission.via && danger > 0) ? { ...mission, via: null } : mission;
}

function choose(rival: Rival, scene: Scene): Mission | null {
  const { world, base, theirBase, fighters, foes, theirHaulers, seconds, tide } = scene;
  const plan = planAt(rival, seconds);
  if (fighters.length === 0) return null;
  // Nobody slow leaves while a good part of an army is on its way here.
  const coming = foes.filter((foe) => apart(foe, middleOf(base)) < apart(foe, middleOf(theirBase)));
  const isNeeded = intruders(scene).length > 0 || mightOf(coming) > mightOf(fighters) * R.stayHome;
  // Each wave can be bigger than the last. Whoever is standing nearest the rest goes; the others stay to guard.
  const most = plan.wave + Math.max(0, (seconds - plan.firstAttack) / 60) * R.wavePerMinute;
  const middle = centreOf(fighters);
  const wave = [...fighters].sort((a, b) => apart(a, middle) - apart(b, middle)).slice(0, Math.floor(most));
  // It has to be able to beat your army in the open, and still have something left for the Base.
  const strong =
    mightOf(wave) >= mightOf(foes) * R.fieldOdds && mightOf(wave) >= nerveOf(rival, scene) * (mightOf(foes) + might(theirBase));
  // Where the road stays dry it comes with the tide, when there's nowhere else for your army to be. Otherwise it lets the
  // water go first.
  const { attackWithTide } = R.on[world.chart];
  const { warningSeconds, floodSeconds, cycleSeconds } = CONFIG.tide;
  const firstAttack = plan.firstAttack - (attackWithTide ? warningSeconds + floodSeconds : 0);
  const isTime = seconds >= firstAttack && world.tick >= rival.attackAfter && !(attackWithTide && tide.phase === 'dry');
  const ready = !isNeeded && isTime && wave.filter(isGround).length >= R.marchTogether;
  const canReach = (goal: Building | Point) => wave.every((unit) => tripTime(scene, unit, goal) < Infinity);
  if (ready && strong && canReach(theirBase)) {
    // One for each tide. Without the tide's help, the next has to wait until the sea has been and gone again.
    const wait = tide.secondsLeft + (tide.phase !== 'flood' ? floodSeconds : attackWithTide ? 0 : cycleSeconds);
    rival.attackAfter = world.tick + wait * CONFIG.sim.ticksPerSecond;
    const back = CHARTS[world.chart].backRoads[nextRandom(rival.rng) < 0.5 ? 0 : 1]!;
    const via = nextRandom(rival.rng) < plan.backRoad && canReach(back) ? back : null;
    return { kind: 'attack', party: idsOf(wave), via };
  }
  if (world.tick < rival.raidAfter) return null;
  // Skimmers only: they get there first, the sea can't stop them, and slow units sent after Haulers don't come back.
  // Your army coming here is no reason to stay. It's the best time to go: nobody is watching your Haulers.
  const party = fighters.filter(({ type, hp }) => type === 'skimmer' && hp > CONFIG.units.skimmer.hp / 2);
  // It only sets out for Haulers at work on a wreck, who'll still be about when it gets there.
  const atWork = ({ x, y }: Unit) => world.wrecks.some((wreck) => gapTo(wreck, { x, y }) < 2);
  const target = party.length >= R.raidParty && prey(scene, party, R.raidOdds).find(atWork);
  // Nor past an army to get to them.
  const isClear = (at: Point) => mightOf(foes.filter((foe) => apart(foe, at) < R.wideBerth)) * R.raidOdds < mightOf(party);
  if (!target || !roadFor(scene, party[0]!, target).every(isClear)) return null;
  const ambush = { x: target.x, y: target.y, until: world.tick + R.raidSeconds * CONFIG.sim.ticksPerSecond };
  return { kind: 'raid', party: idsOf(party), quarry: idsOf(theirHaulers), ambush };
}

/**
 * How strong it wants to be, next to you and your Base's gun together, before it attacks. It gets bolder as the
 * scrap runs out, and when it has no room for more units: from there, waiting gains nothing.
 */
function nerveOf(rival: Rival, { world, player, seconds }: Scene): number {
  const { swing, atWorst } = R.nerve;
  const nerve = planAt(rival, seconds).nerve * (1 + swing * (2 * rival.patience - 1));
  const found = world.wrecks.reduce((sum, { kind }) => sum + CONFIG.wrecks[kind].scrap, 0);
  const left = world.wrecks.reduce((sum, { scrap }) => sum + scrap, 0) / found;
  const full = power(world, player).running >= CONFIG.economy.maxPower;
  return nerve * (full ? atWorst : atWorst + (1 - atWorst) * left);
}

/** Haulers with next to nobody looking after them, starting with the one furthest from its Base's gun. */
function prey({ foes, theirBase, theirHaulers }: Scene, party: readonly Unit[], odds: number): Unit[] {
  const strength = mightOf(party);
  return theirHaulers
    .filter((hauler) => !underGun(theirBase, hauler) && mightOf(foes.filter((foe) => apart(foe, hauler) < 8)) * odds < strength)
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
  const [slow, fast] = [party.filter(isGround), party.filter((unit) => !isGround(unit))];
  if (mission.kind === 'raid') {
    const haulers = prey(scene, fast, 1);
    return haulers.length > 0 || !mission.ambush ? chase(scene, fast, haulers) : chaseTo(scene, fast, mission.ambush);
  }
  if (slow.length === 0) return chase(scene, fast, prey(scene, fast, 1));
  // Your army first, if it's come out to meet them. Then the buildings.
  const at = centreOf(slow);
  const met = scene.foes.filter((foe) => apart(foe, at) < 10);
  if (met.length > 0 && mightOf(met) > mightOf(party) * R.skirmish) return fightAsOne(scene, party, met);
  const [target] = mission.via ? [mission.via] : nextBuildings(scene, party);
  if (!target) return null;
  const isDone = ({ order }: Unit) => (mission.via ? order?.kind === 'move' && apart(order, mission.via) < 1 : order?.kind === 'attack');
  const due = slow.filter((unit) => !isDone(unit) && tripTime(scene, unit, target) < Infinity);
  if (due.length > 0) return 'x' in target ? move(scene, due, target) : attack(scene, due, target);
  // The slow ones were told first, and with an order every few seconds that's enough of a start.
  if ('x' in target) return chaseTo(scene, fast, target);
  // Then they have work of their own: Haulers nobody is watching.
  return chase(scene, fast, prey(scene, fast, 1)) ?? chase(scene, fast, [target]);
}

/** Go for the first of these. Anyone already after one of them carries on. */
function chase(scene: Scene, units: readonly Unit[], targets: readonly (Unit | Building)[]): Command | null {
  const [target] = targets;
  const loose = units.filter(({ order }) => order?.kind !== 'attack' || !targets.some(({ id }) => id === order.targetId));
  return target && loose.length > 0 ? attack(scene, loose, target) : null;
}

function chaseTo(scene: Scene, units: readonly Unit[], goal: Point): Command | null {
  const loose = units.filter(({ order }) => order?.kind !== 'move' || apart(order, goal) > 1);
  return loose.length > 0 ? move(scene, loose, goal) : null;
}

/** Whatever of theirs is nearest first: it's in the way, and it makes their army. */
function nextBuildings({ world, player }: Scene, party: readonly Unit[]): Building[] {
  const at = centreOf(party);
  return world.buildings.filter(({ owner }) => owner !== player).sort((a, b) => gapTo(a, at) - gapTo(b, at));
}
