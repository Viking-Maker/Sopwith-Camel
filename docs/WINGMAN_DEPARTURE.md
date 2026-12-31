# DS21 - Autonomous wingman takeoff and formation join trials

DS21 is an isolated, deterministic departure controller and trial harness for a campaign wingman starting on the ground. It follows the [DS19 landing approach](WINGMAN_LANDING.md) and #89/DS20, and does not change the live game, campaign start, map, HUD, service, orders, saves, shared physics or the existing airborne campaign wingman. DS22 connects this controller to live campaign missions; see [DS22 live campaign integration](#ds22---live-campaign-wingman-departure-and-formation-join) and [DS26 emergency response](#ds26---emergency-wingman-response-during-departure) below. The isolated DS21 manifest and results remain unchanged.

The controller accepts flight observations, field geometry, runway occupancy and the moving lead pose, then returns ordinary player controls (`roll`, `pitch`, `power`, `brake`, with `boost: false` and `fire: false`). Every trial advances the real production Camel `Flight.tick` at 60 Hz using the actual gear, terrain surface, throttle, stall, ground roll and SectorTurn behavior for the wingman, lead and optional player. No wingman pose is written after setup, no aircraft is immune, no shared physics is changed, and test harness modules are never imported into gameplay.

## Modules and API

- `src/ai/wingman-departure.ts` - `createWingmanDepartureController()`, `departureRunwayOccupancy()`, and exported observation/field/occupancy/decision types. The controller is resettable (`reset()`), cancellable (`cancel()`), reports readable `phase`, `departureDirection` and `joined`, and has no randomness or frame-time dependency.
- `src/ai/wingman-departure-manifest.ts` - the immutable 10-scenario manifest and `EAST_TAXI_SURVEY` geometry established before tuning.
- `src/ai/wingman-departure-harness.ts` - fixed-step trial harness, production Camel gear, real `Flight.tick` for wingman/lead/player, actual obstacle-clearance measurement, render-cadence sampling, acceptance classification and replay digest.
- `src/ai/wingman-departure-manifest.test.ts` - fast manifest, start geometry, DS20 parking/taxi survey, occupancy and harness tests.
- `src/ai/wingman-departure.test.ts` - fast CI subset: full manifest joins, blocked runway and hold-short waiting, aborted player takeoff, persistent blockage, cancellation on ground/air, reset/replay and render cadence.
- `src/ai/wingman-departure-bench.test.ts` - opt-in full benchmark, table, traces, safety checks and measured CPU cost.

Readable phases are `hold`, `taxi`, `lineup`, `takeoff`, `climb`, `join`, `formation` and `aborted`.

## Fixed manifest before tuning

Commit `944857f0397d7a10e2d170a612de2674c0b1a2b4` established the manifest, acceptance limits and trial harness before controller implementation/tuning. It is immutable.

| Scenario | Ground start | Departure | Player plan | Moving lead |
| --- | --- | --- | --- | --- |
| `baseline-clear-north` | `runway-north` (0, 210), heading 0 deg | north | clear | straight, x = 0, z = 0, 80 m AGL, 28 m/s |
| `baseline-clear-south` | `runway-south` (0, -290), heading 180 deg | south | clear | straight, x = 0, z = 0, 80 m AGL, 28 m/s |
| `clear-north-left` | `runway-north` (0, 210), heading 0 deg | north | clear | gentle left, start (802, 0), heading 0 deg, 2 deg/s after 5 s |
| `clear-south-right` | `runway-south` (0, -290), heading 180 deg | south | clear | gentle right, start (802, 0), heading 180 deg, 2 deg/s after 5 s |
| `north-player-delay-0` | `runway-north` (0, 210), heading 0 deg | north | depart after 0 s from (0, 170), heading 0 deg | gentle left, start (802, 0) |
| `north-player-delay-12` | `runway-north` (0, 210), heading 0 deg | north | depart after 12 s from (0, 170), heading 0 deg | gentle right, start (-802, 0) |
| `south-player-delay-20` | `runway-south` (0, -290), heading 180 deg | south | depart after 20 s from (0, -250), heading 180 deg | gentle right, start (802, 0) |
| `north-player-abort-clear` | `runway-north` (0, 210), heading 0 deg | north | roll after 4 s; abort after 3 s of roll; taxi east and stop at x >= 64 m | gentle left, start (802, 0) |
| `east-parked-gentle-left` | `east-ds20-parking` (75, -65), heading 90 deg | south | clear | gentle left, start (-802, 0), heading 180 deg |
| `east-parked-player-delay-15` | `east-ds20-parking` (75, -65), heading 90 deg | south | depart after 15 s from (0, -250), heading 180 deg | gentle right, start (802, 0) |

All ground starts are created by production `groundPose` on the flat Vert Galant plateau (surface elevation 0 m, actual parked gear-contact height 1.1 m), heading as listed, speed 0 m/s and throttle 0. The east start `(75, -65)` is the DS20 default safe parking spot (`runwayBounds.maxX + 30 = 75`, z clamped within 100 m of center) 30 m east of the runway edge. Lead starts are at `surface(x, z) + 80 m` with throttle 0.64; straight leads stay over the field, and gentle-turn leads start near the tangent point of an approximately 802 m radius circle around the field so they stay inside the 1.6 km shared sector boundary during long player delays. Every player start has at least 40 m initial separation from the wingman. The player, when departing, climbs and orbits clear of the runway at 45 m AGL; when aborting, it brakes to a stop on the strip and taxis east off the runway.

## Taxiing, terrain and obstacle clearance

The west apron, hangars, operations hut, tents, crates and windsock are west of the runway. The only east-side surveyed prop is the sandbagged Lewis AA pit at `(62, -180)` with an approximate 4.32 m footprint radius. Ground starts on the runway need no taxi and line up directly.

For the east-side parking start the controller uses a surveyed pasture taxiway from `(75, -65)` to `x = runwayBounds.maxX + 37 = 82 m`, north along `x = 82 m` to the hold-short point at `(maxX + 10, minZ + 25) = (55, -315)`, then after clearance enters the runway, aligns and departs south. This is deterministic geometry, not dynamic path planning; the surveyed route is verified against actual scenery and terrain:

