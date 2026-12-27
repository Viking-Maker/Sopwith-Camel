# Technical architecture

Status: planned. Build a static TypeScript application with Vite, Three.js and WebGL 2. Use the Gamepad API and Web Audio. Keep the simulation independent of browser globals. Target landscape play on the [required devices](TESTING.md#physical-device-matrix).

## Module boundaries

| Proposed source area | Responsibility |
| --- | --- |
| core | Lifecycle, clock, event dispatch and scene transitions |
| input | Normalize hardware, calibration, rebinding and context actions |
| physics, aircraft, combat | Motion, components, projectiles and collision |
| ai, missions, campaign | Pilot decisions, objective resolution and persistent world |
| camera, world, effects | Interpolate simulation snapshots, manage detail and visibility |
| audio, ui | Consume state and events, expose settings and accessible menus |
| storage | Versioned local saves, migration, backup and cloud reconciliation |
| config | Aircraft, loadouts, presets, mission templates and balance |

Read input into typed actions. Advance simulation in fixed steps with bounded catch-up. Feed interpolated snapshots to rendering. Use seeded randomness for reproducible tests. Pause after visibility loss to prevent a jump on resume. Resolve distant events at lower frequency. Visibility rules belong to the simulation.

## Hybrid saving

1. Write a versioned IndexedDB slot containing campaign ID, revision, parent revision, chapter, factions, sectors, people, airframes, mission state, applied outcome IDs and random seed. Keep hardware preferences device-local.
2. Autosave checkpoints and sortie results. Offer manual saves between missions, multiple slots, import/export and previous versions. Validate format and migrate a copy before replacing anything. Report storage failures visibly.
3. Queue changes offline. When connected, send the base revision and unique operation ID to a Cloudflare Worker. Store player data in D1. Use R2 only if larger assets or backups justify it.
4. Accept a revision only if its parent is current. Retry duplicate operations safely. If two devices diverge, keep both versions and show date, pilot, mission and device. Let the owner choose or retain both slots. Never silently overwrite a branch.
5. Link a console with a short-lived, single-use code or QR and explicit approval on an authenticated device. Check slot ownership server-side. Support revocation and rate limits. Keep secrets outside the bundle. Use established authentication libraries.

Local saving lands before cloud sync. Offline saving assumes the game is loaded. Full offline startup is a separate capability. Separate test and production data.

## Cloud delivery

GitHub main is the stable line. Use develop for integration and short-lived agent branches for review. GitHub Actions runs clean install, static checks, unit tests, production build and browser smoke tests. Plan Cloudflare Pages Git integration with main for production, branch previews, build command **npm run build** and output **dist**. Confirm actual URLs and preview access before sharing. No live infrastructure is provisioned by this document.
