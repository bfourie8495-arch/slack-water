# Slack Water

A real-time strategy game for a phone's browser. The sea has drained away, and rival crews fight over
the wrecks until the tide comes back. Single player, landscape, no accounts.

**Status:** all five milestones are built. It installs to the home screen and plays without a signal.

## Run it

    npm install
    npm run dev      # prints a "Network" address: open that on a phone on the same Wi-Fi
    npm test
    npm run build    # type-checks, then builds to dist/

Every push to `main` runs the tests and publishes to GitHub Pages.

## Where things are

| Path | What it does |
| --- | --- |
| `src/config.ts` | Every stat and timing. Start here to tune anything. |
| `src/sim/` | The rules. No screen, no input: `tsconfig.sim.json` fails the build if it touches the browser. |
| `src/sim/charts.ts` | The maps. |
| `src/ai/` | The opponent. It knows only what you could see, and gives orders like you do. |
| `src/input/` | Finger events to intents (`gestures.ts`), intents to selections and orders (`controller.ts`). |
| `src/render/` | Reads the world and draws it. Never changes it. |
| `src/bar.ts` | The buttons for buying things. |
| `src/sound/` | Every sound as data (`sounds.ts`), how to play one (`synth.ts`) and what's worth playing (`mixer.ts`). |
| `src/save.ts` | What the phone remembers: the match in progress, your results, sound on or off. |
| `src/offline.ts` | Keeps a copy of the game on the phone. `public/sw.js` hands it out. |
| `src/loop.ts` | Turns uneven frames into steady simulation ticks. |
| `src/main.ts` | Joins it all together: buttons, readouts, messages and the frame loop. |

[DECISIONS.md](DECISIONS.md) records what was chosen and why. [LATER.md](LATER.md) holds ideas that aren't in v1.
