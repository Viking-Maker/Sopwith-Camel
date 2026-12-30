import { Vector3 } from 'three'
import {
  createWingmanLandingController,
  type LandingDirection,
  type LandingFieldGeometry,
  type RunwayOccupancy,
  type WingmanLandingController,
  type WingmanLandingControls,
  type WingmanLandingPhase,
} from '../ai/wingman-landing'
import { createVertGalantField, isOnRunway } from '../ai/wingman-landing-field'
import type { AircraftDamage } from '../flight/damage'
import type { Gear, Landing } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { STEP_SECONDS, type FlightState } from '../physics/flight'
import type { CountrysideWorldSpec } from '../world/types'

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** Geometry-based runway priority limits. Measurements are metres unless noted. */
export const RUNWAY_PRIORITY = Object.freeze({
  runwayClearance: 15,
  finalClearance: 90,
  finalCorridor: 600,
  finalHeadingDegrees: 25,
})

export interface RunwayTraffic {
  readonly id: string
  readonly state: FlightState
  readonly destroyed: boolean
  readonly grounded?: boolean
}

/**
 * Derive runway occupation from live aircraft and field geometry. The returning
 * wingman is excluded by ID, and any other aircraft on the strip or committed
 * to final blocks the field.
 */
export function runwayOccupancy(
  field: LandingFieldGeometry,
  traffic: readonly RunwayTraffic[],
  selfId?: string,
): RunwayOccupancy {
  const headingLimit = RUNWAY_PRIORITY.finalHeadingDegrees * Math.PI / 180
  for (const plane of traffic) {
    if (plane.destroyed || plane.id === selfId) continue
    const { x, y, z } = plane.state.position
    const clearance = y - field.surface(x, z)
    if (isOnRunway(field, x, z) && (plane.grounded || clearance <= RUNWAY_PRIORITY.runwayClearance)) {
      return { occupied: true, reason: 'runway:' + plane.id }
    }
    if (plane.grounded || clearance > RUNWAY_PRIORITY.finalClearance) continue
    if (Math.abs(x - field.centerX) > field.runwayWidth / 2) continue
    const nose = new Vector3(0, 0, -1).applyQuaternion(plane.state.orientation)
    if (Math.hypot(nose.x, nose.z) < 0.35) continue
    const heading = Math.atan2(nose.x, -nose.z)
    const north = Math.abs(wrap(heading)) <= headingLimit
    const south = Math.abs(wrap(heading - Math.PI)) <= headingLimit
    if (!north && !south) continue
    const b = field.runwayBounds
    if (north && z >= b.minZ && z <= b.maxZ + RUNWAY_PRIORITY.finalCorridor) {
      return { occupied: true, reason: 'final:' + plane.id }
    }
    if (south && z <= b.maxZ && z >= b.minZ - RUNWAY_PRIORITY.finalCorridor) {
      return { occupied: true, reason: 'final:' + plane.id }
    }
  }
  return { occupied: false }
}

export type WingmanReturnStatus =
  | 'landing'
  | 'holding'
  | 'going-around'
  | 'taxiing'
  | 'parked'
  | 'aborted'

export const WINGMAN_RETURN_LABELS: Readonly<Record<WingmanReturnStatus, string>> = Object.freeze({
  landing: 'Landing',
  holding: 'Holding',
  'going-around': 'Going around',
  taxiing: 'Taxiing',
  parked: 'Parked',
  aborted: 'Unable to land',
})

export interface WingmanReturnTouchdown {
  readonly seconds: number
  readonly grade: Landing
  readonly x: number
  readonly z: number
  readonly onRunway: boolean
  readonly runwayBlocked: boolean
}