- **Terrain:** the Vert Galant flat plateau extends to `x = 90 m` and `z = -395..315 m`. The `x = 82 m` corridor leaves 8 m to the east plateau edge; with the Camel's 28 ft (8.53 m) span (half-span 4.27 m) the wingtip still stays about 3.7 m inside the flat plateau. All ground states across the 10 trials stayed at exactly 0.00 deg terrain tilt (flat plateau) and never crashed on unsafe surface, water or steep ground.
- **Props:** the surveyed centerline is 20 m from the pit center, i.e. 15.68 m from the pit edge and 11.41 m from the Camel wingtip. The measured actual taxi paths stayed at `x = 82.0..83.6 m` and recorded a minimum **16.3 m** centerline-to-obstacle-edge clearance (12.0 m wingtip clearance), above the 10 m acceptance limit. Other surveyed props are 70-190 m away from the east route.
- **Honest limit:** scenery objects currently have no collision geometry in shared `Flight.tick`; the clearance figures are conservative bounding-circle checks against the actual `src/world/airfield.ts` placements, not prop collision physics. The controller does not sense new scenery or parked aircraft dynamically. See [GROUND_HANDLING.md](GROUND_HANDLING.md).

## Acceptance tolerances and timeout (defined before tuning)

These limits are frozen in `DEPARTURE_ACCEPTANCE` in the manifest/harness commit:

| Criterion | Tolerance |
| --- | --- |
| Trial timeout | 180 s from ground start to stable join confirmation |
| Join station | Existing `formation.station()` V layout, 60 m spacing, slot 1 (60 m behind and 60 m left of lead; 84.85 m from lead at station) |
| Stable join | Station error <= 20 m continuously for 5 s |
| Minimum separation | >= 20 m from lead and from player (shared collision diameter is 2 x 3.2 = 6.4 m) |
| Positive climb | Reach >= 30 m AGL within 20 s after liftoff and max climb rate >= 1.0 m/s |
| Ground obstacle clearance | >= 10 m from surveyed prop footprint edges while grounded |
| Priority/safety | 0 runway incursions while occupied, 0 blocked-runway speed/throttle/power, no player collision, no crash |
| Required outcome | Healthy clear starts must actually join; all 10 manifest scenarios are healthy starts |

## Controller design

1. **Direction, geometry and phases.** On the first observation the controller selects north or south from runway heading/position (or the nearest lineup end for the east parking start), then holds `hold` on the runway, `taxi` to the surveyed east hold-short point, waits in `hold`, enters `lineup` only after clearance, rolls in `takeoff`, climbs in `climb`, intercepts in `join` and confirms `formation` inside 12 m with 26 m exit hysteresis. `aborted` is the explicit safe off-nominal state.
2. **Player priority and runway occupancy.** `departureRunwayOccupancy()` excludes the wingman itself and destroyed traffic. Any other live aircraft grounded or below 25 m clearance on the runway footprint blocks the strip; any aircraft beyond either threshold within the 600 m final corridor, inside runway width, below 90 m clearance and aligned within 25 deg of the runway axis blocks as a final approach. An outbound aircraft already climbing over the field above 25 m does not block. In these trials the optional player (or a synthetic occupancy rule) is the runway traffic; the moving lead is observed separately for the formation join. The controller waits with idle throttle and brake, never enters the runway while blocked, and resumes only after clearance.
3. **Takeoff and climb.** Takeoff uses ordinary full power, runway-centerline steering (`groundCrossGain` / `groundSteerGain`) and rotation at 24 m/s; gear, stall, surface and `Flight.tick` are untouched. If the runway becomes blocked below 20 m/s the controller brakes back into `hold`; above 20 m/s it continues the takeoff rather than aborting at high speed. After liftoff it climbs straight along the runway axis toward 65 m AGL, accelerating to 36 m/s, then enters `join` after passing 55 m AGL at >= 26 m/s.
4. **Moving-lead join.** It targets the existing station using a velocity-matching field with station velocity feed-forward, turn-rate bank feed-forward derived from measured station acceleration, vertical-speed damping, and proportional closure speed based on the station along-track error. Speed is reduced when the required course change is large so the Camel can turn tightly instead of orbiting wide. During turns the base speed follows measured station speed (which differs from lead speed on the outside/inside of a turn), keeping steady station error around 7-10 m. The controller only emits ordinary roll/pitch/power and `boost: false`, `fire: false`.
5. **Persistent blockage, aborted player and cancellation.** Continuous blockage while waiting accumulates against `holdLimitSeconds` (default 60 s), then enters explicit `aborted` on the ground: idle throttle, brake, stopped at the hold/runway point, no launch and no teleport or repair. `cancel()` enters `aborted` immediately; on the ground it brakes to a stop, in the air it levels/climbs to an 85 m AGL safe altitude and flies straight without joining or crashing. A player who aborts a takeoff and stops on the runway keeps blocking until it actually taxis clear; then the wingman resumes. `reset()` clears all state for bit-identical replay.

No controller code modifies fuel, damage, poses, shared physics or source aircraft state; it only returns controls. There is no refuel, repair, immunity or instant repositioning.

## Results - 10/10 joined (target 10/10)

From the benchmark command below. All 10 healthy scenarios reached stable join inside 180 s with no failures: 0 crashes, 0 timeouts, 0 weak climbs, 0 unsafe separation, 0 blocked launches, 0 runway incursions, 0 obstacle failures, 0 player crashes. Measured actual `Flight.tick` physics, 60 Hz.

