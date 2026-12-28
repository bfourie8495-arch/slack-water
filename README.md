# Slack Water

A real-time strategy game for a phone's browser. The sea has drained away, and rival crews fight over
the wrecks until the tide comes back. Single player, landscape, no accounts.

**Status:** milestone 3 of 5: economy, buildings and production. The opponent is a stand-in until milestone 4.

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
| `src/ai/` | The opponent. It sees the world and gives orders, like the player. |
| `src/input/` | Finger events to intents (`gestures.ts`), intents to selections and orders (`controller.ts`). |
| `src/render/` | Reads the world and draws it. Never changes it. |
| `src/bar.ts` | The buttons for buying things. |
| `src/loop.ts` | Turns uneven frames into steady simulation ticks. |
| `src/main.ts` | Joins it all together: buttons, readouts, messages and the frame loop. |

[DECISIONS.md](DECISIONS.md) records what was chosen and why. [LATER.md](LATER.md) holds ideas that aren't in v1.
