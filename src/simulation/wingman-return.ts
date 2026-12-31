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
import type { Observation } from './airfield'

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** Geometry-based runway priority limits. Measurements are metres unless noted. */
export const RUNWAY_PRIORITY = Object.freeze({
  runwayClearance: 15,
  finalClearance: 90,
  finalCorridor: 600,
  finalHeadingDegrees: 25,
})

/**
 * Surveyed west-apron service position and off-runway hold point for a
 * returning wingman. The service spot sits inside the Vert Galant service
 * zone; the hold point is outside both the runway and the service zone.
 */
export const WINGMAN_SERVICE_SPOT = Object.freeze({ x: -60, z: -30 } as const)
export const WINGMAN_SERVICE_WAIT = Object.freeze({ x: 70, z: -30 } as const)
export const WINGMAN_SERVICE_CLEARANCE = 14
const SERVICE_SPOT_GROUND_CLEARANCE = 6
const APRON_JUNCTION_Z = -80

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
/** True when another live aircraft is on or immediately over the service spot. */
export function serviceSpotOccupied(
  field: LandingFieldGeometry,
  spot: { readonly x: number; readonly z: number },
  traffic: readonly RunwayTraffic[],
  selfId?: string,
  clearance = WINGMAN_SERVICE_CLEARANCE,
): boolean {
  for (const plane of traffic) {
    if (plane.destroyed || plane.id === selfId) continue
    const { x, y, z } = plane.state.position
    if (Math.hypot(x - spot.x, z - spot.z) > clearance) continue
    if (y - field.surface(x, z) <= SERVICE_SPOT_GROUND_CLEARANCE) return true
  }
  return false
}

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
  | 'waiting'
  | 'parked'
  | 'aborted'

