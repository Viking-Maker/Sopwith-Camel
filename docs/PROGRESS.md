# Project status

## DS25 - Report campaign developments in the squadron newspaper - In review

From latest `develop` (`cede281`, including D06 #103, D05 #99 and DS26 #108) on `deepseek/ds25` (PR #112). Expands the existing squadron newspaper and `newsView()` with a read-only edition for the latest saved sortie day, joining history and `sectorTurns` strictly by `missionId` with the same control clamping, supply, stage movement, failure reason and historical fallback interpretation as the DS24 combat report. Each operation item lists individual pilot records by ID, personal victory credits, losses, posted replacements and supported strategic consequences; replacements and second crew are never double-counted. Headlines vary deterministically from saved facts and stable IDs, legacy and quiet fallbacks remain, and viewing/reopening/reloading writes nothing. Unit, typecheck, lint, build, dedicated Chromium emulation tests and related newspaper/campaign regressions passed; screenshots are in `docs/screenshots/ds25/`. Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 checks remain pending.

## D06 - Retire the permanent damage panel - In review

From latest `develop` (`4d1761b`) stacked on dependency D05 #99 on `deepseek/d06` (PR #103), retires the permanent silhouette, pilot bar and status label from Standard (default) and Immersive while keeping the old `#damagePlate` as optional **Arcade** / `damagePanel` HUD option. Adds a focusable on-demand Pause **Aircraft condition** summary (all eight sections, status and separate Gun heat), concise top-left `#safetyWarnings` for fire, engine failure, pilot injury bands, fuel leak and disabled guns with duplicate suppression, and keeps overheating distinct from damage. Preserves compass, orders, arrows, sight, landing aids, service controls and D05 injury effects; cockpit view keeps pilot warnings and Pause tail/pilot details accessible with models hidden. `e2e/damage-hud-d06.spec.ts` passes 6 tests covering before/after, every preset × camera at phone/iPad/Xbox sizes, real airfield Repair/Treat/Switch transfer, low detail and Reduced/Off injury effects, layout-shift checks and 2v2 controls; unit tests cover repair/treatment/transfer/replacement lifecycle. Typecheck, lint, 438 unit tests, build and affected browser regressions passed in desktop Chromium/SwiftShader; physical Xbox Series X, Android phone and iPad mini 4 checks remain pending. See [Damage HUD](DAMAGE_HUD.md) and `docs/screenshots/d06/`.

## D05 - Pilot injury posture and animation - In review

From latest `develop` (`4d1761b`, including D03 #95, D04 #98 and DS26 #108) on `deepseek/d05`, maps the existing pilot health bands to upright, wounded, critically wounded and zero-only incapacitated poses on the Sopwith Camel player/wingman. Torso, head, both arms and scarf pivot together, with a 0.4 s smoothstep blend, 0.4 s identity snap on transfer/replacement, and subtle optional injury marks via the new shared **Injury effects** preference (Full/Reduced/Off) in Settings and pause. Pilot posture reads only pilot health: airframe-only damage/loss leaves a healthy pilot upright, incapacitation requires exactly zero pilot health, and physics/control penalties/fate rules are unchanged. A shared model visibility rule now keeps both the player Camel and the wingman Camel visible for zero-pilot-health `uncontrolled-descent` so the limp pose renders, while other destroyed outcomes remain hidden. Camel stays within the existing LOD budgets (`49`/`43` estimated calls with marks hidden, `50`/`44` with marks visible; High/Low `<=50`/`<=44`); measured low detail actual `112` intact -> `113` calls / `+72` triangles with Full marks -> `112` calls in Reduced. Typecheck, lint, 430 unit tests, build, `e2e/pilot-posture-d05.spec.ts` (4 passed) and 18 relevant existing browser regressions (including D04) passed in desktop Chromium/SwiftShader; physical Xbox Series X, Android phone and iPad mini 4 checks remain pending. See [Pilot Posture](PILOT_POSTURE.md), `docs/screenshots/d05/` and PR #99.

## DS26 - Emergency wingman response during departure - In review

From latest `develop` (`ac11e13`, including DS22 #96) on `deepseek/ds26` (PR #108). Adds a single emergency departure-to-combat handoff for No. 2 when a visible threat, an attack on the lead or an explicit assistance order arrives before the normal five-second formation handoff, gated by 55 m AGL clearance, 26 m/s airspeed and 20 m lead separation. Preserves calm formation joining, grounded holds, player runway priority, aborts, Return to Base, solo flight, order/identity/fuel/ammo/damage state and mission timers; reuses existing C10 combat AI with fresh terrain LOS check before handoff and no double tick or immunity. Fixed-step response/margins, live-enemy campaign demo, screenshots in `docs/screenshots/ds26/`, tests and limits are in [Wingman Departure](WINGMAN_DEPARTURE.md#ds26---emergency-wingman-response-during-departure). Physical Xbox Series X, Android phone and iPad mini 4 checks remain pending.

## DS22 - Live campaign wingman departure and formation join - In review

From latest `develop` including DS21 #94, DS22 connects the accepted DS21 departure controller to live campaign missions. A present wingman starts on the ground at the clear east parking spot with the real Camel gear, identity and damage/fuel/stores; it taxis, holds for the player on/off the strip, takes off, climbs, joins the player's formation station and hands off to the existing Sortie formation AI after five continuous seconds on station. The live adapter owns exactly one controller update and one `Flight.tick` per fixed tick, preserves orders, handles player abort/loss, wingman damage, blocked strip, grounded/airborne Return to Base and early filing, and leaves solo missions without a ground wingman. All three campaign missions still trigger on the player's takeoff and file once. See [Wingman Departure](WINGMAN_DEPARTURE.md#ds22---live-campaign-wingman-departure-and-formation-join) for replay trace, browser evidence in `docs/screenshots/ds22/`, tests and limits. AG17.5 expanded-boundary coordination was posted on PR #105. Physical Xbox Series X, Android phone and iPad mini 4 verification remains pending.

## D04 — Engine smoke, cowling fire and fuel leaks - In review

Synced with latest `develop` (`0e1a707`) on `deepseek/d04` (PR #98). Drives smoke intensity, burning, engine failure and fuel vapour from the actual damage snapshot. Reuses `DamageEffects` with new D03-aligned cowl and fuel anchors on both models, short player cowl-side flames clear of the upper wing/sight/forward view, distinct structural-breakup and burning-loss effects, and per-source trail cleanup on repair, extinguishing, swaps, view changes and restart. One pooled `DamageEffects` now serves all four 2v2 aircraft at 3 constant instanced draw calls; effects add 0 draw calls/triangles/textures over the intact scenario (173→173; 189 with D03 decals), and the 2v2 worst-case update benchmark is ~0.04 ms/frame vs ~0.01 ms/frame intact. Physics, warnings and `#damagePlate` are preserved. See [Damage Effects](DAMAGE_EFFECTS.md) and `docs/screenshots/d04/`. Physical Xbox Series X, Android phone and iPad mini 4 verification remains pending.

## AG17 · Expand the Western Front battlefield — In review

Synced with latest `develop` (`4739369`) on `antigravity/ag17-battlefield`. Expands the deterministic Western Front sector from `4 km × 4 km` to a recommended `8 km × 8 km` playable battlefield (`WESTERN_FRONT_SECTOR_SPECS['8km']`), while retaining the exact `4 km` baseline fallback and isolating the `20 km` theater experiment (`?sector=4km|8km|20km`). Adds deterministic country/supply roads, Picardy supply railway, Allied & Central Powers front-line and reserve trench belts with No-Man's-Land shell craters, Vert Galant Supply Depot, Allied Field Battery, Bray Stone Crossing, and outer-sector villages/woods/Bapaume Forward Strip. Uses a single watertight center-weighted terrain grid (zero low-altitude seams) while preserving Vert Galant geometry, 360 m approach corridors, service zone, terrain sampling, mission balance, and campaign saves. Syncs roads, supply railway, trenches, depot, and battery onto both the HQ briefing map and AG16 in-flight tactical map. Measured in headless Chromium (SwiftShader): 8 km adds +4 draw calls (`23` world / `24` scene), `9.98 MB` Medium / `4.53 MB` Low est. GPU memory, and keeps 3.9 m/px High detail; 20 km is deferred until tiled texture streaming. See [WORLD.md](WORLD.md#expanded-western-front-battlefield-ag17) and `docs/screenshots/ag17/`. Physical Xbox Series X Edge, Android phone Chrome, and iPad mini 4 Safari 15 verification remains pending.

## D03 · Fuselage, cowling, fuel and gun visual damage — In review

From latest develop `11dc53e` on `deepseek/d03`, extends the approved [D01 design](DAMAGE_VISUALS.md) and D02 controller to `structure`, `engine`, `fuel` and `guns` on the Sopwith Camel and Fokker Dr.I. Localized punctures/torn fabric, damaged cowling with restrained oil marks, leaking-only fuel staining around the tank, and visible gun-mount damage reuse the existing thresholds and snapshot fields (`leakingFuel` explicitly gates fuel stains; holes alone never imply leak or fire). The controller keeps deterministic prefix layouts, clears on repair/restart/quality rebuild/aircraft replacement and preserves a damaged replacement's own snapshot. Rendering stays bounded: 1 shared geometry, 3 procedural textures, 4 materials, up to 4 instanced draw calls per damaged aircraft (0 while intact, 173 instances max), with `forceSinglePass` keeping transparent decals to one pass. Measured 2v2: 172 intact → 188 damaged calls (+16 = 4 × 4 aircraft); steady update ~0.14–0.27 µs per aircraft. Unit, typecheck, lint, build, dedicated Playwright (`e2e/visual-damage-d03.spec.ts`) and relevant regressions passed; physical Xbox/Android/iPad verification remains pending. See [Damage Visuals](DAMAGE_VISUALS.md) and `docs/screenshots/d03/`.

## DS20 · In review

From latest develop `8a998ba` including the #87 campaign HUD, DS20 connects a living campaign wingman's **Return to Base** order to the accepted DS19 controller through a single fixed-step simulation owner. The wingman takes over its actual pose, speed, rates, throttle, damage, fuel and ammunition, uses live runway occupancy with player final priority, goes around when blocked, taxes clear with ordinary ground controls to an east-side safe spot and reports `Landing`, `Holding`, `Going around`, `Taxiing`, `Parked` or `Unable to land` in the existing No. 2 readout. Off-field or damaged/fuel-starved outcomes follow real `Flight.tick` physics; no teleport, despawn, invented landing event or extra old-style save transaction occurs. See [WINGMAN_RETURN.md](WINGMAN_RETURN.md) for the replay, Chromium evidence, before/after cost and limits. Unit, campaign integration and dedicated Playwright checks passed; physical Xbox, Android and iPad checks remain pending. Astra19 #77 shared files were rechecked before submission.

## D02 · In-world visual damage prototype — In review

From develop `8a998ba` on `deepseek/d02-visual-damage`, implements the first slice of the approved [D01 design](DAMAGE_VISUALS.md): a reusable snapshot-driven visual damage system for independent left wing, right wing and tail sections on both the Camel and Fokker Dr.I. Progressive bullet holes, torn fabric, exposed ribs and fabric strips follow the existing `0.72`/`0.35` thresholds, stay localized and deterministic, and clear on repair, restart or aircraft replacement. Draw cost is 0 calls while intact and at most 3 shared instanced calls per damaged aircraft; the old damage panel is retained for comparison. See [Damage Visuals](DAMAGE_VISUALS.md) and the four 1280×720 chase-distance `docs/screenshots/d02/` captures. Typecheck, lint, 327 unit tests, build, dedicated Playwright suite and relevant combat/flight browser regressions passed. Physical Xbox Series X, Android phone and iPad mini 4 checks remain pending.

## Campaign flight fixes · In review (#83, #84)

Operational flights skip the practice range. The compass shows the current task, return status or filing prompt. Pause explains failed objectives. Mission rules and saves remain unchanged. Physical Xbox, Android and iPad checks are pending.

## Clear-Sky Flight HUD · Ready for merge

Based on develop `b893b4d` on `antigravity/hud-clear-sky`, moves the winged brass compass bezel (mode wing, heading tape, enemy range/hits) from the top edge to the bottom-center footer between the Camel damage silhouette and `GUNS Ready` so the upper sky stays unobstructed for spotting enemies, stacks **Pause** above **Flight Tools** vertically along the top-right edge, moves the **View** (`#cameraBtn`) toggle into the left-opening Tools popover (preserving Xbox `Y` and keyboard `V`), lifts `#wingStatus` above the bottom bezel, and relaxes the upper off-screen enemy cue margin. Verified with typecheck, lint, 299 unit tests, production build, and Chromium Playwright HUD/cockpit/flight suites across phone, iPad, and 1280×720 TV viewports. Physical Xbox, Android phone, and iPad mini verification remain pending.

## Brass Aviator Gauges HUD · Merged in PR #72

Based on develop `9fb1369` on `antigravity/brass-aviator-hud`, the flight [HUD](HUD.md#brass-aviator-gauges-layout) switches to the Brass Aviator Gauges layout (Mockup 2): a centered winged brass compass bezel with base bearing pip, a horizontal top-right Camera/Tools/Pause medallion row, a curved left-edge brass throttle arc slider, vintage analog Airspeed/Altimeter micro-dials with outer Fuel/Ammo supply arcs, a borderless translucent Camel damage silhouette, an integrated gun-heat ring around `FIRE`, contextual `Brake`, ground-only `.workshop` servicing, safe-zone off-screen cues, and automatic touch-cluster hide on active gamepad input. Physical Xbox, Android phone, and iPad mini verification remain pending.

## Astra18 · In review

From develop d79e490, [Mission Orders](CAMPAIGN.md#astra18--mission-orders) connects headquarters to three ground-start operations. The flight can return, service, relaunch and file a single turn for the crew. The briefing (DS10), post-sortie reports (DS11) and mission log (DS12) use the same campaign records. Automatic tests cover live combat, landing, inventory, pilot replacement and v1 to v2 continuity. Physical device checks remain pending.

## DS09 · In review

Based on develop 713123b, the Headquarters **Aircraft** entry opens a read-only readiness board (`src/campaign/presentation/aircraft-board.ts`). It shows serviceable, damaged and lost totals plus individual serial, model, condition and sortie count, with serviceable aircraft first and text and shapes for each condition. A zero-ready notice appears when no airframe is serviceable. Previous and Next page long inventories, and Back, Escape or controller B returns focus to Aircraft. Unit tests and Chromium browser tests cover the fresh four-Camel stock, mixed, all-unavailable, duplicate-model, long-inventory and unchanged-save cases, including simulated Xbox, touch and keyboard input. Physical Xbox, Android and iPad verification remains pending. Saves, service controls, model selection, swaps and flight integration are unchanged.

## Astra17 · In review

Based on develop 225b651, [Airfield Drill](AIRFIELD_SERVICE.md) connects C12 and DS04 to a live First Contact battle. Check short final, runway departure, interruption and roster continuity with the unit and browser tests linked there. Physical Xbox, Android and iPad verification and campaign sortie integration remain pending.

## Astra16 · In review

Started from develop d635c04 after #34 and #35. [Campaign](CAMPAIGN.md) adds local slots, pilot creation and headquarters. The outcome handler records loss and replacement in tests. Connecting a playable campaign sortie is future work. Check first posting time and navigation on the three physical devices.

## A14 / Astra15 · Merged in PR #34

[Quick Dogfight patrols](PATROL.md) integrate C11 from develop 391d5f3. Lead a second Camel, watch the survivor or replay the team result. Verify controller timing, touch targets and performance on the three required devices before any expansion.

## A13 / Astra14 · Merged in PR #33

Codex started [persistent settings and controller continuity](SETTINGS.md) from develop ad5ed46. Simulated Xbox and touch loops passed in Chromium. Physical Xbox Edge input mode, Android and iPad verification remain open.

## A12 / Astra13 · Merged in PR #32

[HUD presets and overrides](HUD.md) share device preferences in Settings and pause. Standard retains the Sol01 cues. Physical Xbox, Android and iPad verification remains pending.

## A12 / Sol01 · [PR #31](https://github.com/Viking-Maker/Sopwith-Camel/pull/31)

Historical targeting and [two-aircraft combat reports](QUICK_DOGFIGHT.md) replace the visible diamond and show both aircraft's final condition. The off-screen arrow remains. Physical Xbox Series X, Android and iPad verification is pending. The owner accepts the current cockpit for now. Defer refinements.

## C12 · Merged in [PR #30](https://github.com/Viking-Maker/Sopwith-Camel/pull/30)

[Airfield servicing and inventory](AIRFIELD_SERVICE.md) on [codex/c12-airfield-service](https://github.com/Viking-Maker/Sopwith-Camel/compare/develop...codex/c12-airfield-service) starts from develop 5932a86 after C11 merged. The simulation supports timed service, facility damage and exclusive swaps. Seed 91 sends two rounds into the parked aircraft on the final refuel tick and interrupts the job without granting fuel. Standalone modes stay independent. Future ground-capable missions own playable integration. Physical device verification is pending.

## C11 · Merged in PR #29

[Multi-aircraft combat session](COMBAT_SESSION.md) on [codex/c11-multi-aircraft-combat](https://github.com/Viking-Maker/Sopwith-Camel/compare/develop...codex/c11-multi-aircraft-combat) starts from develop 7367035. C11 wraps C10 for one human and three AI aircraft. Seed 91 replayed 7,200 ticks twice with identical states, 346 shots, 15 hits and one loss. [PR #29](https://github.com/Viking-Maker/Sopwith-Camel/pull/29) implementation 0b09e97 passed typecheck, lint, 207 unit tests with benchmarks enabled, production build and 52 Chromium checks. No deployment or physical device verification. A14 owns playable integration and device profiling after merge.

## Current handoff · December 27, 2026

[Resume from the master plan](MASTER_PLAN.md) · [Next assignments](TASKS.md) · [Play Quick Dogfight](https://sopwith-camel.jgust74.workers.dev/flight/?mode=dogfight)

A11 [#28](https://github.com/Viking-Maker/Sopwith-Camel/pull/28) adds cockpit view. Check physical sight alignment and controls before A12, followed by A13. C10 [#27](https://github.com/Viking-Maker/Sopwith-Camel/pull/27) merged at e49c07e. See [Formation AI](FORMATION_AI.md) for headless results and limits. Playable 2v2 integration belongs to A14.

| Merged work | GitHub record |
| --- | --- |
| C01–C04, A01–A02 · scaffold and live diagnostics | [#1](https://github.com/Viking-Maker/Sopwith-Camel/pull/1) [#2](https://github.com/Viking-Maker/Sopwith-Camel/pull/2) [#3](https://github.com/Viking-Maker/Sopwith-Camel/pull/3) [#4](https://github.com/Viking-Maker/Sopwith-Camel/pull/4) [#5](https://github.com/Viking-Maker/Sopwith-Camel/pull/5) [#6](https://github.com/Viking-Maker/Sopwith-Camel/pull/6) |
| C05 flight math, Worker setup, A03 Camel, A04 countryside and supplied music | [#7](https://github.com/Viking-Maker/Sopwith-Camel/pull/7) [#8](https://github.com/Viking-Maker/Sopwith-Camel/pull/8) [#9](https://github.com/Viking-Maker/Sopwith-Camel/pull/9) [#10](https://github.com/Viking-Maker/Sopwith-Camel/pull/10) [#11](https://github.com/Viking-Maker/Sopwith-Camel/pull/11) |
| C06 Free Flight, C07 landing, A05 airfield menu | [#12](https://github.com/Viking-Maker/Sopwith-Camel/pull/12) [#13](https://github.com/Viking-Maker/Sopwith-Camel/pull/13) [#14](https://github.com/Viking-Maker/Sopwith-Camel/pull/14) |
| C08 gunnery, A06 Dr.I, C09 pilot AI, A07 First Shots | [#15](https://github.com/Viking-Maker/Sopwith-Camel/pull/15) [#16](https://github.com/Viking-Maker/Sopwith-Camel/pull/16) [#17](https://github.com/Viking-Maker/Sopwith-Camel/pull/17) [#18](https://github.com/Viking-Maker/Sopwith-Camel/pull/18) |
| Safari 15 startup fix, A08 First Contact, Xbox sound and sight, A09 damage | [#19](https://github.com/Viking-Maker/Sopwith-Camel/pull/19) [#20](https://github.com/Viking-Maker/Sopwith-Camel/pull/20) [#21](https://github.com/Viking-Maker/Sopwith-Camel/pull/21) [#22](https://github.com/Viking-Maker/Sopwith-Camel/pull/22) |
| A10 Quick Dogfight including post-crash timing fix, T01 three-device scope | [#23](https://github.com/Viking-Maker/Sopwith-Camel/pull/23) [#24](https://github.com/Viking-Maker/Sopwith-Camel/pull/24) |

**Current evidence.** [Quick Dogfight](QUICK_DOGFIGHT.md) adds briefing, difficulty, combat observation, one-shot result and replay. Preserve the post-crash timing fix in ec9f056. The [T01 integration run](https://github.com/Viking-Maker/Sopwith-Camel/actions/runs/52181124868) passed. See [device notes](TESTING.md#physical-device-matrix) for the owner's separate playtests. Sol01 addresses the missing enemy condition and visible diamond. The remaining feedback covers Xbox browser control transitions and distant impact audio. See [Tasks](TASKS.md) for when to address each.

## Historical implementation notes

The following entries describe the state at each handoff. Earlier pending tests and proposed follow-ups are superseded by the current handoff and device matrix.

**December 27, 2026 · A11 (PR #28).** Implemented on `antigravity/a11-cockpit-view` from `e6cca2e`: first-person Sopwith Camel cockpit camera (`src/flight/camera.ts`), live 5-gauge mahogany instrument panel (`src/aircraft/textures.ts`), ballistically aligned physical RFC ring-and-bead gunsight (`src/aircraft/sopwith-camel.ts`), Xbox `Y` / keyboard `V` / touch / pause toggling with local persistence, and [Cockpit View](COCKPIT_VIEW.md) with 8 Chromium screenshots. Physical Xbox Series X Edge, Android Chrome, and iPad mini 4 Safari 15 verification remain pending.

**December 27, 2026 · T01.** The owner narrowed hardware verification to Xbox Series X, Android phone and iPad mini 4 after testing First Contact. Use the [device matrix](TESTING.md#physical-device-matrix) for future work. See [Decision 18](DECISIONS.md#revisions).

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
- A08 on `antigravity/a08-first-contact` (branched from `5110a63b`) adds the playable one-on-one First Contact encounter (`/flight/?start=air&encounter=1`, **Main Menu → Free Flight → First Contact**) pairing the Sopwith Camel with an AI-controlled Fokker Dr.I `425/17` via `createPilot()` and shared 60 Hz `stepFlight` (`src/flight/encounter.ts`), two-way C08 `Combat` with terrain occlusion and typed A09 `DamageEvent` output, 4-draw-call multi-shooter VFX (`src/flight/gun-effects.ts`), smooth enemy focus camera (**LT** / **Shift** / **T** / touch **FOCUS**), distance-attenuated enemy audio/near-miss cues (`src/audio/gun-sfx.ts`), and restrained WWI combat HUD (enemy marker, distance, offscreen chevron, lead pip, incoming hit feedback) documented in [First Contact](FIRST_CONTACT.md). Physical device validation and Codex AI balance follow-up remain pending.
- A09 on `antigravity/a09-aircraft-damage` (branched from `94165ae`) introduces the shared, typed, renderer-independent component damage system (`src/flight/damage.ts`) tracking structure, engine/propeller, left/right wings, tail/rudder, fuel system, guns, and independent pilot health across both the Sopwith Camel and Fokker Dr.I via existing A08 `DamageEvent`s. Adds bounded 3-draw-call pooled smoke/fire/breakaway VFX (`src/flight/damage-effects.ts`), procedural damage audio (`src/audio/gun-sfx.ts`), compact color-coded aircraft silhouette HUD (preserving PR #21 clean gunsight without X hit markers, boosted gun volume, lowered music, and PR #19 Safari 15 build target), multiple non-explosion destruction outcomes, no in-flight healing, and `serviceEligible` repair gating documented in [Aircraft Damage](AIRCRAFT_DAMAGE.md). Physical device verification and AI difficulty evaluation remain pending.
- [Workers deployment](DEPLOYMENT.md) serves diagnostics. Verify each new build before device tests.

## Handoff

For each merged task record its ID, commit or pull request, checks run, preview link if available, remaining risk and next assignment. Keep device results in [testing](TESTING.md).
