# DS19 · Autonomous wingman landing at Vert Galant

DS19 is an isolated, deterministic flight-control library. It does not change the live game, HUD, missions, saves, shared physics or Astra19 sector work. It reads flight observations, runway/field geometry and runway occupancy, then emits ordinary player controls (`roll`, `pitch`, `power`, `brake`, with `boost: false` and `fire: false`). All trials advance the real production Camel `Flight.tick` at 60 Hz with the actual gear, terrain, collision, stall and touchdown rules. No poses are written after scenario initialization.

DS20 now connects this controller to the live campaign wingman's Return to Base order through a separate [live adapter](WINGMAN_RETURN.md); the isolated library and its manifest remain unchanged.

## Modules and API

- `src/ai/wingman-landing.ts` — `createWingmanLandingController()` and exported observation/field/occupancy/decision types. The controller is resettable (`reset()`), cancellable (`cancel()`), exposes a readable `phase`, `goArounds` and `landingDirection`, and has no randomness or frame-time dependency.
- `src/ai/wingman-landing-field.ts` — lightweight shared `VERT_GALANT_FIELD` geometry and runway query used by the harness and the DS20 live adapter without pulling trial code into the game bundle.
- `src/ai/wingman-landing-manifest.ts` — the immutable 24-start manifest established before tuning.
- `src/ai/wingman-landing-harness.ts` — fixed-step trial harness, real Camel gear, 180-second classification, three-second Parked confirmation, render-cadence sampling and replay digest.
- `src/ai/wingman-landing.test.ts` — fast CI regressions (manifest target, blocked runway cases, cancellation, reset/replay, render cadence).
- `src/ai/wingman-landing-bench.test.ts` — opt-in full benchmark, table, traces, blocked checks and measured CPU cost.

Phases are `navigate → approach → final → flare → rollout → parked`, with `hold`, `go-around` and `aborted` as safe off-nominal states.

## Fixed manifest before tuning

Commit `18a1769c259071e36ded8631e841ccdd06ef14aa` established the manifest and harness before controller tuning. The 24 healthy starts are a 4 × 3 × 2 factorial: four approach quadrants (`north`, `east`, `south`, `west`), three usable altitudes (120/220/320 m AGL), and two headings (`toward` home and `away` from home). Every start is inside the playable sector (`max(|x|,|z|) ≤ 1000 m`), off the runway axis, above terrain with positive clearance, with a healthy airframe and initial throttle `0.64`. Headings point exactly at the field center (`toward`) or the opposite way (`away`).

| Scenario | Direction | Alt AGL (m) | Heading kind | Position (x, y, z) m | Heading (°) | Speed (m/s) | Throttle |
| --- | --- | ---: | --- | --- | ---: | ---: | ---: |
| north-120-toward | north | 120 | toward | 160.0000, 129.1922, -900.0000 | 190.08 | 34 | 0.64 |
| north-120-away | north | 120 | away | 160.0000, 129.1922, -900.0000 | 10.08 | 34 | 0.64 |
| north-220-toward | north | 220 | toward | 160.0000, 229.1922, -900.0000 | 190.08 | 40 | 0.64 |
| north-220-away | north | 220 | away | 160.0000, 229.1922, -900.0000 | 10.08 | 40 | 0.64 |
| north-320-toward | north | 320 | toward | 160.0000, 329.1922, -900.0000 | 190.08 | 46 | 0.64 |
| north-320-away | north | 320 | away | 160.0000, 329.1922, -900.0000 | 10.08 | 46 | 0.64 |
| east-120-toward | east | 120 | toward | 1000.0000, 142.2835, -220.0000 | 257.59 | 34 | 0.64 |
| east-120-away | east | 120 | away | 1000.0000, 142.2835, -220.0000 | 77.59 | 34 | 0.64 |
| east-220-toward | east | 220 | toward | 1000.0000, 242.2835, -220.0000 | 257.59 | 40 | 0.64 |
| east-220-away | east | 220 | away | 1000.0000, 242.2835, -220.0000 | 77.59 | 40 | 0.64 |
| east-320-toward | east | 320 | toward | 1000.0000, 342.2835, -220.0000 | 257.59 | 46 | 0.64 |
| east-320-away | east | 320 | away | 1000.0000, 342.2835, -220.0000 | 77.59 | 46 | 0.64 |
| south-120-toward | south | 120 | toward | -160.0000, 129.2591, 900.0000 | 10.08 | 34 | 0.64 |
| south-120-away | south | 120 | away | -160.0000, 129.2591, 900.0000 | 190.08 | 34 | 0.64 |
| south-220-toward | south | 220 | toward | -160.0000, 229.2591, 900.0000 | 10.08 | 40 | 0.64 |
| south-220-away | south | 220 | away | -160.0000, 229.2591, 900.0000 | 190.08 | 40 | 0.64 |
| south-320-toward | south | 320 | toward | -160.0000, 329.2591, 900.0000 | 10.08 | 46 | 0.64 |
| south-320-away | south | 320 | away | -160.0000, 329.2591, 900.0000 | 190.08 | 46 | 0.64 |
| west-120-toward | west | 120 | toward | -780.0000, 116.9668, 500.0000 | 57.34 | 34 | 0.64 |
| west-120-away | west | 120 | away | -780.0000, 116.9668, 500.0000 | 237.34 | 34 | 0.64 |
| west-220-toward | west | 220 | toward | -780.0000, 216.9668, 500.0000 | 57.34 | 40 | 0.64 |
| west-220-away | west | 220 | away | -780.0000, 216.9668, 500.0000 | 237.34 | 40 | 0.64 |
| west-320-toward | west | 320 | toward | -780.0000, 316.9668, 500.0000 | 57.34 | 46 | 0.64 |
| west-320-away | west | 320 | away | -780.0000, 316.9668, 500.0000 | 237.34 | 46 | 0.64 |

