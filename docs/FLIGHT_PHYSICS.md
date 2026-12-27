# C05 arcade flight

Import from `src/physics/flight.ts`. The Camel profile is a first gameplay tuning pass. Its speeds, rates, assists and stall threshold have no verified historical basis.

## Minimal integration

From a sibling module under `src/`, call `tick` once per simulation tick. Keep the previous state for interpolation. The caller owns the clock and should limit catch-up after a pause.

```ts
import {
  createFlightState, flightTelemetry, sopwithCamel, stepFlight,
  type FlightInput,
} from '../physics/flight'

const aircraft = { ...sopwithCamel, leveling: 0.75 }
let current = createFlightState(40)
current.position.set(0, 300, 0)

function tick(input: FlightInput) {
  const previous = current
  current = stepFlight(previous, input, aircraft)
  return { previous, current, telemetry: flightTelemetry(current, aircraft) }
}

tick({ throttle: 0.64, pitch: 0, roll: 0 })
```

- `STEP_SECONDS` is always 1/60. A `SimulationStep` takes a `FlightState`, normalized `FlightInput` and optional `AircraftConfig`, returning a fresh state. Replay the same initial state, profile and ordered tick inputs in the same runtime for repeatable results.
- `createFlightState(speed = 40)` starts at the world origin with identity attitude. Position is the approximate center of mass in meters. The Three.js quaternion rotates aircraft-local axes into world space. Local forward is −Z, right is +X and up is +Y. Preserve scalar speed (m/s) and both filtered rates (rad/s) when resuming. Treat published vectors and quaternions as immutable.
- Throttle is an absolute setting from 0 to 1. Pitch and roll range from −1 to 1. Positive pitch pulls toward the canopy and positive roll lowers the right wing. Map forward stick to negative pitch. Inputs must be finite.
- `flightTelemetry(state, config)` derives world velocity, airspeed, altitude (world Y), climb rate (vertical velocity), stalled and inverted flags. Use the same profile for stepping and telemetry. Inverted means the canopy points below the horizon.

## Tuning and limits

The velocity follows the nose. Automatic rudder assistance turns the heading as the aircraft banks. A bounded bank factor avoids a singularity at 90 degrees. Forward gravity accelerates dives and slows climbs. Lift assistance grows with speed squared up to full trim at stall speed. Below it, the nose drops gradually and some control authority remains. The stall flag is speed-based. There is no separate sideslip, angle-of-attack or ground model.

Copy `sopwithCamel` to tune these finite parameters.

| AircraftConfig field | Meaning |
| --- | --- |
| maxThrustAcceleration | Full-power acceleration in m/s² before drag and gravity |
| drag | Quadratic drag coefficient in 1/m. Use a positive value |
| turnDrag | Extra drag scale for banked flight |
| stallSpeed | Positive threshold in m/s |
| pitchRate, rollRate | Full-stick rates in rad/s at flying speed |
| response | Rate tracking in 1/s. Larger values reach the commanded rate sooner |
| turnAssist | Automatic heading correction multiplier. Zero disables it |
| leveling | 0 disables leveling, 1 gives full assistance. Centering the controls trims pitch and rolls toward the nearer upright or inverted attitude |

At the default settings 64% throttle balances drag at 40 m/s in level flight. Hold full pitch at this speed to try a loop. Low-speed recovery costs altitude. The profile still needs hands-on flight testing.

Run `npx vitest run src/physics` for the isolated flight checks.
