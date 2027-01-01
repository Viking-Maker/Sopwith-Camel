# Work queue

## DS30 - Follow a replacement into the next operation - Merged in PR #122

DeepSeek track follow-up to Astra21 #119. Verifies killed, captured and injured player continuity from the live two-pilot mission through the report, squadron roll, Continue and next launch. Loss and capture archive the old career without transferring rank, medals, victories or sorties, post one unique successor for 2 April 1918, inherit the sector turn and enemy stage, assign ready aircraft to the successor and surviving wingman, and never add a second recruit on reload or repeat filing. See [Campaign](CAMPAIGN.md), `src/campaign/replacement-continuity.test.ts`, `e2e/campaign-replacement.spec.ts` and `docs/screenshots/ds30/`. Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 checks remain pending.

## DS29 - Fly the wingman orders through a full turnaround - In review

Test-and-evidence pass on `t3/complete-ds29` (synced with `origin/develop` `28fc61a`, including DS28 #111, AG21 #120 and Astra21 #119). Extends `e2e/campaign-service.spec.ts` and `e2e/campaign-wingman.spec.ts` to exercise the full signals-menu turnaround through Return to Base, focus recovery (`Escape`), disabled `Take off and rejoin` during service, occupied-apron waiting/retry, `Cancel service` with zero partial delta, wingman loss interrupting service and hiding `#orders`, early filing during pending treatment with no partial credit, and requested relaunch through `Take off and rejoin`. No DS27 physics or runtime code changed. See `docs/tasks/DS29.md` and `docs/screenshots/ds29/`. Physical Xbox Series X, Android phone and iPad mini 4 checks remain pending.

## Astra21 · Picardy sortie continuity

[PR #119](https://github.com/Viking-Maker/Sopwith-Camel/pull/119) adds a [six-filing regression trace](tasks/Astra21.md) for solo and paired crews across failure, withdrawal and victory. Reload, duplicate and stale filings preserve the expected inventory, briefing and next enemy position. Physical checks remain pending.

## AG21 - Verify the August 1914 opening - In review

Docs-only research on `antigravity/ag21-opening-research` (PR #120). Compares the **Royal Aircraft Factory B.E.2a** (No. 2 Squadron, RFC) against the **Blériot XI / XI-2** (No. 3 Squadron, RFC) with cited museum/archival sources, maps a compressed 3–4 min *First Orders* out-and-back route (**Maubeuge / Pont-Allant → Quévy → Maubeuge**), separates documented geography/equipment from compression, fiction and unresolved claims, and recommends **19 August 1914 · No. 2 Squadron · Maubeuge (Pont-Allant) · B.E.2a** for owner review in [AIRCRAFT.md](AIRCRAFT.md#ag21--august-1914-opening-candidate-owner-review) and [CAMPAIGN.md](CAMPAIGN.md#ag21--proposed-august-1914-opening-owner-review). No fleet or art commissioned yet.

## DS28 · Context-sensitive wingman orders · PR #111

DeepSeek track follow-up to DS26 and merged DS27. The signals menu now filters by No. 2's live phase and offers Hold position (ground braking or safe orbit), Circle airfield, Break off attack (reusing `disengage`), Defend airfield, plain Return to Base separately, Return, service and rejoin, and eligibility-gated Take off and rejoin while keeping the airborne menu short and the existing controller bindings. Touch/keyboard/Xbox D-pad/confirm/back work in the menu; HUD and tactical map share concise acknowledgements and consistent No. 2 status; controller locking covers takeoff, touchdown, taxi and service. Added pure menu/simulation/campaign regression tests and Chromium evidence in [Wingman Orders](WINGMAN_ORDERS.md), `docs/screenshots/ds28/` and `e2e/campaign-orders.spec.ts`. Physical Xbox Series X, Android phone and iPad mini 4 checks remain pending.

## AG20 - Realistic impact sounds and audio refinement - In review

Implemented on `antigravity/ag20-impact-audio` (PR #101) synced with `develop` `0c5bbb1`. Material-specific procedural Web Audio impacts (`canvas`, `wood`, `metal`, `neutral` fallback) replace the sine-wave confirmation tick, with distance attenuation, stereo panning, cockpit/chase balance, deterministic variation, deduplicated playback, a limiter and a 16-voice distant ceiling protecting player guns and impacts. See [Impact Audio](IMPACT_AUDIO.md), `docs/tasks/AG20.md` and `src/audio/gun-sfx.test.ts`. Physical Xbox Series X, Android phone and iPad mini 4 checks remain pending.

## DS27 - Service and relaunch the campaign wingman - In review

DeepSeek track follow-up to DS22/DS26. A returning wingman taxis from the runway to the surveyed west service spot `(-60, -30)`, waits clear of the strip/outside the service zone at `(70, -30)` when occupied, and retries physically after clearance. Shared C12 service advances once per fixed tick for player and wingman; repair/treat/refuel/rearm keep identities, inventories and durations; cancellation, hits, facility destruction/damage, early filing, pause, loss, reload and double reservations are covered. Typed service/rejoin actions and snapshot are exposed for DS28; requested relaunch starts from the actual parked pose with a surveyed west-apron route and player-priority runway crossing. See [Wingman Service](WINGMAN_SERVICE.md), `docs/tasks/DS27.md`, `docs/screenshots/ds27/` and the fixed-step trace (`DS27_TRACE=1 npx vitest run src/campaign/wingman-service-trace.test.ts --reporter=verbose --silent=false`). Physical Xbox Series X, Android phone and iPad mini 4 checks remain pending.

## Astra20 · Persistent target damage and rebuilding · Design review

[Review the proposal](TARGET_RECOVERY.md) against the [completed design checklist](tasks/Astra20.md). Decide whether to trial two confirmed hits and repairs from deliveries at maximum strip readiness. Implementation is separate.

## DS25 - Report campaign developments in the squadron newspaper - In review

Synced with `develop` (`cede281`) on `deepseek/ds25` (PR #112). The squadron newspaper reports the latest saved sortie day with one strategic item per operation, individual pilot records, supported victories, losses, replacements and sector-turn consequences matched by mission ID, deterministic headlines, legacy/quiet fallbacks and read-only storage behavior. See [Campaign](CAMPAIGN.md#astra16--first-posting), `docs/screenshots/ds25/` and `src/campaign/presentation/squadron-news.ts`. Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 checks remain pending.

## DS24 - Show battlefield consequences in the combat report - In review

DeepSeek campaign track follow-up to DS23 (#107). The filed mission report begins with one read-only strategic summary matched to the filed `missionId`, showing recorded result, available failure reason, start/end Allied control, actual percentage-point change, supply outcome, enemy forward stage movement including cap/minimum handling, and emergency serial when issued. Historical saves omit unsupported facts; pilot, wingman, replacement and aircraft outcomes stay separate and viewing never writes storage. See `docs/tasks/DS24.md`, `docs/screenshots/ds24/` and PR #110. Physical Xbox Series X, Android phone and iPad mini 4 checks remain pending.
## DS23 - Show strategic stakes in Mission Orders - In review

Synced with `develop` (`4d1761b`) on `deepseek/ds23` (PR #107). Mission Orders and each operation briefing show read-only current Allied control, derived relative priority, bounded success/failure/withdrawal percentage-point effects and known enemy resupply stages before launch. Fresh and legacy saves without sector turns show stage 0; browsing or cancelling never advances the date. See [Campaign](CAMPAIGN.md#strategic-stakes-ds23), `docs/screenshots/ds23/` and `src/campaign/presentation/strategic-stakes.ts`. Physical Xbox Series X, Android phone and iPad mini 4 checks remain pending.
## D06 - Retire the permanent damage panel - In review

Implemented on `deepseek/d06` (synced with `develop` `4d1761b` and stacked with dependency D05 #99 because #99 is still open): see [Damage HUD](DAMAGE_HUD.md), `docs/screenshots/d06/` and PR #103. Standard (default) and Immersive no longer show the permanent `#damagePlate` silhouette, pilot bar or status label; **Arcade** keeps it as optional **Damage panel** (`damagePanel` HUD option/preset, persisted and resettable). Pause provides an on-demand, focusable **Aircraft condition** summary of all eight sections with percentages/bands, overall status and a separate **Gun heat** row reachable by controller, keyboard and touch. Concise top-left `#safetyWarnings` cover Fire, Engine failed, Pilot incapacitated/critical/wounded, Fuel leak and Guns disabled; duplicate fire/leak and Arcade status text are suppressed; overheating remains distinct from gun damage/disabled state. Cockpit view keeps pilot warnings and Pause tail/pilot details accessible with the models hidden. Matrix evidence covers Arcade/Standard/Immersive × chase/cockpit × phone/iPad/Xbox, real airfield Repair/Treat/Switch transfer, low detail, Full/Reduced/Off injury effects, 2v2 orders/aids and before/after screenshots. Typecheck, lint, 438 unit tests (56 files passed/5 skipped), build, dedicated D06 Playwright (6 passed) and affected browser regressions passed in desktop Chromium/SwiftShader; physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 verification remains pending. No merge or deployment.

## D05 - Pilot injury posture and animation - In review

Implemented on `deepseek/d05` (synced with `develop` `4d1761b` including D03 #95, D04 #98 and DS26 #108): see [Pilot Posture](PILOT_POSTURE.md) and `docs/screenshots/d05/`. Maps the existing pilot health bands (`>=0.72` upright, `0.35-<0.72` wounded, `>0-<0.35` critical, zero-only incapacitated) to articulated torso/head/arm/scarf poses blended over 0.4 s on the Camel pilot and wingman. Injury marks are subtle and optional via the shared **Injury effects** preference (Full/Reduced/Off) in Settings and pause. Airframe-only damage and structural loss leave a healthy pilot upright; the shared visibility policy keeps both player and wingman models visible for zero-health `uncontrolled-descent` so the limp pose renders, while other destroyed outcomes remain hidden. Treatment, transfer of the same pilot and healthy-recruit replacement are covered by unit tests. Camel remains inside the High/Low draw-call ceilings (`<=50`/`<=44`); low-detail actual render cost is 112 intact -> 113 calls / +72 triangles with Full marks -> 112 calls in Reduced. The old `#damagePlate` panel is now opt-in only in Arcade under stacked D06. Physical Xbox Series X Edge, Android phone and iPad mini 4 verification remains pending.

## DS26 - Emergency wingman response during departure - In review

DeepSeek track follow-up to DS22 (#96). Adds a single early departure-to-combat handoff in `CombatSession` and the live wingman departure adapter for credible visible threats, attacks on the lead and explicit assistance orders once safely airborne (55 m AGL, 26 m/s, 20 m separation). Calm five-second formation joining, grounded holds, player runway priority, aborts, Return to Base, solo flight, fuel/ammo/damage and mission timers are preserved; No. 2 regroups under existing AI after danger clears. Fixed-step response times, safety margins, campaign live-enemy demo, screenshots and limits are in [Wingman Departure](WINGMAN_DEPARTURE.md#ds26---emergency-wingman-response-during-departure), `docs/screenshots/ds26/` and PR #108. Physical Xbox Series X, Android phone and iPad mini 4 verification remains pending.

## DS22 - Live campaign wingman departure and formation join - In review

A present campaign wingman starts grounded at the clear east parking spot and uses the DS21 controller with real Camel gear for taxi, player-priority hold, takeoff, climb, join and formation handoff; solo missions have no ground wingman. Orders, damage, fuel, ammunition, player abort/loss, blocked strip, grounded/airborne Return to Base, early filing and all three mission objectives/filings are covered. See [Wingman Departure](WINGMAN_DEPARTURE.md#ds22---live-campaign-wingman-departure-and-formation-join), `docs/screenshots/ds22/` and PR #105 for AG17.5 expanded-boundary coordination. Physical Xbox Series X, Android phone and iPad mini 4 checks remain pending.

## D04 — Engine smoke, cowling fire and fuel leaks — In review

Implementation on `deepseek/d04` (PR #98) extends the existing pooled `DamageEffects` with snapshot-driven light/heavy engine smoke, white fuel vapour, engine-out heavy oil smoke, short cowl-side player flames, structural-breakup versus burning-loss treatment, and clean trail lifecycle on repair/extinguish/swap/view/restart. D03-aligned cowl and fuel anchors are shared by both models; one rendered pool serves all four 2v2 aircraft (3 constant draw calls, 160 smoke / 48 flames / 36 parts). See [Damage Effects](DAMAGE_EFFECTS.md) and `docs/screenshots/d04/`. Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 verification remains pending.

## AG17 · Expand the Western Front battlefield · In review

Synced with `develop` (`4739369`) on `antigravity/ag17-battlefield` (PR #97). Adopts `8 km × 8 km` as the recommended production Western Front sector with deterministic roads, supply railway, front-line/reserve trenches, Vert Galant Supply Depot, Allied Field Battery, Bray Stone Crossing, and outer-sector landmarks (including Bapaume Forward Strip), while keeping `4 km` fallback and `20 km` experiment isolated (`?sector=4km|8km|20km`). Syncs matching battlefield landmarks onto the operational briefing and AG16 tactical maps while preserving Vert Galant geometry, approach clearance, service zones, mission balance, and campaign saves. See [WORLD.md](WORLD.md#expanded-western-front-battlefield-ag17) for repeatable 4 km / 8 km / 20 km measurements and before/after captures. Physical Xbox Series X, Android phone, and iPad mini 4 verification remains pending.

## D03 · Fuselage, cowling, fuel and gun visual damage · In review

Second slice of the approved PR #85 design: see [Damage Visuals](DAMAGE_VISUALS.md). Adds localized fuselage structure, engine cowling/oil, leaking-only fuel staining and gun-mount damage to the shared snapshot-driven controller on both models, keeping the old damage panel and later pilot/fire/HUD slices untouched. Budget: 1 shared geometry, 3 textures, 4 materials, up to 4 instanced draw calls per damaged aircraft, 173 instances. Physical Xbox, Android and iPad verification is pending.

## DS20 · In review

Return to Base now flies a real campaign landing with player runway priority, ground taxi clear and concise No. 2 status feedback. See [WINGMAN_RETURN.md](WINGMAN_RETURN.md). Review the dedicated simulation, campaign integration and Chromium checks; physical Xbox Series X, Android phone and iPad mini 4 verification remains pending.

## #83 and #84 · In review

Check campaign range isolation, the compass order and wingman signal spacing during approach and servicing on the required devices.

Start with the [project plan](MASTER_PLAN.md). The [progress log](PROGRESS.md) records completed work. Check GitHub for an active branch or PR before assigning the same ID. This queue describes planned work, not completed features.

## Astra18 · In review

First playable [campaign missions](CAMPAIGN.md#astra18--mission-orders) connect Astra16 and Astra17. Verify each operation, service under fire, sortie reports, pilot succession and reload on the device matrix. Dynamic fronts, promotions, new aircraft and larger maps remain deferred.

## D02 · Visual damage prototype · In review

First slice of the approved PR #85 design: see [Damage Visuals](DAMAGE_VISUALS.md). Independent left wing, right wing and tail damage uses one reusable snapshot-driven controller, three shared instanced draw calls at most (none while intact), and keeps the old damage panel for comparison. Physical Xbox, Android and iPad verification is pending; later slices cover fuselage/engine/fuel/guns, pilot posture, player fire/smoke tuning and damage-panel removal.

## Assignment order

| ID | Owner | Starting point | Deliverable |
| --- | --- | --- | --- |
| A11 | Antigravity | Merged in PR #28, refinements deferred | Cockpit and physical gunsight |
| A12 / Sol01 | Codex | PR #31 | Historical target cues and two-aircraft combat report |
| A12 / Astra13 | Codex | Merged in PR #32 | HUD presets and individual assistance choices |
| A13 / Astra14 | Codex | Merged in PR #33 | Persistent preferences and controller continuity |
| C10 | Codex | Merged in PR #27 | Multi-aircraft simulation and formation AI |
| C11 | Codex | Merged in PR #29 | [Airborne 2v2 session](COMBAT_SESSION.md) |
| Astra16 | Codex | In review after #34 and #35 | [Campaign saves and pilot creation](CAMPAIGN.md) |
| A14 / Astra15 | Codex | Merged in PR #34 | [Playable 2v2 and wingman orders](PATROL.md) |
| Astra17 | Codex | In review from 225b651 | [Operational airfield and ground servicing](AIRFIELD_SERVICE.md) |
| C12 | Codex | Merged in PR #30 | [Airfield service and inventory](AIRFIELD_SERVICE.md) |

Default to one active feature. Use Astra for Codex tasks of any complexity, prioritizing player needs and dependencies. Sol01 is a historical assignment. Use the Astra IDs above for the next PRs. After Astra16 take the next incomplete package from phase 3 of the [delivery sequence](MASTER_PLAN.md). Split later milestones into reviewable assignments when reached.

## A11 · Cockpit and physical sight

Use branch antigravity/a11-cockpit-view. Work from the existing Camel, camera attachments and gun muzzle positions. Chase remains the initial default. Toggle with Xbox Y, keyboard V or a discreet touch button. Remember the choice locally with a safe fallback. Hide obstructing pilot geometry only for the cockpit and restore it on exit.

Show the wooden instrument panel, working gauges, twin guns, propeller, struts and upper wing. Keep movement subtle. Use the physical sight aligned to actual fire, suppress the duplicate floating ring in cockpit view and preserve the external sight. Retain right-stick look, rear view, LT focus in the air and LT braking on the ground. Keep current target indicators for this evaluation. Do not retune flight or damage.

**Acceptance.** Test all flight modes including runway, practice, First Contact and Quick Dogfight. Compare the sight and real bursts at different ranges. Check clipping, focus transitions, smoke, replay, performance and readability on phone, iPad and TV layouts. Document in docs/COCKPIT_VIEW.md. Record owner feedback before A12.

## A12 · HUD, targeting and combat report

**Sol01 · Historical targeting and combat report.** Visible enemy aircraft use a discreet identification label with range. It fades from 350 m and disappears at 125 m. The red off-screen arrow continues to indicate direction at any range. Dogfight uses its observation banner for a loss. First Contact shows a compact loss notice in the corner contact panel.

The [Quick Dogfight report](QUICK_DOGFIGHT.md) lists **Your aircraft** and **Enemy aircraft** using their final damage snapshots after the observation window. Each lists structure, engine, left wing, right wing, tail, fuel, guns, pilot condition and the loss cause where applicable. A battle victory and an aerial victory claim are recorded separately when the enemy hits terrain.

**Sol01 acceptance.** Verify an undamaged player defeating a damaged enemy, a damaged winner with late damage, defeat, mutual loss and an unrelated enemy crash. Compare the report to both frozen states. Verify a clean Fly Again. Check distant, intermediate, close and off-screen contacts and report layout on desktop, landscape and portrait phone, tablet and TV.

**Astra13 · HUD presets.** Offer Arcade, Standard (default) and Immersive displays with individual assistance choices. Review lead and sight cues with cockpit feedback. Keep the physical sight usable and preserve projectile trajectories and AI.

[Implementation and screenshots](HUD.md) merged in PR #32. Check close identification, independent lead and arrow controls, cockpit sight and device navigation before release.

## A13 · Settings and controller continuity

**Astra14** · [Device settings and recovery](SETTINGS.md) in review. Physical Xbox Edge, Android and iPad checks remain pending.

Connect menu preferences in src/settings/preferences.ts to flight, pause, cockpit, HUD and audio. Keep device settings separate from campaign data. Preserve saved difficulty and camera choice. Validate missing, invalid and unavailable storage. Provide defaults and reset.

Reproduce Xbox Edge returning to browser controls after a screen change. Trace full-page navigation, focus, reserved buttons, controller polling and visibility changes separately from saved preferences. Preserve the chosen game input mode where the browser permits. If Edge requires user activation, show a concise recovery cue and document the limitation. Avoid promising control over a browser-owned setting.

**Acceptance.** Navigate home → briefing → flight → pause → report → replay → home using one controller. Test reload, disconnect, background, reconnect, audio unlock and held-button release. Confirm no accidental boost, shot or menu action. Repeat with touch. Record physical Xbox results separately from simulated input.

## C10 · Formation and opponent logic

**Merged in PR #27.** See the [A14 integration contract and seeded results](FORMATION_AI.md). A13 and A14 retain control mapping and presentation ownership.

Use a dedicated simulation branch. Generalize the current one-opponent encounter with stable aircraft, team, pilot and shooter IDs. Preserve the fixed tick, common physics, delayed perception, damage attribution and independent weapons. Add formation spacing, collision avoidance, leader loss, target assignment, engagement, regroup, disengage and return. Expose typed orders, observed contacts, role, target, outcomes and debug metrics to A14.

**Acceptance.** Seed one-versus-one and two-versus-two tests. Include occlusion, crossfire, simultaneous loss, reassignment, ground avoidance, pause and repeatable restart. Measure frame cost and behavior. Preserve the original duel tuning. Document the API and a minimal integration example.

## C11 · Multi-aircraft combat integration

**Merged in PR #29.** Build a [2v2 session](COMBAT_SESSION.md) over C10 with one manual pilot. Own contact selection, order routing, individual statistics, attribution, team results and restart. Keep the existing 1v1 modes and presentation independent.

**Acceptance.** Replay a seeded fight, test target changes and occlusion, friendly fire, pilot loss, late rounds, team outcomes and restart. Measure simulation cost and publish the A14 integration example.

## A14 · Wingmen and larger fights

**Astra15 in review.** [Patrol controls, screenshots and measurements](PATROL.md). Keep the cap at two per side pending device checks.

Consume the [C11 session](COMBAT_SESSION.md) as the single simulation owner. Render independent aircraft, effects and audio. Add friendly identification, target switching, formation selection and controller/touch orders with period-appropriate acknowledgements. Start with cover, attack and regroup, then complete the [order set](CONTROLS.md). Keep Quick Dogfight one-versus-one available. Confirm target and order bindings before changing A11's Y toggle. Display the frozen C11 team outcome and individual contributions without recounting hits.

**Acceptance.** Lead a two-versus-two fight, issue orders, lose a wingman, switch targets, finish and replay. Verify team distinctions without relying on color alone. Check frame times, memory where measurable and cleanup on every required device before increasing group size.

## C12 · Airfield servicing and aircraft inventory

**Merged in PR #30.** [Simulation contract](AIRFIELD_SERVICE.md) for friendly landings, timed service, facilities and atomic aircraft changes.

**Acceptance.** Reject flyovers, rolling touchdowns, hostile fields, unavailable spares and duplicate claims. Continue combat and recheck hits, loss and facility state before completion. Preserve standalone modes and pilot injury across switches.

## Deferred details to carry forward

- Enemy-hit audio sounds artificial. During the audio pass distinguish canvas, wood and engine metal. Attenuate distant hits relative to the player's own engine and guns. Preserve the Xbox mix. Keep this separate from the cockpit task.
- Preserve the approved balance unless playtests identify a reproducible issue. Record shots, hits, difficulty and scenario. A quiet Recruit encounter alone is insufficient reason to change the AI.
- After C12 and ground-capable missions, Antigravity can connect approach aids, parked aircraft, timers and loadout UI. Campaign save and supply integration follow separately.

## Short agent prompt

> Implement [ID] in Viking-Maker/Sopwith-Camel from current develop on a dedicated branch. Read AGENTS.md, your agent guide and the matching docs/TASKS.md section. Follow its acceptance checks and docs/TESTING.md. Preserve approved device support and handling. Update documentation. Submit a PR to develop with results, screenshots where useful, limitations and test instructions. Do not merge or deploy.

## Handoff record

Record task ID, owner, base and head revision, PR, status, checks run, screenshots or replay seed, device evidence, known limits, deployment verification and next dependency. Keep skipped checks explicit. For the original bootstrap assignments, see the [historical work queue](https://github.com/Viking-Maker/Sopwith-Camel/blob/bbf1547f7b850ee1bd7f184afc740387dcf016e9/docs/TASKS.md).
