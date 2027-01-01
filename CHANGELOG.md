# Changelog

## Unreleased

- DS30 adds replacement continuity coverage and browser evidence for pilot loss, capture and injury across filing, squadron roll, Continue and the next launch: archived careers stay intact, one fresh successor inherits the sector and ready aircraft without duplicate recruits on reload, and an injured survivor continues without replacement. See `docs/tasks/DS30.md` and `docs/screenshots/ds30/`.
- Astra21 verifies [Picardy sortie continuity](docs/tasks/Astra21.md) after reload for solo and paired crews. Gameplay and tuning are unchanged.
- AG21 adds historical research and owner-review recommendations for the August 1914 opening in [AIRCRAFT.md](docs/AIRCRAFT.md#ag21--august-1914-opening-candidate-owner-review) and [CAMPAIGN.md](docs/CAMPAIGN.md#ag21--proposed-august-1914-opening-owner-review), comparing the B.E.2a vs Blériot XI/XI-2 and mapping a compressed Maubeuge (Pont-Allant) → Quévy → Maubeuge *First Orders* route. Docs only; no fleet, art, or runtime changes.

- DS28 adds context-sensitive [wingman orders](docs/WINGMAN_ORDERS.md): short phase-aware signals for Hold position, Circle airfield, Break off attack (reused disengage), Defend airfield, separate Return to Base, Return/service/rejoin and eligibility-checked Take off and rejoin. Ground holds brake safely, airborne holds use safe non-firing orbits, conflicting controllers are locked during ground/service phases, and HUD/tactical-map No. 2 status shares concise acknowledgements. Existing DS27 C12 jobs and relaunch are orchestrated automatically; controller, keyboard and touch navigation are preserved. Chromium evidence is in `docs/screenshots/ds28/`.

- AG20 replaces the artificial hit confirmation tick with material-specific procedural impact audio (`canvas`, `wood`, `metal`, `neutral` fallback) driven by real damage components across Target Practice, First Contact / Quick Dogfight and 2v2 patrols. Distant impacts attenuate and dull with range, cockpit/chase views balance own-airframe hits, repeated hits are deduplicated, a limiter prevents clipping and a 16-voice ceiling protects player guns/impacts. See [Impact Audio](docs/IMPACT_AUDIO.md) and `docs/tasks/AG20.md`.

- DS27 connects the campaign wingman to the shared [C12 airfield service](docs/WINGMAN_SERVICE.md): a returning wingman taxis to the surveyed west-apron service spot, waits outside the runway/service zone when it is occupied or the strip is busy, retries physically after clearance, and uses the existing repair/treat/refuel/rearm jobs once per fixed tick with the player's service. Cancellation, hits, facility state, early filing, pause, loss, reload, two service cycles and one filing preserve identity, supplies and reservations; ordinary Return to Base never auto-relaunches. Typed service/rejoin actions are exposed for DS28, and requested relaunch starts from the actual parked pose with a surveyed west-apron departure route and player-priority crossing. Fixed-step trace (`63082874`, 28,506 ticks) and browser evidence are in `docs/WINGMAN_SERVICE.md` and `docs/screenshots/ds27/`.

- Astra20 proposes [persistent depot damage and rebuilding](docs/TARGET_RECOVERY.md) for design review. Gameplay and save formats are unchanged.

- DS25 expands the squadron newspaper into a read-only campaign edition for the latest filed sortie day: one strategic item per operation, matched sector turns by mission ID with shared control, supply and enemy-stage interpretation, individual pilot records and victories, recorded losses and replacements, deterministic fact-based headlines, legacy/quiet fallbacks and no storage writes. See [Campaign](docs/CAMPAIGN.md#astra16--first-posting), `docs/screenshots/ds25/` and PR #112.

- DS24 adds a read-only strategic summary to each filed campaign mission report, matched by `missionId`. It shows the recorded result and failure reason, start/end Allied control, actual percentage-point change after clamping, recorded supply outcome, enemy stage/position movement with cap or minimum distinctions, and an issued emergency aircraft serial while omitting unsupported facts for historical saves and preserving every individual pilot, wingman, replacement and aircraft outcome. Evidence is in `docs/screenshots/ds24/` and `e2e/battlefield-consequences.spec.ts`.

- DS23 adds read-only strategic stakes to [Mission Orders](docs/CAMPAIGN.md#strategic-stakes-ds23): current Allied control and balance, relative priority derived from existing sector stakes, actual success/failure/withdrawal percentage-point changes bounded to 0-100%, and known enemy resupply stages before launch. Fresh and legacy saves without sector turns show stage 0; the objective, map, assignment and Launch/Back controls are preserved and browsing or cancelling never advances the date.

- D01 adds a docs-only proposal and mockups for [in-world damage and pilot injury presentation](docs/DAMAGE_PRESENTATION.md) to replace the bottom-left damage plate: section-localised aircraft damage, cowl-side fire, enemy-style smoke/debris, a four-tier pilot posture ladder and a tail-only example. Archived for reference alongside D06.
- D06 retires the permanent [damage HUD panel](docs/DAMAGE_HUD.md) from Standard and Immersive while keeping it optional in Arcade. Adds a focusable Pause **Aircraft condition** summary with all eight sections and separate Gun heat, concise top-left safety warnings for fire, engine failure, pilot injury, leaks and disabled guns (overheating stays distinct), and preserves compass, orders, arrows, sight, landing aids, service controls and D05 injury effects across cockpit/chase and phone/iPad/Xbox layouts. Captures and before/after comparisons are in `docs/screenshots/d06/`.

- D05 adds [pilot injury posture and animation](docs/PILOT_POSTURE.md): the existing pilot health bands drive upright, wounded, critically wounded and zero-only incapacitated poses on the Camel pilot/wingman, blended over 0.4 s with aligned torso/head/arms/scarf and optional subtle injury marks. A shared visibility rule keeps both player and wingman models visible for zero-health uncontrolled descent so the limp pose renders, while other destroyed outcomes stay hidden. Injury effects can be set to Full/Reduced/Off in Settings and pause; physics, damage values, control modifiers and fate logic are unchanged, D06 later retires the default damage panel (optional Arcade remains), and captures are in `docs/screenshots/d05/`.
- DS26 adds an emergency departure-to-combat handoff for the live campaign wingman: once safely airborne (55 m AGL, 26 m/s, 20 m separation), a credible visible threat, an attack on the lead or an explicit assistance order transfers No. 2 once to the existing combat AI before the normal five-second formation handoff, preserving calm joins, grounded holds, runway priority, aborts, Return to Base, solo flight, orders, damage, fuel, ammunition, mission timers and combat balance, and regrouping when danger clears. Fixed-step measurements, live-enemy campaign demo, tests and screenshots are in `docs/WINGMAN_DEPARTURE.md` and `docs/screenshots/ds26/`.

- DS22 connects the [DS21 departure controller](docs/WINGMAN_DEPARTURE.md) to live campaign missions: a present wingman starts grounded at the east parking spot, taxis and holds for the player, takes off, joins and hands off to formation AI after a stable join, while preserving orders, damage, fuel, ammunition, Return to Base, early filing and player service without resetting the sortie. Replay traces and browser evidence are in `docs/screenshots/ds22/`.

- D04 drives [engine smoke, cowling fire and fuel leaks](docs/DAMAGE_EFFECTS.md) from the actual damage snapshot through the pooled `DamageEffects` renderer. Adds D03-aligned cowl/fuel anchors on the Camel and Fokker Dr.I, white fuel vapour, heavy engine-out oil smoke, short player cowl-side flames clear of the upper wing/sight/forward view, structural-breakup versus burning-loss distinction, and per-source cleanup for repair, extinguishing, aircraft swaps, view changes and restarts. One pooled renderer now serves all four 2v2 aircraft at 3 constant instanced draw calls with 2v2 cost unchanged against the intact scenario; captures are in `docs/screenshots/d04/`.

- D03 extends the snapshot-driven [in-world visual damage](docs/DAMAGE_VISUALS.md) layer to fuselage structure, engine cowling, fuel tank area and gun mounts on the Camel and Fokker Dr.I. Localized punctures, torn fabric, cowling damage, restrained oil marks, leaking-only fuel staining and gun-mount debris follow existing thresholds and snapshot fields, stay deterministic across repair/restart/quality/replacement, and clear cleanly; the old HUD damage panel, pilot pose, animated fire/smoke and audio are retained for later slices. Captures are in `docs/screenshots/d03/`.

- DS20 connects the campaign wingman's **Return to Base** order to the DS19 landing controller: the wingman holds for runway traffic, goes around when the player commits to final, lands and taxis clear with real ground controls, reports concise No. 2 statuses, and records early filing, safe return and loss without changing campaign saves or strategic rules.

- D02 adds a reusable snapshot-driven [in-world visual damage prototype](docs/DAMAGE_VISUALS.md) for independent left wing, right wing and tail damage on the Camel and Fokker Dr.I. Progressive bullet holes, torn fabric, exposed ribs and fabric strips follow existing damage thresholds and clear on repair, restart or aircraft replacement; the current HUD damage panel is retained for comparison. Captures are in `docs/screenshots/d02/`.

- Campaign flights keep training balloons off the battlefield. Orders above the compass distinguish success, failure and withdrawal, show remaining patrol work and track defence distance.

- Clear-sky [flight HUD](docs/HUD.md#brass-aviator-gauges-layout) moves the winged brass compass bezel to the bottom-center footer, stacks Pause above Flight Tools vertically along the top-right edge, moves the Camera view toggle into the left-opening Tools popover, and relaxes top enemy cue margins so the upper sky stays unobstructed.

- Brass Aviator Gauges [flight HUD](docs/HUD.md#brass-aviator-gauges-layout) redesigns the in-flight display for Android phone, iPad, and TV with a top winged brass compass bezel, top-right Camera/Tools/Pause row, curved left-edge brass throttle slider, vintage analog Airspeed/Altimeter micro-dials with outer Fuel/Ammo arcs, borderless Camel damage silhouette, integrated gun-heat ring around `FIRE`, ground-only service drawer, contextual `Brake`, and automatic touch hide on active gamepad input.

- Astra18 adds [Mission Orders](docs/CAMPAIGN.md#astra18--mission-orders), three playable operations from Vert Galant, live ground service and persistent squadron outcomes.

- DS09 replaces the Headquarters aircraft text list with a read-only [aircraft readiness board](docs/CAMPAIGN.md#astra16--first-posting) showing condition totals, individual Camel records, a zero-ready notice and paged controller, touch and keyboard navigation without changing saves.

- Astra17 adds [Airfield Drill](docs/AIRFIELD_SERVICE.md) to Free Flight. Land at Vert Galant, stop on the marked apron and service or switch Camels while combat continues.

- Astra16 opens [1918 Allied headquarters](docs/CAMPAIGN.md). File a pilot record with an original sepia portrait, continue a local squadron and inspect the roll, aircraft and log.

- A14 / Astra15 adds [2v2 patrols](docs/PATROL.md) alongside the 1v1 duel in Quick Dogfight. Switch targets, signal a wingman, spectate after a loss and replay from the four-pilot combat report.

- A13 / Astra14 shares [device settings](docs/SETTINGS.md) across screens, adds pause reset and requires controller release after transitions to prevent unwanted actions.

- A12 / Astra13 adds [flight HUD presets](docs/HUD.md) and five independent controls to Settings and pause. Standard preserves the existing display.

- A12 / Sol01 replaces the on-screen enemy diamond with a fading identification label, keeps the off-screen arrow and reports final damage and pilot condition for both aircraft in [Quick Dogfight](docs/QUICK_DOGFIGHT.md).

- C12 adds [friendly airfield service and finite inventory](docs/AIRFIELD_SERVICE.md) to the simulation. Existing modes and controls are unchanged.

- C11 adds the [2v2 combat session](docs/COMBAT_SESSION.md) with player targeting, wingman commands, individual statistics, team outcomes and restart for A14.

- A11 added the first-person Sopwith Camel cockpit view, live working analog mahogany instrument panel (ASI, Altimeter, Tachometer, Oil Pressure, Compass), ballistically aligned physical RFC ring-and-bead gunsight atop the Aldis tube, Xbox `Y` / keyboard `V` / touch / pause camera toggling with local persistence, and `docs/COCKPIT_VIEW.md`.
- C10 adds the headless [formation and multi-aircraft simulation](docs/FORMATION_AI.md) for A14. Existing playable modes are unchanged.

- Added the [project plan and recovery guide](docs/MASTER_PLAN.md) and reconciled task status through A10 and T01.
- A10 added replayable Quick Dogfight and RFC combat reports. A08 and A09 introduced First Contact and component damage. The Safari 15 compatibility build and Xbox audio and sight refinements remain in place.

- T01 removed Fire TV from required platform support and release testing. Xbox, Android and iPad remain in scope.

- A07 integrated C08 machine gun combat into Free Flight (`src/flight/gunnery.ts`), added pooled 4-draw-call muzzle flashes/tracers/puffs/debris (`src/flight/gun-effects.ts`), procedural Web Audio twin-Vickers SFX (`src/audio/gun-sfx.ts`), projected WWI circular gunsight with hit confirmation and compact gun temperature/overheat HUD, Xbox `RT` / keyboard `F` / multi-touch `FIRE` controls, and the optional five-balloon Vert Galant Target Practice range (`/flight/?start=air&practice=1`).
- A06 added the procedural Fokker Dr.I Triplane (`src/aircraft/fokker-dri.ts`) with three staggered cantilever wings, Oberursel Ur.II rotary engine & horseshoe cowling, twin LMG 08/15 Spandau guns, miniature axle wing, horn-balanced ailerons & swept triangular tailplane, three German liveries (`425/17`, `152/17`, `545/17`), and `/hangar/` aircraft selector with nationality, role, and historical specifications.
- C06 added Free Flight over Vert Galant with a chase camera, controller and keyboard input, flight instruments, optional music and crash recovery.

- C08 adds deterministic twin-gun simulation and swept impact events for future flight integration.

- A03 added the procedural Sopwith Camel F.1 Three.js aircraft factory (`src/aircraft/`) with High/Low LOD, configurable WWI markings, animated propeller/rotary/controls/scarf, resource disposal, and the interactive `/hangar/` inspection route with Xbox controller, mouse, and touch support.
- A04 added the procedural 4 km × 4 km Western Front countryside and Vert Galant RFC airfield module (`src/world/`), pure deterministic terrain/runway/service-zone query API, scalable quality presets (`high`/`medium`/`low`), and interactive `/world/` inspection screen with mouse, touch, keyboard, and Xbox controller support.
- C04 connected the live dashboard, controller navigation, browser tests and report download at /diagnostics/.

- A01 added the vintage WWI diagnostics dashboard UI for `/diagnostics` consuming the five typed fixtures with controller-friendly navigation, responsive TV/phone layouts and screenshot-friendly reporting.
- C03 added live controller and browser readings, a WebGL 2 benchmark, audio test and sanitized JSON export.
- C02 added typed diagnostics snapshots, five fixtures and text for missing or failed browser features.

- C01 added a controller-free boot screen with build identity and automated checks for the static Vite build.

### December 26, 2026

- Recorded the approved design for Sopwith Camel — Knights of the Western Front.
- Added cloud agent instructions, technical plans, hardware checks and phased delivery tasks.
- Reserved 0.0.1 for the first diagnostics build.
