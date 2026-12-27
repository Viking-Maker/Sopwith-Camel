# Sopwith Camel
## Knights of the Western Front

**WW1 aircraft shooter** · Browser game · Xbox controller · Single player

Chase a rival through the clouds, nurse a damaged fighter home and land to take another aircraft up. If your pilot is lost, a recruit takes over in the same squadron. The front remembers what happened.

**Phase 0** — The C01 boot screen shows build identity without requiring a controller. Gameplay and diagnostics are pending. See [progress](docs/PROGRESS.md).

## Start here

- [18 design decisions](docs/DECISIONS.md) and [game design](docs/GAME_DESIGN.md)
- [Campaign](docs/CAMPAIGN.md), [aircraft](docs/AIRCRAFT.md) and [controls](docs/CONTROLS.md)
- [Art direction](docs/ART_DIRECTION.md) and [audio](docs/AUDIO.md)
- [Architecture and saves](docs/ARCHITECTURE.md), [performance](docs/PERFORMANCE.md) and [testing](docs/TESTING.md)
- [Roadmap](docs/ROADMAP.md) and [changelog](CHANGELOG.md)

## Cloud development

[Codex and shared guidance](AGENTS.md) · [Antigravity guidance](GEMINI.md)

GitHub holds the project history. Cloud agents build and test feature branches. The planned Cloudflare Pages previews let the owner playtest from a browser without a development computer. No local setup is required of the player.

Use Node from `.nvmrc`, run `npm ci`, then `npm run dev`. To inspect the production output, run `npm run build` followed by `npm run preview`. The screen displays the package version, short commit ID (or local for archives), and Three.js revision. No runtime services or credentials are required. See [automated checks](docs/TESTING.md) for browser setup.
