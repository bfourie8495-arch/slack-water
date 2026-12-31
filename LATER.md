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
- **An opponent that keeps up with you.** A rung harder each time you win and two easier when you lose, which settles at
  about two wins in three. Show the rung, or the running count stops meaning anything. Quicker orders aren't enough on
  their own. Out of 48 matches, the three better scripts won 45 at 7 seconds an order, 32 at 5, 28 at 4 and 25 at 3.
  Haulers go further: two more took 32 down to 23, and four more with 4 seconds an order took it to 14.
- **A warning when an army is on its way,** not only once something is hit.

## Building the game out

Asked about after v1: more units, flying units, defences. Two costs apply to all of them. The opponent has to learn to
use and to face each one, or it only makes the game easier. And there's room for about two more buttons before the bar
is under a thumb: it leaves 187px clear on each side now, 120px with two more.

- **Gun towers.** The best fit. The rules already let any building shoot, and Lobbers outrange the Base's gun, so there's
  an answer to them. The catch is time. Tried on a scratch copy, 32 matches at each size: two on each side's road out
  added about 2 minutes to the middle match, and four added 3 to 5. So allow two a side at most. They'd also need a rule
  against building one off another, or a chain of them could creep up to the enemy Base.
- **Another ground or shallow-water unit.** Cheap in code. The hard part is a job the other four don't already do.
- **Flying units.** The worst fit. They'd ignore the tide, which is what this game is about, and do the Skimmer's job
  better than a Skimmer. How a unit travels matters in seven files, and no weapon knows about targets it can't reach. If
  they ever come, tie them to the tide: say, only able to fly while it's in.
