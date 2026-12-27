# Project status

C08 on `codex/c08-gunnery-core` adds [arcade gunnery](GUNNERY.md); A07 on `antigravity/a07-first-shots` integrates it into playable Free Flight with [First Shots and Target Practice](FIRST_SHOTS.md).

C06 on `codex/first-playable-flight` connects C05, A03 and A04 in [Free Flight](FREE_FLIGHT.md). Automated checks and screenshot review cover Chromium. Verify handling and performance on physical devices before tuning the next phase.

**December 26, 2026 · Design baseline**

- Approved all 18 design decisions and the working subtitle Knights of the Western Front.
- Documented game design, architecture, cloud workflow, device matrix and agent handoffs.
- C01 (#1), C02 (#2), C03 (#3) and A01 (#4) are merged into develop.
- C04 on `codex/diagnostics-integration` connects the [live probes](LIVE_DIAGNOSTICS.md) to the dashboard and retains explicit [fixture routes](DIAGNOSTICS.md). Clean install, typecheck, lint, unit tests, production build and Chromium integration tests cover the workflow.
- A03 on `antigravity/sopwith-camel-aircraft` (branched from `25df9f7`) adds the reusable procedural Three.js Sopwith Camel F.1 factory (`src/aircraft/`, High & Low LOD, configurable markings, clamped control/propeller/scarf animations, disposal) and the standalone `/hangar/` inspection route with mouse, touch, keyboard, and Xbox controller controls. Verified with typecheck, lint, 33 Vitest unit tests, production build, 30 Playwright Chromium tests, and visual inspection across all 7 required angles; physical device verification remains pending.
- A04 on `antigravity/countryside-airfield` adds the procedural 4 km × 4 km Western Front countryside and Vert Galant RFC airfield module (`src/world/`), deterministic terrain/zone query API, scalable `High`/`Medium`/`Low` quality presets, and interactive `/world/` preview screen documented in [world](WORLD.md). Automated typecheck, lint, unit tests (47 passed), production build, and Playwright e2e tests (30 passed) succeed in Chromium emulation; physical device validation remains pending.
- A06 on `antigravity/a06-fokker-dri` adds the procedural Three.js Fokker Dr.I Triplane (`src/aircraft/fokker-dri.ts`, `fokker-dri.spec-data.ts`, `fokker-dri-textures.ts`), shared inspection catalog (`src/aircraft/catalog.ts`), and `/hangar/` aircraft selector (Sopwith Camel vs inspection-only Fokker Dr.I) with nationality, role, and specification dossier documented in [Fokker Dr.I](FOKKER_DRI.md). Automated Chromium verification and visual review across all angles succeed; physical device testing remains pending.
- A07 on `antigravity/a07-first-shots` (branched from `954a1c6`) integrates C08 `Combat` into Free Flight's 60 Hz loop (`src/flight/gunnery.ts`), adds bounded 4-draw-call pooled machine gun VFX (`src/flight/gun-effects.ts`), procedural Web Audio twin-Vickers SFX (`src/audio/gun-sfx.ts`), projected WWI circular gunsight and gun heat HUD, Xbox `RT` / keyboard `F` / multi-touch right-thumb `FIRE` controls, and the optional 5-balloon Vert Galant Target Practice range (`src/flight/practice-range-view.ts`, `/flight/?start=air&practice=1`) documented in [First Shots](FIRST_SHOTS.md). Automated Chromium checks and visual review across 9 shots succeed; physical device validation remains pending.
- [Workers deployment](DEPLOYMENT.md) serves diagnostics. Verify each new build before device tests.

## Handoff

For each merged task record its ID, commit or pull request, checks run, preview link if available, remaining risk and next assignment. Keep device results in [testing](TESTING.md).