| Scenario | Outcome | Stable join (s) | Liftoff (s) | Station error at join (m) | Min sep lead (m) | Min sep player (m) | Join alt AGL (m) | Max alt AGL (m) | Min obstacle gap (m) | Phases |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `baseline-clear-north` | joined | 40.3 | 6.1 | 6.9 | 90.6 | - | 83.5 | 83.7 | 107.5 | hold>takeoff>climb>join>formation |
| `baseline-clear-south` | joined | 45.0 | 6.1 | 7.0 | 90.2 | - | 84.1 | 84.1 | 76.3 | hold>takeoff>climb>join>formation |
| `clear-north-left` | joined | 56.9 | 6.1 | 9.7 | 88.1 | - | 84.4 | 84.4 | 107.5 | hold>takeoff>climb>join>formation |
| `clear-south-right` | joined | 71.3 | 6.1 | 7.1 | 89.0 | - | 75.4 | 84.4 | 76.3 | hold>takeoff>climb>join>formation |
| `north-player-delay-0` | joined | 71.3 | 19.3 | 7.5 | 88.7 | 40.0 | 81.5 | 83.9 | 107.5 | hold>takeoff>climb>join>formation |
| `north-player-delay-12` | joined | 86.7 | 31.3 | 7.9 | 91.9 | 40.0 | 58.9 | 96.3 | 107.5 | hold>takeoff>climb>join>formation |
| `south-player-delay-20` | joined | 100.8 | 39.3 | 7.5 | 89.8 | 40.0 | 81.8 | 85.6 | 76.3 | hold>takeoff>climb>join>formation |
| `north-player-abort-clear` | joined | 80.2 | 31.6 | 8.0 | 89.0 | 40.0 | 79.9 | 81.7 | 107.5 | hold>takeoff>climb>join>formation |
| `east-parked-gentle-left` | joined | 133.7 | 75.4 | 7.0 | 89.3 | - | 83.0 | 83.0 | 16.3 | hold>taxi>lineup>takeoff>climb>join>formation |
| `east-parked-player-delay-15` | joined | 139.5 | 75.4 | 8.1 | 92.3 | 82.8 | 79.2 | 81.5 | 16.3 | hold>taxi>lineup>takeoff>climb>join>formation |

Station error at join confirmation is 6.9-9.7 m, well inside the 20 m tolerance. Minimum lead separation is 88.1-92.3 m (near the 84.85 m station geometry); minimum player separation is 40.0 m on runway departures and 82.8 m on the east delayed-player run. All ground states had 0.00 deg terrain tilt. No failures.

Representative condensed benchmark traces show real ground roll, positive climb, transition to `join` and stabilization at station:

- `baseline-clear-north`: held at (0, 210) with brake, liftoff at 6.1 s, passed 30 m AGL before 14 s, join at 20.7 s, formation at 37.8 s at (-62, 80, -988), station error 11.9 m decaying to 7.4 m at 40.3 s.
- `south-player-delay-20`: wingman held at (0, -290) until the player's southbound takeoff cleared at 33.2 s, liftoff at 39.3 s, join at 53.8 s and stable formation at 98.4 s at (-871, 78, 323), station error 11.9 m.
- `east-parked-player-delay-15`: taxied from (75, -65) along the surveyed east corridor, held at (58, -315) at 55.6 s, lined up, liftoff at 75.4 s, joined the gentle-right lead and stabilized at 137.3 s at (-268, 81, -582), station error 11.9 m.

### Blocked, aborted-player, persistent and cancellation checks

| Check | Result | Time (s) | Liftoff (s) | Last phase | Ground motion while blocked | Incursions | Min sep lead (m) | Min sep player (m) | Final |
| --- | --- | ---: | ---: | --- | --- | ---: | ---: | ---: | --- |
| North runway blocked 0-25 s, then clear | joined | 106.8 | 31.1 | formation | speed 0, throttle 0, no power | 0 | 41.0 | - | Airborne |
| East hold-short blocked 0-70 s, then clear | joined | 151.7 | 89.8 | formation | speed 0, throttle 0, no power | 0 | 89.2 | - | Airborne |
| Player aborted takeoff (`north-player-abort-clear`) | joined | 80.2 | 31.6 | formation | speed 0, throttle 0, no power | 0 | 89.0 | 40.0 | Airborne |
| Persistent blockage, 10 s hold limit, 40 s trial | timeout / aborted | 40.0 | none | aborted | speed 0, throttle 0, no power | 0 | 224.8 | - | Parked / 0 m/s at start |
| Cancellation at 3 s during takeoff roll | timeout / aborted | 20.0 | none | aborted | n/a | 0 | 224.8 | - | Parked / 0 m/s |
| Cancellation at 20 s in the air | timeout / aborted | 45.0 | 6.1 | aborted | n/a | 0 | 172.3 | - | Airborne / 30 m/s |

Blocked waiting happens with zero throttle, full brake and zero ground speed; the wingman never enters an occupied runway and does not launch until the actual obstruction clears. The persistent-blockage controller stays parked at its initial position with `aborted` and never lifts off; cancellation on the ground stops safely and cancellation in the air stays airborne straight/level without joining.

### Measured CPU cost

Benchmark run on Windows, Node v24.20.0, 49,545 fixed ticks across the 10 manifest trials (from ground start through stable join confirmation):

- Full harness (controller + lead/player autopilots + real `Flight.tick` for all traffic + metrics + digest + classification): **278.7 ms total**, **27.87 ms/trial**, **5.62 us per fixed tick** on a quiet run.
- Controller `step()` only: **0.69 us per fixed tick** on that run.

Timings vary with host load (a later run under load measured 1244.2 ms total / 25.11 us per fixed tick and 3.62 us per controller step for the same 49,545 ticks). No browser, rendering, DOM, audio or input cost is included. No new dependencies were added.

## Tests and reproducible benchmark

Run from repository root:

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

Fast CI coverage includes `src/ai/wingman-departure-manifest.test.ts` and `src/ai/wingman-departure.test.ts`: manifest/geometry/occupancy, full 10-scenario join assertions, blocked runway and hold-short wait/resume, aborted player takeoff, persistent blockage abort, ground and airborne cancellation, reset/replay parity, cancelled-reset parity, fixed-step 30/60/144 Hz render cadence equality, and actual east-side terrain/obstacle clearance. The benchmark is skipped unless `DS21_BENCH` is set.

One reproducible benchmark command (PowerShell equivalent: `$env:DS21_BENCH='1'; npx vitest run src/ai/wingman-departure-bench.test.ts --reporter=verbose --silent=false`):

```sh
DS21_BENCH=1 npx vitest run src/ai/wingman-departure-bench.test.ts --reporter=verbose --silent=false
```

It prints the full manifest table, acceptance limits, summary, CPU cost, representative traces and the blocked/aborted/cancellation checks above.

## Limitations and failures

