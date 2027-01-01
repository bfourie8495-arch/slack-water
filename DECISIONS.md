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

**Phone result:** 120fps with the slowest frame at 9 ms on the target phone, and the controls "made sense".
Hits and misses weren't counted, so the 2-in-10 miss limit was passed on feel, not measured.

## Milestone 2: combat and the tide

**A flow field is a table of "which tile next", worked out backwards from the goal.**
Why: one table serves every unit going to the same place. The tide is part of the table's key, so when it turns,
units use a table made for the new conditions. Units look ahead along the route and cut straight across open
ground, so they don't zigzag.
Rejected: a separate route per unit, which repeats the same work for a whole group.

**Units wait at the water's edge and carry on when it drains.** Yours show a small wave while they wait.
Why: refusing the order, or walking in and drowning, would both punish a mis-tap.

**Flooded ground is costly, not impassable, for a unit already standing in it.**
Why: it can then find the quickest way out. A unit on dry ground never steps in by itself.

**Caught units lose 4% of full health a second and move at 45% speed.**
Why: with the 20-second warning they can nearly always be saved, but ignoring them for a whole flood is fatal.

**An idle Bulwark holds its exact spot. Everyone else chases a little, then returns.**
Why: the first version chased, got lured out of the gap it was guarding, and let raiders through. To send
Bulwarks forward, order them to attack.

**Skimmers have a very short range.**
Why: at first Lobbers beat them 4-0, because a Skimmer could shoot from just outside the Lobber's blind spot.
They now have to get right in, which is also what makes Bulwarks dangerous to them.

**Lobbers can't fire while moving, and shells land where the target was.**
Why: a ring shows where each shell will land, so moving is a real defence.

**All damage lands at the end of the tick.**
Why: otherwise whoever is first in the list wins even fights.

**The map is the same turned upside down.**
Why: neither side has an advantage, so balance problems are about units, not geography.

**Both sides get equal reinforcements at fixed times.** Scaffolding, removed in milestone 3.
Why: without them every battle ended in about 45 seconds, before the first flood at 90. They stand in for the
economy, so the tide can be judged now.

**The opponent is a stand-in.** It attacks, prefers targets it beats, and leaves low ground when the tide is due.
It gives orders through the same commands as the player. The real AI is milestone 4.

**What the simulations say:** two stand-ins playing each other won 12 and 18 of 30, within chance for an even map.
A typical match lasted 4 minutes 40. A player who does nothing lost 18 of 20.

**Phone result:** "Looking great". No frame rates or counts were given, and whether the tide changed any decisions
went unanswered, so milestone 3 builds the economy round the tide instead of assuming it already matters.

## Milestone 3: economy, buildings and production

**Wrecks are tuned by what a Hauler earns a minute, floods included, not by the size of the load.**
Home 63, causeway 74, basin 88, island 85. While it's dry the last two pay about 120.
Why: the first loads looked generous, but the longer trips cancelled them out. The safe wreck paid 63 and the
basin 65, so the best plan was never to leave home. A test now fails if that happens again.

**Haulers look after themselves when the tide comes.** At the warning, any the sea would cut off turn back, wait at
home, and go out again when it drains. An order given during the warning is obeyed for one trip, which is your gamble.
The causeway wreck stays dry: moving them there for each flood earned 16% more by six minutes in simulation.
Rejected: finding them dry work automatically. That choice is what makes the tide matter to the economy.

**One build bar, always there, at the bottom between the thumbs.** Tap to order, hold to take the last one back.
Why: topping up an army must not mean leaving the fight to find a building. The bar acts on the finger lifting, not
on `click`, because phones don't send a click for one finger while another is on the map.
Rejected: tapping a building to open its menu.

**A building you're placing only ever sits where it's allowed.** It jumps to the nearest free site.
Why: there is no "can't build here" state to explain. Rejected: a red or green outline that can be refused.

**Two clear tiles round every building.**
Why: the widest unit always fits through, and nobody can wall a Base in, by accident or on purpose.

**Power is a limit on units:** 10 from the Base, 10 from each Generator, 30 at most.
Why: it gives Generators a job without a second resource, and keeps a match to the 60 units the game is built for.

**You pay when you order and get it all back if you cancel. A crew with no Haulers gets the next one free.**
Why: losing them all should be a setback, not a slow defeat.

