# D04 — Engine smoke, cowling fire and fuel leaks

**Status:** implemented for review · builds on the approved D01 design (PR #85), D02/D03 rendering (PR #88/#95), and the existing A09 `DamageEffects` pool. D04 itself changed only effects; D06 later retired the default HUD panel and added warnings/Pause summary.

D04 turns the existing animated damage effects into snapshot-driven cues for the player and all 2v2 aircraft: light/heavy engine smoke, white fuel vapour, heavy smoke from an engine-out aircraft and short cowl-side fuel flames. Structural breakups stay distinct from burning losses. At D04 time the old `#damagePlate` panel and `#warnings` behaviour remained; D06 later makes the panel optional in Arcade and replaces the removed `#warnings` banner with concise `#safetyWarnings` ([Damage HUD](DAMAGE_HUD.md)).

![Live cowl-side fire in chase view](screenshots/d04/07-fire-chase.png)

## Snapshot truth

`src/flight/damage-effects.ts` derives every visual cue from the authoritative `AircraftDamageSnapshot` fields (`condition`, `smokeLevel`, `leakingFuel`, `onFire`, `fireIntensity`, `engineFailed`, `destroyed`, `outcome`):

| Snapshot | Effect |
| --- | --- |
| Intact (`smokeLevel: none`, no leak/fire) | Nothing emitted; all pools idle. |
| `leakingFuel: true`, healthy engine/structure | Pale white fuel vapour from the tank sides and rear-deck vent only; no grey exhaust smoke and no flame. |
| Engine damaged (`engine < 0.72`) | Light exhaust/oil smoke from the cowl sides. Never fire. |
| Engine critical/out (`engine < 0.38` or `engineFailed`) | Heavy brown-grey engine smoke; no flame unless `onFire` is also true. |
| Structure critical (`structure < 0.35`) | Heavy dark smoke. |
| `onFire: true` (alive, or destroyed with `outcome: burning`) | Short cowl-side flames scaled by `fireIntensity`, plus dark smoke. Fuel vapour is suppressed while burning. |
| `destroyed` + `outcome: structural-failure` | Heavy breakup smoke and debris burst; no flame even if a stale `onFire` flag remains. |
| `onFire` extinguished / repaired / replaced | Flames clear immediately on extinguish; repair, aircraft swap, hidden view or restart clears that source's particles. |

`deriveDamageEffectProfile()` is exported for regression tests. `assignRuntimeProfile()` uses the same rules without per-frame heap allocation.

## Cowl and fuel anchors (coordinated with D03)

`AircraftAttachmentPoints` now exposes two anchor pairs on both the Sopwith Camel and Fokker Dr.I, matching the D03 cowl side and fuel tank surfaces so D04 adds no duplicate decals or overlapping static marks:

- `engineCowl.left/right`: cowl side walls at `x = ±0.45 m`, `y = -0.04 m`, `z ≈ -1.54 m` (Camel) / `-1.55 m` (Fokker). Used for cowl smoke and flamed licks; clear of the upper wing, cockpit eye (`0, 0.68, 0.18`) and physical sight line.
- `fuelTank.left/right`: tank side walls around `z = -0.35 m`; `fuelTank.vent`: rear fuel-deck vent at `z ≈ 0.72–0.80 m`. Fuel vapour alternates sides/vent so it remains readable in both chase and cockpit views.
- Existing `engineExhaust` remains the fallback anchor for legacy two-argument `DamageEffects.update()` calls.

Player flames are shorter and smaller than enemy flames: they emit from alternating cowl sides, travel at most ~0.5 m/s aft with a lifetime of ~0.16–0.22 s, stay beside the cowl below the cockpit sightline, and never spawn on the upper wing or ahead of the propeller. Enemy bursts retain a slightly larger presentation.

## Pooling and stale-trail lifecycle

- One `DamageEffects` instance now serves the entire 2v2 scene (previously the second pair had its own `DamageEffects`), so damage effects stay at **3 constant instanced draw calls** in 2v2 instead of 6.
- Global pools remain strictly bounded: **160 smoke/vapour billboards**, **48 flames**, **36 debris parts**. Each slot records its owning source (`player`, `wingman`, `enemyLead`, `enemyWing`, or `event`), so per-source cleanup is exact.
- Source identity is tracked by `snapshot.aircraftId`. Changing the ID (aircraft swap), hiding the view, repairing, extinguishing or resetting clears that source's particles immediately; extinguishing also clears dark fire smoke and resets flame/smoke accumulators.
- `DamageEffects.reset()` clears all pools, sources, accumulators and RNG state on restart. No stale trails persist through repairs, extinguishing, swaps, camera toggles, quality rebuilds or restarts.

## Rendering cost

Measured on the same `deepseek/d04` branch; values vary slightly by run and CPU load.

| Measurement | Intact | All four burning + leaking + engine out | Delta |
| --- | ---: | ---: | ---: |
| Effect instances (logical draw calls) | 3 | 3 | 0 |
| 2v2 scene draw calls (Chromium/SwiftShader, 1280×720) | 173 | 173 (effects only) | **0** |
| 2v2 scene triangles / geometries / textures | 172,118 / — / 47 | 172,118 / — / 47 | **0** |
| Combined with D03 static damage decals | 173 | 189 (+16 D03 visual layers) | +16 D03 only |
| Effect update cost (`vitest`, 4 aircraft, 10,000 frames) | 0.0098 ms/frame | 0.0392 ms/frame | +0.0294 ms/frame |

The last row is a measured 2v2 `updateAll()` steady-state benchmark (range across runs roughly 0.004–0.010 ms/frame intact and 0.016–0.040 ms/frame worst-case). Particle counts remained within `maxSmoke: 160`, `maxFlames: 48`, `maxParts: 36` in the 2v2 browser capture (`activeSmoke: 32`, `activeFlames: 9`, `activeSources: 4`).

## Visual evidence

All captures are real game frames from `e2e/damage-effects-d04.spec.ts` at 1280×720 desktop Chromium/SwiftShader, default chase distance or cockpit view. Player snapshots are isolated per row; these historical D04 frames opt into Arcade so the old damage panel remains visible for comparison with the current Standard layout in [docs/screenshots/d06/](screenshots/d06/README.md).

| Frame | State | What it shows |
| --- | --- | --- |
| [01-leak-chase.png](screenshots/d04/01-leak-chase.png) / [02-leak-cockpit.png](screenshots/d04/02-leak-cockpit.png) | Fuel leak (`fuel .586`, `leakingFuel: true`, no fire) | Pale fuel vapour only; no flame and no grey exhaust smoke. |
| [03-heavy-smoke-chase.png](screenshots/d04/03-heavy-smoke-chase.png) / [04-heavy-smoke-cockpit.png](screenshots/d04/04-heavy-smoke-cockpit.png) | Engine critical (`engine .28`, `smokeLevel: heavy`, no fire) | Heavy dark oil smoke; no flame; HUD reads Critical. |
| [05-engine-out-chase.png](screenshots/d04/05-engine-out-chase.png) / [06-engine-out-cockpit.png](screenshots/d04/06-engine-out-cockpit.png) | Engine failed (`engine 0`, `engineFailed: true`) | Heavy oil smoke with stopped engine; HUD reads Engine out; never fire. |
| [07-fire-chase.png](screenshots/d04/07-fire-chase.png) / [08-fire-cockpit.png](screenshots/d04/08-fire-cockpit.png) | Live fire (`onFire: true`, fuel .42, engine .52) | Short flames at both cowl sides under the wing, dark smoke above; cockpit ring-and-bead sight remains clear and aligned. |
| [00-intact-chase.png](screenshots/d04/00-intact-chase.png) | Intact baseline | Clean airframe, no trails, HUD Intact. |
| [09-team-2v2-burning.png](screenshots/d04/09-team-2v2-burning.png) | 2v2, all four aircraft burning/leaking | Captured alongside the 173→173 effects-only / 189 combined draw-call measurement. |

The full sequence also verifies extinguishing (flames drop to 0 immediately while vapour resumes), repair (all trails clear), structural failure (smoke and debris, 0 flames), restart (all counts 0, HUD Intact), and that changing between chase and cockpit views keeps effects bound to the same snapshot (no duplicates or stale trails).

## Verification

Run from the `deepseek/d04` branch after `npm ci`:

```sh
npm run typecheck
npm run lint
npm run test
npm run build
npx playwright test e2e/damage-effects-d04.spec.ts
npx playwright test e2e/visual-damage.spec.ts e2e/visual-damage-d03.spec.ts e2e/aircraft-damage.spec.ts e2e/cockpit-view.spec.ts
```

Actual results on this branch (desktop Chromium/SwiftShader):

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run test` — after syncing latest `develop` (`0e1a707`, DS21): 49 test files passed, 3 skipped; **392 passed, 4 skipped** (including 8 new `damage-effects.test.ts` cases).
- `npm run build` — passed (Safari 15 production bundle).
- `npx playwright test e2e/damage-effects-d04.spec.ts` — **2 passed** (chase/cockpit scenarios, transitions, 2v2 pooling/cost measurement).
- `npx playwright test e2e/visual-damage.spec.ts e2e/visual-damage-d03.spec.ts e2e/aircraft-damage.spec.ts` — **4 passed** (D02, D03, A09 regression coverage).
- `npx playwright test e2e/cockpit-view.spec.ts e2e/flight.spec.ts e2e/patrol.spec.ts` — **7 passed** (cockpit sight, flight/ground controls, 2v2 patrol/replay).
- Historic screenshot side effects from regression specs were reverted; only `docs/screenshots/d04/` is added.

### Device status and remaining limits

- All checks above run in desktop Chromium with **software graphics (SwiftShader)**; this does **not** establish physical device support.
- **Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 verification remains pending.** Viewport/device emulation is not a physical-device pass.
- The production bundle still targets `safari15`; no new textures, geometries or materials were added (the existing shared smoke texture and three instanced meshes are reused).
- No dedicated extinguishing control exists in gameplay; extinguishing is covered as a snapshot transition (`onFire: true → false`) and via repair/restart flows. Aircraft swap is covered by source-ID transition and browser restart/quality rebuilds.
- Pilot posture (D05) and removal of the old damage panel from Standard/Immersive (D06) are implemented; down/crash variants and audio tuning remain later slices from the D01 design. See [Damage HUD](DAMAGE_HUD.md).