## Approach and control design

The controller is a layered guidance/autopilot with deterministic state and no random sampling.

1. **Landing direction and geometry.** It picks north or south landing based on the start's position relative to the runway center, then derives the runway axis, touchdown aim point (29% along the 600 m strip from the threshold), entry point 600 m before touchdown, and a 4.3° glide slope. Entry and hold patterns sit inside the playable sector.
2. **Outer guidance.** `navigate` flies to the entry fix at cruise speed while descending toward the approach profile. `approach` uses a loiter/vector field around an offset orbit whose tangent aligns with the runway at the entry fix; the controller evaluates both orbit sides and picks the one requiring less initial turn. It waits for alignment, altitude and a clear runway before `final`. The `hold` phase uses the same orbit at 75 m AGL when the runway is blocked before final.
3. **Final and flare.** `final` tracks the runway centerline with a lateral-error/lateral-rate heading command, follows the glide slope with altitude-error feedback, and holds 25 m/s with throttle feed-forward plus speed feedback. At 8 m clearance it enters `flare`, commanding a progressively gentler sink (0.45–1.35 m/s) so touchdown is Smooth/Acceptable. Pitch and roll inner loops track flight-path angle and bank target with rate damping; controls respect player limits.
4. **Rollout and parked.** On touchdown it commands idle throttle, brake and gentle centerline steering, then holds brake at idle until the simulator reports `Parked` at zero speed. The harness requires three continuous seconds of `Parked` with `throttle === 0`, `speed === 0` and position on the runway.
5. **Runway occupancy.** If the runway is blocked before final the controller holds and retries after clearance. If it becomes blocked on `final` or in `flare`, the controller increments `goArounds`, climbs straight/climbing away, and either holds or rejoins for a retry after clearance. Continuous blockage accumulates against `holdLimitSeconds` (default 60 s), then enters the explicit `aborted` state: a safe climbing/orbiting pattern at 85 m AGL with no further landing attempts. `cancel()` also enters `aborted` immediately; `reset()` clears all state for identical replay.

No pose is written after initialization, no physics constants or evaluation thresholds are changed, and the controller never emits boost or fire.

## Performance and benchmark

Command (from the repository root; PowerShell equivalent `$env:DS19_BENCH='1'; npx vitest run src/ai/wingman-landing-bench.test.ts --reporter=verbose --silent=false`):

```sh
DS19_BENCH=1 npx vitest run src/ai/wingman-landing-bench.test.ts --reporter=verbose --silent=false
```

The benchmark prints the full table, summary counts, CPU cost, representative traces and blocked/cancellation checks. Fast regressions run in CI with `npm test` via `src/ai/wingman-landing.test.ts`; the benchmark test is skipped unless `DS19_BENCH` is set.

### Results: 24/24 safe stops (target ≥ 22/24)

All 24 achieved Smooth touchdown, normal rollout, and on-runway Parked stabilization. Elapsed time (including the 3 s Parked confirmation) was **83.9–142.1 s**, mean **111.9 s**. Failures: **none** — 0 hard landings, 0 crashes, 0 off-strip stops, 0 timeouts, 0 blocked touchdowns, 0 go-arounds.

