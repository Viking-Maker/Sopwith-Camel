# Working on Sopwith Camel

Read [decisions](docs/DECISIONS.md), [progress](docs/PROGRESS.md) and [tasks](docs/TASKS.md) first. Use the relevant design pages for detail. Preserve the owner's priorities of fun, historical atmosphere and approachable flight, in that order.

## Coordinate cloud sessions

1. Inspect the current branch, pending changes and task dependencies. Start from the latest integration branch. Phase 0 establishes develop from main.
2. Use a separate feature branch per task. Coordinate shared interfaces before parallel implementation. Preserve unrelated work.
3. Codex owns architecture, controls, physics, camera, combat, AI, persistent state, diagnostics, optimization and complex reviews. Antigravity owns routine feature work, content, geometry, effects, menus, HUD and audio integration.
4. Keep game rules independent of rendering, input hardware and storage. Use typed actions, data-driven tuning and reproducible tests. Preserve controller navigation through every screen.
5. Scope compatibility, performance and acceptance criteria to the [required devices](docs/TESTING.md#physical-device-matrix). Run available checks from [testing](docs/TESTING.md). Report skipped checks and device limitations. Never claim a physical device passed based on emulation.
6. Submit a focused pull request to develop with task ID, player-visible change, test evidence, preview instructions and open risks. Promote tested changes to main. Keep credentials and private saves out of commits.
7. Update task status, progress and change history as work lands. Distinguish approved decisions from proposed changes and tuning experiments.

Cloud sessions must boot from the repository alone. Document required services, pin dependencies and commit the lockfile. Keep the game playable without paid runtime AI services.
