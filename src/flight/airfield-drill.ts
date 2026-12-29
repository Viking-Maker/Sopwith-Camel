import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { AirfieldService, type AirfieldSnapshot, type Blocked, type Service, type ServiceEvent } from '../simulation/airfield'
import { WESTERN_FRONT_AIRFIELD as home } from '../world/terrain'
import type { Flight } from './simulation'

const pilot = 'lead'
const serials = ['B3889', 'B6289']
export const approach = { x: home.serviceZoneBounds.maxX - 18, z: home.serviceZoneBounds.maxZ + 16 }
export const parking = { x: -80, z: 32 }
export interface AirfieldRecord {
  aircraft: AirfieldSnapshot['aircraft']
}

/** One pilot's commands and detached state for mission and workshop consumers. */
export interface GroundOperations {
  readonly aircraftId: string
  readonly ready: boolean
  readonly snapshot: AirfieldSnapshot
  readonly event?: ServiceEvent
  blocked(action: Service): Blocked | null
  request(action: Service): Blocked | null
  cancel(): void
}

export class AirfieldDrill implements GroundOperations {
  private readonly service: AirfieldService
  private id = serials[0]!
  private readonly observations = new Map<string, Flight>()
  event?: ServiceEvent
  private noticeTicks = 0
  // A three-second switch outlasts both gun cooldown and the two-second projectile lifetime.
  private changingAircraft = false
  private fuel = 0
  private stores = 0

  constructor(readonly flight: Flight, record?: AirfieldRecord) {
    const inventory = serials.map((id, i) => ({
      id, model: 'camel' as const, faction: home.faction,
      location: i ? { fieldId: home.id } : { pilotId: pilot },
      fuel: i ? 1 : 0.55, stores: i ? 1 : 0.4,
    }))
    this.service = new AirfieldService([{ ...home, facility: 'operational' }], record?.aircraft ?? inventory)
    if (record) {
      const assigned = record.aircraft.find(a => 'pilotId' in a.location && a.location.pilotId === pilot)
      if (!assigned || record.aircraft.length !== serials.length) throw new Error('Invalid drill roster')
      for (const a of record.aircraft) {
        if (!serials.includes(a.id) || a.model !== 'camel' || a.faction !== home.faction ||
          a.id !== assigned.id && !('fieldId' in a.location)) throw new Error('Invalid airframe')
        this.service.damageFor(a.id)!.restoreCondition(a.damage)
      }
      this.id = assigned.id
    } else {
      // A returning patrol starts with minor battle damage and a wounded pilot.
      const damage = this.service.damageFor(this.id)!
      const { position, orientation } = flight.state
      damage.applyDamageEvent({
        tick: 0, timeSeconds: 0, shooterId: 'patrol', shooterTeam: 'DE', targetId: this.id,
        targetTeam: 'RFC', projectileId: 1, gun: 'left', tracer: false,
        position, shooterPosition: position, damage: 10, fraction: 1,
      }, position, orientation, 'pilot')
    }
    this.bind(this.id)
    if (flight.start === 'air') {
      const state = createFlightState(25)
      state.position.set(approach.x, flight.gear.height + 1.5, approach.z)
      state.orientation.setFromAxisAngle({ x: 1, y: 0, z: 0 }, -0.08)
      flight.state = flight.previous = state
      flight.throttle = 0
    }
    if (flight.damage?.isLost) flight.mode = 'crashed'
  }

  get switching() { return this.changingAircraft }
  get aircraftId() { return this.id }
  get spare() { return this.service.damageFor(serials.find(id => id !== this.id)!)! }
  get armed() { return this.stores >= 0.005 - 1e-9 }
  get snapshot() { return this.service.snapshot() }
  get ready() {
    const reason = this.blocked({ kind: 'repair' })
    return !reason || reason === 'not-needed' || reason === 'busy'
  }

  blocked(action: Service) {
    return this.service.blocked(pilot, this.id, home.id, this.flight, action)
  }

  request(action: Service) {
    const reason = this.service.request(pilot, this.id, home.id, this.flight, action)
    if (!reason) {
      this.event = undefined
      this.changingAircraft = action.kind === 'switch'
    }
    return reason
  }

  cancel() {
    const event = this.service.cancel(pilot)
    if (event) this.finish(event)
  }

  private bind(id: string) {
    this.id = id
    this.observations.clear()
    this.observations.set(id, this.flight)
    this.flight.damage = this.service.damageFor(id)!
    const frame = this.snapshot.aircraft.find(a => a.id === id)!
    this.fuel = frame.fuel
    this.stores = frame.stores
    this.flight.outOfFuel = !this.fuel
  }

  private finish(event: ServiceEvent) {
    this.changingAircraft = false
    this.event = event
    this.noticeTicks = 240
    if (event.result === 'completed') {
      this.bind(event.action.kind === 'switch' ? event.action.targetId : this.id)
    }
  }

  // Called after both combat sweeps. One full rack represents 200 twin-gun volleys.
  afterCombat(rounds: number) {
    if (this.noticeTicks && --this.noticeTicks === 0) this.event = undefined
    this.spare.step(STEP_SECONDS)
    const power = this.flight.boosting ? 1 : this.flight.throttle
    const fuel = Math.min(this.fuel, (power + Number(this.flight.damage?.isLeakingFuel)) * STEP_SECONDS / 900)
    const stores = Math.min(this.stores, rounds / 400)
    if (this.service.expend(this.id, fuel, stores)) {
      this.fuel -= fuel
      this.stores -= stores
      this.flight.outOfFuel = !this.fuel
    }
    for (const event of this.service.step(this.observations)) this.finish(event)
  }
}
