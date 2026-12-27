# Project status

**December 26, 2026 · Design baseline**

- Approved all 18 design decisions and the working subtitle Knights of the Western Front.
- Documented game design, architecture, cloud workflow, device matrix and agent handoffs.
- C01 (#1), C02 (#2), C03 (#3) and A01 (#4) are merged into develop.
- C04 on `codex/diagnostics-integration` connects the [live probes](LIVE_DIAGNOSTICS.md) to the dashboard and retains explicit [fixture routes](DIAGNOSTICS.md). Clean install, typecheck, lint, unit tests, production build and Chromium integration tests cover the workflow.
- A03 on `antigravity/sopwith-camel-aircraft` (branched from `25df9f7`) adds the reusable procedural Three.js Sopwith Camel F.1 factory (`src/aircraft/`, High & Low LOD, configurable markings, clamped control/propeller/scarf animations, disposal) and the standalone `/hangar/` inspection route with mouse, touch, keyboard, and Xbox controller controls. Verified with typecheck, lint, 33 Vitest unit tests, production build, 30 Playwright Chromium tests, and visual inspection across all 7 required angles; physical device verification remains pending.
- [Pages setup](DEPLOYMENT.md) needs Cloudflare access. No preview URL verified. T01 remains pending on all four devices.

## Handoff

For each merged task record its ID, commit or pull request, checks run, preview link if available, remaining risk and next assignment. Keep device results in [testing](TESTING.md).
