# Later

Ideas that are not in v1. Nothing here gets built without a decision to add it.

- **Undo selection:** bring back the group you had before a mis-tap.
- **Saved groups:** a button per group, like number keys on a computer.
- **Attack-move to open ground:** advance and fight whatever you meet. Units sent at a building already do this.
- **Tap the tide clock** to select and jump to units caught on low ground.
- **A small overview map.** A warning you can tap already covers attacks off screen.
- **Rally point:** new units go and wait where you choose.
- **Repairing** damaged buildings.
- **Salvage:** destroyed units leave a little scrap behind.
- **Edge scrolling while box-selecting,** for groups wider than the screen.
- **Group speed:** a mixed group travels at the pace of its slowest unit.
- **A warning when an army is on its way,** not only once something is hit.

## Building the game out

Asked about after v1: more units, flying units, defences. Two costs apply to all of them. The opponent has to learn to
use and to face each one, or it only makes the game easier. And there's room for about two more buttons before the bar
is under a thumb: it leaves 187px clear on each side now, 120px with two more.

- **More maps.** Asked for along with the ladder. One at a time, and only if the tide does something different there. Tried
  on a scratch copy: a high road straight between the Bases and the rich wrecks on low ground either side, so a flood
  leaves only the road. The game drew it and played it: 48 matches, all finished, and none of the opponent's units
  drowned. What it would take:
  - The opponent's guards wait at the last high ground before the gap. With no gap, that's the player's door. Stopping a
    third of the way along worked.
  - It's stronger there. On rung 4 the three better scripts won 35 of 72, against 87 of 120 on the first map. So each map
    needs rungs of its own, measured.
  - The tide hardly mattered: 7% of fighters were lost in floods, against 5% on the first map. Both sides play as the
    first map taught them. Until the opponent presses while the sea is in, a new map is only new scenery.
- **Gun towers.** They fit well. The rules already let any building shoot, and Lobbers outrange the Base's gun, so there's
  an answer to them. The catch is time. Tried on a scratch copy, 32 matches at each size: two on each side's road out
  added about 2 minutes to the middle match, and four added 3 to 5. So allow two a side at most. They'd also need a rule
  against building one off another, or a chain of them could creep up to the enemy Base.
- **Another ground or shallow-water unit.** Cheap in code. The hard part is a job the other four don't already do.
- **Flying units.** The worst fit. They'd ignore the tide, which is what this game is about, and do the Skimmer's job
  better than a Skimmer. How a unit travels matters in seven files, and no weapon knows about targets it can't reach. If
  they ever come, tie them to the tide: say, only able to fly while it's in.
