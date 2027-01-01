# DS27 · Service and relaunch the campaign wingman

DS27 extends the [DS20 Return to Base adapter](WINGMAN_RETURN.md) and the [DS22 departure adapter](WINGMAN_DEPARTURE.md#ds22---live-campaign-wingman-departure-and-formation-join) to the [C12 airfield service contract](AIRFIELD_SERVICE.md). A returning campaign wingman now taxis off the runway to a surveyed west-apron service position, waits clear if that position or the runway is occupied, and can use the existing repair, treatment, refuel and rearm jobs through the shared airfield service. A requested relaunch starts from the wingman's actual parked service pose. Ordinary Return to Base never triggers an unrequested relaunch.

## Modules and handoff

- `src/simulation/wingman-return.ts` exports `WINGMAN_SERVICE_SPOT` (`-60, -30`), `WINGMAN_SERVICE_WAIT` (`70, -30`), `WINGMAN_SERVICE_CLEARANCE` (`14 m`) and `serviceSpotOccupied()`. The adapter taxis to the west service spot with ordinary ground controls, adds the `Waiting` status/`waiting` snapshot field, exposes a C12 `observation()` from the live parked aircraft, and keeps `taxiSpot` on the selected service position.
- `src/simulation/wingman-service.ts` defines the shared `WingmanServiceJob` (`repair | treat | refuel | rearm`), typed `WingmanAction` (`service`, `cancel-service`, `rejoin`), block reasons and `WingmanServiceSnapshot` used by the mission and DS28.
- `src/simulation/combat-session.ts` exposes `wingmanObservation()`, `wingmanRelaunchBlocked()` and `relaunchWingman(order?)`. Relaunch stops the parked return adapter, sets the live order and starts the departure adapter from the wingman's actual position, speed, throttle, damage and fuel.
- `src/ai/wingman-departure.ts` and `src/simulation/wingman-departure.ts` add a surveyed west-apron departure route with a runway-crossing gate. The gate uses actual runway/final occupancy, not the grounded-lead launch hold. The DS21 fixed manifest and its east-start corridor are unchanged.
- `src/flight/airfield-drill.ts` lets `FieldOperations` add extra observations, route other crew service events to `onServiceEvent()` and apply facility state changes through `setFacility()`. Player-only drill behavior is unchanged.
- `src/campaign/mission.ts` adds the typed actions, shared observation wiring and wingman snapshot. `src/flight/entry.ts` shows the active service job in the No. 2 readout and exposes deterministic test hooks. `src/flight/tactical-map-model.ts` shows the same service label while a job is active.
- `src/simulation/wingman-service.test.ts` and `src/campaign/wingman-service.test.ts` cover the simulation and campaign contracts; `e2e/campaign-service.spec.ts` records browser evidence.

## Typed actions for DS28

`CampaignMission` supplies the following seam for the context-sensitive orders:

| Member | Meaning |
| --- | --- |
| `wingmanService` | Detached snapshot: identity, parked/in-zone/waiting/occupied flags, active job progress, service or departure label, latest service event, `rejoinBlocked`, fuel and stores. |
| `wingmanServiceBlocked(job)` | Normal C12 eligibility for `repair`, `treat`, `refuel` or `rearm`, including live wingman position/stop check. |
| `serviceWingman(job)` | Request one existing C12 job for the wingman. Atomic; returns the block reason or `null`. |
| `cancelWingmanService()` | Cancel only the wingman's pending job. Returns whether a job was cancelled. |
| `wingmanRejoinBlocked()` | Typed blocker for a requested relaunch: `solo`, `lost`, `destroyed`, `departing`, `servicing`, `not-parked`, `not-stopped`, `outside-zone`, `no-fuel`, `destroyed-facility` or `unknown-field`. |
| `rejoinWingman()` | Start requested departure from the actual parked service position with the `form-up` order. Returns the blocker or `null`. |
| `wingmanAction(action)` | Dispatches `WingmanAction` objects (`service`, `cancel-service`, `rejoin`) to the methods above. |

DS28 owns the signals menu entry, valid-phase presentation, acknowledgements and cancel-with-return behavior. DS27 does not add menu buttons or change controller bindings. A pending service job, destroyed wingman, unavailable fuel or active departure blocks relaunch; a parked wingman with no pending job is ready after service. Ordinary Return to Base leaves the wingman parked in `return-to-base` order until a requested `rejoin`.

## West-apron taxi, contention and player priority

The service spot `(-60, -30)` is inside the Vert Galant service zone (`x -125..-45`, `z -120..120`), 15 m west of the runway edge and outside the surveyed prop footprints. The off-runway hold point `(70, -30)` is outside both the runway and the service zone.

Return taxi uses ordinary ground controls and no pose writes:

1. After touchdown and rollout stop, the adapter taxis west off the runway to `x = -50` (10 m inside the flat plateau margin). Stops north of the apron junction (`z = -80`) turn directly to the service spot; southern stops use the lane at `x = -50`, shift to the service spot lane at `z = -80` clear of the windsock mast, then continue north.
2. If another live aircraft is within 14 m horizontally and 6 m ground clearance of the service spot, the wingman returns to the runway exit, taxis to the east wait point `(70, -30)`, brakes to zero and reports `Waiting`. It retries only after the spot is clear and the runway/final approach is clear of other traffic.
3. After clearance, it crosses the runway physically to the service spot, stops with idle throttle/brakes and reports `Parked`. Movement stays below 0.5 m per tick; the tests also verify flat terrain and positive conservative obstacle clearance throughout the route. The surveyed minimum wingtip clearance is 12.0 m at the service spot, >= 6.2 m from crate clusters and 3.43 m from the thin windsock mast on the southern lane; the tests use the conservative obstacle circles from the DS21 survey.
4. A player on the runway or final blocks the crossing from the wait point. A player parked **in** the service spot blocks arrival and leaves the wingman waiting outside the service zone, so service cannot be requested at the wait point. The old east parking spot does not authorize service: C12 still rejects anything outside the friendly service zone.

The west-apron departure route starts from the actual parked service position. It waits at that clear apron position while actual runway traffic occupies the strip, then crosses east to the existing corridor (`x = 82`), taxis to the north/south hold-short and joins the unchanged lineup, takeoff, climb and join sequence. A grounded player anywhere still adds the existing `lead-grounded` launch hold at the hold-short, so the wingman may clear the runway and taxi to hold-short but cannot take off until the player leaves. The surveyed west departure route has positive wingtip clearance from all conservative obstacle circles (minimum > 12 m at the spot and > 3 m on the crossing/exit tests).

## Shared service, jobs and interruptions

`FieldOperations.afterCombat()` remains the single service owner. Each fixed tick it passes a map containing both the player's `Flight` and the wingman's live observation to `AirfieldService.step()` exactly once. The wingman's damage object is the service frame bound in `CampaignMission`, so hits, fire, fuel leaks and ammunition expenditure continue through the normal simulation path.

- Jobs are the existing C12 `repair`, `treat`, `refuel` and `rearm`; durations are unchanged (minor/major/critical repair 5/15/30 s, treat 10 s, refuel 3 s, rearm 3 s; damaged facility half work). A `switch` job is not exposed for the wingman, so serial and pilot identity stay fixed.
- Wingman service requires the same C12 checks: known friendly field, surviving landing (`landing` present and not `Crash`), `Parked` phase, zero speed, idle throttle, no boost and coordinates inside the service zone. A moved, airborne, destroyed or outside-zone wingman is rejected or interrupts pending work.
- Cancellation (`cancelWingmanService`), a hit on the wingman's frame (including on the final tick), facility destruction and missing flight interrupt the job without applying any partial effect. The wingman remains parked with its observed damage, fuel and stores.
- Completion updates the existing service frame. Refuel and rearm completion resync the campaign wingman's live fuel/stores and `limitWing()` flags; repair clears airframe damage/fire/leaks without healing the pilot, and treat restores pilot health separately. Inventory/pilot attribution and the existing fuel/ammunition burn costs are preserved.
- Early filing reads the current detached service snapshot: pending work is not completed or partially credited, no invented landing fields are added to the crew row, and the campaign turn is written once (idempotent repeat saves). A destroyed wingman during service interrupts work, files killed/lost, and receives the normal replacement on mission resolution.

## Requested relaunch

`rejoinWingman()` -> `CombatSession.relaunchWingman('form-up')` calls the existing DS21 departure controller with the wingman's current live state. There is no pose copy or teleport. On the next fixed ticks it takes off from the west apron, crosses to the east runway corridor, holds for player priority, takes off, climbs, joins the player's formation and hands off after five continuous seconds on station to `form-up`. It never uses `return-to-base` or automatically starts a new sortie. The first `stepTicks` after relaunch starts with throttle/brake controls, so the aircraft moves continuously instead of jumping. A second Return to Base after relaunch reuses the same return/service path; the two-cycle integration test covers this.

## Fixed-step trace

The opt-in trace test replays a campaign patrol with deterministic fixed 60 Hz ticks, runs a threat-free join, damages the wingman, returns it, services all four jobs and relaunches it to formation handoff. It asserts replay equality, including the final pose, fuel/stores and digest.

```sh
DS27_TRACE=1 npx vitest run src/campaign/wingman-service-trace.test.ts --reporter=verbose --silent=false
```

Representative rows from the local run (digest `63082874`, 28,506 ticks; maximum grounded movement 0.4011 m/tick):

| t (s) | tick | x | z | event |
| ---: | ---: | ---: | ---: | --- |
| 0.1 | 4 | 75.0 | -65.0 | mission start, taxiing from east parking |
| 159.1 | 9544 | -46.1 | 26.7 | joined formation; Return to Base ordered |
| 220.6 | 13238 | 5.6 | 742.1 | final approach |
| 252.4 | 15144 | 1.0 | -33.3 | touchdown / rollout |
| 254.5 | 15273 | 0.9 | -58.6 | taxiing east off runway |
| 274.6 | 16473 | -59.6 | -31.1 | parked at west service spot `(-60, -30)` |
| 274.6 | 16473 | -59.6 | -31.1 | repair requested (5 s minor) |
| 277.1 | 16624 | -59.6 | -31.1 | repair midpoint 50% |
| 279.6 | 16773 | -59.6 | -31.1 | repair complete |
| 282.6 | 16953 | -59.6 | -31.1 | refuel complete (3 s) |
| 285.6 | 17133 | -59.6 | -31.1 | rearm complete (3 s) |
| 295.6 | 17733 | -59.6 | -31.1 | treat complete (10 s) |
| 295.6 | 17733 | -59.6 | -31.1 | relaunch requested: hold/taxi from actual pose |
| 305.0 | 18300 | -38.6 | -26.1 | crossing west apron toward runway |
| 325.0 | 19500 | 78.6 | -31.0 | recrossing/east corridor after runway crossing |
| 379.5 | 22769 | 58.1 | 235.2 | hold-short |
| 394.2 | 23654 | 3.2 | 229.9 | takeoff |
| 399.3 | 23959 | 1.9 | 167.7 | climb |
| 413.9 | 24832 | 1.2 | -333.5 | join |
| 470.1 | 28207 | -1263.6 | 698.0 | formation |
| 475.1 | 28506 | -1145.8 | 797.4 | handoff to `form-up` Sortie AI |

## Verification

Run from the repository root:

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e -- campaign-service.spec.ts campaign-departure.spec.ts campaign-wingman.spec.ts campaign-missions.spec.ts
DS27_TRACE=1 npx vitest run src/campaign/wingman-service-trace.test.ts --reporter=verbose --silent=false
```

Local results:

- `npm run typecheck`, `npm run lint`, `npm run build` passed.
- `npm test`: 494 passed, 7 skipped across 61 passed files (including the opt-in trace/benchmark files).
- Targeted Chromium Playwright specs (`campaign-service`, `campaign-departure`, `campaign-wingman`, `campaign-missions`): 7 tests passed.
- Trace replay equality and DS20 Return to Base benchmark (`DS20_BENCH=1`): replay digest `63082874` for DS27 trace; updated DS20 bench digest `86cfe97e`, 7,799 ticks, 130.0 s, parked at `(-59.7, 1.1, -31.2)`.

Coverage added or updated:

- `src/simulation/wingman-return.test.ts` (13 tests): updated west-apron parking, plus occupied-service-spot wait/retry/runway-clearance route, continuous movement, flat terrain and conservative obstacle clearance.
- `src/campaign/wingman-service.test.ts` (8 integration tests): full return/service/relaunch cycle, cancellation, incoming hit on final tick, destroyed/damaged facility, concurrent player+wingman shared service, pause freeze, double-reservation rejection, early filing with pending work, two service cycles with one filing, occupied service position outside the zone, requested west-apron departure holding for a player on the runway then departing, and wingman loss during service.
- `src/campaign/wingman-service-trace.test.ts`: opt-in fixed-step trace/replay equality.
- Updated DS20/DS22 tests now expect the returning wingman to park inside the west service zone at the service spot instead of the old east spot.
- `e2e/campaign-service.spec.ts`: one Chromium end-to-end test with the full service, relaunch, formation handoff, filing and reload flow.

## Browser evidence

Captured by `e2e/campaign-service.spec.ts` as 1280×720 touch-viewport screenshots in [docs/screenshots/ds27](screenshots/ds27):

- [Parked on the west apron](screenshots/ds27/ds27-01-apron-parked.jpg) · [Repairing](screenshots/ds27/ds27-02-repairing.jpg) · [Treating](screenshots/ds27/ds27-03-treating.jpg)
- [Apron taxi out](screenshots/ds27/ds27-04-apron-taxi-out.jpg) · [Relaunch takeoff](screenshots/ds27/ds27-05-relaunch-takeoff.jpg) · [Relaunch climb](screenshots/ds27/ds27-06-relaunch-climb.jpg)
- [Relaunch join](screenshots/ds27/ds27-07-relaunch-join.jpg) · [Formation](screenshots/ds27/ds27-08-formation.jpg) · [Relaunch formed](screenshots/ds27/ds27-09-relaunch-formed.jpg)
- [Mission report](screenshots/ds27/ds27-10-mission-report.jpg) · [Reloaded mission log](screenshots/ds27/ds27-11-reloaded-log.jpg)

## Limits and open dependencies

- **Field geometry:** the surveyed service spot, wait point, runway exits and west crossing gate target Vert Galant's flat north-south field. Other airfields, sloped strips, different parking layouts or new props require re-surveying and extending the geometry contract. Scenery still has no shared collision physics; clearance is measured against the conservative DS21 obstacle circles.
- **Single wingman and traffic model:** one campaign wingman only. The service spot occupancy/runway checks are live geometric booleans, not a queue or ramp controller. Physical aircraft-to-aircraft ground collision is not modelled; the wingman waits outside the zone and retries, but a third aircraft appearing late on the apron is not dynamically routed around.
- **No wingman switch or paid cost:** wingman service intentionally reuses only repair/treat/refuel/rearm and cannot reserve/transfer a spare; campaign supply consumption remains unchanged. Facility destruction is exposed through the shared `setFacility()` seam for tests/future attacks; no new campaign facility-attack loop is added in DS27.
- **DS28 integration:** the service/rejoin actions and snapshot are consumed by the contextual signals menu, automatic return/service/rejoin cycle, concise acknowledgements and shared HUD/map status documented in [Wingman Orders](WINGMAN_ORDERS.md). Existing flight orders still reject once the wingman has landed; the action seam and contextual parked menu own that path.
- **Device coverage:** browser evidence is headless Chromium with SwiftShader. Physical Xbox Series X Edge, Android phone Chrome and iPad mini 4 Safari 15 verification remains pending.