export interface WingmanReturnSnapshot {
  readonly status: WingmanReturnStatus
  readonly label: string
  readonly controllerPhase: WingmanLandingPhase
  readonly goArounds: number
  readonly landingDirection: LandingDirection | null
  readonly runwayBlocked: boolean
  readonly runwayReason: string | null
  readonly onRunway: boolean
  readonly offField: boolean
  readonly landing: Landing | null
  readonly touchdown: WingmanReturnTouchdown | null
  readonly taxiing: boolean
  readonly parked: boolean
  readonly taxiSpot: { readonly x: number; readonly z: number } | null
}

export interface WingmanReturnOptions {
  readonly gear: Gear
  readonly field?: LandingFieldGeometry
  readonly holdLimitSeconds?: number
  readonly taxiSpot?: { readonly x: number; readonly z: number }
  readonly recoverableLanding?: boolean
  readonly sectorSizeMeters?: number
  readonly worldSpec?: CountrysideWorldSpec
}

/** The subset of the live wingman airframe taken over on the actual tick. */
export interface WingmanReturnAircraft {
  readonly state: FlightState
  readonly previous: FlightState
  throttle: number
  readonly damage: AircraftDamage
  readonly hasFuel: boolean
}

function defaultTaxiSpot(field: LandingFieldGeometry, stopZ: number) {
  const b = field.runwayBounds
  const zLimit = Math.min(100, field.runwayLength / 6)
  return {
    x: b.maxX + 30,
    z: clamp(stopZ, field.centerZ - zLimit, field.centerZ + zLimit),
  }
}

/**
 * Live Return-to-Base adapter for one campaign wingman. It feeds the DS19
 * controller from the actual airframe state and runs one Camel physics tick per
 * fixed simulation tick. After the controller stops on the runway, ordinary
 * ground controls taxi clear to a safe off-strip spot before reporting Parked.
 */
export class WingmanReturn {
  readonly field: LandingFieldGeometry
  private readonly gear: Gear
  private readonly holdLimitSeconds: number
  private readonly fixedTaxiSpot?: { readonly x: number; readonly z: number }
  private readonly recoverableLanding: boolean
  private readonly sectorSizeMeters?: number
  private readonly worldSpec?: CountrysideWorldSpec
  private controller?: WingmanLandingController
  private flight?: Flight
  private activeFlag = false
  private status: WingmanReturnStatus = 'landing'
  private controllerPhase: WingmanLandingPhase = 'navigate'
  private goArounds = 0
  private direction: LandingDirection | null = null
  private runwayBlocked = false
  private runwayReason: string | null = null
  private occupancy: RunwayOccupancy = { occupied: false }
  private taxiing = false
  private parked = false
  private offField = false
  private taxiSpot?: { x: number; z: number }
  private touchdown?: WingmanReturnTouchdown
  private ticks = 0

  constructor(options: WingmanReturnOptions) {
    this.gear = options.gear
    this.worldSpec = options.worldSpec
    this.field = options.field ?? createVertGalantField(options.worldSpec)
    this.holdLimitSeconds = options.holdLimitSeconds ?? 60
    this.fixedTaxiSpot = options.taxiSpot ? { ...options.taxiSpot } : undefined
    this.recoverableLanding = options.recoverableLanding ?? true
    this.sectorSizeMeters = options.sectorSizeMeters
  }

  get active() { return this.activeFlag }
  get flightState() { return this.flight?.state }

