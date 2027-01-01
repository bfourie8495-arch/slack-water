import { CONFIG, UNIT_TYPES, type BuildingType, type UnitType } from '../config';
import { addBuilding } from './buildings';
import { CHARTS, seabed, type ChartName } from './charts';
import { baseOf, findWork } from './haulers';
import { HULK, stamp } from './map';
import { honeycomb, roomFor } from './movement';
import { nextRandom } from './rng';
import { createWorld, spawnUnit, type World, type Wreck } from './world';

export type Crew = Partial<Record<UnitType, number>>;

/** A Base, a crew and some scrap each, and wrecks to fight over. */
export function createMatch(seed: number, chart: ChartName = 'basin', crew: Crew = CONFIG.match.crew): World {
  const world = createWorld(seed, seabed(chart), chart);
  const { starts, wrecks } = CHARTS[chart];
  for (const site of wrecks) {
    const { width, height } = CONFIG.wrecks[site.kind];
    addWreck(world, { ...site, width, height });
    const twin = { ...site, left: world.map.width - site.left - width, top: world.map.height - site.top - height };
    if (twin.left !== site.left || twin.top !== site.top) addWreck(world, { ...twin, width, height });
  }
  starts.forEach(([x, y], owner) => {
    const { size } = CONFIG.buildings.base;
    addBuilding(world, owner, 'base', x - size / 2, y - size / 2);
    world.scrap[owner] = CONFIG.economy.startScrap;
  });
  land(world, crew);
  return world;
}

export function addWreck(world: World, site: Omit<Wreck, 'id' | 'scrap'>): Wreck {
  const { scrap, tidal } = CONFIG.wrecks[site.kind];
  const wreck: Wreck = { ...site, id: world.nextId++, scrap: tidal ? 0 : scrap };
  world.wrecks.push(wreck);
  world.map = stamp(world.map, site, HULK);
  return wreck;
}

/** Put the same crew beside both Bases. Player 1 gets player 0's places turned upside down, so it's exactly fair. */
function land(world: World, crew: Crew): void {
  const { map } = world;
  const roster = UNIT_TYPES.flatMap((type) => new Array<UnitType>(crew[type] ?? 0).fill(type));
  const [x, y] = CHARTS[world.chart].starts[0];
  const room = (px: number, py: number) => roomFor(map, 'ground', true, px, py, 0.9);
  const spots = honeycomb(map, { x, y }, roster.length, 1.7, room).map((spot) => ({
    x: spot.x + (nextRandom(world.rng) - 0.5) * 0.3,
    y: spot.y + (nextRandom(world.rng) - 0.5) * 0.3,
  }));
  for (const owner of [0, 1]) {
    roster.forEach((type, i) => {
      const spot = spots[i]!;
      if (owner === 0) spawnUnit(world, 0, type, spot.x, spot.y, 0);
      else spawnUnit(world, 1, type, map.width - spot.x, map.height - spot.y, Math.PI);
    });
  }
  for (const unit of world.units) if (unit.type === 'hauler') findWork(world, unit);
}

/** Every unit both sides could ever have, all in one fight, for checking the frame rate. */
export function createCrowd(seed: number): World {
  const world = createMatch(seed, 'basin', CONFIG.match.crowd);
  const [baseX, baseY] = CHARTS[world.chart].starts[0];
  const extras: [BuildingType, number, number][] = [['workshop', -7, 5], ['generator', -7, -6], ['generator', 5, 4]];
  for (const [type, dx, dy] of extras) {
    const { size } = CONFIG.buildings[type];
    addBuilding(world, 0, type, baseX + dx, baseY + dy);
    addBuilding(world, 1, type, world.map.width - baseX - dx - size, world.map.height - baseY - dy - size);
  }
  // Both armies set off for the other's Base, and meet in the middle.
  for (const unit of world.units) {
    if (unit.type !== 'hauler') unit.order = { kind: 'attack', targetId: baseOf(world, 1 - unit.owner)!.id, against: null };
  }
  return world;
}

/** Who has won: the last one with a Base. Null while both stand. */
export function winner(world: World): number | 'draw' | null {
  const [first, second] = [baseOf(world, 0), baseOf(world, 1)];
  if (first && second) return null;
  return first ? 0 : second ? 1 : 'draw';
}
