import { attitude, contact, evaluate, groundPose, runwayOffset, roll, surface, tuning, unsafe,
  type Gear, type Landing, type Phase } from './ground'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { createFlightState, flightTelemetry, sopwithCamel, STEP_SECONDS, stepFlight } from '../physics/flight'
import { isPointInServiceZone, WESTERN_FRONT_AIRFIELD } from '../world/terrain'
import type { AircraftDamage } from './damage'

export type Mode = 'ready' | 'flying' | 'paused' | 'crashed'
export interface Controls {
  roll: number
  pitch: number
  power: number
  brake?: boolean
  fire?: boolean
  boost: boolean
}

const up = new Vector3(0, 1, 0)
const manual = { ...sopwithCamel, leveling: 0 }
const boosted = { ...sopwithCamel, maxThrustAcceleration: 14 }
const manualBoost = { ...boosted, leveling: 0 }

export { surface }
export type Start = 'air' | 'ground'

function spawn(start: Start, gear: Gear) {
  const [x, , z] = WESTERN_FRONT_AIRFIELD.takeoffSpawn
  if (start === 'ground') return groundPose(new Vector3(x, 0, z), 0, 0, gear)
  const state = createFlightState(40)
  state.position.set(x, surface(x, z) + 300, z)
  return state
}

export class Flight {
  state
  previous
  phase: Phase = 'Airborne'
  landing?: Landing
  assist = false
  braking = false
  wheelAngle = 0
  damage?: AircraftDamage

  constructor(readonly gear: Gear, readonly start: Start = 'air', damage?: AircraftDamage) {
    this.damage = damage
    this.state = this.previous = spawn(start, gear)
    if (start === 'ground') {
      this.phase = 'Parked'
      this.throttle = 0
    }
  }

  get grounded() { return this.phase !== 'Airborne' && this.phase !== 'Crashed' }

  get serviceEligible(): boolean {
    const { x, z } = this.state.position
    return this.phase === 'Parked' && this.state.speed === 0 && isPointInServiceZone(x, z)
  }

  mode: Mode = 'ready'
  throttle = 0.64
  leveling = true
  returning = false
  boosting = false
  private boostRemaining = 3
  private accumulator = 0
  private turnSide = 1
  private padIndex?: number
  private turn = new Quaternion()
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
    this.state = this.previous = spawn(this.start, this.gear)
    this.phase = this.start === 'ground' ? 'Parked' : 'Airborne'
    this.throttle = this.grounded ? 0 : 0.64
    this.assist = this.braking = false
    this.landing = undefined
    this.wheelAngle = 0
    this.leveling = true
    this.boostRemaining = 3
    this.accumulator = 0
    this.boosting = this.returning = false
    this.damage?.reset()
    this.mode = 'ready'
  }

  pause() {
    if (this.mode === 'flying') this.mode = 'paused'
  }

  controller(index?: number) {
    if (this.padIndex !== undefined && this.padIndex !== index) this.pause()
    this.padIndex = index
  }

  advance(seconds: number, controls: Controls, onTick?: (flight: Flight, controls: Controls) => void | false) {
    if (this.mode !== 'flying') return
    this.accumulator += MathUtils.clamp(seconds, 0, 0.2)
    while (this.accumulator + 1e-12 >= STEP_SECONDS) {
      this.accumulator = Math.max(0, this.accumulator - STEP_SECONDS)
      this.tick(controls)
      if (this.phase === 'Crashed') {
        this.mode = 'crashed'
        this.accumulator = 0
        break
      }
      if (onTick?.(this, controls) === false) {
        this.accumulator = 0
        break
      }
    }
  }

  private tick(input: Controls) {
    this.throttle = MathUtils.clamp(this.throttle + input.power * 0.35 * STEP_SECONDS, 0, 1)
    this.boosting = input.boost && this.boostRemaining > 0 && !this.damage?.engineFailed && !this.damage?.isDestroyed
    if (this.boosting) this.boostRemaining = Math.max(0, this.boostRemaining - STEP_SECONDS)
    else if (!input.boost) this.boostRemaining = Math.min(3, this.boostRemaining + STEP_SECONDS / 2)

    this.previous = this.state
    this.braking = this.grounded && !!input.brake
    if (this.grounded) {
      const effectiveThrottle = this.damage?.engineFailed || this.damage?.isDestroyed
        ? 0
        : (this.boosting ? 1 : this.throttle)
      const { state, lift } = roll(this.state, this.gear, effectiveThrottle,
        input.roll, this.braking, input.pitch)
      this.state = state
      this.wheelAngle -= state.speed * STEP_SECONDS / this.gear.radius
      if (unsafe(state.position) || this.range >= 1990) {
        this.phase = 'Crashed'
        this.damage?.recordGroundImpact(false)
      } else if (lift && (!this.landing || this.throttle >= 0.8)) {
        this.phase = 'Airborne'
        this.landing = undefined
      } else if (!state.speed) this.phase = 'Parked'
      else if (this.phase === 'Landing rollout' && state.speed > 5 && this.throttle < 0.8) return
      else this.phase = state.speed >= tuning.tailUp ? 'Takeoff roll' : 'Taxiing'
      return
    }
    const assisted = this.assist && runwayOffset(this.state.position).distance < 1000
    const baseConfig = this.boosting ? (this.leveling ? boosted : manualBoost) : (this.leveling ? sopwithCamel : manual)
    const config = this.damage ? this.damage.applyToConfig(baseConfig) : baseConfig
    const levelingRoll = assisted ? MathUtils.clamp(attitude(this.state).z, -0.15, 0.15) : 0
    const rawInput = {
      throttle: this.boosting ? 1 : this.throttle,
      roll: this.returning ? 0 : input.roll || levelingRoll,
      pitch: input.pitch,
    }
    const flightInput = this.damage ? this.damage.modulateInput(rawInput) : rawInput
    this.state = stepFlight(this.state, flightInput, config)
    this.guideHome()
    if (this.clearance <= 5) this.touchdown()
  }

  private touchdown() {
    const { height, wheels } = contact(this.state, this.gear)
    if (this.state.position.y > Math.max(height, 0.5 + surface(this.state.position.x, this.state.position.z))) return
    const sink = (this.previous.position.y - this.state.position.y) / STEP_SECONDS
    this.landing = evaluate(this.state, sink, this.state.position.y <= wheels + 0.08)
    if (this.landing === 'Crash') {
      this.phase = 'Crashed'
      this.damage?.recordGroundImpact(false)
      return
    }
    if (this.damage?.engineFailed || this.damage?.isDamaged) {
      // Preserve surviving forced landings without repairing the aircraft
      if (this.damage.engineFailed && !this.damage.isDestroyed) {
        this.damage.recordGroundImpact(true)
      }
    }
    const angles = attitude(this.state)
    this.state = groundPose(this.state.position, this.state.speed * Math.cos(angles.x), angles.y, this.gear)
    this.phase = 'Landing rollout'
    this.returning = false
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
}