  /** Start or restart from the wingman's current pose, speed, rates and throttle. */
  begin(aircraft: WingmanReturnAircraft) {
    if (this.activeFlag) this.stop()
    const controller = createWingmanLandingController({ holdLimitSeconds: this.holdLimitSeconds })
    const flight = new Flight(this.gear, 'air', aircraft.damage, this.worldSpec ?? this.sectorSizeMeters)
    flight.state = aircraft.state
    flight.previous = aircraft.previous
    flight.throttle = aircraft.throttle
    flight.boosting = false
    flight.assist = false
    flight.braking = false
    flight.landing = undefined
    flight.leveling = true
    flight.outOfFuel = !aircraft.hasFuel
    const { x, z } = aircraft.state.position
    flight.phase = aircraft.state.position.y - this.field.surface(x, z) <= 2 && aircraft.state.speed < 8
      ? (aircraft.state.speed === 0 ? 'Parked' : 'Taxiing')
      : 'Airborne'
    this.controller = controller
    this.flight = flight
    this.activeFlag = true
    this.status = 'landing'
    this.controllerPhase = controller.phase
    this.goArounds = 0
    this.direction = null
    this.runwayBlocked = false
    this.runwayReason = null
    this.occupancy = { occupied: false }
    this.taxiing = false
    this.parked = false
    this.offField = false
    this.taxiSpot = this.fixedTaxiSpot ? { ...this.fixedTaxiSpot } : undefined
    this.touchdown = undefined
    this.ticks = 0
  }

  cancel() {
    if (!this.activeFlag) return
    this.controller?.cancel()
    this.stop()
  }

  stop() {
    this.activeFlag = false
    this.controller = undefined
    this.flight = undefined
    this.parked = false
    this.taxiing = false
  }

  /** Sample live traffic once before the simulation step. */
  prepare(traffic: readonly RunwayTraffic[], selfId: string) {
    if (!this.activeFlag) return
    this.occupancy = runwayOccupancy(this.field, traffic, selfId)
  }

  /**
   * Advance exactly one controller/ground-control update and one Camel physics
   * tick. Called from Sortie's advancePose hook so no second pose update exists.
   */
  advance(aircraft: WingmanReturnAircraft): FlightState {
    if (!this.activeFlag || !this.controller || !this.flight) {
      throw new Error('Wingman return is not active')
    }
    const flight = this.flight
    flight.damage = aircraft.damage
    flight.outOfFuel = !aircraft.hasFuel
    let controls: WingmanLandingControls
    if (this.offField) {
      controls = this.stopControls(flight)
    } else if (this.taxiing || this.parked) {
      controls = this.taxiControls(flight)
    } else {
      const decision = this.controller.step({
        flight: {
          state: flight.state,
          throttle: flight.throttle,
          phase: flight.phase,
          grounded: flight.grounded,
          landing: flight.landing,
        },
        field: this.field,
        runway: this.occupancy,
      })
      this.controllerPhase = decision.phase
      this.goArounds = decision.goArounds
      this.direction = decision.landingDirection
      this.runwayBlocked = decision.runwayBlocked
      this.runwayReason = decision.runwayBlocked ? this.occupancy.reason ?? 'blocked' : null
      controls = decision.controls
    }
    const input: Controls = {
      roll: controls.roll,
      pitch: controls.pitch,
      power: controls.power,
      brake: controls.brake,
      boost: false,
      fire: false,
    }
    flight.tick(input, this.recoverableLanding)
    aircraft.throttle = flight.throttle
    this.ticks++
    const { x, z } = flight.state.position
    if (!this.touchdown && flight.landing) {
      const onRunway = isOnRunway(this.field, x, z)
      this.touchdown = {
        seconds: this.ticks * STEP_SECONDS,
        grade: flight.landing,
        x,
        z,
        onRunway,
        runwayBlocked: this.occupancy.occupied,
      }
      if (!onRunway && flight.landing !== 'Crash') this.offField = true
    }
    this.refresh(flight)
    return flight.state
  }