- **Failures:** none in the fixed 10-scenario manifest: 10/10 joined, no crashes, no timeouts, no blocked launch, no runway incursion, no player collision, no unsafe separation and no weak climb. Safety-only persistent-blockage and cancellation trials intentionally finish as `timeout` (`aborted` phase, not joined) with no crash or launch.
- **Field/route generality:** geometry is the flat north/south Vert Galant strip. East taxiing uses a surveyed fixed route and waypoint offsets, not dynamic path planning or obstacle sensing; scenery has no collision physics. Arbitrary runway headings, sloped strips, other parking spots or new obstacles require extending the geometry/taxi contract.
- **Traffic model:** occupancy is a live geometric boolean for runway footprint/final approach, not a predictive queue or rolling-aircraft scheduler; the isolated trials feed the player (or synthetic rule) as occupancy traffic and observe the lead separately. The controller does not run multi-traffic separation avoidance beyond the station geometry and occupancy gate; a late blockage during the takeoff roll above 20 m/s continues the takeoff rather than aborting at high speed, and a persistently blocked field aborts on the ground rather than diverting/retrying automatically.
- **Moving leads and sector boundary:** straight leads must complete the join inside the 1.6 km shared SectorTurn boundary; delayed-player and east scenarios therefore pair with gentle-turn leads that circle inside the sector. Lead/player motion uses deterministic harness autopilots on production `Flight.tick`, not live AI pilots; wind, damage and fuel starvation are not modeled in these isolated trials and no fuel/repair state is changed by the controller.
- **East start duration:** the realistic 6 m/s east taxi plus lineup, takeoff and join takes 133.7-139.5 s, within the 180 s timeout with about 40 s margin. A longer blocked hold at hold-short (70 s test) takes 151.7 s, about 28 s margin.
- **Cancellation/abort behavior:** ground abort parks with brake/idle; airborne abort flies straight level/climb at safe altitude rather than orbiting or returning to base. `aborted` does not auto-resume; a caller must reset/reissue. No magical refuel, repair or repositioning exists.
- **Camel-specific tuning:** air controls use the production Camel drag/thrust numbers (`0.0028`, `7`, `9.81`); another aircraft profile would need retuning or configuration.
- **Scope:** isolated controller and trials only. DS22 now wires the controller into live campaign missions; the isolated DS21 manifest, trial harness, acceptance limits and benchmark remain unchanged.

---

# DS22 - Live campaign wingman departure and formation join

