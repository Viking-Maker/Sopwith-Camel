# DS21 - Autonomous wingman takeoff and formation join trials

DS21 is an isolated, deterministic departure controller and trial harness for a campaign wingman starting on the ground. It follows the [DS19 landing approach](WINGMAN_LANDING.md) and #89/DS20, and does not change the live game, campaign start, map, HUD, service, orders, saves, shared physics or the existing airborne campaign wingman. A later task (DS22) will connect this controller to live missions.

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
- **Scope:** isolated controller and trials only. No live campaign integration, map, HUD, service, orders or save changes; no merge or deployment. The next task (DS22) owns wiring this controller into live missions.