  private refresh(flight: Flight) {
    const onRunway = isOnRunway(this.field, flight.state.position.x, flight.state.position.z)
    if (this.parked) {
      this.status = 'parked'
      return
    }
    if (this.offField || this.controllerPhase === 'aborted') {
      this.status = 'aborted'
      return
    }
    if (this.taxiing) {
      if (!this.taxiSpot) this.taxiSpot = this.fixedTaxiSpot
        ? { ...this.fixedTaxiSpot }
        : defaultTaxiSpot(this.field, flight.state.position.z)
      const distance = Math.hypot(flight.state.position.x - this.taxiSpot.x, flight.state.position.z - this.taxiSpot.z)
      if (flight.phase === 'Parked' && flight.state.speed === 0 && flight.throttle === 0 &&
          !onRunway && distance <= 2.2) {
        this.parked = true
        this.status = 'parked'
      } else {
        this.status = 'taxiing'
      }
      return
    }
    if (this.controllerPhase === 'parked') {
      if (flight.phase === 'Parked' && flight.state.speed === 0 && flight.throttle === 0) {
        this.taxiing = true
        this.taxiSpot = this.fixedTaxiSpot
          ? { ...this.fixedTaxiSpot }
          : defaultTaxiSpot(this.field, flight.state.position.z)
        this.status = 'taxiing'
      } else {
        this.status = 'landing'
      }
      return
    }
    if (this.controllerPhase === 'hold') this.status = 'holding'
    else if (this.controllerPhase === 'go-around') this.status = 'going-around'
    else this.status = 'landing'
  }

  private stopControls(flight: Flight): WingmanLandingControls {
    return { roll: 0, pitch: 0, power: flight.throttle > 0 ? -1 : 0, brake: true, boost: false, fire: false }
  }

  private taxiControls(flight: Flight): WingmanLandingControls {
    const idle = { roll: 0, pitch: 0, power: flight.throttle > 0 ? -1 : 0, brake: true, boost: false, fire: false } as const
    if (this.parked) return idle
    const spot = this.taxiSpot ?? (this.taxiSpot = this.fixedTaxiSpot
      ? { ...this.fixedTaxiSpot }
      : defaultTaxiSpot(this.field, flight.state.position.z))
    const { x, z } = flight.state.position
    const speed = flight.state.speed
    const dx = spot.x - x
    const dz = spot.z - z
    const distance = Math.hypot(dx, dz)
    const nose = new Vector3(0, 0, -1).applyQuaternion(flight.state.orientation)
    const heading = Math.atan2(nose.x, -nose.z)
    const desiredHeading = Math.atan2(dx, -dz)
    const error = wrap(desiredHeading - heading)
    const stopDistance = speed * speed / 18 + 1.2
    if ((distance <= 1.8 && speed < 0.2) || distance <= stopDistance) {
      return { ...idle, roll: clamp(error * 1.5, -0.4, 0.4) }
    }
    const turning = Math.abs(error) > 0.35
    const desiredSpeed = distance < 4 ? 1.5 : turning ? 3.2 : Math.min(6, Math.max(2.5, distance * 0.45))
    const steer = clamp(error * 2.0, -1, 1)
    const feedForward = (1 + 0.003 * desiredSpeed * desiredSpeed + 0.35 * (desiredSpeed - speed)) / 7
    const desiredThrottle = clamp(feedForward, 0, 0.5)
    const power = clamp((desiredThrottle - flight.throttle) * 4, -1, 1)
    return { roll: steer, pitch: 0, power, brake: false, boost: false, fire: false }
  }

  snapshot(): WingmanReturnSnapshot | null {
    if (!this.activeFlag || !this.flight) return null
    const onRunway = isOnRunway(this.field, this.flight.state.position.x, this.flight.state.position.z)
    return {
      status: this.status,
      label: WINGMAN_RETURN_LABELS[this.status],
      controllerPhase: this.controllerPhase,
      goArounds: this.goArounds,
      landingDirection: this.direction,
      runwayBlocked: this.runwayBlocked,
      runwayReason: this.runwayReason,
      onRunway,
      offField: this.offField,
      landing: this.flight.landing ?? null,
      touchdown: this.touchdown ? { ...this.touchdown } : null,
      taxiing: this.taxiing && !this.parked,
      parked: this.parked,
      taxiSpot: this.taxiSpot ? { ...this.taxiSpot } : null,
    }
  }
}