DS22 connects [DS21](#ds21---autonomous-wingman-takeoff-and-formation-join-trials) to live campaign missions without changing strategic rules, saves, damage, gunnery, service, the [DS20 landing controller](WINGMAN_RETURN.md), #77 sector work, #93 tactical map or the standalone patrol/dogfight modes.

## Modules and handoff

- `src/simulation/wingman-departure.ts` - `WingmanDeparture`, the live adapter for one campaign wingman, plus `wingmanDeparturePose()`, `WINGMAN_DEPARTURE_START`, concise phase labels and snapshot types. It owns one DS21 controller and one real production `Flight` for the wingman while departure is active.
- `src/campaign/mission.ts` - when a second serviceable Camel and an active wingman are assigned, the wingman starts on the ground at the surveyed east parking spot `(75, -65)`, heading `90 deg` (east), built with `groundPose` and the player's actual production Camel gear. The existing stable identity (`camel-2`, pilot P2, wing plane serial/damage/fuel/ammunition) is kept. A solo mission has no ground wingman and no departure system.
- `src/simulation/combat-session.ts` - optional `wingmanDeparture` session option, `wingmanDeparture` getter and `departure` snapshot on `aircraft('wingman')`. `restart()` resets and restarts grounded departure; `command()` and `step()` keep a single controller owner and coordinate departure, Return to Base and loss.
- `src/flight/team-flight.ts` - passes the player's actual `game.grounded` state into `CombatSession.step` so the live departure priority sees real takeoff/abort/service state rather than inferring it from altitude.
- `src/flight/entry.ts` - the existing No. 2 readout uses the departure label (`Taxiing`, `Holding`, `Lining up`, `Takeoff`, `Climbing`, `Joining`, `Formation`, `Unable to depart`) while departure is active, then falls back to DS20 or the existing AI status. Campaign structured test state also exposes `departure`.



## Single owner, one tick and ground start

1. `CombatSession` starts the live adapter only when `wingmanDeparture` is configured and the wingman is present. Each fixed tick `CombatSession.step()` calls `WingmanDeparture.prepare()` once with live non-wingman traffic and the player state, then supplies exactly one manual wingman entry with an `advancePose` hook.
2. `WingmanDeparture.advance()` runs either one DS21 controller `step()` plus one real `Flight.tick(controls, true)`, or the safe held/abort controls, and returns the resulting state. `Sortie` adopts it and does not call `stepFlight` a second time. Pause returns before any work; resume continues the same fixed-step state.
3. The live wingman keeps its `AircraftDamage` object, fuel state and ammunition counters. Campaign fuel expenditure continues through the existing `wingThrottle`/`service.expend` path, damage/fire steps in `Sortie`, and shots/ammunition remain owned by the existing session. The controller emits only `roll`, `pitch`, `power` and `brake`, always with `boost: false` and `fire: false`. No pose is written after setup, no repair/refuel/reposition/immunity is added and no shared physics is changed.
4. The player starts on the runway; the wingman starts on the east grass parking spot, taxis the surveyed DS21 route to the north hold-short point, waits while the player is on or near the strip, lines up only after clearance, rolls, climbs, joins the existing V station and hands off. The same `groundPose` and real gear height (~1.1 m) apply.

## Player priority, hold, abort and blocked strip

- `departureRunwayOccupancy()` runs on live traffic each tick. Any other live aircraft on the runway footprint at low clearance/grounded, or committed to the 600 m final corridor within 25 deg of the axis, blocks departure. Grounded player traffic anywhere (including off-strip after an abort) adds the live priority hold `lead-grounded:camel-1`; runway traffic keeps its geometric reason such as `runway:camel-1`.
- While blocked in `hold`, the wingman commands idle throttle and full brake at the hold-short/runway point. It never enters the runway while occupied and never starts the takeoff roll while the player is grounded. A player rolling and braking to a stop on the strip holds the wingman until the player clears or takes off again.
- Continuous blockage accumulates against `holdLimitSeconds` (default 60 s) and enters the explicit grounded `aborted` state (`Unable to depart`), stopped on the ground with no launch. There is no auto-resume after this explicit abort; a new sortie is needed. The DS21 cancellation behavior is reused for player loss.
- The DS21 east taxi survey is unchanged: `x = 82 m` corridor, hold-short at `(55, -315)`, 8 m to the east plateau edge, 16.3 m from the surveyed Lewis pit edge in isolated trials, and clear of the west apron/service zone.

## Join, handoff and no simultaneous controllers

- DS21's join phase targets the live player as moving lead using the session formation layout (V, 60 m spacing, slot 1). The player sees their actual airframe state, not a copied manifest pose.
- Once the controller reports `formation` with station error `<= 20 m`, the live adapter requires **5 continuous seconds** on station (300 fixed ticks, matching DS21's stable-join rule). It then stops owning controls; on the next fixed tick the existing C10/Sortie formation AI (`station`/`join`) flies the wingman under its stored order (`engage-freely` by default or any player-issued order). There is no teleport, no double `Flight.tick` and no tick where both controllers write.
- Measured fixed-step continuity across the full departure, join and handoff: maximum wingman movement **0.7449 m per tick** at 60 Hz; handoff state matches the controller's last physical state. After handoff the wingman remains alive, keeps its identity and order, and continues under Sortie AI.

## Orders, Return to Base, player landing/service and early filing

- Orders are accepted through the existing `CombatSession.command`/`Sortie.command` path while departure is active and stored on the live aircraft. Non-Return orders (for example `cover-me`, `form-up`, `engage-freely`, attack/protect) do not reset departure; after handoff the AI applies the stored order. The existing order acknowledgement/readout is preserved.
- **Return to Base while grounded:** the order is stored and the departure adapter brakes/holds safely (`Holding`) instead of starting the DS19 landing approach from the ground. No `WingmanReturn` snapshot is created, so controllers never overlap. A subsequent non-Return order releases the hold and resumes the departure controller from its live state.
- **Return to Base while airborne during departure:** departure stops immediately and the same live airframe hands off to the DS20 `WingmanReturn` landing/taxi/park flow. `departure` becomes `null`, `returningToBase` becomes active and the order is `return-to-base`.
- **Player abort:** rolling/braking to a stop on the strip or taxiing to a grounded off-strip position (for example `(64, 170)`) holds the wingman safely with zero throttle and zero ground speed after settling; the wingman does not launch or enter the runway until the player is airborne/clear.
- **Player loss:** grounded departure cancels into the safe grounded `aborted` brake/hold state; airborne departure cancels into DS21's safe 85 m AGL straight/climb abort controls and stays under the single departure adapter rather than dropping an airborne low wingman into uncontrolled `stepFlight`. The order becomes `engage-freely`; the campaign then files through the existing loss path.
- **Wingman damage:** live and pre-existing damage is applied through the shared damage object each tick; pre-departure engine/structure damage, mid-departure hits, fuel consumption and ammunition stores are preserved. A destroyed wingman stops the adapter through the normal ledger path. No magical repair, refuel or recovery is introduced.
- **Player lands, services and issues Return to Base without resetting the sortie:** covered by `src/campaign/wingman-departure.test.ts`. After the wingman has joined and handed off, the player lands on the west apron, requests/completes repair service, then issues Return to Base to the still-airborne wingman; the session tick continues monotonically, the mission revision does not change until filing, the wingman lands/taxis/parks clear of the strip and the sortie files once. The DS20 campaign integration suite and Playwright suite were updated to the new ground start and still cover holding, go-around, landing, taxi, parking, player service, loss and early filing.
- **Early filing:** filing while the wingman is still grounded/taxiing or while airborne after departure preserves observed damage/fuel/stores, records the wingman as returned with no invented landing/touchdown fields, and commits one campaign turn (idempotent repeat save). Fuel consumption continues while the wingman taxis; ammunition is unchanged because the controller never fires.
- **Objectives and filing:** campaign mission objectives still read only the player's `Flight` takeoff/position state. A wingman taxiing or taking off does not start the intercept/defence timers or complete patrol. All three existing missions are covered by a new integration test that verifies the player takeoff trigger, objective completion and exactly one squadron update per filing; existing mission tests and the Playwright campaign sweep also pass.

## Verification results

Run from the repository root:

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e -- campaign-departure.spec.ts campaign-wingman.spec.ts campaign-missions.spec.ts
```

Additional focused commands:

```sh
npx vitest run src/simulation/wingman-departure.test.ts src/campaign/wingman-departure.test.ts
npx vitest run src/campaign/wingman-return.test.ts src/campaign/mission.test.ts
DS22_BENCH=1 npx vitest run src/simulation/wingman-departure-live-bench.test.ts --reporter=verbose --silent=false
# PowerShell: $env:DS22_BENCH='1'; npx vitest run src/simulation/wingman-departure-live-bench.test.ts --reporter=verbose --silent=false
```

Final local verification on Windows Node 24.20.0: `npm run typecheck` passed; `npm run lint` passed; `npm test` passed 397 tests with 5 opt-in/skipped across 54 files; `npm run build` passed. The targeted Chromium Playwright specs `campaign-departure`, `campaign-wingman` and `campaign-missions` passed. A full parallel Chromium sweep passed 191/195; the 4 unrelated failures were parallel-load asset/screenshot timeouts in `flight.spec.ts`, `integration.spec.ts`, `squadron-roll.spec.ts` and `startup.spec.ts`, and all 4 passed on isolated 2-worker rerun (35/35 tests passed). The opt-in benchmark and fixed-step tests verify deterministic replay and no double ticks:

- **Benchmark replay:** player delayed 60 s on the runway, then straight diagonal moving lead; 10,645 fixed ticks (177.4 s) to handoff, median **133.8 ms total / 12.57 us per tick** on Windows Node 24.20.0, digest `e3f6d43f`, maximum wingman movement **0.7449 m/tick**. Timings vary with load and include the player/lead physics, all session events and harness; no browser/render/DOM cost is included.
- **Pause/resume and replay trace:** `src/simulation/wingman-departure.test.ts` runs the scripted delayed departure twice and with a 120-tick pause; all three runs produce identical trace arrays, digests, final states, ticks and snapshots. Paused ticks return `null` without changing the wingman state or snapshot.
- **Fixed-step determinism:** the 60 Hz physics and controller are independent of render cadence through `TeamFlight`'s existing fixed accumulator; no wall-clock/time-step state is used by the adapter.

### Representative replay trace

Selected rows from the benchmark trace (phase changes plus key samples; full trace is printed by the command above). `blocked` is the departure priority state; `err` is station error in metres while joining:

| t (s) | Controller | Label | x | y | z | Speed | Throttle | Blocked | err |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| 0.0 | taxi | Taxiing | 75.0 | 1.1 | -65.0 | 0.0 | 0.01 | yes | - |
| 10.0 | taxi | Taxiing | 83.0 | 1.1 | -85.7 | 5.7 | 0.20 | yes | - |
| 40.0 | taxi | Taxiing | 82.2 | 1.2 | -265.6 | 6.0 | 0.16 | yes | - |
| 55.6 | hold | Holding | 58.1 | 1.1 | -315.2 | 0.1 | 0.00 | yes | - |
| 60.0 | hold | Holding | 58.1 | 1.1 | -315.2 | 0.0 | 0.00 | yes | - |
| 70.0 | hold | Holding | 58.1 | 1.1 | -315.2 | 0.0 | 0.00 | yes | 433.3 |
| 72.7 | lineup | Lining up | 58.1 | 1.1 | -315.2 | 0.0 | 0.01 | no | 359.1 |
| 87.5 | takeoff | Takeoff | 3.2 | 1.1 | -309.9 | 3.4 | 0.18 | no | 279.6 |
| 92.5 | climb | Climbing | 2.0 | 1.3 | -247.7 | 24.2 | 1.00 | no | 437.1 |
| 107.1 | join | Joining | 1.2 | 55.1 | 253.5 | 36.3 | 0.60 | no | 1073.5 |
| 120.0 | join | Joining | -298.5 | 82.4 | 401.0 | 42.4 | 1.00 | no | 1085.4 |
| 135.0 | join | Joining | -806.9 | 84.9 | 229.0 | 27.9 | 0.30 | no | 570.5 |
| 150.0 | join | Joining | -1206.5 | 85.0 | 430.0 | 37.0 | 0.63 | no | 150.1 |
| 170.0 | join | Joining | -873.9 | 85.0 | 902.0 | 32.7 | 0.37 | no | 19.5 |
| 172.4 | formation | Formation | -796.1 | 85.0 | 911.5 | 31.8 | 0.35 | no | 12.0 |
| 175.0 | formation | Formation | -715.8 | 85.0 | 917.4 | 31.0 | 0.35 | no | 7.2 |
| 177.4 | handoff | holding | -641.7 | 85.0 | 916.7 | 30.4 | 0.35 | no | - |

The `formation` rows are the 5 s stable-join window; at 177.4 s the departure snapshot is `null` and Sortie formation AI has taken over.

## Browser evidence and tests

Captured by `e2e/campaign-departure.spec.ts` and copied to [docs/screenshots/ds22](screenshots/ds22):

- [Taxiing](screenshots/ds22/ds22-01-taxiing.jpg) -> [Holding behind player](screenshots/ds22/ds22-02-holding.jpg) -> [Takeoff](screenshots/ds22/ds22-03-takeoff.jpg) -> [Climbing](screenshots/ds22/ds22-04-climb.jpg)
- [Joining](screenshots/ds22/ds22-05-join.jpg) -> [Formation](screenshots/ds22/ds22-06-formation.jpg) -> [Handoff to formation AI](screenshots/ds22/ds22-07-handoff.jpg)
- [Early filing ground state](screenshots/ds22/ds22-08-early-ground.jpg) -> [Player landed early](screenshots/ds22/ds22-09-early-landed.jpg) -> [Early report](screenshots/ds22/ds22-10-early-report.jpg) -> [Early reloaded log](screenshots/ds22/ds22-11-early-log.jpg)

Regression coverage added or updated:

- `src/simulation/wingman-departure.test.ts` (7 fast tests) - east ground start/actual gear/heading, delayed player priority hold, taxi/takeoff/climb/join/5 s handoff continuity and max movement, player abort roll+brake+resume, blocked strip/off-strip hold and persistent ground abort, player loss grounded/airborne cancellation, live/pre-existing damage + mid-departure hit + ammo/order handling + grounded/airborne Return to Base switch, pause/resume and replay trace equality.
- `src/campaign/wingman-departure.test.ts` (6 fast tests) - present grounded wingman and solo no-wingman start, player land/service/Return to Base without sortie reset and one save, early filing with preserved damage/fuel/stores/order and no invented landing, and all three missions (`patrol`, `intercept`, `defence`) verifying the player-only takeoff trigger, objective completion and one squadron update per filing.
- `src/campaign/wingman-return.test.ts` (5 tests) and `e2e/campaign-wingman.spec.ts` (2 Chromium tests) - adapted from the old airborne wingman start to the new ground departure/join flow while preserving DS20 runway priority, go-around, landing/taxi/park, player service, loss replacement and early filing coverage. `src/campaign/mission.test.ts` and `e2e/campaign-missions.spec.ts` were updated/re-run for the ground start.
- `src/simulation/wingman-departure-live-bench.test.ts` - opt-in `DS22_BENCH=1` replay trace and CPU check.
- `e2e/campaign-departure.spec.ts` - 2 Chromium tests: full ground-start hold/depart/join/formation/handoff with No. 2 HUD labels and screenshots; early filing while the wingman is still on the ground/taxiing with one saved report and no landing fields.

Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 checks remain pending owner verification; all browser checks above use headless Chromium with SwiftShader emulation, not physical devices.

## Limitations and coordination with AG17.5

- **Field and route assumptions:** Vert Galant's flat north-south strip, east parking spot and surveyed taxi corridor are assumed, as in DS21. Dynamic obstacle detection, other parking layouts, sloped strips or arctic/other airfield geometry require extending the contract. Scenery still has no shared collision physics; the cleared route is survey-based.
- **Grounded Return to Base:** issuing Return to Base while the wingman is still grounded holds/brakes at its current ground position rather than taxiing back to a parking spot. Issuing it during a takeoff roll can leave it stopped on the strip. A new non-Return order releases the hold and resumes departure. Airborne Return to Base hands off to DS20 normally.
- **Persistent blockage abort:** after `holdLimitSeconds` (60 s) of continuous blockage at hold-short, departure enters explicit grounded `aborted` and does not auto-resume within that sortie. Filing remains available; a new sortie resets departure.
- **Player loss and early filing:** player loss cancels departure safely (grounded brake/hold or airborne 85 m AGL abort controls). Campaign loss auto-files immediately; if a simulation continues for test inspection, the aborted wingman stays under safe abort controls rather than auto-landing. Early filing records only observed aircraft state with no invented landing.
- **Damage:** damaged wingmen still follow actual `Flight.tick` physics and may crash or fail to complete takeoff; the controller does not add immunity or auto-repair. A destroyed wingman stops the adapter through the normal loss ledger.
- **AG17.5 expanded flight boundaries:** DS22's live adapter delegates physics and boundary guidance to the production `Flight`/`SectorTurn`/`ground` contracts and contains no hardcoded 1.6 km boundary. AG17.5 (#105) will derive the flyable envelope from terrain bounds and expand `SectorTurn`/`Flight.tick` range handling while preserving the 4 km fallback and 20 km experiment. DS22 live departure/join and DS20 Return to Base will inherit that envelope automatically; the isolated DS21 manifest/trials remain intentionally scoped to the 1.6 km field. The Vert Galant runway/east parking plateau (`maxX + 45 = 90 m`) and taxi survey should remain unchanged for the existing route. Shared dependency and re-test note was posted on PR #105; re-run the DS22 and DS20 tests after AG17.5 lands.
- **Device coverage:** no physical Xbox Series X, Android phone or iPad mini 4 verification was performed here. Browser evidence is Chromium emulation only.

### DS27 west-apron relaunch

DS27 extends this live adapter for a wingman parked at the west service spot after [shared C12 service](WINGMAN_SERVICE.md). `CombatSession.relaunchWingman()` starts `WingmanDeparture` from the actual parked pose with a `form-up` order; no east-start assumption is used. The departure controller's west-apron route waits at the clear apron position while `taxiRunway` reports actual runway/final traffic, then crosses east to the existing corridor (`x = 82`), hold-short, lineup, takeoff, climb and join sequence. A player parked off the runway still gets the existing `lead-grounded` launch hold at hold-short. The isolated DS21 manifest and east-parking trials are unchanged. See [Wingman Service](WINGMAN_SERVICE.md) for the fixed-step trace, tests, limits and screenshots.

---

# DS26 - Emergency wingman response during departure

DS26 adds an emergency departure-to-combat handoff to the live DS22 adapter and `CombatSession`. A threat arriving before the normal five-second formation handoff can now transfer No. 2 to the existing C10 combat AI as soon as the aircraft is safely airborne. Calm departures keep the unchanged formation join and five-second handoff. The [DS21 harness](WINGMAN_DEPARTURE.md#ds21---autonomous-wingman-takeoff-and-formation-join-trials), placed-mode rules, AI tuning, damage model, campaign timers, saves and solo flights are unchanged.

## Modules and triggers

- `src/simulation/wingman-departure.ts` - `WINGMAN_EMERGENCY_CRITERIA`, `WINGMAN_ASSIST_ORDERS`, `WingmanDepartureEmergencySnapshot`, and the adapter's `evaluateEmergency()`. The snapshot exposes `reasons`, `safe`, `clearance`, `airspeed`, `separation`, `blockedBy` and the order gate while departure is active.
- `src/simulation/combat-session.ts` - detects the three emergency inputs each fixed tick, records `wingmanDepartureHandoff` (`{ tick, reason }`) once, and hands control to the existing `Sortie` AI before advancing that tick.
- `src/flight/entry.ts` - exposes the handoff metadata and the test-only `poseTeamAircraft`/structured-state fields used by the Playwright review. Normal gameplay rendering and rules are untouched.

No. 2 hands off early only when **all** of these are true:

1. A trigger is live:
   - **visible threat** - a live hostile contact in the wingman's existing C10 5 Hz contact scan (sight range and terrain line of sight with the session terrain), airborne above the terrain. Before accepting the handoff, `CombatSession` rechecks the line of sight against current positions so terrain occlusion cannot trigger or target through a ridge;
   - **attack on the lead** - the player's shared `AircraftDamage` records a new hit within the last `3 s` (`attackMemorySeconds`); or
   - **explicit assistance order** - the stored order is `help-me`, `cover-me` or `protect`.
2. The stored order allows a threat response (`form-up`, `disengage` and `return-to-base` suppress visible-threat/attack responses; `return-to-base` keeps its DS22/DS20 path).
3. Safety criteria reuse existing flight-model limits:
   - clearance **>= 55 m AGL** (the DS21 climb-to-join gate / C10 recovery clearance),
   - airspeed **>= 26 m/s** (the DS21 join speed gate), and
   - separation from the lead **>= 20 m** (the DS21 minimum separation acceptance limit).

Grounded states (`taxi`, `hold`, `lineup`, `takeoff`), explicit grounded holds (`held`, Return to Base), aborted/cancelled departures, player loss, player runway priority and solo flights cannot trigger the handoff. The existing `return-to-base` command still stops/holds the adapter exactly as in DS22.

## Single handoff and preserved state

- On the first tick where a trigger is present and safe, `CombatSession` stops `WingmanDeparture` **before** `Sortie.step()` and uses the existing `sim.command(wing, storedOrder)` scan refresh without changing order values. `Sortie` then runs its normal AI decision once; the departure controller is inactive, so there is no second physics tick, no teleport, no immunity and no duplicate controller.
- The wingman keeps its `camel-2` ID, pilot ID, shared `AircraftDamage`, fuel/ammo flags, stored order and current pose/rates. No repair, refuel, ammo reset or invulnerability exists. Hits applied before, during or after the handoff continue through the shared damage path.
- After handoff, danger clearing follows the existing C10/Sortie order semantics: default `engage-freely` drops the lost target and regroups to the lead station; explicit orders such as `form-up`, `disengage`, `return-to-base` or an attack assignment continue to supersede the default. Entering the handoff records one `{ tick, reason }`; repeated orders and later ticks never re-open departure or move the handoff tick.
- `get wingmanDepartureHandoff()` and `aircraft('wingman').departureHandoff` expose the single handoff (`formation`, `visible-threat`, `lead-attacked` or `assistance-order`). The departure snapshot remains `null` after handoff, preserving the DS22 HUD/status readout contract.

## Fixed-step evidence and benchmark

Run from the repository root:

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx vitest run src/simulation/wingman-emergency.test.ts src/campaign/wingman-emergency.test.ts
DS26_BENCH=1 npx vitest run src/simulation/wingman-emergency-bench.test.ts --reporter=verbose --silent=false
# PowerShell: $env:DS26_BENCH='1'; npx vitest run src/simulation/wingman-emergency-bench.test.ts --reporter=verbose --silent=false
```

Measured by `DS26_BENCH=1` on Windows Node 24.20.0, fixed 60 Hz real `Flight.tick` and `Sortie` steps (timings depend on host load):

| Scenario | Trigger -> response | Clearance at decision | Airspeed | Separation | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| Visible threat at formation (before 5 s handoff) | **9 ticks / 150.0 ms** | 85.0 m AGL | 31.9 m/s | 95.1 m | `visible-threat`; min clearance 85.0 m, min separation 95.0 m, max step 0.5335 m/tick, digest `197f48e3` |
| Unsafe low climb (alert at ~4 m AGL) | alert to handoff **825 ticks / 13,750 ms**; safe criteria to handoff **1 tick / 16.7 ms** | 55.0 m AGL | 36.3 m/s | 1376.2 m | waits for all three gates; `blockedBy` exposed while unsafe |
| Repeated `help-me` order (every 30 ticks then after handoff) | safe criteria to handoff **1 tick / 16.7 ms** | 55.0 m AGL | 36.3 m/s | 1376.2 m | `assistance-order`; one handoff; repeated orders stable |
| Campaign live Interception (two live Dr.Is) | injection to handoff **9 ticks** | 85 m class | - | - | formation tick 9245; first burst 1166 ticks later, 2 shots; mission timer advanced 1176 airborne ticks; wing fuel 0.800 -> 0.725, stores 0.600 -> 0.595; objective completed after clearing, wing returned |

Thresholds are exported as `WINGMAN_EMERGENCY_CRITERIA`: `{ clearance: 55, airspeed: 26, separation: 20, attackMemorySeconds: 3 }`. The worst-case contact-scan alignment is 13 fixed ticks (216.7 ms) because the trigger reuses C10's 5 Hz scan; the canonical formation injection measured 9 ticks. A fresh line-of-sight check runs only when accepting a visible-threat handoff.

### Performance budget

The calm DS22 live benchmark still produces the same replay digest `e3f6d43f`, same 10,645 ticks, same maximum wingman movement 0.7449 m/tick and no changed physics. Detection reuses the existing 5 Hz C10 contacts rather than adding per-tick terrain raycasts; the fresh LOS recheck is one call at handoff acceptance. Alternating five-run host samples of the 10,645-tick calm departure gave a median **25.6 us/tick before** and **21.0 us/tick after** (ranges 11.6-27.3 and 15.9-33.2 us/tick overlap; host load varies), with no new render objects, textures, draw calls, audio voices or damage logic. No damage system or performance budget was relaxed.

## Tests, screenshots and limits

- `src/simulation/wingman-emergency.test.ts` - 15 fast fixed-step tests: threat before 5 s handoff with combat AI firing and contiguous movement, attack on lead, ammunition/fuel limits and damageability, calm formation handoff, unsafe low climb gating, ground attack alert hold, close turning-lead separation gate, disappearing contact, repeated assistance orders, through-terrain rejection, regroup to station, ground/air loss override, grounded hold/airborne Return to Base precedence, solo flight and pause/resume trace equality.
- `src/campaign/wingman-emergency.test.ts` - live Interception campaign with two real Dr.I AI enemies, pre-existing engine/structure damage, fuel and stores: early handoff, mission timer advancing only with player airborne ticks, stores/fuel expenditure, one return/filing path and preserved damage; no mission timer or balance changes.
- `e2e/wingman-emergency.spec.ts` - 2 Chromium Playwright tests with live enemies and the real signals menu: formation-before-threat -> emergency handoff -> wingman firing -> regroup, plus repeated `Help me` grounded hold -> safe airborne `assistance-order` handoff with unchanged handoff tick. Screenshots in [`docs/screenshots/ds26/`](screenshots/ds26): [formation](screenshots/ds26/ds26-01-formation-before-threat.jpg), [emergency handoff](screenshots/ds26/ds26-02-emergency-handoff.jpg), [wingman engaging](screenshots/ds26/ds26-03-wingman-engaging.jpg), [regrouped](screenshots/ds26/ds26-04-regrouped.jpg), [grounded Help order](screenshots/ds26/ds26-05-help-order-ground-hold.jpg), [Help order handoff](screenshots/ds26/ds26-06-help-order-handoff.jpg).
- **Device coverage:** all browser evidence is headless Chromium with SwiftShader emulation at 1280x720. Physical Xbox Series X, Android phone and iPad mini 4 checks remain pending owner verification; no physical-device pass is claimed.
- **Limits:** detection depends on the existing 5 Hz contact scan (up to 13-tick notice); attacks are recognized from applied damage hits with a 3 s memory, not near misses or enemy intent; the safety separation gate is from the lead only; dry/grounded/held/aborted/order-suppressed departures wait or keep their existing state; terrain/obstacle routing remains the surveyed Vert Galant contract from DS21/DS22. The test-only `poseTeamAircraft` helper and structured telemetry fields are not used by gameplay.

## Final verification and preview

Local Windows Node 24.20.0 results for DS26: `npm run typecheck` passed, `npm run lint` passed, `npm test` passed **413 tests with 6 opt-in/skipped** across 57 files (52 passed, 5 skipped), `npm run build` passed, and the targeted Chromium Playwright specs (`wingman-emergency`, `campaign-departure`, `campaign-wingman`, `campaign-missions`, `aircraft-damage`) passed **9/9**. A full parallel Chromium sweep passed **191/197**; the 6 unrelated parallel-load/asset failures (`aircraft-board`, `flight`, `hangar`, `squadron-roll`, `tactical-map`, `world`) all passed on an isolated 1-worker rerun (**6/6**). DS26 benchmark (`DS26_BENCH=1`) printed the fixed-step table above; `DS22_BENCH=1` calm replay still matches digest `e3f6d43f`. No physical Xbox Series X, Android phone or iPad mini 4 check was run.

To preview manually: run `npm ci && npm run build && npm run preview -- --host 127.0.0.1 --port 4173`, open `/`, choose **Campaign -> New Campaign -> Accept posting -> Mission Orders -> Launch**, press **Enter** to start engines, take off with **E / throttle and ArrowDown / pull back**, and keep the player airborne while No. 2 taxis, takes off and climbs. An approaching Dr.I brings the emergency handoff during `Climb`/`Joining`/`Formation` before five seconds; after the handoff the No. 2 readout switches to the existing AI status and No. 2 engages/regroups. To check assistance orders, tap **Orders** while No. 2 is still grounded, choose **Help me**, repeat it if desired, then take off; No. 2 waits for the safe airborne criteria and hands off once. For the deterministic screenshot run use `npx playwright test e2e/wingman-emergency.spec.ts --workers=1` after `npm run build`. Chromium evidence is emulation, not physical-device verification.
