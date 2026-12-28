import { AircraftDamage, type AircraftDamageSnapshot } from '../flight/damage'
import type { Flight } from '../flight/simulation'
import { STEP_SECONDS } from '../physics/flight'
import { isPointInBounds2D } from '../world/terrain'
import type { AirfieldSpec } from '../world/types'
import type { Spawn } from './sortie'

export type Availability = 'lost' | 'assigned' | 'servicing' | 'needs-repair' | 'needs-fuel'
  | 'reserved' | 'available' | 'stranded'
export type Facility = 'operational' | 'damaged' | 'destroyed'
export type Field = Pick<AirfieldSpec, 'id' | 'faction' | 'serviceZoneBounds'> & { facility: Facility }
export interface Airframe {
  id: string
  model: Spawn['model']
  faction: Field['faction']
  fuel: number
  stores: number
  location: { fieldId: string } | { pilotId: string }
}

export type Service = { kind: 'repair' | 'treat' | 'refuel' | 'rearm' }
  | { kind: 'switch', targetId: string }
export type Observation = Pick<Flight, 'damage' | 'phase' | 'landing' | 'throttle' | 'boosting'> & {
  state: Pick<Flight['state'], 'position' | 'speed'>
}
export type Blocked = 'unknown-field' | 'wrong-pilot' | 'hostile' | 'destroyed' | 'lost'
  | 'not-landed' | 'not-stopped' | 'outside-zone' | 'busy' | 'unavailable' | 'not-needed'
export interface Job {
  pilotId: string
  aircraftId: string
  fieldId: string
  action: Service
  work: number
  required: number
}
export interface AirfieldSnapshot {
  fields: Field[]
  aircraft: (Airframe & {
    damage: AircraftDamageSnapshot
    availability: Availability
    reservedBy: string | null
  })[]
  jobs: Job[]
}

export type Interruption = Blocked | 'cancelled' | 'hit' | 'missing-flight'
export type ServiceEvent = Job & ({ result: 'completed' } |
  { result: 'interrupted', reason: Interruption })

export const serviceSeconds = Object.freeze({
  refuel: 3, rearm: 3, switch: 3, treat: 10, minor: 5, major: 15, critical: 30,
})

type Frame = Airframe & { damage: AircraftDamage }
type Pending = Job & { hits: number }

function repairTime({ damage }: Frame) {
  const c = damage.state
  const worst = Math.min(c.structure, c.leftWing, c.rightWing, c.engine, c.guns, c.tail, c.fuel)
  if (damage.isOnFire || damage.engineFailed || worst <= 0.25) return serviceSeconds.critical
  if (worst <= 0.6) return serviceSeconds.major
  return worst < 1 ? serviceSeconds.minor : 0
}

function duration(frame: Frame, action: Service) {
  switch (action.kind) {
    case 'repair': return repairTime(frame)
    case 'treat': return frame.damage.state.pilot < 1 ? serviceSeconds.treat : 0
    case 'refuel': return frame.fuel < 1 ? serviceSeconds.refuel : 0
    case 'rearm': return frame.stores < 1 ? serviceSeconds.rearm : 0
    case 'switch': return serviceSeconds.switch
  }
}

function copyJob(job: Pending): Job {
  const { pilotId, aircraftId, fieldId, action, work, required } = job
  return { pilotId, aircraftId, fieldId, action: { ...action }, work, required }
}

function fraction(n: number) {
  return n >= 0 && n <= 1
}

export class AirfieldService {
  private readonly fields = new Map<string, Field>()
  private readonly frames = new Map<string, Frame>()
  private readonly jobs = new Map<string, Pending>()

  constructor(fields: readonly Field[], inventory: readonly Airframe[]) {
    for (const field of fields) {
      if (!field.id || this.fields.has(field.id)) throw new RangeError('Invalid field identity')
      this.fields.set(field.id, { ...field, serviceZoneBounds: { ...field.serviceZoneBounds } })
    }
    const pilots = new Set<string>()
    for (const frame of inventory) {
      const { id, location, fuel, stores } = frame
      if (!id || this.frames.has(id) || !fraction(fuel) || !fraction(stores)) {
        throw new RangeError('Invalid airframe or supplies')
      }
      if ('pilotId' in location) {
        if (!location.pilotId || pilots.has(location.pilotId) || 'fieldId' in location) {
          throw new RangeError('Invalid pilot assignment')
        }
        pilots.add(location.pilotId)
      } else if (!this.fields.has(location.fieldId)) throw new RangeError('Unknown field')
      this.frames.set(id, { ...frame, location: { ...location }, damage: new AircraftDamage(id) })
    }
  }

  // Simulation only. Bind this instance to flight and combat for the current airframe.
  damageFor(id: string) { return this.frames.get(id)?.damage }

  expend(id: string, fuel: number, stores: number) {
    const frame = this.frames.get(id)
    if (!frame || frame.damage.isLost || !('pilotId' in frame.location) || !fraction(fuel) ||
      !fraction(stores) || frame.fuel < fuel || frame.stores < stores) return false
    frame.fuel -= fuel
    frame.stores -= stores
    return true
  }

  setFacility(id: string, facility: Facility) {
    const field = this.fields.get(id)
    if (!field) throw new RangeError('Unknown field')
    field.facility = facility
    if (facility !== 'destroyed') return []
    return [...this.jobs.values()].filter(job => job.fieldId === id)
      .map(job => this.interrupt(job, 'destroyed'))
  }

