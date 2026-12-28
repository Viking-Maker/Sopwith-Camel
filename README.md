# Sopwith Camel
## Knights of the Western Front

**WW1 aircraft shooter** · Browser game · Xbox controller · Single player

Chase a rival through the clouds, nurse a damaged fighter home and land to take another aircraft up. If your pilot is lost, a recruit takes over in the same squadron. The front remembers what happened.

**[Resume development · Complete plan through 1.0](https://github.com/Viking-Maker/Sopwith-Camel/blob/develop/docs/MASTER_PLAN.md)** · [Current work queue](https://github.com/Viking-Maker/Sopwith-Camel/blob/develop/docs/TASKS.md) · [Progress](https://github.com/Viking-Maker/Sopwith-Camel/blob/develop/docs/PROGRESS.md) · [Play](https://sopwith-camel.jgust74.workers.dev/)

Use [develop](https://github.com/Viking-Maker/Sopwith-Camel/tree/develop) for the current game and documentation. Cloudflare Workers Builds publishes from develop. The default branch main can lag behind.

**[Quick Dogfight](docs/QUICK_DOGFIGHT.md)** includes a briefing, a duel, a combat report and replay.

**[Campaign](docs/CAMPAIGN.md)** opens the 1918 Allied personnel office. Create a pilot or continue a local save to inspect squadron headquarters. Campaign sorties are still to come.

**[Free Flight](docs/FREE_FLIGHT.md)** starts airborne above Vert Galant. Choose Free Flight on the home screen and press A, Enter or tap to fly.

**Hardware checks** — Select **Open diagnostics** from the home screen or visit `/diagnostics/` to test your browser and controller. Press a controller button to make it visible to the browser. Use the D-pad or left stick to move, A to select, B to close the report and the right stick to scroll. Audio and fullscreen may require a tap.

## Start here

- [18 design decisions](docs/DECISIONS.md) and [game design](docs/GAME_DESIGN.md)
- [Campaign](docs/CAMPAIGN.md), [aircraft](docs/AIRCRAFT.md) and [controls](docs/CONTROLS.md)
- [Art direction](docs/ART_DIRECTION.md) and [audio](docs/AUDIO.md)
- [Architecture and saves](docs/ARCHITECTURE.md), [performance](docs/PERFORMANCE.md) and [testing](docs/TESTING.md)
- [Roadmap](docs/ROADMAP.md) and [changelog](CHANGELOG.md)

## Cloud development

[Codex and shared guidance](AGENTS.md) · [Antigravity guidance](GEMINI.md)

See [Cloudflare Workers deployment](docs/DEPLOYMENT.md) and [diagnostics modes](docs/DIAGNOSTICS.md).

Use Node from `.nvmrc`, run `npm ci`, then `npm run dev`. To inspect the production output, run `npm run build` followed by `npm run preview`. The screen displays the package version, short commit ID (or local for archives), and Three.js revision. No runtime services or credentials are required. See [automated checks](docs/TESTING.md) for browser setup.
