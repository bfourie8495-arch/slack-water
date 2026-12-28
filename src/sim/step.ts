import { applyBuild, applyCancel, applyMake, runBuildings } from './buildings';
import { applyAttack, decide, drown, fire, landShells, settleDamage, type Hurt } from './combat';
import { applyGather, mindTheTide } from './haulers';
import { applyMove, separate } from './movement';
import { tideAt } from './tide';
import type { Command, SimEvent, World } from './world';

/** Move the whole world on by one tick. */
export function step(world: World, commands: readonly Command[] = []): SimEvent[] {
  const events: SimEvent[] = [];
  const hurts: Hurt[] = [];
  const flooded = tideAt(world.tick).phase === 'flood';

  for (const unit of world.units) {
    unit.prevX = unit.x;
    unit.prevY = unit.y;
    unit.prevHeading = unit.heading;
  }
  mindTheTide(world, events);
  for (const command of commands) obey(world, command, flooded);
  decide(world, flooded, events);
  separate(world, flooded);
  fire(world, hurts, events);
  landShells(world, hurts, events);
  drown(world, flooded, hurts);
  settleDamage(world, hurts, events);
  runBuildings(world, events);
  world.tick++;
  return events;
}

function obey(world: World, command: Command, flooded: boolean): void {
  switch (command.kind) {
    case 'move':
      return applyMove(world, command, flooded);
    case 'attack':
      return applyAttack(world, command);
    case 'gather':
      return applyGather(world, command);
    case 'build':
      return applyBuild(world, command);
    case 'make':
      return applyMake(world, command);
    case 'cancel':
      return applyCancel(world, command);
  }
}