| Scenario | Start (x,z) / alt / heading / speed | Grade | Elapsed (s) | Go-arounds | Touchdown (x,z) | Stop (x,z) | Failure |
| --- | --- | --- | ---: | ---: | --- | --- | --- |
| north-120-toward | (160,-900) 120m 190° 34m/s | Smooth | 83.9 | 0 | (1,-42) | (1,-15) | — |
| north-120-away | (160,-900) 120m 10° 34m/s | Smooth | 110.3 | 0 | (-1,-42) | (-1,-15) | — |
| north-220-toward | (160,-900) 220m 190° 40m/s | Smooth | 85.1 | 0 | (1,-42) | (1,-15) | — |
| north-220-away | (160,-900) 220m 10° 40m/s | Smooth | 114.9 | 0 | (-1,-42) | (-1,-15) | — |
| north-320-toward | (160,-900) 320m 190° 46m/s | Smooth | 128.7 | 0 | (1,-42) | (1,-15) | — |
| north-320-away | (160,-900) 320m 10° 46m/s | Smooth | 118.0 | 0 | (-1,-42) | (-1,-15) | — |
| east-120-toward | (1000,-220) 120m 258° 34m/s | Smooth | 110.8 | 0 | (1,-42) | (1,-15) | — |
| east-120-away | (1000,-220) 120m 78° 34m/s | Smooth | 132.2 | 0 | (1,-42) | (1,-15) | — |
| east-220-toward | (1000,-220) 220m 258° 40m/s | Smooth | 110.9 | 0 | (1,-42) | (1,-15) | — |
| east-220-away | (1000,-220) 220m 78° 40m/s | Smooth | 139.5 | 0 | (1,-42) | (1,-15) | — |
| east-320-toward | (1000,-220) 320m 258° 46m/s | Smooth | 111.3 | 0 | (1,-42) | (1,-15) | — |
| east-320-away | (1000,-220) 320m 78° 46m/s | Smooth | 142.1 | 0 | (1,-42) | (1,-15) | — |
| south-120-toward | (-160,900) 120m 10° 34m/s | Smooth | 85.9 | 0 | (-1,-38) | (-1,-65) | — |
| south-120-away | (-160,900) 120m 190° 34m/s | Smooth | 113.0 | 0 | (1,-38) | (1,-65) | — |
| south-220-toward | (-160,900) 220m 10° 40m/s | Smooth | 87.3 | 0 | (-1,-39) | (-1,-65) | — |
| south-220-away | (-160,900) 220m 190° 40m/s | Smooth | 117.5 | 0 | (1,-38) | (1,-65) | — |
| south-320-toward | (-160,900) 320m 10° 46m/s | Smooth | 88.3 | 0 | (-1,-54) | (-1,-81) | — |
| south-320-away | (-160,900) 320m 190° 46m/s | Smooth | 120.5 | 0 | (1,-38) | (1,-65) | — |
| west-120-toward | (-780,500) 120m 57° 34m/s | Smooth | 100.8 | 0 | (-1,-38) | (-1,-65) | — |
| west-120-away | (-780,500) 120m 237° 34m/s | Smooth | 119.9 | 0 | (-1,-38) | (-1,-65) | — |
| west-220-toward | (-780,500) 220m 57° 40m/s | Smooth | 101.0 | 0 | (-1,-38) | (-1,-65) | — |
| west-220-away | (-780,500) 220m 237° 40m/s | Smooth | 129.3 | 0 | (-1,-38) | (-1,-65) | — |
| west-320-toward | (-780,500) 320m 57° 46m/s | Smooth | 102.3 | 0 | (-1,-38) | (-1,-65) | — |
| west-320-away | (-780,500) 320m 237° 46m/s | Smooth | 132.9 | 0 | (-1,-38) | (-1,-65) | — |

### Blocked runway, cancellation, reset and cadence checks

From the same benchmark command:

| Check | Result | Grade | Elapsed | Go-arounds | Blocked touchdown | Final phase | Min clearance | Max range |
| --- | --- | --- | ---: | ---: | --- | --- | ---: | ---: |
| Blocked before final (`north-120-toward`, blocked `< 20 s`, then clear) | safe-stop | Smooth | 84.6 s | 0 | false | parked | 1.1 m | 956 m |
| Blocked on final (`south-120-toward`, blocked for 12 s from `final` at ≤ 30 m clearance) | safe-stop | Smooth | 129.2 s | 1 | false | parked | 1.1 m | 899 m |
| Permanently blocked (`north-120-toward`, occupied all 100 s) | timeout / explicit abort | — | 100.0 s | 0 | false | aborted | 69.1 m | 957 m |
| Cancellation at 60 s (`south-120-toward`) | aborted, no touchdown | — | 120.0 s | 0 | false | aborted | 15.5 m | 899 m |

