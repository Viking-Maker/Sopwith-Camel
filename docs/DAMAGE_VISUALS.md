# D02 — In-world aircraft visual damage (first prototype)

**Status:** implemented prototype for review · built on the approved D01 design in PR #85 · old HUD damage panel retained for comparison

D02 adds a reusable, snapshot-driven visual damage layer for aircraft. The first working prototype covers **left wing, right wing and tail** independently, showing progressive bullet holes, torn fabric and exposed ribs at the existing damage thresholds. Physics, combat balance, HUD markup, warnings and the existing damage model are unchanged.

![Critical visual damage at normal chase distance](screenshots/d02/03-critical.png)

## Scope of this prototype

- **Sections:** `leftWing`, `rightWing`, `tail`. A section only receives damage when its own condition is below the intact threshold, so a damaged port wing can sit next to a clean starboard wing and isolated tail damage leaves both wings pristine.
- **Thresholds:** the existing HUD silhouette thresholds are reused unchanged: intact `>= 0.72`, damaged `0.35–<0.72`, critical `< 0.35`, and a wing can be `lost` when the snapshot reports `wingDetached`.
- **Progressive cues:** bullet holes, ragged torn-fabric openings with pale frayed linen edges, exposed wooden ribs crossing tears, and hanging fabric strips. Severity inside each band adds features in a fixed deterministic order, so damage grows progressively and earlier damage never moves or disappears as more hits land.
- **Not yet covered (later slices from PR #85):** fuselage/engine/fuel/guns/pilot art, pilot body-language rig, new cowl-side fire/smoke tuning, loss of the old `#damagePlate` panel, and isolated-section boards beyond tail.

## Threshold mapping

Counts are derived deterministically from the section condition; the values below are the endpoint counts per section.

| Section state | Condition | Bullet holes | Torn fabric | Exposed ribs | Fabric strips |
| --- | --- | ---: | ---: | ---: | ---: |
| Intact | `>= 0.72` | 0 | 0 | 0 | 0 |
| Wing damaged | `0.35–<0.72` | 7–11 | 1–2 | 2 per tear | 1–2 |
| Wing critical | `< 0.35` | 12–18 | 4–5 | 2 per tear | 3–4 |
| Tail damaged | `0.35–<0.72` | 4–7 | 1–2 | 2 per tear | 1–2 |
| Tail critical | `< 0.35` | 8–14 | 2–4 | 2 per tear | 2–3 |
| Wing lost | `wingDetached` on that side | 18 | 5 | 10 | 4 |

When a wing reaches the `lost` state the prototype hides that side's breakaway wing bay and upper aileron and shows the maximum critical wear; repair or replacement restores the hidden parts. The tail remains `critical` at `0` rather than becoming `lost`, matching the old HUD rule.

## Architecture

`src/aircraft/visual-damage.ts` exports the reusable system:

- `computeVisualDamageState(input)` / `visualDamageSignature(input)` — pure mapping from a damage snapshot to section tiers and feature counts. `VisualDamageInput` is structurally compatible with the existing `AircraftDamageSnapshot` (`condition`, `wingDetached`, optional `aircraftId`), so the visual layer is independent of flight simulation rules.
- `createAircraftVisualDamage(aircraft)` / `AircraftVisualDamage` — attaches a `visual_damage` group to any `AircraftInstance` (Camel and Fokker Dr.I supported; layout cached per aircraft specification).
- `update(snapshot)` — applies a snapshot and returns `true` only when the visible damage signature changed. A changed `aircraftId` forces a fresh bind, so aircraft replacement cannot leave stale damage from the previous airframe.
- `clear()` — explicitly returns the model to clean visual damage (restart/reset paths).
- `getState()` / `getStats()` — inspection helpers for tests, diagnostics and the `__FLIGHT__` debug state.

`src/flight/view.ts` owns one controller for the player Camel, enemy Fokker and 2v2 wingmen, and updates them from the existing damage snapshots each draw. Controllers are disposed with their models when quality, team mode or enemy visibility changes. `src/flight/entry.ts` exposes only read-only `visualDamage` stats in `__FLIGHT__.getState()`; no gameplay rule reads from the visual layer.

### Determinism, locality and persistence

- Layout anchors and sizes are generated once from fixed seeds per aircraft specification and section; there is no `Math.random()` and no dependence on frame timing.
- Features are ordered per section; a condition change only selects a prefix of that fixed layout. Damage therefore stays in the same place as it progresses.
- Nothing resets or decays in flight. Only a repaired snapshot (condition returns to intact), an aircraft identity change, or an explicit restart/reset clears the visuals.
- The old damage panel (`#damagePlate`) remains visible alongside the in-world cues for comparison.

## Performance budget

Designed for Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15:

- **One shared `PlaneGeometry`, two shared procedural textures, three shared materials** across every controller in the page. Textures are 128×128 (bullet hole) and 256×256 (torn fabric), generated once at startup, never per aircraft or per frame.
- **Three instanced draw calls maximum per damaged aircraft** (holes, tears, and ribs/strips share a third instanced layer); **zero draw calls while intact** because all three meshes stay hidden. Instances are capped at 103 per aircraft (50 holes, 14 tears, 39 rib/strip solids).
- No buffer rebuild while a snapshot's encoded section state is unchanged. The per-frame `update(snapshot)` path only compares integer counts and returns early, with no new geometry, textures, materials or layout work.
- No per-frame geometry or texture generation; instance matrices and colours are rewritten only when a hit crosses a feature-count or tier boundary. `getStats().rebuilds` is covered by tests to prevent accidental per-frame rebuilds.
- First GPU upload of the two shared textures happens on the first damaged render (reported as `textures +2`); later aircraft and later damage states reuse them.

## Verification

Automated checks run on the branch:

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run test` — 42 test files passed (1 skipped platform benchmark file), 327 tests passed; `src/aircraft/visual-damage.test.ts` adds 9 tests for thresholds, locality, progression, determinism, shared resources, persistence, lost-wing restore, replacement, repair via `serviceRepair`, and Fokker reuse.
- `npm run build` — passed.
- `npx playwright test e2e/visual-damage.spec.ts` — passed; captures the four screenshots below and asserts localized section state, draw-call/texture budgets and clean restart.
- Relevant existing browser regressions: `aircraft-damage`, `first-contact`, `flight`, `gunnery`, `patrol`, `airfield`, `cockpit-view`, `quick-dogfight` passed (one parallel-run Target Practice timing flake passed on isolated rerun).

### Screenshots — 1280×720, default chase distance (12.8 m)

All four frames are real in-game captures from `e2e/visual-damage.spec.ts` using the default chase distance and keeping the current damage panel:

| Frame | Snapshot | What it shows |
| --- | --- | --- |
| [01-intact.png](screenshots/d02/01-intact.png) | all sections 1.0 | Clean aircraft; visual damage layer hidden; old panel reads Intact. |
| [02-damaged.png](screenshots/d02/02-damaged.png) | left wing 0.64, tail 0.64, right wing 0.82 (clean) | Port wing and tail carry holes, torn fabric, ribs and strips; starboard wing stays clean. |
| [03-critical.png](screenshots/d02/03-critical.png) | left wing 0.28 critical, right wing 0.64, tail 0.46, engine 0.28 (old panel Critical/smoke) | Critical port wing has more tears/ribs/holes; starboard wing and tail remain damaged; old panel retained. |
| [04-tail-only-damaged.png](screenshots/d02/04-tail-only-damaged.png) | tail 0.46, wings 1.0 | Only the tailplane is damaged; both wings are pristine and no wing/smoke cues are added. |

### Device status

The checks above ran in desktop Chromium with software graphics (SwiftShader). **Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 verification has not been run** and remains pending; no claim is made that those devices passed. The design keeps draw calls, instance counts and texture budgets bounded, and the production build still targets Safari 15 with no class static blocks.

## Next slices (from PR #85)

1. Extend the same controller/snapshot mapping to fuselage/engine/fuel/guns (damage plate removal can follow once all sections are readable in-world).
2. Pilot posture rig and injury readability separate from airframe state.
3. Player smoke/fire tuning and cowl-side flame anchors, reusing `DamageEffects`.
4. Down/crash variants and a device performance pass on the required hardware matrix.