export const WINGMAN_RETURN_LABELS: Readonly<Record<WingmanReturnStatus, string>> = Object.freeze({
  landing: 'Landing',
  holding: 'Holding',
  'going-around': 'Going around',
  taxiing: 'Taxiing',
  waiting: 'Waiting',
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
  readonly waiting: boolean
  readonly parked: boolean
  readonly taxiSpot: { readonly x: number; readonly z: number } | null
  readonly waitSpot: { readonly x: number; readonly z: number } | null
  readonly serviceSpotOccupied: boolean
}

export interface WingmanReturnOptions {
  readonly gear: Gear
  readonly field?: LandingFieldGeometry
  readonly holdLimitSeconds?: number
  /** Override only for tests or another surveyed field; defaults to the west apron spot. */
  readonly taxiSpot?: { readonly x: number; readonly z: number }
  readonly waitSpot?: { readonly x: number; readonly z: number }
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

interface Waypoint {
  readonly x: number
  readonly z: number
}

function dedupeRoute(points: readonly Waypoint[]): Waypoint[] {
  const result: Waypoint[] = []
  for (const point of points) {
    const previous = result[result.length - 1]
    if (previous && Math.hypot(previous.x - point.x, previous.z - point.z) < 0.5) continue
    result.push({ x: point.x, z: point.z })
  }
  return result
}

/**
 * Surveyed ground route from a rollout stop on the runway to the west apron
 * service spot. Stops south of the windsock use the east-of-apron lane at
 * x = minX - 5, then shift west past the mast; northern stops turn straight
 * into the apron. Custom test spots use a direct leg.
 */
function routeToService(
  field: LandingFieldGeometry,
  from: { readonly x: number; readonly z: number },
  spot: { readonly x: number; readonly z: number },
  customSpot: boolean,
): Waypoint[] {
  if (customSpot) return [{ x: spot.x, z: spot.z }]
  const points: Waypoint[] = []
  if (isOnRunway(field, from.x, from.z)) {
    const exitX = field.runwayBounds.minX - 5
    points.push({ x: exitX, z: from.z })
    if (from.z <= APRON_JUNCTION_Z) {
      points.push({ x: exitX, z: APRON_JUNCTION_Z })
      points.push({ x: spot.x, z: APRON_JUNCTION_Z })
    }
    points.push({ x: spot.x, z: spot.z })
  } else {
    points.push({ x: spot.x, z: spot.z })
  }
  return dedupeRoute(points)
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
  private readonly fixedWaitSpot?: { readonly x: number; readonly z: number }
  private readonly recoverableLanding: boolean
  private readonly sectorSizeMeters?: number
  private readonly worldSpec?: CountrysideWorldSpec
  private readonly serviceSpot: { readonly x: number; readonly z: number }
  private readonly waitSpot: { readonly x: number; readonly z: number }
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
  private spotOccupied = false
  private taxiing = false
  private waiting = false
  private parking = false
  private parked = false
  private offField = false
  private taxiMode: 'none' | 'service' | 'wait' = 'none'
  private route: Waypoint[] = []
  private routeIndex = 0
  private taxiSpot?: { x: number; z: number }
  private touchdown?: WingmanReturnTouchdown
  private ticks = 0

  constructor(options: WingmanReturnOptions) {
    this.gear = options.gear
    this.worldSpec = options.worldSpec
    this.field = options.field ?? createVertGalantField(options.worldSpec)
    this.holdLimitSeconds = options.holdLimitSeconds ?? 60
    this.fixedTaxiSpot = options.taxiSpot ? { ...options.taxiSpot } : undefined
    this.fixedWaitSpot = options.waitSpot ? { ...options.waitSpot } : undefined
    this.serviceSpot = this.fixedTaxiSpot ? { ...this.fixedTaxiSpot } : { ...WINGMAN_SERVICE_SPOT }
    this.waitSpot = this.fixedWaitSpot ? { ...this.fixedWaitSpot } : { ...WINGMAN_SERVICE_WAIT }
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
    this.spotOccupied = false
    this.taxiing = false
    this.waiting = false
    this.parking = false
    this.parked = false
    this.offField = false
    this.taxiMode = 'none'
    this.route = []
    this.routeIndex = 0
    this.taxiSpot = { ...this.serviceSpot }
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
    this.waiting = false
    this.parking = false
    this.taxiMode = 'none'
    this.route = []
    this.routeIndex = 0
    this.spotOccupied = false
  }

  /** Sample live traffic once before the simulation step. */
  prepare(traffic: readonly RunwayTraffic[], selfId: string) {
    if (!this.activeFlag) return
    this.occupancy = runwayOccupancy(this.field, traffic, selfId)
    this.spotOccupied = serviceSpotOccupied(this.field, this.serviceSpot, traffic, selfId)
  }

  /** Detached observation object for the shared C12 airfield service. */
  observation(): Observation | null {
    const flight = this.flight
    if (!this.activeFlag || !flight || !flight.damage) return null
    return {
      damage: flight.damage,
      phase: flight.phase,
      landing: flight.landing,
      throttle: flight.throttle,
      boosting: flight.boosting,
      state: { position: flight.state.position, speed: flight.state.speed },
    }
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
      this.updateTaxiRoute(flight)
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

  private startTaxi(flight: Flight) {
    this.taxiing = true
    this.waiting = false
    this.parking = false
    this.parked = false
    this.taxiSpot = { ...this.serviceSpot }
    if (this.spotOccupied) this.startWaitRoute(flight)
    else this.startServiceRoute(flight)
    this.status = 'taxiing'
  }

  private startServiceRoute(flight: Flight) {
    this.taxiMode = 'service'
    this.route = routeToService(this.field, flight.state.position, this.serviceSpot, !!this.fixedTaxiSpot)
    this.routeIndex = 0
  }

  private startWaitRoute(flight: Flight) {
    this.taxiMode = 'wait'
    this.route = [{ ...this.waitSpot }]
    this.routeIndex = 0
    void flight
  }

  private updateTaxiRoute(flight: Flight) {
    if (this.parked) return
    if (this.waiting) {
      if (!this.spotOccupied && !this.occupancy.occupied) {
        this.waiting = false
        this.startServiceRoute(flight)
      }
      return
    }
    if (this.taxiMode === 'service' && this.spotOccupied) {
      const onRunway = isOnRunway(this.field, flight.state.position.x, flight.state.position.z)
      if (onRunway) {
        this.startWaitRoute(flight)
      } else {
        this.parking = true
      }
    } else if (this.taxiMode === 'service' && this.parking && !this.spotOccupied) {
      // The service position cleared while holding clear of the strip; resume from here.
      this.parking = false
      this.startServiceRoute(flight)
    }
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
      if (this.waiting) {
        this.status = 'waiting'
        return
      }
      if (this.parking) {
        this.status = 'waiting'
        return
      }
      const stopped = flight.phase === 'Parked' && flight.state.speed === 0 && flight.throttle === 0
      if (this.taxiMode === 'wait') {
        const distance = Math.hypot(
          flight.state.position.x - this.waitSpot.x, flight.state.position.z - this.waitSpot.z,
        )
        if (stopped && !onRunway && distance <= 2.2) {
          this.waiting = true
          this.taxiMode = 'none'
          this.route = []
          this.routeIndex = 0
          this.status = 'waiting'
        } else {
          this.status = 'taxiing'
        }
        return
      }
      if (this.taxiMode === 'service') {
        const distance = Math.hypot(
          flight.state.position.x - this.serviceSpot.x, flight.state.position.z - this.serviceSpot.z,
        )
        if (stopped && !onRunway && distance <= 2.2) {
          this.parked = true
          this.taxiMode = 'none'
          this.route = []
          this.routeIndex = 0
          this.status = 'parked'
        } else {
          this.status = 'taxiing'
        }
        return
      }
      this.status = 'taxiing'
      return
    }
    if (this.controllerPhase === 'parked') {
      if (flight.phase === 'Parked' && flight.state.speed === 0 && flight.throttle === 0) {
        this.startTaxi(flight)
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
    if (this.parked || this.waiting || this.parking) return idle
    const { x, z } = flight.state.position
    while (this.routeIndex < this.route.length - 1) {
      const waypoint = this.route[this.routeIndex]!
      if (Math.hypot(waypoint.x - x, waypoint.z - z) < 4.5) this.routeIndex++
      else break
    }
    const spot = this.route[this.routeIndex]
    if (!spot) return idle
    const speed = flight.state.speed
    const dx = spot.x - x
    const dz = spot.z - z
    const distance = Math.hypot(dx, dz)
    const finalWaypoint = this.routeIndex === this.route.length - 1
    const nose = new Vector3(0, 0, -1).applyQuaternion(flight.state.orientation)
    const heading = Math.atan2(nose.x, -nose.z)
    const desiredHeading = Math.atan2(dx, -dz)
    const error = wrap(desiredHeading - heading)
    const stopDistance = speed * speed / 18 + 1.2
    if (finalWaypoint && ((distance <= 1.8 && speed < 0.2) || distance <= stopDistance)) {
      return { ...idle, roll: clamp(error * 1.5, -0.4, 0.4) }
    }
    const turning = Math.abs(error) > 0.35
    const desiredSpeed = finalWaypoint && distance < 4 ? 1.5
      : turning ? 3.2 : Math.min(6, Math.max(2.5, distance * 0.45))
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
      taxiing: this.taxiing && !this.parked && !this.waiting && !this.parking,
      waiting: this.waiting || this.parking,
      parked: this.parked,
      taxiSpot: this.taxiSpot ? { ...this.taxiSpot } : null,
      waitSpot: { ...this.waitSpot },
      serviceSpotOccupied: this.spotOccupied,
    }
  }
}
