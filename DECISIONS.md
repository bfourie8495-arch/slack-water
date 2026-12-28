# Decisions

What was chosen, why, and what was rejected. Newest milestone last.

## Agreed before coding

**Publish through GitHub Pages from a public repository.**
Why: it gives an HTTPS address that works on the phone from day one, and offline install needs HTTPS.
Rejected: testing only over Wi-Fi, where browsers refuse offline install. `npm run dev` still supports Wi-Fi testing.

**First flood at 1:30, then every 3 minutes** (milestone 2).
Why: starting at 3:00 puts the third flood near the end of a 10-minute match.

**Floods open soft silt to Skimmers only** (milestone 2).
Why: the brief says floods open routes, but water alone only closes them.

**Other units caught by a flood slow down and take damage until they reach high ground** (milestone 2).
Rejected: instant loss, which is too harsh for a mis-tap on a phone.

## Milestone 1: controls

**Gestures are one state machine with no browser code.**
Why: tap, pan, pinch and long-press all begin with a finger landing, so one place must decide between them.
Times are passed in, so tests can replay a gesture exactly.
Rejected: separate handlers per gesture, which end up competing.

**A quick second touch while panning is a tap, not a pinch.**
Why: with two thumbs, one pans while the other gives orders. After 200 ms, or if it moves, it becomes a pinch.

**Tap near your own units.**
Unselected units get a 44px target. Units you have already selected only respond on their body.
Why: with a group selected, a tap beside it nearly always means "move here". A big target would swallow the
order and shrink the selection to one unit.

**An empty box-select keeps the current selection.**
Why: on a phone an empty box is nearly always a miss. The button at the top clears the selection.
Rejected: the usual desktop rule, where an empty box deselects.

**A long press released without dragging still counts as a tap, up to 0.6 seconds.**
Why: otherwise slow taps do nothing and the game feels broken. Beyond that it's a resting thumb, so it is ignored.

**Units pick from where they were drawn, not where the simulation has them.**
Why: you aim at what you see.

**Units move the moment they are ordered and turn as they go.**
Why: a unit that turns first looks like it ignored you.

**Each unit gets its own spot, and gives up if the spot stays blocked.**
Why: a group sent to a single point shoves for ever. Sending 30 units onto 30 parked in a corner never settled
without the give-up rule.

**No flow field yet.**
Why: on an empty map a straight line is the right path. It arrives with terrain in milestone 2.
This also means milestone 1's frame rate says nothing about the cost of pathfinding.

**Every pair of units is checked for collisions.**
Why: 60 units is only 1,770 pairs. Rejected: a spatial grid, which is more code for no visible gain at this size.

**Units are painted once into an image and stamped each frame.**
Why: redrawing the shapes every frame was the biggest cost. On a test machine slowed 4x, the average frame with
60 units standing still fell from 51 to 38 ms. With all 60 selected and moving it is still about 50 ms, well
short of the 16.7 ms target. That machine has no graphics chip, so the phone's own reading decides whether
more work is needed. First candidate if so: stamp the selection rings too.
