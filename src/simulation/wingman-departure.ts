import { Vector3 } from 'three'
import {
  createWingmanDepartureController,
  departureRunwayOccupancy,
  type DepartureDirection,
  type DepartureFieldGeometry,
  type RunwayOccupancy,
  type WingmanDepartureController,
  type WingmanDeparturePhase,
  type WingmanDepartureControls,
} from '../ai/wingman-departure'
import { createVertGalantField, VERT_GALANT_FIELD } from '../ai/wingman-landing-field'
import type { Layout } from '../ai/formation'
import type { AircraftDamage } from '../flight/damage'
import { groundPose, type Gear } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { STEP_SECONDS, type FlightState } from '../physics/flight'
import type { CountrysideWorldSpec } from '../world/types'

export type { DepartureDirection, DepartureFieldGeometry, WingmanDeparturePhase }

/** Ground start matching DS21's surveyed east-side Vert Galant parking spot. */
export const WINGMAN_DEPARTURE_START = Object.freeze({
  x: 75,
  z: -65,
  headingDeg: 90,
} as const)

export const WINGMAN_DEPARTURE_LABELS: Readonly<Record<WingmanDeparturePhase, string>> = Object.freeze({
  taxi: 'Taxiing',
  hold: 'Holding',
  lineup: 'Lining up',
  takeoff: 'Takeoff',
  climb: 'Climbing',
  join: 'Joining',
  formation: 'Formation',
  aborted: 'Unable to depart',
})

/** Initial live pose on the flat east parking ground using the real Camel gear. */
export function wingmanDeparturePose(
  gear: Gear,
  field: DepartureFieldGeometry = VERT_GALANT_FIELD,
  start: { readonly x: number; readonly z: number; readonly headingDeg: number } = WINGMAN_DEPARTURE_START,
  worldSpec?: CountrysideWorldSpec,
): FlightState {
  const headingRad = start.headingDeg * Math.PI / 180
  return groundPose(
    new Vector3(start.x, field.surface(start.x, start.z), start.z),
    0,
    -headingRad,
    gear,
    0,
    worldSpec,
  )
}

export interface WingmanDepartureTraffic {
  readonly id: string
  readonly state: FlightState
  readonly destroyed: boolean
  readonly grounded?: boolean
}

export interface WingmanDepartureLead {
  readonly id: string
  readonly state: FlightState
  readonly grounded: boolean
  readonly destroyed: boolean
}

export interface WingmanDepartureAircraft {
  readonly state: FlightState
  readonly previous: FlightState
  throttle: number
  readonly damage: AircraftDamage
  readonly hasFuel: boolean
}

export interface WingmanDepartureOptions {
  readonly gear: Gear
  readonly field?: DepartureFieldGeometry
  readonly holdLimitSeconds?: number
  readonly layout?: Layout
  /** Continuous stable formation time before handing back to Sortie AI. */
  readonly handoffSeconds?: number
  readonly worldSpec?: CountrysideWorldSpec
}

export type WingmanDepartureEmergencyReason = 'visible-threat' | 'lead-attacked' | 'assistance-order'
export type WingmanDepartureHandoffReason = 'formation' | WingmanDepartureEmergencyReason

/**
 * Safety gate for handing a departing wingman to the combat AI. Values reuse
 * existing flight-model limits: DS21 climb-to-join clearance/speed and the
 * DS21 minimum separation acceptance limit.
 */
export const WINGMAN_EMERGENCY_CRITERIA = Object.freeze({
  clearance: 55,
  airspeed: 26,
  separation: 20,
  attackMemorySeconds: 3,
} as const)

/** Explicit player orders that ask No. 2 to assist immediately. */
export const WINGMAN_ASSIST_ORDERS = Object.freeze(['help-me', 'cover-me', 'protect'] as const)

export function isWingmanAssistOrder(kind: string): boolean {
  return (WINGMAN_ASSIST_ORDERS as readonly string[]).includes(kind)
}

export interface WingmanDepartureEmergencyInput {
  readonly visibleThreat: boolean
  readonly leadAttacked: boolean
  readonly assistanceOrder: boolean
  readonly threatResponseAllowed: boolean
}

export interface WingmanDepartureEmergencySnapshot {
  readonly reasons: readonly WingmanDepartureEmergencyReason[]
  readonly reason: WingmanDepartureEmergencyReason | null
  readonly safe: boolean
  readonly clearance: number
  readonly airspeed: number
  readonly separation: number | null
  readonly visibleThreat: boolean
  readonly leadAttacked: boolean
  readonly assistanceOrder: boolean
  readonly threatResponseAllowed: boolean
  readonly blockedBy: readonly string[]
}

export interface WingmanDepartureSnapshot {
  readonly phase: WingmanDeparturePhase
  readonly label: string
  readonly departureDirection: DepartureDirection | null
  readonly joined: boolean
  readonly runwayBlocked: boolean
  readonly runwayReason: string | null
  readonly stationError: number | null
  readonly grounded: boolean
  readonly held: boolean
  readonly emergency: WingmanDepartureEmergencySnapshot
}

