# Starlight Cartographer

[![make.fun bounty](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/Trustmoment/makefun-first-entry/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/Trustmoment/makefun-first-entry/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)

A complete, original space exploration game for the make.fun bounty “Make the best space exploration game”.

Pilot a small survey ship across a hand-charted star map. Reach planets and derelict sites, hold a scan long enough to chart them, collect fuel shards, and keep the hull intact while asteroids drift through the sector. The expedition log records every discovery, and the survey is complete when four sites have been charted.

## Play

Open `game/index.html` in a desktop browser, or serve the repository root with any static file server and open `game/`.

Controls:

- WASD or arrow keys: thrust
- Mouse: aim the survey reticle; click to set a waypoint
- Space or E: scan a nearby site
- Shift: boost
- P: pause
- R: restart after an ending

## Entry layout

- `main.ts` copies `game/` and `screenshots/` to the output directory and writes `dossier.json`.
- `game/` contains the offline static game. It makes no network requests.
- `screenshots/` contains real browser renders of the game.
- `vendor/makefun-game.ts` is the kit library, copied unchanged.

## License

MIT. See `LICENSE`.
