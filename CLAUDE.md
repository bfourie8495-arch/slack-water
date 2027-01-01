# Slack Water: working notes

Original single-player RTS for Android Chrome, landscape, two thumbs. Personal use, and it plays offline.

## Rules
- Don't copy names, factions, units, art, UI, maps, story or music from any existing game. All art is drawn in
  code with simple, bold shapes. Sound is generated with Web Audio.
- TypeScript, Vite, Canvas 2D, Vitest. Ask before adding any other dependency.
- `src/sim/` never touches the browser. Player and AI both act only through `Command`.
- `src/ai/` knows a match only through `survey()`, which hides what the player couldn't see. Don't pass it the real world.
- All stats and timings go in `src/config.ts`.
- A building or wreck changes the world by making a new map (`stamp`), never by editing one: route tables are kept
  per map, so an edited map would leave stale routes.
- `CONFIG.rival.rungs` is evenly spaced by measurement (DECISIONS.md has the curve), and the same rungs serve both maps. A
  change to the opponent, the units or a map moves every rung, so measure them again.
- Maps live in `src/sim/charts.ts`. A new one earns its place only if the tide does something different there: on the
  Ridge at least 25% of fighters must be lost during floods. What to call a map and what to say about it is in `main.ts`.
- Balance changes are measured, not guessed: play a few dozen matches in a script before and after, and compare armies
  at the size of a real battle, about 1,900 scrap a side. A rule for the opponent that doesn't earn its place comes out.
- 20 ticks a second, seeded random numbers, interpolated rendering. World state stays plain JSON.
- Anything added to, removed from or renamed in `World` or `Rival` means raising `SHAPE` in `src/save.ts`. If
  `takeMatch()` can fill the gap in an older save, let it: nobody should lose a match to an update.
- A canvas that's drawn once and kept comes from `keptCanvas()`. A phone can wipe its graphics memory at any moment, and
  a picture kept there would stay blank. Desktop browsers rarely show it.
- The icons in `public/` are drawn from `icon.svg`. Redraw the PNGs if it changes.
- Flow-field pathfinding, recalculated when the tide or buildings change.
- Target 60fps with 60 units on a mid-range phone.
- Touch targets at least 44px. Nothing important in the bottom corners.
- A test file that plays long matches gets split, so that its parts run at the same time (see `tests/fair-play.ts`).
- Log key decisions in DECISIONS.md: what, why, what was rejected. New ideas go in LATER.md.
- Challenge anything outside v1 before building it.
- Stop after each milestone, say what to test on the phone, and wait for feedback. A milestone isn't done until
  the tests pass and the game has been run.

## V1
- One map, one playable crew, one AI opponent, matches of about 10 minutes. Destroy the enemy Base to win.
- One resource: scrap, hauled from wrecks to base. Buildings: Base, Workshop, Generator.
- Hauler: gathers, unarmed. Skimmer: fast, weak, crosses shallow water. Lobber: slow, long range, helpless up
  close. Bulwark: tough, short range, blocks paths.
- The tide floods low ground for 45 seconds every 3 minutes, first at 1:30, with a 20-second warning.
- Not in v1: campaign, multiplayer, accounts, upgrades, extra factions, map editor.

## Milestones
1. Controls only: 20 units, empty map. **Done.** 120fps on the target phone.
2. Combat between two groups, plus the tide. **Done.** "Looking great".
3. Economy, buildings and production. **Done.** "Looks really good", won twice in about 13 minutes.
4. AI that gathers, builds, attacks and reacts to the tide, under the same rules as the player. **Done.** "Looking really
   good", one win each.
5. Balance, sound, save and resume, then installable offline use. **Done.** "It's working nicely", won twice, in 13:07
   and 8:11.

v1 is complete. Anything more comes from LATER.md, and only once the player has chosen it.

Since then, asked for by the player:
- A stronger opponent with four plans. **Done.** "Looking really good", four wins in the first five matches.
- An opponent that keeps up with them, on a ladder of ten rungs. **Built,** waiting for feedback from the phone.
- A second map, the Ridge, where floods bring the fighting instead of stopping it ("the map is a bit stale now"). It came
  in place of gun towers. **Built,** waiting for feedback from the phone.
