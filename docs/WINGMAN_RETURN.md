# DS20 · Campaign Wingman Return to Base

DS20 connects the accepted [DS19 landing controller](WINGMAN_LANDING.md) to the live campaign wingman's **Return to Base** order. It does not change the strategic campaign rules, save format, combat scoring, damage model or the standalone C11/C12 modes. The player remains in manual flight while the living wingman flies a real approach, gives the player runway priority, taxis clear using ordinary ground controls and reports concise status through the existing No. 2 readout. For the live campaign wingman's ground start, player-priority departure and join before Return to Base, see [DS22 live departure](WINGMAN_DEPARTURE.md#ds22---live-campaign-wingman-departure-and-formation-join). DS27 now extends the post-landing taxi to the west-apron service position and adds shared C12 service/relaunch; see [Wingman Service](WINGMAN_SERVICE.md). The DS20 screenshots below predate that taxi destination change.

## Modules and handoff

- `src/ai/wingman-landing-field.ts` — tiny shared Vert Galant field geometry (`VERT_GALANT_FIELD`, `isOnRunway`) used by both the trial harness and the live adapter. The harness re-exports it, but the game bundle imports only this light module and `wingman-landing.ts`; `wingman-landing-harness.ts`, `wingman-landing-manifest.ts` and `trialGear` are not imported by gameplay or present in `dist`.
- `src/simulation/wingman-return.ts` — `WingmanReturn`, the live adapter for one campaign wingman, plus the geometry-based `runwayOccupancy`/`serviceSpotOccupied` functions and concise status labels. DS27 adds the west service spot (`WINGMAN_SERVICE_SPOT`), off-runway wait point (`WINGMAN_SERVICE_WAIT`), `Waiting` status and live service observation.
- `src/simulation/combat-session.ts` — optional `wingmanReturn` session option. `command('return-to-base')` begins/restarts the adapter from the actual wingman airframe; any accepted other order cancels it. `aircraft('wingman').returningToBase` exposes a detached snapshot.
- `src/campaign/mission.ts` — passes the player's real Camel gear to the campaign session's `wingmanReturn`. No second aircraft or pose is spawned; the existing `camel-2` entry keeps its ID, pilot attribution, damage object, fuel and ammunition.
- `src/flight/entry.ts` — the existing `#wingStatus` No. 2 readout shows the concise status label (`Landing`, `Holding`, `Going around`, `Taxiing`, `Parked`, `Unable to land`) after the brief order acknowledgement. Campaign order text above the compass and the brass HUD layout are untouched.

Example integration seam:

```ts
const session = new CombatSession(surface, {
  continuous: true,
  poses: { player: flight.state, wingman, enemyLead, enemyWing },
  wingmanReturn: { gear: flight.gear },
})
session.command('return-to-base')
const view = session.aircraft('wingman').returningToBase
```

`holdLimitSeconds` defaults to 60 seconds. `taxiSpot`, `waitSpot` and `field` are injectable for tests or another flat north–south strip; the default Vert Galant destination is the west-apron service position at `(-60, -30)` inside the friendly service zone. If that position is occupied or the runway is blocked, the wingman holds at `(70, -30)` outside the runway and service zone and retries after clearance. The old east parking spot is only used at mission start; it is not a service position.

## Single owner, one tick

Each fixed simulation tick performs exactly one control update and one Camel physics update for the wingman:

1. `CombatSession.step()` calls `WingmanReturn.prepare(traffic, 'camel-2')` once before `Sortie.step()` with live poses from the single roster, excluding the returning wingman itself and destroyed aircraft.
2. Inside `Sortie`'s existing `advancePose` hook, `WingmanReturn.advance(aircraft)` runs either one DS19 controller `step()` (or the ground taxi autopilot) and one real `Flight.tick(controls, true)`. `Sortie` adopts the returned state, so `stepFlight` is not called a second time.
3. The shared `AircraftDamage` object continues to advance fire/damage in `Sortie`; hits, shots, ammunition expenditure, pilot attribution, sortie statistics and orders remain owned by the existing session. The adapter never emits `boost` or `fire`.
4. Pause returns `null` before any controller or physics work; resume continues the same fixed-step state. Frame/render cadence cannot change physics. Cancellation and reissue read the current pose, speed, rates and throttle from the live wingman, never a saved manifest pose.

The DS20 campaign integration tests originally covered an airborne campaign wingman starting at `(-150, 170, 350)`, heading north at 36 m/s, outside the 24-start DS19 manifest. DS22 now starts a present campaign wingman on the ground at the east parking spot and hands it to the formation AI after departure and join; Return to Base uses the same live `WingmanReturn` adapter from whatever airborne state the wingman holds at the order, and the updated campaign tests still cover holding, go-around, landing, taxi, parking, player service, early filing and loss. The controller is only attached when `wingmanReturn` is configured (campaign missions); standalone 2v2 Patrol keeps the original C10 return steering and solo flights reject the order.

## Runway priority and occupancy

`runwayOccupancy(field, traffic, selfId)` derives a boolean block from live aircraft and field geometry:

- Any non-destroyed aircraft other than the returning wingman on the runway footprint within 15 m clearance blocks the strip.
- Any non-destroyed aircraft aligned within 25° of the runway axis, inside the runway width, within 600 m beyond either threshold and below 90 m clearance is treated as **committed to final**. This includes a player on final approach while the wingman is on final or in the flare.
- The returning wingman is excluded by ID; a wingman does not block itself. Terrain clearance and runway bounds come from `VERT_GALANT_FIELD`.

The DS19 controller reacts as designed: blocked before final holds at 75 m AGL and retries after clearance; blocked on final/flare increments `goArounds`, climbs straight/climbs away, and retries after clearance. Continuous blockage beyond `holdLimitSeconds` enters the explicit `aborted` state at 85 m AGL with status `Unable to land`; it never reports parking and never attempts another landing in that controller lifetime. Reissuing Return to Base starts a fresh controller from the current orbit, and any other accepted order cancels it.

## Taxi clear and actual outcomes

After the DS19 controller reports `parked` on the runway (zero speed, zero throttle), the adapter switches to a normal ground-control taxi: throttle/power rate, steering and braking only. It follows a continuous surveyed path to the west-apron service spot, stays on the ground plateau and only sets `Parked` once the aircraft is `Parked` at zero speed and zero throttle off the runway within 2.2 m of the service spot. If another ground aircraft occupies the spot, the wingman clears the runway to the east wait point, brakes safely outside the service zone, and retries after both the spot and runway are clear. There is no teleport, despawn, forced pose or instant parking; the steady-state tests verify continuous movement under 0.5 m per tick, more than 50 m from the touchdown point, flat terrain and positive conservative obstacle clearance. DS27's shared service and requested relaunch are documented in [Wingman Service](WINGMAN_SERVICE.md).

Actual physics decides the outcome:

- A hard impact or unrecoverable crash records a ground-impact destruction/loss through the shared damage and ledger path. If shot down during the approach, the controller cancels and the existing shooter attribution remains intact.
- A damaged or fuel-starved aircraft that cannot reach the strip is not forced onto a fake runway state. A safe touchdown outside the runway sets status `Unable to land` and stops with ordinary brake/throttle controls; it is never reported `Parked`. A crash remains a destroyed/lost aircraft.
- Early filing while the wingman is still airborne keeps the existing campaign behavior: the surviving wingman is recorded as returned with only observed damage/supplies, and no landing event or field is invented. Touchdown itself triggers no campaign transaction or time advance. Wingman loss records killed/lost and assigns the normal replacement once the player lands and files.

## Verification

Run from the repository root:

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e -- campaign-wingman.spec.ts
```

Additional focused commands:

```sh
npx vitest run src/simulation/wingman-return.test.ts src/simulation/wingman-return-bench.test.ts
npx vitest run src/campaign/wingman-return.test.ts
DS20_BENCH=1 npx vitest run src/simulation/wingman-return-bench.test.ts --reporter=verbose --silent=false
# PowerShell: $env:DS20_BENCH='1'; npx vitest run src/simulation/wingman-return-bench.test.ts --reporter=verbose --silent=false
```

The opt-in benchmark runs a fixed 60 Hz replay from the campaign spawn pose with real Camel physics, prints a state/status digest and compares the old C10 return steering against the DS20 landing and taxi run. It uses no rendering, DOM, audio or input.

### Functional coverage

- `src/simulation/wingman-return.test.ts` — 13 tests covering geometry occupancy (self exclusion, destroyed aircraft, runway blockage, player committed to final, altitude/alignment/corridor margins), actual-state takeover without a second aircraft, off-manifest landing plus ground-control taxi/parking on the west service spot, occupied-service-spot wait/retry and runway-clear crossing, blocked-field hold/clearance, go-around on final with 12 s obstruction and retry, explicit persistent-obstruction abort, cancellation/reissue before touchdown, pause/resume replay equality, loss during approach with shooter attribution, fuel-starvation off-field outcome, damaged crash outcome, and TeamFlight fixed-tick invariance across 30/144 Hz cadence.
- `src/campaign/wingman-return.test.ts` — 5 integration tests covering player runway priority, safe return, landing/taxi/park on the west apron, player apron landing/repair service, one saved report and reload; early filing with wingman airborne preserving observed damage/fuel/stores and no invented landing; solo flight rejection and normal filing; persistent obstruction abort and filing; wingman loss during approach with killed/lost records and replacement after reload. Idempotent repeat saves are checked against the first saved revision. DS27 adds the service/relaunch integration suite documented in [Wingman Service](WINGMAN_SERVICE.md).
- `e2e/campaign-wingman.spec.ts` — 2 Chromium tests: UI campaign flow issuing Return to base through the signals menu, holding while the player blocks the strip, clearing with real takeoff controls, forcing a player-on-final go-around, observing Landing → Going around → Taxiing → Parked HUD text, checking No. 2 readout/compass separation at 390×844, 844×390, 768×1024, 1024×768 and 1280×720, landing the player for service, filing once, reloading the mission log and verifying one IndexedDB mission transaction with two returned crew rows; plus early filing while the wingman is still airborne, confirming one report, one save and no landing event in the stored crew row.
- Existing `npm test` and affected Playwright suites remain green (335 unit tests passed, 3 opt-in/skipped). A full local Chromium sweep passed 183/184; the unrelated `hangar.spec.ts` home navigation hit a transient asset-load error under parallel load and passed 3/3 on immediate rerun. Physical device checks are listed under limits.

### Browser evidence

Captured by the dedicated Playwright test under `test-results/` and copied to [docs/screenshots/ds20](screenshots/ds20):

- [Holding behind the player](screenshots/ds20/ds20-holding.jpg) · [Landing](screenshots/ds20/ds20-landing.jpg) · [Going around player on final](screenshots/ds20/ds20-going-around.jpg)
- [Taxiing clear](screenshots/ds20/ds20-taxiing.jpg) · [Parked](screenshots/ds20/ds20-parked.jpg) · [Player landed for service](screenshots/ds20/ds20-player-landed.jpg)
- [One sortie report](screenshots/ds20/ds20-report.jpg) · [Reloaded mission log](screenshots/ds20/ds20-log.jpg)
- [Early filing with wingman airborne](screenshots/ds20/ds20-early-airborne.jpg) · [Early report](screenshots/ds20/ds20-early-report.jpg) · [Early reloaded log](screenshots/ds20/ds20-early-log.jpg)

### Performance comparison

Measured with `DS20_BENCH=1` on Windows, Node 24.20.0, 60 Hz fixed ticks, root `/` surface, warm runs, median of three:

| Run | Ticks | Total CPU | CPU per fixed tick |
| --- | ---: | ---: | ---: |
| Before: old C10 return steering (no DS20 adapter), fixed 110 s | 6,600 | 69.5 ms | 10.52 µs |
| After: DS27 west-apron taxi and park | 7,799 | 77.1 ms | 9.89 µs |

The per-tick cost is in the same range as the existing 4-aircraft session cost and includes all four aircraft's combat/damage/physics work; the DS19 isolated controller itself remains ~1.55 µs/tick in its own benchmark. Latest local replay (Linux, Node 24, median of 3) has digest `86cfe97e`, touchdown at 106.7 s (Smooth, `(1.06, -38.27)`), parked at `(-59.7, 1.1, -31.2)` after 130.0 s, with maximum wingman movement 0.6016 m/tick. The earlier DS20 east-spot measurement was digest `bf204572`, 7,618 ticks, parked at `(73.8, 1.1, -65.0)` after 127.0 s. Timings vary with machine load and exclude browser rendering, DOM, audio and input.

## Unsupported conditions and limits

- **Field geometry:** the DS19 guidance and occupancy corridor target Vert Galant's flat north–south 600 × 90 m strip. Arbitrary runway headings, sloped strips and other airfields require extending both DS19 geometry and the adapter; `taxiSpot`/`field` injection only covers flat layouts.
- **Traffic model:** occupancy is a live geometry boolean, not a predictive stack or rolling-aircraft scheduler. Any airborne player/other aircraft meeting the final-corridor rule blocks equally; a last-second blockage inside the flare may not leave enough height/speed margin (inherited DS19 limit). A persistent obstruction aborts to a safe orbit at the home field rather than diverting; no automated retry occurs after `aborted` unless the order is reissued.
- **Damaged or fuel-starved return:** the controller does not guarantee landing. Actual Camel physics can crash or touch down off-field; off-field outcomes report `Unable to land` and stop, never `Parked`. Campaign records retain the existing schema and only update condition/fate/supplies as before; there is no wingman service, repair, teleport salvage or invented landing event.
- **Ground parking:** the DS20 safe spot was the fixed east-side grass coordinate; DS27 supersedes the default destination with the surveyed west service spot and off-runway wait point inside/outside the service zone. Physical aircraft-to-aircraft ground collision is not modelled; the wingman monitors the spot and runway geometrically and retries, but does not dynamically route around arbitrary third-party parked aircraft. See [Wingman Service](WINGMAN_SERVICE.md).
- **Scope boundaries:** single campaign wingman only; solo flights reject Return to Base; player loss still cancels a returning wingman via the existing C11 forced engage-freely behavior before the campaign auto-files. Strategic resolution, save formats and standalone C11/C12 behavior are unchanged. Astra19 #77 files were rechecked before submission; dedicated DS20 test files stay separate from `campaign-missions.spec.ts` and `mission.test.ts`. DS27 adds service/relaunch snapshots and actions for DS28; the context-sensitive signals menu itself remains DS28.
- **Device coverage:** Chromium software-rendered Playwright checks are not physical device evidence. Xbox Series X Edge, Android Chrome and iPad mini 4 Safari viewport/input/performance checks remain pending owner verification.
- **Test helpers:** `__FLIGHT__.poseFlight` team support, `crashEnemies()` and the optional non-rendering `stepTicks` flag exist for deterministic automated tests and visual review only; normal gameplay bytes/physics are not shortened or teleported.