const HANDOFF_ERROR_METERS = 20
const EMPTY_EMERGENCY: WingmanDepartureEmergencySnapshot = Object.freeze({
  reasons: Object.freeze([]),
  reason: null,
  safe: false,
  clearance: 0,
  airspeed: 0,
  separation: null,
  visibleThreat: false,
  leadAttacked: false,
  assistanceOrder: false,
  threatResponseAllowed: true,
  blockedBy: Object.freeze([]),
})

/**
 * Live campaign departure adapter for one wingman. It feeds DS21 from the
 * actual airframe state and runs exactly one controller update and one real
 * Camel physics tick per fixed simulation tick. Once the wingman holds the
 * formation station continuously it stops owning controls and hands off to
 * the existing Sortie formation AI without moving or teleporting the aircraft.
 */
export class WingmanDeparture {
  readonly field: DepartureFieldGeometry
  private readonly gear: Gear
  private readonly holdLimitSeconds: number
  private readonly layout: Layout
  private readonly handoffTicks: number
  private readonly worldSpec?: CountrysideWorldSpec
  private controller?: WingmanDepartureController
  private flight?: Flight
  private activeFlag = false
  private occupancy: RunwayOccupancy = { occupied: false }
  private taxiOccupancy: RunwayOccupancy = { occupied: false }
  private lead?: WingmanDepartureLead
  private stationError: number | null = null
  private stableTicks = 0
  private handoff = false
  private emergencyHandoff: WingmanDepartureEmergencyReason | null = null
  private emergency: WingmanDepartureEmergencySnapshot = EMPTY_EMERGENCY
  private held = false

  constructor(options: WingmanDepartureOptions) {
    this.gear = options.gear
    this.worldSpec = options.worldSpec
    this.field = options.field ?? createVertGalantField(options.worldSpec)
    this.holdLimitSeconds = options.holdLimitSeconds ?? 60
    this.layout = options.layout ? { ...options.layout } : { shape: 'v', spacing: 60 }
    this.handoffTicks = Math.max(1, Math.round((options.handoffSeconds ?? 5) / STEP_SECONDS))
  }

  get active() { return this.activeFlag }
  get grounded() { return this.flight?.grounded ?? false }
  get handoffReady() { return this.handoff || this.emergencyHandoff !== null }
  get emergencyReady() { return this.emergencyHandoff }
  get handoffReason(): WingmanDepartureHandoffReason | null {
    return this.emergencyHandoff ?? (this.handoff ? 'formation' : null)
  }

  /** Start from the wingman's current live pose, rates, throttle, damage and fuel. */
  begin(aircraft: WingmanDepartureAircraft) {
    if (this.activeFlag) this.stop()
    const { state, previous, throttle, damage, hasFuel } = aircraft
    const { x, y, z } = state.position
    const clearance = y - this.field.surface(x, z)
    const start: 'ground' | 'air' = clearance <= 2 ? 'ground' : 'air'
    const flight = new Flight(this.gear, start, damage, this.worldSpec)
    flight.state = state
    flight.previous = previous
    flight.throttle = throttle
    flight.assist = false
    flight.braking = false
    flight.boosting = false
    flight.leveling = true
    flight.landing = undefined
    flight.outOfFuel = !hasFuel
    flight.phase = start === 'ground'
      ? (state.speed === 0 ? 'Parked' : 'Taxiing')
      : 'Airborne'
    this.controller = createWingmanDepartureController({
      holdLimitSeconds: this.holdLimitSeconds,
      layout: this.layout,
    })
    this.flight = flight
    this.activeFlag = true
    this.occupancy = { occupied: false }
    this.taxiOccupancy = { occupied: false }
    this.lead = undefined
    this.stationError = null
    this.stableTicks = 0
    this.handoff = false
    this.emergencyHandoff = null
    this.emergency = EMPTY_EMERGENCY
    this.held = false
  }

  stop() {
    this.activeFlag = false
    this.controller = undefined
    this.flight = undefined
    this.occupancy = { occupied: false }
    this.taxiOccupancy = { occupied: false }
    this.lead = undefined
    this.stationError = null
    this.stableTicks = 0
    this.handoff = false
    this.emergencyHandoff = null
    this.emergency = EMPTY_EMERGENCY
    this.held = false
  }

  cancel() {
    if (!this.activeFlag) return
    this.held = false
    this.controller?.cancel()
  }

  /** A grounded wingman given Return to Base brakes and waits instead of flying an approach. */
  holdForReturn() {
    if (!this.activeFlag) return
    this.held = true
  }

  releaseHold() {
    this.held = false
  }

