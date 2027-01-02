# Drive

Race an F1 car round the calendar, from Monza and Spa to Monaco and Las Vegas. A top-down browser game
built with Next.js and three.js.

- 27 circuits, with sprint and Grand Prix races and a season championship
- Qualifying, tyre compounds and pit stops, rain with inters and wets, safety cars, damage and breakdowns
- 2026 power units: battery deployment, Straight Mode and Overtake Mode
- Four levels: Amateur (F3), Intermediate (F2), Pro (F1) and Legends (champions)
- Career mode: pick a series and team, then race season after season as drivers age, retire, change team and move up the series, with contract offers and extensions between seasons
- Race strategy: build each plan stint by stint on the grid or from the pause menu, and the pit wall keeps to it
- Handling with shared grip: understeer, power slides and a Stability setting to tame them or turn off
- Keyboard or touch controls, with your records saved in the browser

## Controls

| Key       | Action                   |
| --------- | ------------------------ |
| ↑ / W     | Gas                      |
| ↓ / S     | Brake, reverse           |
| ← → / A D | Steer                    |
| 1–3       | Pick the next tyres      |
| [ ]       | Wing                     |
| Space     | Overtake                 |
| C         | Boost (hold)             |
| G         | Recharge                 |
| Q         | Next wheel page          |
| Y / U     | Tyres are gone, stay out |
| E         | Team drives              |
| B         | Box this lap             |
| F         | Skip (team driving)      |
| P / R / T | Pause, restart, timing   |

## Development

Needs Node 22 and pnpm (the version is pinned in `package.json`).

```sh
pnpm install
pnpm dev          # http://localhost:3000
pnpm lint
pnpm check-types
pnpm build
```

The `src/*.check.ts` files are standalone self-checks for the race, season, track, weather and lap delta logic.
Run one with `node src/track.check.ts`.

## Releases

Commits follow [Conventional Commits](https://www.conventionalcommits.org). release-please opens a
release PR that bumps `package.json` and the [changelog](CHANGELOG.md), and merging it tags `vX.Y.Z`.
Vercel only deploys `main` when the `version` in `package.json` changes, so the release PR is the deploy.
