# Working on Sopwith Camel

Start with the [project plan and recovery guide](docs/MASTER_PLAN.md). Read [decisions](docs/DECISIONS.md), [progress](docs/PROGRESS.md) and [tasks](docs/TASKS.md) next. Use the relevant design pages for detail. Preserve the owner's priorities of fun, historical atmosphere and approachable flight, in that order.

## Coordinate cloud sessions

1. Inspect the current branch, pending changes and task dependencies. Start from the latest integration branch. Use develop, which publishes to Cloudflare Workers.
2. Use a separate feature branch per task. Coordinate shared interfaces before parallel implementation. Preserve unrelated work.
3. Prefer Antigravity for routine implementation, integration, geometry, menus, HUD, audio and tests. Reserve Codex for complex simulation, shared contracts, persistence, optimization, compatibility and reviews. Follow the task-specific assignment.
4. Keep game rules independent of rendering, input hardware and storage. Use typed actions, data-driven tuning and reproducible tests. Preserve controller navigation through every screen.
5. Scope compatibility, performance and acceptance criteria to the [required devices](docs/TESTING.md#physical-device-matrix). Run available checks from [testing](docs/TESTING.md). Report skipped checks and device limitations. Never claim a physical device passed based on emulation.
6. Submit a focused pull request to develop with task ID, player-visible change, test evidence, preview instructions and open risks. Leave merging, deployment and stable promotion to the authorized reviewer unless explicitly assigned. Keep credentials and private saves out of commits.
7. Update task status, progress and change history as work lands. Distinguish approved decisions from proposed changes and tuning experiments.

Cloud sessions must boot from the repository alone. Document required services, pin dependencies and commit the lockfile. Keep the game playable without paid runtime AI services.
