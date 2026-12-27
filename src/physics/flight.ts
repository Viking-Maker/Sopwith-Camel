import { MathUtils, Quaternion, Vector3 } from 'three'

export const STEP_SECONDS = 1 / 60
const gravity = 9.81
const localRight = new Vector3(1, 0, 0)
const localForward = new Vector3(0, 0, -1)
const worldUp = new Vector3(0, 1, 0)

export interface AircraftConfig {
  readonly maxThrustAcceleration: number
  readonly drag: number
  readonly turnDrag: number
  readonly stallSpeed: number
  readonly pitchRate: number
  readonly rollRate: number
  readonly response: number
  readonly turnAssist: number
  readonly leveling: number
}

// Initial gameplay tuning, not measured Sopwith Camel performance.
export const sopwithCamel: AircraftConfig = {
  maxThrustAcceleration: 7,
  drag: 0.0028,
  turnDrag: 0.18,
  stallSpeed: 17,
  pitchRate: 1.45,
  rollRate: 2.7,
  response: 9,
  turnAssist: 1,
  leveling: 0.75,
}

export interface FlightInput {
  readonly throttle: number // 0..1
  readonly pitch: number // -1..1, positive pulls the nose toward the canopy
  readonly roll: number // -1..1, positive lowers the right wing
}

export interface FlightState {
  readonly position: Vector3
  readonly orientation: Quaternion
  readonly speed: number
  readonly pitchRate: number
  readonly rollRate: number
}

export interface FlightTelemetry {
  readonly velocity: Vector3
  readonly airspeed: number
  readonly altitude: number
  readonly climbRate: number
  readonly stalled: boolean
  readonly inverted: boolean
}

export type SimulationStep = (state: FlightState, input: FlightInput, config?: AircraftConfig) => FlightState

export function createFlightState(speed = 40): FlightState {
  return {
    position: new Vector3(), orientation: new Quaternion(),
    speed: Math.max(0, speed), pitchRate: 0, rollRate: 0,
  }
}

export function flightTelemetry(state: FlightState, config = sopwithCamel): FlightTelemetry {
  const velocity = new Vector3(0, 0, -state.speed).applyQuaternion(state.orientation)
  return {
    velocity, airspeed: state.speed, altitude: state.position.y, climbRate: velocity.y,
    stalled: state.speed < config.stallSpeed,
    inverted: worldUp.clone().applyQuaternion(state.orientation).y < 0,
  }
}

export const stepFlight: SimulationStep = (state, input, config = sopwithCamel) => {
  const dt = STEP_SECONDS
  const pitch = MathUtils.clamp(input.pitch, -1, 1)
  const roll = MathUtils.clamp(input.roll, -1, 1)
  const throttle = MathUtils.clamp(input.throttle, 0, 1)
  const q = state.orientation.clone().normalize()
  const forward = localForward.clone().applyQuaternion(q)
  const right = localRight.clone().applyQuaternion(q)
  const up = worldUp.clone().applyQuaternion(q)

  // Assisted trim supplies just enough lift to cancel normal gravity at flying speed.
  const lift = Math.min(1, (state.speed / config.stallSpeed) ** 2)
  const authority = 0.25 + 0.75 * lift
  const response = 1 - Math.exp(-config.response * dt)
  const level = MathUtils.clamp(config.leveling, 0, 1)
  // Both wings-level attitudes are equilibria. Fade roll correction near vertical.
  const correction = 2 * right.y * up.y * level * (1 - Math.abs(roll))
  const rollRate = MathUtils.lerp(state.rollRate, (roll + correction) * config.rollRate * authority, response)
  const pitchRate = MathUtils.lerp(state.pitchRate, pitch * config.pitchRate * authority, response)

  // A softened tan(bank) coordinates heading without a singularity at knife edge.
  // The sign reverses through inverted flight and the turn fades at the poles.
  const bank = -right.y * up.y / (up.y ** 2 + 0.16)
  const turn = config.turnAssist * gravity * bank * lift / Math.max(state.speed, 1)
  const delta = new Quaternion()
  q.multiply(delta.setFromAxisAngle(localRight, pitchRate * dt))
  q.multiply(delta.setFromAxisAngle(localForward, rollRate * dt))
  q.premultiply(delta.setFromAxisAngle(worldUp, -turn * dt))

  // Rotate the flight path in its vertical plane. Unbalanced gravity drops the
  // nose below stall speed. Near a vertical climb use the wing axis to tip over.
  const horizontal = Math.hypot(forward.x, forward.z)
  const axis = new Vector3().crossVectors(worldUp, forward)
  if (horizontal > 1e-6) axis.divideScalar(horizontal)
  else axis.copy(right)
  const leverage = forward.y > 0 ? Math.max(horizontal, 0.2) : horizontal
  const drop = (1 - lift) * gravity * leverage / Math.max(state.speed, 8)
  const trim = level * lift * forward.y * horizontal * (1 - Math.abs(pitch))
  q.premultiply(delta.setFromAxisAngle(axis, (drop + trim) * dt)).normalize()

  // Gravity along the path trades altitude for airspeed. Drag grows quadratically.
  forward.set(0, 0, -1).applyQuaternion(q)
  const thrust = throttle * config.maxThrustAcceleration
  const drag = config.drag * state.speed ** 2 * (1 + config.turnDrag * bank ** 2)
  const speed = Math.max(0, state.speed + (thrust - drag - gravity * forward.y) * dt)
  const position = state.position.clone().addScaledVector(forward, speed * dt)
  return { position, orientation: q, speed, pitchRate, rollRate }
}
