import { deriveSectorEnvelope, SectorTurn, type SectorEnvelope } from '../physics/sector'
import { attitude, contact, createSurfaceSampler, evaluate, groundPose, runwayOffset, roll, surface, tuning, unsafe,
  type Gear, type Landing, type Phase } from './ground'
import { MathUtils, Vector3 } from 'three'
import { createFlightState, flightTelemetry, sopwithCamel, STEP_SECONDS, stepFlight } from '../physics/flight'
import { isPointInServiceZone, WESTERN_FRONT_SECTOR_SPECS, WESTERN_FRONT_WORLD_SPEC } from '../world/terrain'
import type { CountrysideWorldSpec } from '../world/types'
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

const manual = { ...sopwithCamel, leveling: 0 }
const boosted = { ...sopwithCamel, maxThrustAcceleration: 14 }
const manualBoost = { ...boosted, leveling: 0 }

export { surface }
export type Start = 'air' | 'ground'

function resolveWorldSpec(specOrSize: CountrysideWorldSpec | number): CountrysideWorldSpec {
  if (typeof specOrSize !== 'number') return specOrSize
  if (specOrSize <= 4000) return WESTERN_FRONT_SECTOR_SPECS['4km']
  if (specOrSize >= 16000) return WESTERN_FRONT_SECTOR_SPECS['20km']
  return WESTERN_FRONT_SECTOR_SPECS['8km']
}

function spawn(start: Start, gear: Gear, worldSpec: CountrysideWorldSpec) {
  const [x, , z] = worldSpec.airfield.takeoffSpawn
  if (start === 'ground') return groundPose(new Vector3(x, 0, z), 0, 0, gear, 0, worldSpec)
  const state = createFlightState(40)
  state.position.set(x, surface(x, z, worldSpec) + 300, z)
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
  readonly worldSpec: CountrysideWorldSpec
  readonly surface: (x: number, z: number) => number
  readonly envelope: SectorEnvelope

  constructor(
    readonly gear: Gear,
    readonly start: Start = 'air',
    damage?: AircraftDamage,
    worldSpecOrSize: CountrysideWorldSpec | number = WESTERN_FRONT_WORLD_SPEC,
  ) {
    this.damage = damage
    this.worldSpec = resolveWorldSpec(worldSpecOrSize)
    this.surface = createSurfaceSampler(this.worldSpec)
    const sizeMeters = typeof worldSpecOrSize === 'number' ? worldSpecOrSize : worldSpecOrSize.sizeMeters
    this.envelope = deriveSectorEnvelope(sizeMeters)
    this.sector = new SectorTurn(this.envelope)
    this.state = this.previous = spawn(start, gear, this.worldSpec)
    if (start === 'ground') {
      this.phase = 'Parked'
      this.throttle = 0
    }
  }

  get grounded() { return this.phase !== 'Airborne' && this.phase !== 'Crashed' }

  get serviceEligible(): boolean {
    const { x, z } = this.state.position
    return this.phase === 'Parked' && this.state.speed === 0 && isPointInServiceZone(x, z, this.worldSpec.airfield)
  }

  mode: Mode = 'ready'
  throttle = 0.64
  leveling = true
  private sector: SectorTurn
  get returning() { return this.sector.returning }
  outOfFuel = false
  boosting = false
  private boostRemaining = 3
  private accumulator = 0
  private padIndex?: number

  get clearance() {
    const { x, y, z } = this.state.position
    return y - surface(x, z, this.worldSpec)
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
    this.state = this.previous = spawn(this.start, this.gear, this.worldSpec)
    this.phase = this.start === 'ground' ? 'Parked' : 'Airborne'
    this.throttle = this.grounded ? 0 : 0.64
    this.assist = this.braking = false
    this.landing = undefined
    this.wheelAngle = 0
    this.leveling = true
    this.boostRemaining = 3
    this.accumulator = 0
    this.boosting = this.sector.returning = false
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

  updatePower(input: Controls, disabled: boolean) {
    this.throttle = MathUtils.clamp(this.throttle + input.power * 0.35 * STEP_SECONDS, 0, 1)
    this.boosting = input.boost && this.boostRemaining > 0 && !disabled
    if (this.boosting) this.boostRemaining = Math.max(0, this.boostRemaining - STEP_SECONDS)
    else if (!input.boost) this.boostRemaining = Math.min(3, this.boostRemaining + STEP_SECONDS / 2)
  }

  tick(input: Controls, recoverableLanding = false) {
    this.updatePower(input, !!(this.outOfFuel || this.damage?.engineFailed || this.damage?.isDestroyed))
    this.previous = this.state
    this.braking = this.grounded && !!input.brake
    if (this.grounded) {
      const effectiveThrottle = this.outOfFuel || this.damage?.engineFailed || this.damage?.isDestroyed
        ? 0
        : (this.boosting ? 1 : this.throttle)
      const { state, lift } = roll(this.state, this.gear, effectiveThrottle,
        input.roll, this.braking, input.pitch, this.worldSpec)
      this.state = state
      this.wheelAngle -= state.speed * STEP_SECONDS / this.gear.radius
      if (unsafe(state.position, this.worldSpec) || this.range >= this.envelope.groundLimit) {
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
      throttle: this.outOfFuel ? 0 : this.boosting ? 1 : this.throttle,
      roll: this.returning ? 0 : input.roll || levelingRoll,
      pitch: input.pitch,
    }
    const flightInput = this.damage ? this.damage.modulateInput(rawInput) : rawInput
    this.state = stepFlight(this.state, flightInput, config)
    this.sector.guide(this.state)
    if (this.clearance <= 5) this.touchdown(recoverableLanding)
  }

  private touchdown(recoverableLanding: boolean) {
    const { height, wheels } = contact(this.state, this.gear, this.worldSpec)
    if (this.state.position.y > Math.max(height, 0.5 + surface(this.state.position.x, this.state.position.z, this.worldSpec))) return
    const sink = (this.previous.position.y - this.state.position.y) / STEP_SECONDS
    this.landing = evaluate(this.state, sink, this.state.position.y <= wheels + 0.08, this.worldSpec)
    if (this.landing === 'Crash') {
      this.phase = 'Crashed'
      this.damage?.recordGroundImpact(false)
      return
    }
    // Standalone duels end on a deadstick landing. Campaign pilots can still request service.
    if (!recoverableLanding && this.damage?.engineFailed && !this.damage.isDestroyed) {
      this.damage.recordGroundImpact(true)
    }
    const angles = attitude(this.state)
    this.state = groundPose(this.state.position, this.state.speed * Math.cos(angles.x), angles.y, this.gear, 0, this.worldSpec)
    this.phase = 'Landing rollout'
    this.sector.returning = false
  }
}
