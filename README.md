# Tidewatch: Lantern Shoal

[![make.fun](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/c/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/888chunfeng168/best-turn-based-tactics-game-20261213-1600-entry/rank.svg)](https://make.fun/c/best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/888chunfeng168/best-turn-based-tactics-game-20261213-1600-entry/reward.svg)](https://make.fun/c/best-turn-based-tactics-game-20261213-1600)

A complete, original turn-based tactics game that plays offline in a desktop
browser from plain static files — no build step, no network requests, no assets.
Every figure is drawn with canvas shapes and every sound is synthesized with
WebAudio at play time.

**The night the wreckers came for the lantern oil.** Five lighthouse wardens —
a Breakwater Warden, a Harpooner, a Lantern Keeper, a Stormcaller and a Skiff
Runner — hold three tidal maps against reef raiders, ending with the Drowned
Bell hauled up from the harbour floor.

## How to play

Open `game/index.html` through any static server (for example `node serve.ts`,
then http://127.0.0.1:8080). Pick a difficulty — Calm Tide, Lantern Watch or
Storm Surge — then fight three maps in a row; wardens mend 40% of their wounds
between maps, and a fallen warden is hauled back at half strength.

Each round is your phase, then the raiders'. Every warden may move once and
take one action:

- **Move** — click a warden, then a blue tile. The dotted line previews the
  path; Esc (or Undo) takes the move back before you act.
- **Attack** — red targets are in weapon range. Click one to read the damage
  forecast first: hit chance with every modifier spelled out (kelp cover,
  high ground, blindness), damage, crit chance, and the counter-attack coming
  back at you. Click again (or Confirm) to strike.
- **Skill** — each warden has one on a cooldown: Aegis Stance shields
  neighbours, Piercing Harpoon ignores cover, Mend by Lanternlight heals and
  hastens, Chain Tempest arcs lightning across clustered raiders, Venom Dart
  poisons for three rounds.
- **Guard** (+3 defence) or **Wait**. `E` ends your phase; the next ready
  warden is selected automatically as you finish each one.

Keyboard: arrows/WASD move the cursor, Enter confirms, Tab cycles wardens,
`F` skill, `G` guard, Space wait, `P` pause/help, `M` mute.

## Terrain is the plan

| Terrain | Effect |
| --- | --- |
| Kelp thicket | Cover: attackers suffer −22% hit; +1 defence; costs 2 to enter |
| Lantern rock | High ground: +12% hit and +1 range for ranged attacks; costs 2 |
| Tide mud | Costs 2 to enter; −1 defence while standing in it |
| Deep channel | Impassable — except the Skiff Runner wades it for 3 |
| Causeway planks | A bridge over the channel: fast, and completely exposed |
| The Lantern | Wardens beside it mend 3 HP every round |

Status effects combine: poison, stun, shields, blindness, haste, slow and
guarding all interact with the forecast, and the battle log explains every
miss ("rolled 71 vs 56% — kelp cover −22").

The raiders are not pushovers: their AI weighs expected damage, kills,
counter-attacks, cover, high ground and threat, hunts your fragile Keeper and
Stormcaller, keeps ranged units at range, hexes with fog, and — when the Bell
tolls — stuns everyone standing too close together. Spread out.

Balance was tuned with a headless simulation (a greedy warden policy against
the raider AI over 30 seeds per difficulty): Calm Tide is a gentle introduction,
Lantern Watch is the intended fight, and Storm Surge is genuinely hard.

## Screenshots

Staged through the game's own `?shot=cover|skills|boss|victory&seed=1` scenes,
which freeze real mid-battle positions (see `shots.json`).

## Layout

- `game/index.html` — the page; loads `game/src/main.js` as an ES module
- `game/src/data.js` — terrain, classes, skills, maps, difficulties
- `game/src/engine.js` — rules: movement, forecasts, combat, skills, raider AI
- `game/src/render.js` — all canvas painting (board, figures, panels, overlays)
- `game/src/main.js` — screens, input, animation, button layout
- `game/src/audio.js` — synthesized sound effects and harbour ambience
- `game/src/shots.js` — deterministic screenshot scenes
- `main.ts` — copies `game/` + `screenshots/` to the output and writes
  `dossier.json` with the vendored make.fun library (`vendor/makefun-game.ts`)
- `serve.ts` — a tiny static server for local play-testing

Add `?seed=N` to the URL for a reproducible battle — the same seed replays the
same hit rolls, so a lost map can be re-fought move for move.

## Licence

MIT — see [LICENSE](LICENSE). Entered in make.fun's
[best turn-based tactics game](https://make.fun/c/best-turn-based-tactics-game-20261213-1600)
competition.