  private reservation(id: string) {
    for (const job of this.jobs.values()) {
      if (job.action.kind === 'switch' && job.action.targetId === id) return job.pilotId
    }
    return null
  }

  private availability(frame: Frame): Availability {
    if (frame.damage.isLost) return 'lost'
    if ('pilotId' in frame.location) return this.jobs.has(frame.location.pilotId) ? 'servicing' : 'assigned'
    const field = this.fields.get(frame.location.fieldId)!
    if (frame.faction !== field.faction || field.facility === 'destroyed') return 'stranded'
    if (repairTime(frame)) return 'needs-repair'
    if (!frame.fuel) return 'needs-fuel'
    return this.reservation(frame.id) ? 'reserved' : 'available'
  }

  snapshot(): AirfieldSnapshot {
    return {
      fields: [...this.fields.values()].map(f => ({ ...f, serviceZoneBounds: { ...f.serviceZoneBounds } })),
      aircraft: [...this.frames.values()].map(frame => ({
        ...frame, location: { ...frame.location }, damage: frame.damage.getSnapshot(),
        availability: this.availability(frame), reservedBy: this.reservation(frame.id),
      })),
      jobs: [...this.jobs.values()].map(copyJob),
    }
  }

  private check(frame: Frame, fieldId: string, flight: Observation, action: Service): Blocked | null {
    const field = this.fields.get(fieldId)
    if (!field) return 'unknown-field'
    if (flight.damage !== frame.damage) return 'wrong-pilot'
    if (frame.faction !== field.faction) return 'hostile'
    if (field.facility === 'destroyed') return 'destroyed'
    if (frame.damage.isLost) return 'lost'
    if (!flight.landing || flight.landing === 'Crash' || flight.phase !== 'Parked') return 'not-landed'
    if (flight.state.speed !== 0 || flight.throttle !== 0 || flight.boosting) return 'not-stopped'
    const { x, z } = flight.state.position
    if (!isPointInBounds2D(x, z, field.serviceZoneBounds)) return 'outside-zone'
    if (action.kind === 'switch') {
      const target = this.frames.get(action.targetId)
      if (!target || !('fieldId' in target.location) || target.location.fieldId !== fieldId) return 'unavailable'
      const status = this.availability(target)
      if (status !== 'available' && status !== 'reserved') return 'unavailable'
    }
    return null
  }

  blocked(pilotId: string, aircraftId: string, fieldId: string, flight: Observation,
    action: Service): Blocked | null {
    const frame = this.frames.get(aircraftId)
    if (!frame || !('pilotId' in frame.location) || frame.location.pilotId !== pilotId) return 'wrong-pilot'
    if (this.jobs.has(pilotId)) return 'busy'
    const reason = this.check(frame, fieldId, flight, action)
    if (reason) return reason
    if (action.kind === 'switch' && this.reservation(action.targetId)) return 'unavailable'
    return duration(frame, action) ? null : 'not-needed'
  }

  request(pilotId: string, aircraftId: string, fieldId: string, flight: Observation,
    action: Service): Blocked | null {
    const reason = this.blocked(pilotId, aircraftId, fieldId, flight, action)
    if (reason) return reason
    const frame = this.frames.get(aircraftId)!
    const seconds = duration(frame, action)
    this.jobs.set(pilotId, { pilotId, aircraftId, fieldId, action: { ...action },
      work: 0, required: seconds / STEP_SECONDS, hits: frame.damage.hitsReceived })
    return null
  }

  private interrupt(job: Pending, reason: Interruption): ServiceEvent {
    this.jobs.delete(job.pilotId)
    return { ...copyJob(job), result: 'interrupted', reason }
  }

  cancel(pilotId: string) {
    const job = this.jobs.get(pilotId)
    return job && this.interrupt(job, 'cancelled')
  }

  // Once per fixed tick after combat. Missing observations fail closed.
  step(flights: ReadonlyMap<string, Observation>): ServiceEvent[] {
    const events: ServiceEvent[] = []
    for (const job of this.jobs.values()) {
      const { aircraftId, pilotId, fieldId, action } = job
      const frame = this.frames.get(aircraftId)!
      const flight = flights.get(aircraftId)
      const reason = flight ? this.check(frame, fieldId, flight, action) : 'missing-flight'
      if (reason || frame.damage.hitsReceived !== job.hits) {
        events.push(this.interrupt(job, reason ?? 'hit'))
        continue
      }
      job.work += this.fields.get(fieldId)!.facility === 'damaged' ? 0.5 : 1
      if (job.work < job.required) continue
      switch (action.kind) {
        case 'repair': frame.damage.repairAirframe(); break
        case 'treat': frame.damage.treatPilot(); break
        case 'refuel': frame.fuel = 1; break
        case 'rearm': frame.stores = 1; break
        case 'switch': {
          const replacement = this.frames.get(action.targetId)!
          frame.damage.transferPilotTo(replacement.damage)
          frame.location = { fieldId }
          replacement.location = { pilotId }
          break
        }
      }
      this.jobs.delete(pilotId)
      events.push({ ...copyJob(job), result: 'completed' })
    }
    return events
  }
}
