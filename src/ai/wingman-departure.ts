import { Vector3 } from 'three'
import { STEP_SECONDS, type FlightState } from '../physics/flight'
import type { Phase as FlightPhase, Landing } from '../flight/ground'
import type { Layout } from './formation'

export type DepartureDirection = 'north' | 'south'

export type WingmanDeparturePhase =
  | 'taxi'
  | 'hold'
  | 'takeoff'
  | 'climb'
  | 'join'
  | 'formation'
  | 'aborted'

export interface DepartureFieldGeometry {
  readonly centerX: number
  readonly centerZ: number
  readonly elevation: number
  readonly runwayBounds: {
    readonly minX: number
    readonly maxX: number
    readonly minZ: number
    readonly maxZ: number
  }
  readonly runwayWidth: number
  readonly runwayLength: number
  readonly surface: (x: number, z: number) => number
}

export interface RunwayOccupancy {
  readonly occupied: boolean
  readonly reason?: string
}

export interface DepartureTraffic {
  readonly id: string
  readonly state: FlightState
  readonly grounded?: boolean
  readonly destroyed?: boolean
}

export const DEPARTURE_RUNWAY_PRIORITY = Object.freeze({
  /** Low/ground traffic over the runway footprint blocks every departure. */
  runwayClearance: 25,
  finalClearance: 90,
  finalCorridor: 600,
  finalHeadingDegrees: 25,
})

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

/**
 * Departure runway priority derived from live aircraft and field geometry.
 * Self is excluded by ID. Ground or low traffic on the strip blocks, and a
 * player/aircraft committed to final beyond either threshold also blocks.
 * A departing aircraft already climbing out along the runway axis above the
 * low-footprint clearance does not block the next departure.
 */
export function departureRunwayOccupancy(
  field: DepartureFieldGeometry,
  traffic: readonly DepartureTraffic[],
  selfId?: string,
): RunwayOccupancy {
  const b = field.runwayBounds
  const headingLimit = DEPARTURE_RUNWAY_PRIORITY.finalHeadingDegrees * Math.PI / 180
  for (const plane of traffic) {
    if (plane.destroyed || plane.id === selfId) continue
    const { x, y, z } = plane.state.position
    const clearance = y - field.surface(x, z)
    const onRunway = x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ
    if (onRunway && (plane.grounded || clearance <= DEPARTURE_RUNWAY_PRIORITY.runwayClearance)) {
      return { occupied: true, reason: 'runway:' + plane.id }
    }
    if (plane.grounded || clearance > DEPARTURE_RUNWAY_PRIORITY.finalClearance) continue
    if (Math.abs(x - field.centerX) > field.runwayWidth / 2) continue
    const nose = new Vector3(0, 0, -1).applyQuaternion(plane.state.orientation)
    if (Math.hypot(nose.x, nose.z) < 0.35) continue
    const heading = Math.atan2(nose.x, -nose.z)
    const north = Math.abs(wrap(heading)) <= headingLimit
    const south = Math.abs(wrap(heading - Math.PI)) <= headingLimit
    if (north && z > b.maxZ && z <= b.maxZ + DEPARTURE_RUNWAY_PRIORITY.finalCorridor) {
      return { occupied: true, reason: 'final:' + plane.id }
    }
    if (south && z < b.minZ && z >= b.minZ - DEPARTURE_RUNWAY_PRIORITY.finalCorridor) {
      return { occupied: true, reason: 'final:' + plane.id }
    }
  }
  return { occupied: false }
}

export interface DepartureObservation {
  readonly state: FlightState
  readonly throttle: number
  readonly phase: FlightPhase
  readonly grounded: boolean
  readonly landing?: Landing
  readonly lead: FlightState | null
}

export interface DepartureStepInput {
  readonly flight: DepartureObservation
  readonly field: DepartureFieldGeometry
  readonly runway: RunwayOccupancy
}

export interface WingmanDepartureControls {
  readonly roll: number
  readonly pitch: number
  readonly power: number
  readonly brake: boolean
  readonly boost: false
  readonly fire: false
}

export interface WingmanDepartureDecision {
  readonly controls: WingmanDepartureControls
  readonly phase: WingmanDeparturePhase
  readonly departureDirection: DepartureDirection | null
  readonly runwayBlocked: boolean
  readonly stationError: number | null
  readonly joined: boolean
}

export interface WingmanDepartureOptions {
  /** Maximum continuous blocked time before entering the explicit aborted state. */
  readonly holdLimitSeconds?: number
  /** Existing formation station layout; defaults to the standard V at 60 m. */
  readonly layout?: Layout
}

export interface WingmanDepartureController {
  readonly phase: WingmanDeparturePhase
  readonly departureDirection: DepartureDirection | null
  readonly joined: boolean
  step(input: DepartureStepInput): WingmanDepartureDecision
  cancel(): void
  reset(): void
}

// Placeholder contract while the fixed manifest and harness are established first.
export function createWingmanDepartureController(options: WingmanDepartureOptions = {}): WingmanDepartureController {
  void options
  void STEP_SECONDS
  let phase: WingmanDeparturePhase = 'hold'
  return {
    get phase() { return phase },
    get departureDirection() { return null },
    get joined() { return false },
    step() {
      const controls = { roll: 0, pitch: 0, power: 0, brake: true, boost: false, fire: false } as const
      return {
        controls,
        phase,
        departureDirection: null,
        runwayBlocked: true,
        stationError: null,
        joined: false,
      }
    },
    cancel() { phase = 'aborted' },
    reset() { phase = 'hold' },
  }
}