Fast tests additionally verify `reset()` produces bit-identical replay digests/traces compared with a fresh controller, and that render cadence 30/60/144 Hz yields identical fixed-step digests while render frame counts differ. They also cover a blocked-before-final replay, safe retry after final blockage, permanent-blockage abort and cancellation.

### Representative traces

Full one-second/phase-change traces are printed by the benchmark. Representative excerpts (60 Hz physics, world meters):

**`south-120-toward` — normal approach, flare and rollout**

| t (s) | Phase | x | y | z | Clearance | Speed | Throttle |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.0 | approach | -160 | 129 | 899 | 120.0 | 34.0 | 0.63 |
| 20.0 | approach | 194 | 56 | 496 | 35.6 | 27.8 | 0.31 |
| 40.0 | approach | 196 | 50 | 876 | 38.4 | 27.9 | 0.28 |
| 49.4 | final | -7 | 47 | 742 | 33.9 | 28.0 | 0.33 |
| 60.0 | final | -13 | 30 | 475 | 19.4 | 24.8 | 0.14 |
| 72.3 | flare | -3 | 8 | 173 | 7.9 | 24.8 | 0.14 |
| 80.8 | rollout | -1 | 1 | -38 | 1.4 | 24.7 | 0.21 |
| 83.0 | parked | -1 | 1 | -65 | 1.1 | 0.0 | 0.00 |

**`north-320-away` — high-altitude start heading away from home**

| t (s) | Phase | x | y | z | Clearance | Speed | Throttle |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.0 | approach | 160 | 329 | -901 | 320.0 | 46.0 | 0.63 |
| 20.0 | approach | -156 | 238 | -1204 | 239.1 | 27.1 | 0.08 |
| 40.0 | approach | -39 | 138 | -736 | 135.4 | 27.4 | 0.04 |
| 60.0 | approach | 358 | 58 | -708 | 38.6 | 27.8 | 0.28 |
| 81.5 | final | -7 | 45 | -822 | 43.1 | 28.0 | 0.31 |
| 95.0 | final | -9 | 25 | -483 | 24.2 | 24.8 | 0.14 |
| 104.3 | flare | -3 | 8 | -253 | 8.0 | 24.8 | 0.14 |
| 112.8 | rollout | -1 | 1 | -42 | 1.4 | 24.7 | 0.21 |
| 115.0 | parked | -1 | 1 | -15 | 1.1 | 0.0 | 0.00 |

### Measured CPU cost

Benchmark run on Windows, Node 24.20.0, 161,169 fixed ticks across the 24 trials (including the three-second Parked confirmation):

- Full harness (controller + real `Flight.tick` + digest + classification): **578.4 ms total**, **24.10 ms/trial**, **3.59 µs per fixed tick**.
- Controller `step()` only: **1.55 µs per fixed tick**.

Timings vary with machine load; no browser, rendering or DOM cost is included. No new dependencies were added.

## Remaining weaknesses and limits

- **Runway orientation and elevation:** the geometry logic targets a north–south strip with a flat runway elevation, matching Vert Galant and the current world. Arbitrary runway headings, sloped runways or another field require extending the geometry contract.
- **Late blockage:** a blockage detected before/at final with a safe margin produces a clean go-around and retry, but a runway becoming occupied inside the flare/contact envelope may not leave enough physical height or speed margin to avoid contact; the controller still commands maximum climb and never intentionally touches down.
- **Occupancy model:** runway usage is a boolean plus reason, with no predicted traffic, rolling-aircraft avoidance or holding stack. A permanently blocked field results in an explicit safe abort orbit at the home field rather than diversion to another airfield.
- **Aircraft generality:** throttle feed-forward uses Camel drag/thrust numbers (`0.0028`, `7`, `9.81`) and the controller passes field geometry supplied by the caller; another aircraft profile would need retuning or a configuration object.
- **Conservative flare length:** the gentle flare starts at 8 m clearance and touches down roughly 125 m beyond the nominal aim point (stopping about another 25 m later). That is well inside the 600 m Vert Galant strip with over 250 m remaining, but shorter strips would need a tighter flare.
- **No wind/flaps/ground-effect model:** the current simulation has none, so the controller does not compensate for crosswind, gusts or runway surface condition.
- **Scope:** this isolated controller remains unchanged and is tested against real `Flight` physics. DS20 wires it into the campaign wingman's Return to Base order, runway priority, ground taxi and No. 2 HUD readout; see [WINGMAN_RETURN.md](WINGMAN_RETURN.md).
