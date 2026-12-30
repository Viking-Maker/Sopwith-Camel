import type { Phase as FlightPhase, Landing } from '../flight/ground'
import type { FlightState } from '../physics/flight'

export type LandingDirection = 'north' | 'south'

export type WingmanLandingPhase =
  | 'navigate'
  | 'hold'
  | 'approach'
  | 'final'
  | 'flare'
  | 'rollout'
  | 'parked'
  | 'go-around'
  | 'aborted'

export interface LandingFieldGeometry {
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

export interface LandingObservation {
  readonly state: FlightState
  readonly throttle: number
  readonly phase: FlightPhase
  readonly grounded: boolean
  readonly landing?: Landing
}

export interface LandingStepInput {
  readonly flight: LandingObservation
  readonly field: LandingFieldGeometry
  readonly runway: RunwayOccupancy
}

export interface WingmanLandingControls {
  readonly roll: number
  readonly pitch: number
  readonly power: number
  readonly brake: boolean
  readonly boost: false
  readonly fire: false
}

export interface WingmanLandingDecision {
  readonly controls: WingmanLandingControls
  readonly phase: WingmanLandingPhase
  readonly goArounds: number
  readonly landingDirection: LandingDirection | null
  readonly runwayBlocked: boolean
}

export interface WingmanLandingOptions {
  /** Maximum continuous blocked time before entering the explicit aborted state. */
  readonly holdLimitSeconds?: number
}

export interface WingmanLandingController {
  readonly phase: WingmanLandingPhase
  readonly goArounds: number
  readonly landingDirection: LandingDirection | null
  step(input: LandingStepInput): WingmanLandingDecision
  cancel(): void
  reset(): void
}

// Placeholder contract while the fixed manifest and harness are established first.
export function createWingmanLandingController(options: WingmanLandingOptions = {}): WingmanLandingController {
  void options
  let phase: WingmanLandingPhase = 'navigate'
  return {
    get phase() { return phase },
    get goArounds() { return 0 },
    get landingDirection() { return null },
    step() {
      phase = 'navigate'
      return {
        controls: { roll: 0, pitch: 0, power: 0, brake: false, boost: false, fire: false },
        phase,
        goArounds: 0,
        landingDirection: null,
        runwayBlocked: false,
      }
    },
    cancel() { phase = 'aborted' },
    reset() { phase = 'navigate' },
  }
}