  /** Sample live traffic once before the simulation step. */
  prepare(
    traffic: readonly WingmanDepartureTraffic[],
    selfId: string,
    lead?: WingmanDepartureLead,
    emergency?: WingmanDepartureEmergencyInput,
  ) {
    if (!this.activeFlag) return
    this.lead = lead
    const occupancy = departureRunwayOccupancy(this.field, traffic, selfId)
    this.taxiOccupancy = occupancy
    if (lead && !lead.destroyed && lead.grounded && !occupancy.occupied) {
      this.occupancy = { occupied: true, reason: 'lead-grounded:' + lead.id }
    } else {
      this.occupancy = occupancy
    }
    this.evaluateEmergency(emergency)
  }

  private evaluateEmergency(input?: WingmanDepartureEmergencyInput) {
    const flight = this.flight
    if (!flight) {
      this.emergency = EMPTY_EMERGENCY
      this.emergencyHandoff = null
      return
    }
    const state = flight.state
    const clearance = state.position.y - this.field.surface(state.position.x, state.position.z)
    const airspeed = state.speed
    const separation = this.lead && !this.lead.destroyed
      ? state.position.distanceTo(this.lead.state.position)
      : null
    const visibleThreat = !!input?.visibleThreat
    const leadAttacked = !!input?.leadAttacked
    const assistanceOrder = !!input?.assistanceOrder
    const threatResponseAllowed = input?.threatResponseAllowed ?? true
    const reasons: WingmanDepartureEmergencyReason[] = []
    if (threatResponseAllowed && visibleThreat) reasons.push('visible-threat')
    if (threatResponseAllowed && leadAttacked) reasons.push('lead-attacked')
    if (assistanceOrder) reasons.push('assistance-order')
    const blockedBy: string[] = []
    if (this.held) blockedBy.push('held')
    if (this.controller?.phase === 'aborted') blockedBy.push('aborted')
    if (flight.grounded) blockedBy.push('grounded')
    if (clearance < WINGMAN_EMERGENCY_CRITERIA.clearance) blockedBy.push('clearance')
    if (airspeed < WINGMAN_EMERGENCY_CRITERIA.airspeed) blockedBy.push('airspeed')
    if (separation === null || separation < WINGMAN_EMERGENCY_CRITERIA.separation) {
      blockedBy.push('separation')
    }
    const safe = blockedBy.length === 0
    this.emergency = {
      reasons,
      reason: reasons[0] ?? null,
      safe,
      clearance,
      airspeed,
      separation,
      visibleThreat,
      leadAttacked,
      assistanceOrder,
      threatResponseAllowed,
      blockedBy,
    }
    this.emergencyHandoff = safe && reasons.length > 0 ? reasons[0]! : null
  }

  /**
   * Advance exactly one controller/ground update and one real Camel physics
   * tick. Called from Sortie's advancePose hook so no second pose update exists.
   */
  advance(aircraft: WingmanDepartureAircraft): FlightState {
    if (!this.activeFlag || !this.controller || !this.flight) {
      throw new Error('Wingman departure is not active')
    }
    const flight = this.flight
    flight.damage = aircraft.damage
    flight.outOfFuel = !aircraft.hasFuel
    let controls: WingmanDepartureControls
    if (this.held) {
      controls = {
        roll: 0, pitch: 0, power: flight.throttle > 0 ? -1 : 0,
        brake: true, boost: false, fire: false,
      }
      this.stationError = null
      this.stableTicks = 0
      this.handoff = false
    } else {
      const lead = this.lead && !this.lead.destroyed && !this.lead.grounded ? this.lead.state : null
      const decision = this.controller.step({
        flight: {
          state: flight.state,
          throttle: flight.throttle,
          phase: flight.phase,
          grounded: flight.grounded,
          landing: flight.landing,
          lead,
        },
        field: this.field,
        runway: this.occupancy,
        taxiRunway: this.taxiOccupancy,
      })
      controls = decision.controls
      this.stationError = decision.stationError
      if (decision.joined && decision.stationError !== null &&
          decision.stationError <= HANDOFF_ERROR_METERS && !flight.grounded && lead) {
        this.stableTicks++
        if (this.stableTicks >= this.handoffTicks) this.handoff = true
      } else {
        this.stableTicks = 0
        this.handoff = false
      }
    }
    const input: Controls = {
      roll: controls.roll,
      pitch: controls.pitch,
      power: controls.power,
      brake: controls.brake,
      boost: false,
      fire: false,
    }
    flight.tick(input, true)
    aircraft.throttle = flight.throttle
    return flight.state
  }

  snapshot(): WingmanDepartureSnapshot | null {
    if (!this.activeFlag || !this.controller || !this.flight) return null
    const phase = this.controller.phase
    const label = this.held ? 'Holding' : WINGMAN_DEPARTURE_LABELS[phase]
    return {
      phase,
      label,
      departureDirection: this.controller.departureDirection,
      joined: this.controller.joined,
      runwayBlocked: this.occupancy.occupied,
      runwayReason: this.occupancy.occupied ? this.occupancy.reason ?? 'blocked' : null,
      stationError: this.stationError,
      grounded: this.flight.grounded,
      held: this.held,
      emergency: {
        ...this.emergency,
        reasons: [...this.emergency.reasons],
        blockedBy: [...this.emergency.blockedBy],
      },
    }
  }
}
