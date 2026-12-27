import { MathUtils, Vector3 } from 'three'
import { createFlightState, flightTelemetry, sopwithCamel, STEP_SECONDS, stepFlight } from '../physics/flight'
import { sampleTerrainHeight, WESTERN_FRONT_AIRFIELD, WESTERN_FRONT_WORLD_SPEC } from '../world/terrain'

export type Mode = 'ready' | 'flying' | 'paused' | 'crashed'
export interface Controls {
  roll: number
  pitch: number
  power: number
  boost: boolean
}

const up = new Vector3(0, 1, 0)
const manual = { ...sopwithCamel, leveling: 0 }
const boosted = { ...sopwithCamel, maxThrustAcceleration: 14 }
const manualBoost = { ...boosted, leveling: 0 }

export function surface(x: number, z: number) {
  return Math.max(sampleTerrainHeight(x, z), WESTERN_FRONT_WORLD_SPEC.riverWaterLevel)
}

function spawn() {
  const state = createFlightState(40)
  const [x, , z] = WESTERN_FRONT_AIRFIELD.takeoffSpawn
  state.position.set(x, surface(x, z) + 300, z)
  return state
}

export class Flight {
  state = spawn()
  previous = this.state
  mode: Mode = 'ready'
  throttle = 0.64
  leveling = true
  returning = false
  boosting = false
  private boostRemaining = 3
  private accumulator = 0
  private turnSide = 1
  private padIndex?: number
  private forward = new Vector3()

  get clearance() {
    const { x, y, z } = this.state.position
    return y - surface(x, z)
  }

  get range() {
    const { x, z } = this.state.position
    return Math.max(Math.abs(x), Math.abs(z))
  }

  get telemetry() {
    return flightTelemetry(this.state)
  }

  get alpha() { return this.accumulator / STEP_SECONDS }

  fly() {
    if (this.mode === 'crashed') this.restart()
    this.mode = 'flying'
  }

  restart() {
    this.state = this.previous = spawn()
    this.throttle = 0.64
    this.leveling = true
    this.boostRemaining = 3
    this.accumulator = 0
    this.boosting = this.returning = false
    this.mode = 'ready'
  }

  pause() {
    if (this.mode === 'flying') this.mode = 'paused'
  }

  controller(index?: number) {
    if (this.padIndex !== undefined && this.padIndex !== index) this.pause()
    this.padIndex = index
  }

  advance(seconds: number, controls: Controls) {
    if (this.mode !== 'flying') return
    this.accumulator += MathUtils.clamp(seconds, 0, 0.2)
    while (this.accumulator + 1e-12 >= STEP_SECONDS) {
      this.accumulator = Math.max(0, this.accumulator - STEP_SECONDS)
      this.tick(controls)
      if (this.clearance <= 1.4) {
        this.mode = 'crashed'
        this.accumulator = 0
        break
      }
    }
  }

  private tick(input: Controls) {
    this.throttle = MathUtils.clamp(this.throttle + input.power * 0.35 * STEP_SECONDS, 0, 1)
    this.boosting = input.boost && this.boostRemaining > 0
    if (this.boosting) this.boostRemaining = Math.max(0, this.boostRemaining - STEP_SECONDS)
    else if (!input.boost) this.boostRemaining = Math.min(3, this.boostRemaining + STEP_SECONDS / 2)

    this.previous = this.state
    const config = this.boosting ? (this.leveling ? boosted : manualBoost) : (this.leveling ? sopwithCamel : manual)
    this.state = stepFlight(this.state, {
      throttle: this.boosting ? 1 : this.throttle,
      roll: this.returning ? 0 : input.roll, pitch: input.pitch,
    }, config)
    this.guideHome()
  }

  // Keep the direction of the first turn even when the nose points straight out.
  // Start with room for a half-circle at terminal dive speed. Never teleport.
  private guideHome() {
    if (this.range < 1400) this.returning = false
    if (!this.returning && this.range < 1600) return
    const { position, orientation } = this.state
    const f = this.forward.set(0, 0, -1).applyQuaternion(orientation)
    const cross = f.x * position.z - f.z * position.x
    const dot = -f.x * position.x - f.z * position.z
    const angle = Math.atan2(cross, dot)
    if (!this.returning) {
      this.returning = true
      this.turnSide = Math.sign(angle) || 1
    }
    const turn = Math.abs(angle) > 2.6 ? this.turnSide : MathUtils.clamp(angle * 2, -1, 1)
    orientation.premultiply(this.turn.setFromAxisAngle(up, turn * 0.65 * STEP_SECONDS)).normalize()
  }

  private turn = this.state.orientation.clone()
}
