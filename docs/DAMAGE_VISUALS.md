# D03 — In-world aircraft visual damage: fuselage, cowling, fuel and guns

**Status:** implemented slice for review · builds on the approved D01 design (PR #85) and D02 wing/tail prototype (PR #88) · D06 retired the default HUD panel; optional Arcade panel remains

D03 extends the reusable, snapshot-driven visual damage layer from wings and tail to the rest of the static airframe on both the **Sopwith Camel** and **Fokker Dr.I**. It maps the real damage snapshot fields and the existing section thresholds onto localized punctures, torn fuselage fabric, damaged cowling, restrained oil marks, leaking-only fuel staining and visible gun-mount damage. Physics, combat balance, HUD markup, warnings and the existing damage model are unchanged. Pilot pose, animated smoke/fire, audio, gun behavior and HUD changes remain later slices.

![Combined airframe damage at normal chase distance](screenshots/d03/05-camel-chase-combined.png)

## Scope of this slice

- **Sections:** `leftWing`, `rightWing`, `tail` (from D02) plus `structure`, `engine`, `fuel` and `guns`. A section only receives marks when its own condition is below the intact threshold, so a healthy adjacent section stays clean (for example the starboard wing in the combined captures remains pristine).
- **Visual mapping**
  - `structure` → localized punctures, torn and frayed fuselage fabric, exposed frame/rib strips and a few hanging linen strips along the aft/mid fuselage.
  - `engine` → punctures and torn metal on the cowling plus restrained dark oil streaks on the forward/aft engine-bay shoulders.
  - `fuel` → tank-area punctures when damaged and localized wet amber staining around the tank **only** when the snapshot's `leakingFuel` is true.
  - `guns` → punctures and dark bent-metal mount debris around the synchronized gun breeches/mounts, kept outside the central sightline.
  - `leftWing` / `rightWing` / `tail` → D02 bullet holes, torn fabric, ribs and strips, unchanged; `wingDetached` still hides the lost wing bay and shows maximum critical wear.
- **Snapshot truth:** fuel stains are gated by the actual `leakingFuel` field as well as the fuel threshold. Fabric holes or tears alone never add leak or fire marks, and `onFire` does not add static flame marks in this slice (animated fire/smoke stays with `DamageEffects` for a later slice).
- **Pilot posture (D05):** see [Pilot Posture](PILOT_POSTURE.md) for the separate articulated Camel pilot/wingman injury rig (upright/wounded/critical/zero-only incapacitated poses, 0.4 s blend, optional subtle marks via Full/Reduced/Off). It reads only pilot health and does not alter the section thresholds or decals here.
- **D04 smoke/fire/leak:** implemented in [Damage Effects](DAMAGE_EFFECTS.md) from the same snapshot, with short cowl-side flames and fuel vapour; this page remains the static airframe decal slice.
- **Not covered in D03:** audio, gun-behavior changes, crash/down variants, Fokker pilot articulation and physical-device tuning beyond documented budgets. D06 later retired the permanent panel from Standard/Immersive while keeping it optional in Arcade and adding warnings plus Pause summary ([Damage HUD](DAMAGE_HUD.md)).

## Threshold mapping

The existing HUD silhouette thresholds are reused unchanged: intact `>= 0.72`, damaged `0.35–<0.72`, critical `< 0.35`, and a wing can be `lost` when the snapshot reports `wingDetached`. Counts grow monotonically inside each band and are derived from the condition value; earlier features never move or disappear as more hits land.

| Section | Tier | Holes | Tears | Ribs / frame | Strips | Stains | Fragments |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Wing | damaged | 7–11 | 1–2 | 2 per tear | 1–2 | 0 | 0 |
| Wing | critical | 12–18 | 4–5 | 2 per tear | 3–4 | 0 | 0 |
| Wing | lost (`wingDetached`) | 18 | 5 | 10 | 4 | 0 | 0 |
| Tail | damaged | 4–7 | 1–2 | 2 per tear | 1–2 | 0 | 0 |
| Tail | critical | 8–14 | 2–4 | 2 per tear | 2–3 | 0 | 0 |
| Structure | damaged | 6–9 | 1–2 | 2 per tear | 1–2 | 0 | 0 |
| Structure | critical | 10–14 | 2–4 | 2 per tear | 2–3 | 0 | 0 |
| Engine | damaged | 5–8 | 1–2 | 0 | 0 | 2–3 | 0 |
| Engine | critical | 8–12 | 2–3 | 0 | 0 | 3 | 0 |
| Fuel | damaged | 3–5 | 0 | 0 | 0 | 2–4 when `leakingFuel` | 0 |
| Fuel | critical | 5–8 | 0 | 0 | 0 | 4–5 when `leakingFuel` | 0 |
| Guns | damaged | 3–5 | 0 | 0 | 0 | 0 | 2–3 |
| Guns | critical | 5–7 | 0 | 0 | 0 | 0 | 3 |

All sections are clean at `>= 0.72` or unknown/NaN condition. Fuel holes with `leakingFuel: false` show no stains even at critical fuel condition (covered by tests).

## Architecture and rendering

`src/aircraft/visual-damage.ts` remains the single reusable controller:

- `computeVisualDamageState(input)` / `visualDamageSignature(input)` map a snapshot to seven section states and a compact 53-bit numeric signature (`0` when intact). The per-frame update signature path is allocation-free.
- `createAircraftVisualDamage(aircraft)` attaches one `visual_damage` group to any `AircraftInstance`; layout matrices are deterministic from fixed seeds and cached per aircraft specification. New fuselage and cowling surfaces sample the same station/cowl profiles as the Camel and Fokker models, with outward normals and small decal offsets so marks stay attached to the skin.
- `update(snapshot)` applies a snapshot and returns `true` only when the visible signature changed. A changed `aircraftId` rebinds cleanly, so a replacement starts from its own snapshot — undamaged replacement stays clean and a damaged replacement keeps only its own damage. Missing/stale marks cannot survive repair, restart, quality-change disposal/recreate or airframe replacement.
- `clear()` returns a model to clean visual damage; `getState()` / `getStats()` expose inspection data to tests, diagnostics and `__FLIGHT__`.
- `src/flight/view.ts` owns one controller per player, enemy and 2v2 wingman; `visualDamageStats()` now reports all four 2v2 controllers. `src/flight/entry.ts` only adds test/telemetry plumbing (`wingman`/`enemyWing` targets in `applyTestDamage`, team snapshot refresh, and wingman/enemyWing stats); no gameplay rule reads from the visual layer.
- `forceSinglePass: true` on the double-sided transparent decal materials keeps each decal layer to one actual render call; D02's two transparent layers no longer pay the engine's two-pass double-sided cost.

### Determinism, locality and persistence

- Layout anchors and sizes use fixed seeds per aircraft type/section; there is no `Math.random()` and no frame-time dependence.
- Feature counts only select a prefix of each fixed section layout, so damage grows progressively and does not jitter or relocate per frame.
- Nothing resets or decays in flight. Only a repaired snapshot, an explicit restart/reset (`clear()`), a quality/model rebuild, or an aircraft identity change clears/replaces marks.
- Fuel stains require both a damaged fuel section and `leakingFuel: true`; fire/animated smoke are not inferred from holes or fabric damage.
- Since D06 the old `#damagePlate` panel is opt-in only in Arcade; Standard/Immersive read in-world marks, warnings and the Pause condition summary.

## Performance budget and added cost

Designed for the required matrix: Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15.

| Resource | D02 | D03 | Added cost |
| --- | ---: | ---: | --- |
| Shared `PlaneGeometry` | 1 | 1 | 0 |
| Shared procedural textures | 2 (hole 128², tear 256²) | 3 (same + stain 256²) | +1 texture (256×256, once per page) |
| Shared materials | 3 | 4 | +1 stain material |
| Instanced layers / logical draw calls per damaged aircraft | 3 | 4 (stains layer only when oil/fuel marks exist) | +1 call only when staining is present |
| Actual render calls per damaged aircraft | up to 5 (holes/tears double-sided transparency cost 2 passes each + 1 solid) | up to 4 (`forceSinglePass`) | −1 when all layers are active |
| Instances capped per aircraft | 103 | 173 (91 holes, 21 tears, 53 solids, 8 stains) | +70 bounded instances |
| First damaged render GPU uploads | textures +2 | textures +2 or +3 depending on layer use | at most +1 |

- **Zero draw calls while intact** — all four instanced meshes stay hidden with count `0`.
- No geometry/texture/material generation on the per-frame path, no heap allocation in `visualDamageSignature`, and no instance buffer rewrite while the snapshot signature is unchanged; `getStats().rebuilds` stays flat across repeated frames and is asserted in unit and browser tests.
- Layouts are cached per aircraft type; new fuselage/cowl surface math runs once at layout build, never per frame or per aircraft instance.
- **Measured update cost** (Vitest/Node, 20,000 iterations of 4 controllers in 2v2, unchanged snapshots): intact **0.0006 ms/frame** (0.14 µs per aircraft update), damaged **0.0011 ms/frame** (0.27 µs per aircraft update), with zero extra rebuilds after the first damaged bind. Values vary slightly by run (~0.0005–0.0009 / 0.0010–0.0018 ms/frame).
- **Measured 2v2 draw calls** (Playwright desktop Chromium/SwiftShader, 1280×720, all four aircraft damaged across six sections with a healthy starboard wing): intact **172** calls → damaged **188** calls, **+16** calls = exactly 4 visual layers × 4 aircraft; per-plane visual draw calls `[4, 4, 4, 4]`; textures 47 → 50 (+3 shared procedural textures), geometries 168 → 169 (+1 shared quad); per-plane `rebuilds` `[1, 1, 1, 1]` and unchanged after 5 further ticks.

## Verification

Automated checks run on `deepseek/d03`:

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run test` — 45 test files passed (2 skipped platform benchmarks), **353 tests passed** (3 skipped). `src/aircraft/visual-damage.test.ts` has 13 tests covering thresholds, isolated sections, leaking-only staining, no leak/fire from holes, monotonic progression, determinism/shared resources/capacity, persistence, partial repair, service repair, replacement, Fokker reuse, cockpit sightline clearance and 2v2 update-cost measurement.
- `npm run build` — passed.
- `npx playwright test e2e/visual-damage-d03.spec.ts` — passed; covers isolated structure/engine/fuel/guns, combined damage with clean starboard wing, restart/repair reset, quality-change rebuilds without stale or lost marks, chase + cockpit comparisons on both models at 1280×720/844×390/1920×1080, physical-sight alignment, and 2v2 intact-vs-damaged draw measurement.
- `npx playwright test e2e/visual-damage.spec.ts` — passed; D02 wing/tail regression updated for the extended controller and new resource budget.
- Relevant existing browser regressions passed in the same 19-test run: `aircraft-damage`, `first-contact`, `flight`, `gunnery`, `patrol`, `cockpit-view`, `quick-dogfight` (19 passed, desktop Chromium/SwiftShader). Screenshot side effects were reverted for unrelated historic directories.

### Screenshots

Real in-game captures from `e2e/visual-damage-d03.spec.ts` (historical frames opt into Arcade so the old damage panel is visible for comparison with D06 Standard; default normal chase distance 12.8 m unless noted). Phone captures use an emulated 844×390 landscape viewport; Xbox captures use an emulated 1920×1080 viewport. They are browser viewport sizes, not physical-device claims.

| Frame | View / snapshot | What it shows |
| --- | --- | --- |
| [01-camel-structure-only.png](screenshots/d03/01-camel-structure-only.png) | 1280×720 chase, structure damaged | Aft/mid fuselage carries punctures, torn linen, exposed frame and strips; wings/tail/engine/fuel/guns stay clean. |
| [02-camel-engine-only.png](screenshots/d03/02-camel-engine-only.png) + [02b cockpit](screenshots/d03/02b-camel-engine-only-cockpit.png) | 1280×720 chase + cockpit, engine damaged | Damaged cowling plus restrained dark oil trail; cockpit view shows the oil marks on the forward shoulders without sight obstruction. |
| [03-camel-fuel-leak.png](screenshots/d03/03-camel-fuel-leak.png) + [03b cockpit](screenshots/d03/03b-camel-fuel-leak-cockpit.png) | 1280×720 chase + cockpit, fuel 0.586 + `leakingFuel: true`, `onFire: false` | Amber wet staining around the tank and local punctures; no fire cues; healthy structure/engine/guns. |
| [04-camel-guns-only.png](screenshots/d03/04-camel-guns-only.png) + [04b cockpit](screenshots/d03/04b-camel-guns-only-cockpit.png) | 1280×720 chase + cockpit, guns damaged | Dark mount debris and punctures around the breeches; sight ring/bead stays centered and clear. |
| [05-camel-chase-combined.png](screenshots/d03/05-camel-chase-combined.png) | 1280×720 chase, all six airframe sections damaged, right wing 0.82 clean | Combined markings with a clean adjacent starboard wing; tank staining distinct from structural tears and gun/engine oil. |
| [06-camel-cockpit-combined.png](screenshots/d03/06-camel-cockpit-combined.png) | 1280×720 cockpit, combined damage | Forward deck/cowl marks stay local and the physical ring-and-bead sightline remains clear. |
| [07-fokker-chase-combined.png](screenshots/d03/07-fokker-chase-combined.png) | 1280×720 chase, Fokker Dr.I combined damage | Same controller/layout reused on the triplane; localized marks visible on the Dr.I while the Camel stays intact. |
| [08-phone-camel-chase-combined.png](screenshots/d03/08-phone-camel-chase-combined.png) | 844×390 phone-sized chase, both models damaged | Layout and marks remain readable at phone viewport size. |
| [09-phone-camel-cockpit-combined.png](screenshots/d03/09-phone-camel-cockpit-combined.png) | 844×390 phone-sized cockpit | Sightline clear and marks readable; no HUD overlap from marks. |
| [10-xbox-camel-chase-combined.png](screenshots/d03/10-xbox-camel-chase-combined.png) | 1920×1080 Xbox-sized TV chase, both models damaged | Readability at TV viewport size. |
| [11-xbox-camel-cockpit-combined.png](screenshots/d03/11-xbox-camel-cockpit-combined.png) | 1920×1080 Xbox-sized TV cockpit | Cockpit sightline and forward marks at TV size. |
| [12-team-2v2-combined.png](screenshots/d03/12-team-2v2-combined.png) | 1280×720 2v2 patrol, all four aircraft damaged | Captured alongside the 172→188 draw-call measurement; each plane uses four instanced layers. |

Note: the game only has a player Camel cockpit camera; the Fokker Dr.I is an opponent model, so its cockpit comparison is the damaged Dr.I visible from the Camel cockpit in the combined cockpit frames rather than a standalone Dr.I cockpit.

### Device status and limits

The checks above ran in desktop Chromium with **software graphics (SwiftShader)**. **Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 verification has not been run** and remains pending; viewport emulation is not a physical-device pass. No claim is made that those devices passed. The budget is bounded (1 shared geometry, 3 textures, 4 materials, at most 4 instanced calls per damaged aircraft, 173 instances, unchanged updates at ~0.1–0.3 µs per aircraft), and the production build still targets Safari 15 with no class static blocks.

Known readability limitation: at exact level chase directly behind the Camel, the upper wing and pilot/cockpit naturally hide part of the forward cowl/gun deck; the marks remain readable on the aft fuselage (structure/fuel) in chase and on the forward shoulders/cowl in cockpit view, and the Fokker's side-view chase capture shows its full airframe damage. No geometry was moved to force visibility at the cost of section locality.

## Next slices (from PR #85)

1. **D04 implemented** - player smoke/fire tuning and cowl-side flame anchors reusing `DamageEffects`; see [DAMAGE_EFFECTS.md](DAMAGE_EFFECTS.md). Still no fire marks derived from holes/fabric.
2. Down/crash variants and a physical-device performance/readability pass on the required hardware matrix. HUD damage-plate retirement is implemented in D06 ([Damage HUD](DAMAGE_HUD.md)).
3. Fokker Dr.I articulated pilot posture if the low-detail opponent budget allows; Camel posture is covered by D05 (see [Pilot Posture](PILOT_POSTURE.md)).