**Units sent at a building fight their way there.** Sent at a unit, they go for that unit.
Why: a simulated player with 13 fighters to 11 tapped the enemy Base and lost 16 units in 30 seconds, because they hit
the wall while being shot in the back. Tapping the Base is the obvious way to attack on a phone, so it has to work.
A unit only leaves its way by 4 tiles, measured from the closest it has got by road. The first version measured from
wherever the unit stood, and a single runaway could lead a Bulwark 27 tiles back the way it came.
This is most of the "attack-move" idea from LATER.md, brought forward because of that result.

**The Base shoots back.** It sees off a raider or two. An army beats it, and Lobbers outrange it.
Why: without it, 40 matches out of 40 between equal sides ended at about 4:15, because losing one fight lost the game.
Tougher walls alone only moved that to 5:18. With the gun the median is 8 minutes, and the side that earned less wins
about one in four. A small raid also no longer needs you to drop what you're doing.
Rejected: a stronger gun. At 18 damage a shot instead of 12, 7 matches in 12 never finished.

**A warning button when something of yours is hit out of view.** Tapping it takes you there.
Why: it was in LATER.md, but this milestone asks whether you can run a base and a fight at once, and that can't be
judged fairly if you can't tell your base is under attack.

**The opponent is still a stand-in with a fixed routine.** Same rules, same prices, orders only (there's a test).
Replaced in milestone 4.

**What the simulations say.** Two stand-ins: 21 wins to 19, median 8.1 minutes, longest 19.
Against rough imitations of a person, 8 matches each: someone who does nothing loses at 4:30, a slow player wins 5,
a steady one wins all 8 in about 12 minutes. They're crude, so a real player's result counts for more.

**Speed.** Route tables take 0.34 ms each, down from 1.10. Most of the time was going on unpacking small lists in the
inner loop, not on the search itself. With 60 units fighting on a machine slowed 4x, the game's own work takes 3.8 ms
of a 16.7 ms frame, 7.7 at worst.

**Known gap:** if every wreck is empty and neither side can break a Base, nobody can win. It hasn't happened in 40
simulated matches. Settled in milestone 4, once a better opponent made it happen.

**Phone result:** "it looks really good and I won twice but in 13 ish minutes everything seems to work as expected".
Whether two thumbs can run a base and a fight at once, and what they did with their Haulers at the warning, went
unanswered.

## Milestone 4: the opponent

**It has the player's limits, not just the player's prices.** It only gives orders. `survey()` hands it a copy of the
match with the player's scrap, queues and orders blanked out. It gives one order, then needs about 3.5 seconds.
Why: a computer that reads your mind or gives fifty orders a second would be following the rules and still be unfair.
Rejected: extra income, or a peek at what you're building, to make it harder.

**One plan at a time: attack, raid or pull back. Everyone else guards.** At most one attack for each tide, in waves that
grow. How patient it is changes each match.
Why: being harassed in three places at once is tiring on a phone, not hard. Rejected: a fixed timetable, which you'd
learn in two matches.

**It uses the tide.** Haulers move to a dry wreck before the water comes, slow units get off low ground, and Skimmers
raid across the flood.

**It judges a fight by damage, health and range.** Rejected: a table of what beats what. Measured, half of it was wrong.

**Its guards stop chasing a raider who leaves.** Before, one Skimmer could lead the whole army 32 tiles into your guns.

**A raid goes home after a couple of Haulers.** Before, one raid took nine, which ended the match without a battle.
In simulation 77 raids of 85 take two or fewer.

**How many Haulers it runs is what sets the difficulty.** It runs 5 to 6.5.
Rejected: slower orders, which changed nothing, and making it reckless, which made it deadlier.

**Smaller wrecks:** home 1000 (was 1200), causeway 1200 (1600), basin 2000 (2600), island 3000 (4000).
Why: the phone matches ran 13 minutes against a target of 10.

**Each flood washes up to 1,800 scrap onto the middle island,** never more than it began with. Haulers with nothing left
to gather wait at home and go out for it.
Why: 9 simulated matches in 96 never finished, because the seabed was empty and neither side could afford an army.
At 600 a flood 4 in 80 still didn't, at 1,200 1 in 48, and at 1,800 none. It also gives late matches a place to fight.

**What the simulations say.** 196 matches on the final version, all finished. A script that plays roughly like the
player won 15 of 32, and 21 of 32 on the version just before, at about 12 minutes. One that does nothing lost all 20,
a beginner won 3 of 20, and a strong one won 17 of 20. Scripts aren't people: phone results count for more.

**Speed.** With 60 units on a machine slowed 4x, a frame costs the same as in milestone 3. One decision takes 0.08 ms.

**For milestone 5:**
- Matches still run about 12 minutes, not 10.
- Skimmers lose every straight fight, so they're only good for raids.
- When the opponent plays itself, the player's side banks 3% less scrap by 6:00. Settled in milestone 5: it isn't in the
  map or the rules.

**Phone result:** "Looking really good". One win each, which is the even contest it was tuned for, as far as two matches
can show. How long they took wasn't mentioned.

## Milestone 5: sound, saving, offline and balance

**A save is the match itself, written out as JSON.** It's saved on leaving, on pausing and every 15 seconds, and costs
half a millisecond. Leaving, even for a phone call, also pauses.
Why: the world has been plain data since milestone 1, and so is the opponent's memory. Rejected: saving the seed and the
orders and replaying them. Any change to the balance would replay a different match.

**A save is taken off the shelf as it's loaded, and only put back once a frame has been drawn.**
Why: a save that breaks the game would otherwise break it again at every launch, with no way out. Saves also carry a
number (`SHAPE`), so one from a version that kept matches differently is dropped, not misread.

**Every sound is a short list of numbers: pitch, length, loudness.** One function plays them all.
Twenty guns in the same moment play as one, at the volume of the nearest. Things off screen fade with distance.
Anything meant to feel heavy also has a part above 400 Hz, because phone speakers can't make much below that.
They were published without anyone having listened to them: only loudness, length and clipping were checked.
Rejected: music. It wasn't asked for, and it would hide the sounds that tell you something.

**The game keeps its own copy on the phone, and the service worker only hands it out.**
Why: all the deciding is in `src/offline.ts`, where it's type-checked, and `public/sw.js` never needs to change. A new
copy is complete before the old one goes, so a lost signal halfway can't leave half a game.
It opens from that copy every time and looks for a newer version afterwards. If there is one and you haven't started
playing, it swaps straight away. Otherwise it's there next time. (Two mistakes in this were put right after v1: see the end.)
Rejected: a plugin, which would be another dependency. Checking the network first, which means waiting on a bad signal
at every launch.

**The result screen counts wins, losses and the usual length.** This wasn't asked for.
Why: balance needs real matches, and one screenshot now shows all of them.

**Lobbers hit harder: 36 a shell, up from 22.**
Why: spending the same scrap on nothing but Bulwarks beat Bulwarks with Lobbers behind in 23 battles of 24, so the
game's own advice was wrong. At 36 it's about even, Lobbers alone still lose to a charge, and Skimmers still beat them
every time, which gives Skimmers something to hunt. The difficulty of whole matches didn't move.
Rejected: a stronger Skimmer. It already beats Lobbers. What was missing was a reason to build Lobbers.
**This turned out to be half wrong.** See "Bulwarks and Lobbers together beat everything" below.

**Match length was left alone.** A cautious script takes about 13 minutes. Better ones take 10.
Tried, 20 matches each: Base health down to 3,200, its gun down from 12 to 6, 500 scrap to start with, loads up by a
quarter and by half. None clearly shortened the middle match, and the fastest hauling made it longer, because both
sides fill up to 30 units and stand off. Real matches count for more, and the phone now records them.

**The 3% scrap gap isn't in the map or the rules.** With the same Haulers and nobody interfering, both sides bank
exactly the same: 540 each in the dry, 200 each in a flood. It comes from choices the opponent makes when it plays the
player's side, which only happens in simulations. Mirroring how ties are broken didn't change it, so that was undone.

**What the simulations say.** 96 matches on the final version, all finished: does nothing 0 of 16, beginner 1, casual 10,
careful 8, solid 13, good 12.

**Speed.** With 60 units fighting on a machine slowed 4x, sound adds under 1 ms to a frame.

**Phone result:** "It's working nicely". Two wins out of two on the running count, in 13:07 and 8:11. The sounds weren't
mentioned. The frame counter read 60 with a slowest frame of 17 ms, against 120 and 9 ms in milestone 1. That's what a
phone capped at 60 looks like, but also what it looks like if each frame takes slightly too long for 120. Find out
which before raising the number of units.

## After v1: a stronger opponent

Asked for after two wins out of two: "Opponent was a bit weak, but also just very basic strategies".

**It has four plans, picks one for each match, and never the same one twice running.** Strike early, raid your Haulers,
shell your Base, or save up for one huge army. A plan sets how many Haulers it runs, what it builds, when it first
comes, how many it brings, and how often it comes round the outside instead of through the middle. Two of them are
only openings, and turn into the siege.
Why: with one plan, whatever beat it last time beat it every time. The result screen says which plan it was, so there's
something to learn to spot. The plan is kept with each result, so closing the game between matches doesn't bring the
last one back. Rejected: announcing it at the start, which does the scouting for you.

**It fights as one army.** Slow units go in together. Skimmers wait for the lines to meet, then go round them to the
Lobbers. When it's weaker it waits behind its Base, so you have to come past the gun. It only sets out if it could
about match your army in the open. Watching the old one lose showed why: it attacked at hopeless odds, trickled in a
few at a time, and sent slow units after Haulers.

**It wins on plans, not on speed.** It now takes 5 seconds between orders, up from 3.5.
At 3 seconds it was far too strong: the two weaker scripts won 1 match in 32 between them.

**Raiders keep clear of armies, and wait if nobody's home.** Half of all raids were coming back with nothing. They set
out if there was no army within 5 tiles of their road, then turned back if one came within 10. Both now say 5. If all
your Haulers have just gone home, they wait at the wreck.

**Bulwarks and Lobbers together beat everything, a mistake made in milestone 5.** Raising Lobbers to 36 was tested with
8 or 9 a side. A blast catches more units the bigger the battle, so at real sizes nothing of the same cost could stop
them. Now a blast is smaller (0.6 tiles, was 1) and Skimmers hit harder (8, was 5). In a big battle, Lobbers behind a
wall still beat a bare wall, Skimmers going round the wall at least match them, and the bare wall holds its own against
that. The test now fights at about 1,900 scrap a side.
The price: in a small fight, up to about eight a side, nothing but Bulwarks wins again. Lobbers pay off once there's a
crowd to hit.
Rejected: less damage from Lobbers instead. Even at 26 a shell, Lobbers behind a wall won 7 big battles of 12 against
the best answer to them, because it's the blast that grows with the battle.

**Units sent after one enemy go on to the next of the same kind nearby.** This is for both sides.
Why: hunting six Lobbers took six orders, which is what made Skimmers so hard to use well.

**Four rules for the opponent were built, measured and thrown out.**
- Building whatever beats your army. It lost more with it: the scripts won 50 of 96, against 39 without. The answer
  arrives too late, and leaves it with a lopsided army.
- Going out to meet Lobbers before they get into range. No difference: 50 of 96 both ways.
- No more Skimmers once it's short of room. No difference: 29 of 64 with it, 27 without.
- Holding Skimmers back on the march. With 5 seconds between orders, the slow ones have enough of a start already.

**What the simulations say.** 112 matches against each version. All of them finished.

| Script | Won against v1 | Won against this |
| --- | --- | --- |
| Does nothing | 0 of 16 | 0 of 16 |
| Beginner | 5 of 16 | 0 of 16 |
| Casual | 10 of 16 | 2 of 16 |
| Careful | 9 of 16 | 2 of 16 |
| Solid | 15 of 16 | 14 of 16 |
| Good | 13 of 16 | 9 of 16 |
| Good, mostly Lobbers | 16 of 16 | 10 of 16 |

Scripts don't learn, and a person does. If it's now too hard, `secondsPerOrder` is the setting to change. (Since then,
the ladder changes it for you: see the end of this file.)

**Its Haulers hide behind the Base when every road to scrap is dangerous.**
A screenshot from the phone showed seven of them parked while the sea was dry. It looks idle, so it was tested, 80
matches each way. Ignoring danger altogether is much worse: the scripts won 51, up from 38. Staying out instead of going
home makes no difference (39), and two milder versions were no better (43 each). It's mostly a sign it's already
losing. They're parked for 2% of their dry time in matches it wins, and 10% in ones it loses.
Kept: scripts never go hunting for Haulers, and a person does.

**Phone result:** "Looking really good". Four wins in the first five matches, after losing the first.

| Its plan | Result | Played | Units lost, player to opponent |
| --- | --- | --- | --- |
| Shell your Base | Lost | 9:01 | 52 to 27 |
| Raid your Haulers | Won | 10:37 | 48 to 47 |
| Not sent | Won | | |
| Shell your Base | Won | 7:19 | 31 to 27 |
| Strike early | Won | 12:23 | 65 to 52 |

They lost more units than it did in all four they sent, and won three on production: 29 or 30 units at the end, with 500
to 1,600 scrap to spare. Against the old opponent it was the other way round, at 26 to 36 and 11 to 29.

## After v1: blank pictures and missed updates

**Stored pictures are kept in ordinary memory, not graphics memory.**
The icons in the bottom bar and the Skimmers went blank on the player's phone. A phone can wipe its graphics memory at
any moment. The map is drawn again every frame, so it recovers. Pictures that are drawn once and stamped didn't, until
a zoom called for a new size. The Skimmers were blank because, at that zoom, they were stamped from the same picture as
their icon.
Reproduced by crashing Chrome's graphics process (`Browser.crashGpuProcess`) with canvases on the graphics chip. Every
icon, unit and building vanished. What did it on the phone is a guess: most likely Android taking the memory back while
another app was in front.
Why this way: there's nothing left to lose, so nothing to notice and repair. It costs nothing that can be measured:
3.56 ms of page time a frame with 60 units, against 3.64 before. Chrome sends each picture to the graphics chip once
and remembers it.
Rejected: watching for the loss and drawing them again. Everything would still vanish for a moment, and the icons would
have to wait for the pictures they're stamped from.

**It takes every update, not just the first.**
Having swapped to a newer version once, it never did so again until it was fully closed. That was to stop it reloading
for ever while the site hands out old and new in turn. Waiting a minute between swaps does the same job.
It also compared the newest version with the one put away, not the one running. So an update that came at a bad moment
was put away and never offered again. Milestone 5 tested one update, never two in a row.

**Choosing where a building goes says what it will do for you.**
Why: the player had 29 of 30 units and two more Generators going up, which couldn't add any.
Rejected: refusing a Generator you don't need. A spare keeps you at 30 if one is destroyed.

## After v1: an opponent that keeps up with the player

**Ten rungs. Up one for a win, down two for a loss.**
Why: the player has outgrown two fixed opponents. At those steps you stop moving once you win twice for every loss, so it
settles at about two wins in three for anyone. Worked through with the measured odds, that's 66% for a player as good as
the better scripts, and 67% for one with twice their odds.
The rung is on the result card, in the pause menu and in the first message of a match. It has to be: once the wins are
held at two in three, the running count says nothing, and the rung is the score.
Rejected: choosing a difficulty by hand. You'd have to know which one suits you, and it wouldn't move as you improve. And
one down for a loss, which settles at losing half.

**The rung is worked out from your results, not kept beside them.**
Each result remembers the rung it was played on, as a ledger line might its opening balance. So the two can't disagree,
and nothing moves when the oldest of the hundred is forgotten. Matches already played against this opponent count, which
starts the player on rung 6 after four wins and a loss. Matches against the one before don't. Restarting a match doesn't
count either way.

**A rung changes two things: how many Haulers it runs, and how long it takes between orders.**
Nothing else. It pays the same prices, sees what you could see and has the same 30 places, and the fairness tests run on
the top rung as well. Even there it gives about 12 orders a minute, and the player gives 15 to 18.
Rejected: free scrap, cheaper units, or a better view for the harder rungs. That's losing to a cheat.

**The rungs are spaced by measurement. The first try was a guess, and it was wrong.**
The three better scripts won 46%, 44% and 44% on rungs 6 to 8, then 15% on rung 9: a flat stretch, then a wall. So one
curve was fitted through the 912 matches played by then. One more Hauler is worth about the same as 0.75 seconds off
each order. Neither helps beyond four more Haulers or 3.5 seconds, so that's the top. From rung 4 up, each rung is now
one of those steps. Rungs 6 to 9 were then checked on 288 new matches, and those are the ones in the table.

| Rung | More Haulers | Seconds an order | Curve says | Scripts won |
| --- | --- | --- | --- | --- |
| 1 | -2 | 8 | 97% | 46 of 48 |
| 2 | -1 | 7 | 93% | 43 of 48 |
| 3 | 0 | 6 | 83% | 42 of 48 |
| 4, where it starts | 0 | 5 | 75% | 69 of 96 |
| 5 | 1 | 5 | 66% | 28 of 48 |
| 6 | 2 | 5 | 56% | 40 of 72 |
| 7 | 2 | 4.25 | 46% | 39 of 72 |
| 8 | 3 | 4.25 | 36% | 27 of 72 |
| 9 | 4 | 4.25 | 27% | 24 of 72 |
| 10 | 4 | 3.5 | 20% | 7 of 48 |

The casual script won 13, 9, 9 and 4 of 16 on rungs 1 to 4, so a beginner has somewhere to settle too.

**What it can't do:** get cleverer. If the player reaches rung 10 and stays there, it needs new ideas, not more rungs.

## After v1: a second map

**The Ridge is the Basin turned inside out.**
On the Basin the short way across is what floods, so when the sea comes in both sides go home and wait. It's flooded 24%
of the time, and only about 5% of fighters are lost then. On the Ridge a high road runs straight from Base to Base and
never floods. Everything either side of it does, and the richest wrecks are out there. Low tide spreads everyone out, and
high tide brings them together.
The pass mark was set before it was built: at least 25% of fighters lost during floods, or it's only new scenery. It's
48% from rung 4 up, and no rung there is under 42%. The middle match lasts about 9 minutes.

**The tide carries the prize in.**
The wreck halfway along the road starts empty, and 1,200 scrap arrives at every warning. So here the bell is the signal to
go out, when on the Basin it's the signal to go home.
Why: a first sketch had the same road without this, and only 7% of fighters were lost in floods. Its scrap turned up once
the water had gone, and each side had a dry wreck to itself, so nothing called anyone to the middle while the sea was in.
Checked: that the first tide doesn't settle the match. Whoever took more of its scrap went on to win 59% of the time.

**Haulers can be sent there early, and wait.**
An order to work at an empty wreck is normally refused. Where the tide will fill it, they go and stand beside it, and load
the moment it does. Without this the game would have answered its own best advice with "Nothing left in this wreck".

**A map is data, and the opponent plays two of its rules differently on each.**
`src/sim/charts.ts` holds the Bases, the wrecks, the back roads, and shapes that are each painted twice, the second time
turned upside down, so no map can favour a side. The Basin came out tile for tile the same, and 36 matches against the
opponent played out exactly as they did before.
Four rules were tried for the Ridge, on the same matches for each:

| Rule | Scripts won with it | Without it | |
| --- | --- | --- | --- |
| Attack as the water comes in, not once it has gone | 72 of 96 | 77 of 96 | Kept |
| Work the rich wrecks first, not the safe one | 72 of 96 | 73 of 96 | Kept |
| Guard the middle at longer odds | 72 of 96 | 69 of 96 | Taken out |
| Leave for the middle before anything else once it fills | 46 of 48 | 48 of 48 | Kept |

The first is the point of the map: with it, fighters lost in floods went from 40% to 47%. The second makes it no stronger,
but it keeps matches open. Without it, whoever was ahead after the second flood won 85% of the time, and with it 60 to
70%. The last was tried on an early layout. It hardly shows in the winning, but without it the opponent took 170 scrap a
match from the middle, and with it 401.
Two more weren't choices but mistakes the Basin had hidden. Its guards waited at the last high ground on the way to you,
which here is your own door, so they now go no more than a third of the way. And it built on the side of its Base that
faced you whenever its Base was at the bottom.

**One ladder does for both maps.**
Each map was going to have rungs of its own. 768 matches said there's no need: the curve through them puts every rung on
the Ridge within 8 points of the same rung on the Basin, and within 5 up to rung 7. The top is a little easier there.
Rung 6 first came out at 38 of 48, which looked like the flat stretch that caught out the first ladder. On fresh matches it
was 25 of 48, so that was luck.

| Rung | Basin's curve | Scripts won on the Ridge |
| --- | --- | --- |
| 1 | 97% | 118 of 120 |
| 4 | 75% | 83 of 120 |
| 5 | 66% | 31 of 48 |
| 6 | 56% | 63 of 96 |
| 7 | 46% | 75 of 168 |
| 8 | 36% | 19 of 48 |
| 9 | 28% | 20 of 48 |
| 10 | 20% | 39 of 120 |

What this can't show: the scripts know their way round the Ridge because they were told how, and so does the opponent. The
player has to find it out. Expect the first few matches there to feel harder than the rung says.

**The maps take turns.**
Each match is on the one you didn't play last. "Restart" keeps the map, and the pause menu has a button to change it.
Rejected: choosing a map before every match, which is one more thing between opening the game and playing it. And picking
at random, which can give you the same one three times running.
