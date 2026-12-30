import { Vector3 } from 'three'
import { STEP_SECONDS, type FlightState } from '../physics/flight'
import type { Phase as FlightPhase, Landing } from '../flight/ground'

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

const TUNING = {
  glideSlope: 0.075,
  touchdownOffsetFraction: 0.29,
  entryDistance: 600,
  flareHeight: 8,
  flareMinSink: 0.45,
  flareSinkGain: 0.10,
  flareMaxSink: 1.35,
  goAroundClearance: 60,
  holdAgl: 75,
  terrainGuard: 35,
  orbitRadius: 175,
  orbitRadialGain: 0.015,
  orbitRadialLimit: 1.5,
  navSpeed: 30,
  approachSpeed: 28,
  holdSpeed: 27,
  finalSpeed: 25,
  goAroundSpeed: 29,
  headingGain: 3.0,
  bankGain: 1.8,
  rollDamping: 0.22,
  pitchGain: 2.8,
  powerGain: 8,
  speedGain: 0.055,
  altGainNav: 0.22,
  altGainApproach: 0.28,
  altGainGlide: 0.22,
  altGainGoAround: 0.35,
  maxSinkNav: 8.5,
  maxSinkApproach: 6,
  maxClimb: 4,
  maxGamma: 0.5,
  maxBankNav: 1.0,
  maxBankApproach: 0.95,
  maxBankFinal: 0.42,
  maxBankGoAround: 0.75,
  maxBankAbortLow: 0.35,
  finalCrossGain: 0.0055,
  finalCrossRateGain: 0.015,
  finalCrossLimit: 0.28,
  steerGain: 2.0,
  groundCrossGain: 0.004,
  groundCrossLimit: 0.25,
  abortHoldAgl: 85,
} as const

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

interface LandingGeometry {
  readonly direction: LandingDirection
  readonly sign: -1 | 1
  readonly axisHeading: number
  readonly tdZ: number
  readonly entryDistance: number
  readonly entryZ: number
  readonly entryProfileY: number
}

function chooseDirection(state: FlightState, field: LandingFieldGeometry): LandingDirection {
  const centerZ = (field.runwayBounds.minZ + field.runwayBounds.maxZ) / 2
  const offset = state.position.z - centerZ
  if (Math.abs(offset) > 60) return offset > 0 ? 'north' : 'south'
  const nose = new Vector3(0, 0, -1).applyQuaternion(state.orientation)
  return nose.z <= 0 ? 'north' : 'south'
}

function deriveGeometry(direction: LandingDirection, field: LandingFieldGeometry): LandingGeometry {
  const sign = direction === 'north' ? -1 : 1
  const length = field.runwayBounds.maxZ - field.runwayBounds.minZ
  const tdZ = direction === 'north'
    ? field.runwayBounds.maxZ - TUNING.touchdownOffsetFraction * length
    : field.runwayBounds.minZ + TUNING.touchdownOffsetFraction * length
  const entryDistance = TUNING.entryDistance
  return {
    direction,
    sign,
    axisHeading: direction === 'north' ? 0 : Math.PI,
    tdZ,
    entryDistance,
    entryZ: tdZ - sign * entryDistance,
    entryProfileY: field.elevation + entryDistance * TUNING.glideSlope,
  }
}

export function createWingmanLandingController(options: WingmanLandingOptions = {}): WingmanLandingController {
  const holdLimitSeconds = options.holdLimitSeconds ?? 60
  let phase: WingmanLandingPhase = 'navigate'
  let direction: LandingDirection | null = null
  let geometry: LandingGeometry | null = null
  let goArounds = 0
  let blockedSeconds = 0
  let cancelled = false
  let orbitDirection: 1 | -1 | null = null

  function reset() {
    phase = 'navigate'
    direction = null
    geometry = null
    goArounds = 0
    blockedSeconds = 0
    cancelled = false
    orbitDirection = null
  }

  function cancel() {
    cancelled = true
    if (phase !== 'parked') phase = 'aborted'
  }

  function ensureOrbitDirection(x: number, z: number, heading: number, field: LandingFieldGeometry, g: LandingGeometry) {
    if (orbitDirection !== null) return
    const side = g.direction === 'north' ? 1 : -1
    let best: 1 | -1 = 1
    let bestError = Infinity
    for (const candidate of [1, -1] as const) {
      const centerX = field.centerX + side * candidate * TUNING.orbitRadius
      const error = Math.abs(wrap(maneuverCourse(x, z, centerX, g.entryZ, candidate) - heading))
      if (error < bestError - 1e-9) {
        best = candidate
        bestError = error
      }
    }
    orbitDirection = best
  }

  function orbitCourse(x: number, z: number, field: LandingFieldGeometry, g: LandingGeometry) {
    const side = orbitDirection ?? 1
    const centerX = field.centerX + (g.direction === 'north' ? 1 : -1) * side * TUNING.orbitRadius
    return maneuverCourse(x, z, centerX, g.entryZ, side)
  }

  function decision(controls: WingmanLandingControls, runwayBlocked: boolean): WingmanLandingDecision {
    return {
      controls,
      phase,
      goArounds,
      landingDirection: direction,
      runwayBlocked,
    }
  }

  function step(input: LandingStepInput): WingmanLandingDecision {
    const { flight, field, runway } = input
    const state = flight.state
    const x = state.position.x
    const y = state.position.y
    const z = state.position.z
    const speed = state.speed
    const nose = new Vector3(0, 0, -1).applyQuaternion(state.orientation)
    const right = new Vector3(1, 0, 0).applyQuaternion(state.orientation)
    const up = new Vector3(0, 1, 0).applyQuaternion(state.orientation)
    const heading = Math.atan2(nose.x, -nose.z)
    const bank = Math.atan2(-right.y, up.y)
    const gamma = Math.asin(clamp(nose.y, -1, 1))
    const turnBank = -right.y * up.y / (up.y * up.y + 0.16)
    const clearance = y - field.surface(x, z)

    if (flight.grounded) {
      return groundStep(flight, field, state, x, heading, speed, runway.occupied)
    }

    if (!direction || !geometry) {
      direction = chooseDirection(state, field)
      geometry = deriveGeometry(direction, field)
    }
    const g = geometry
    const d = -g.sign * (z - g.tdZ)
    const crossTrack = x - field.centerX
    const entryDx = field.centerX - x
    const entryDz = g.entryZ - z
    const entryDistanceNow = Math.hypot(entryDx, entryDz)

    if (runway.occupied && phase !== 'aborted') {
      blockedSeconds += STEP_SECONDS
      if (blockedSeconds >= holdLimitSeconds) phase = 'aborted'
    } else if (!runway.occupied) {
      blockedSeconds = 0
    }

    if (cancelled) phase = 'aborted'

    if (phase !== 'aborted' && runway.occupied && (phase === 'final' || phase === 'flare')) {
      goArounds++
      phase = 'go-around'
      orbitDirection = null
    }

    if (phase !== 'aborted' && phase !== 'go-around') {
      if (runway.occupied && (phase === 'navigate' || phase === 'approach')) phase = 'hold'
      else if (!runway.occupied && phase === 'hold') phase = 'approach'
    }

    if (phase === 'navigate' && entryDistanceNow < 300) phase = 'approach'

    const onRunway = x >= field.runwayBounds.minX && x <= field.runwayBounds.maxX &&
      z >= field.runwayBounds.minZ && z <= field.runwayBounds.maxZ

    if (phase === 'approach') {
      const profileY = field.elevation + clamp(d, 0, g.entryDistance) * TUNING.glideSlope
      const headingError = Math.abs(wrap(heading - g.axisHeading))
      const ready = !runway.occupied &&
        d > 80 && d < TUNING.entryDistance + 200 &&
        Math.abs(crossTrack) < 150 &&
        headingError < 0.30 &&
        Math.abs(y - profileY) < 35 &&
        clearance > 10
      if (ready) phase = 'final'
    }

    if (phase === 'final' && clearance <= TUNING.flareHeight && d < 160) {
      phase = 'flare'
    }

    if (phase === 'go-around' && clearance >= TUNING.goAroundClearance) {
      phase = runway.occupied ? 'hold' : 'approach'
      orbitDirection = null
    }

    if (phase === 'approach' || phase === 'hold' || phase === 'go-around' || phase === 'aborted') {
      ensureOrbitDirection(x, z, heading, field, g)
    }

    let controls: WingmanLandingControls

    if (phase === 'final' || phase === 'flare') {
      const profileY = field.elevation + Math.max(0, d) * TUNING.glideSlope
      const vx = nose.x * speed
      const courseOffset = clamp(
        TUNING.finalCrossGain * crossTrack + TUNING.finalCrossRateGain * vx,
        -TUNING.finalCrossLimit, TUNING.finalCrossLimit,
      )
      const course = g.axisHeading + g.sign * courseOffset
      let descent: number
      if (phase === 'flare') {
        descent = clamp(
          TUNING.flareMinSink + TUNING.flareSinkGain * clearance,
          TUNING.flareMinSink, TUNING.flareMaxSink,
        )
        controls = airControls({
          course, bankLimit: TUNING.maxBankFinal, headingGain: TUNING.headingGain,
          vsDesired: -descent, targetSpeed: TUNING.finalSpeed,
          state, heading, bank, gamma, turnBank, throttle: flight.throttle,
        })
      } else {
        const profileSink = Math.max(0, speed) * TUNING.glideSlope / Math.sqrt(1 + TUNING.glideSlope ** 2)
        const correction = clamp((profileY - y) * TUNING.altGainGlide, -2.5, 2.0)
        let vsDesired = -profileSink + correction
        if (!onRunway) {
          const floorY = field.surface(x, z) + 12
          if (y < floorY) vsDesired = Math.max(vsDesired, (floorY - y) * 1.2)
        }
        vsDesired = clamp(vsDesired, -5, 2.5)
        controls = airControls({
          course, bankLimit: TUNING.maxBankFinal, headingGain: TUNING.headingGain,
          vsDesired, targetSpeed: TUNING.finalSpeed,
          state, heading, bank, gamma, turnBank, throttle: flight.throttle,
        })
      }
    } else if (phase === 'go-around' || phase === 'aborted') {
      const targetAgl = phase === 'aborted' ? TUNING.abortHoldAgl : TUNING.holdAgl
      const targetY = Math.max(field.elevation + targetAgl, field.surface(x, z) + 50)
      const safeToTurn = clearance > 32
      const course = safeToTurn
        ? orbitCourse(x, z, field, g)
        : heading
      const bankLimit = safeToTurn
        ? (phase === 'aborted' ? TUNING.maxBankApproach : TUNING.maxBankGoAround)
        : TUNING.maxBankAbortLow
      const vsDesired = clamp(
        (targetY - y) * TUNING.altGainGoAround + (clearance < TUNING.goAroundClearance ? 1.5 : 0),
        -1.5, 5,
      )
      controls = airControls({
        course, bankLimit, headingGain: TUNING.headingGain,
        vsDesired, targetSpeed: TUNING.goAroundSpeed,
        state, heading, bank, gamma, turnBank, throttle: flight.throttle,
      })
    } else if (phase === 'hold') {
      const targetY = Math.max(field.elevation + TUNING.holdAgl, field.surface(x, z) + 45)
      const course = orbitCourse(x, z, field, g)
      const vsDesired = clamp((targetY - y) * TUNING.altGainApproach, -5, TUNING.maxClimb)
      controls = airControls({
        course, bankLimit: TUNING.maxBankApproach, headingGain: TUNING.headingGain,
        vsDesired, targetSpeed: TUNING.holdSpeed,
        state, heading, bank, gamma, turnBank, throttle: flight.throttle,
      })
    } else if (phase === 'approach') {
      const targetY = Math.max(g.entryProfileY, field.surface(x, z) + TUNING.terrainGuard)
      const course = orbitCourse(x, z, field, g)
      const vsDesired = clamp((targetY - y) * TUNING.altGainApproach, -TUNING.maxSinkApproach, TUNING.maxClimb)
      controls = airControls({
        course, bankLimit: TUNING.maxBankApproach, headingGain: TUNING.headingGain,
        vsDesired, targetSpeed: TUNING.approachSpeed,
        state, heading, bank, gamma, turnBank, throttle: flight.throttle,
      })
    } else {
      const targetY = Math.max(g.entryProfileY, field.surface(x, z) + TUNING.terrainGuard)
      const course = Math.atan2(entryDx, -entryDz)
      const vsDesired = clamp((targetY - y) * TUNING.altGainNav, -TUNING.maxSinkNav, TUNING.maxClimb)
      controls = airControls({
        course, bankLimit: TUNING.maxBankNav, headingGain: TUNING.headingGain,
        vsDesired, targetSpeed: TUNING.navSpeed,
        state, heading, bank, gamma, turnBank, throttle: flight.throttle,
      })
    }

    return decision(controls, runway.occupied)
  }

  function groundStep(
    flight: LandingObservation, field: LandingFieldGeometry, state: FlightState,
    x: number, heading: number, speed: number, runwayBlocked: boolean,
  ): WingmanLandingDecision {
    if (flight.phase === 'Parked' && speed === 0) phase = 'parked'
    else phase = 'rollout'
    if (!geometry && direction) geometry = deriveGeometry(direction, field)
    if (!direction) {
      direction = chooseDirection(state, field)
      geometry = deriveGeometry(direction, field)
    }
    const g = geometry!
    let steer = 0
    if (speed > 0.2) {
      const crossTrack = x - field.centerX
      const desired = g.axisHeading + g.sign * clamp(
        TUNING.groundCrossGain * crossTrack, -TUNING.groundCrossLimit, TUNING.groundCrossLimit,
      )
      steer = clamp(wrap(desired - heading) * TUNING.steerGain, -1, 1)
    }
    const power = flight.throttle > 0 ? -1 : 0
    return decision({
      roll: steer,
      pitch: 0,
      power,
      brake: true,
      boost: false,
      fire: false,
    }, runwayBlocked)
  }

  return {
    get phase() { return phase },
    get goArounds() { return goArounds },
    get landingDirection() { return direction },
    step,
    cancel,
    reset,
  }
}

interface AirControlInputs {
  readonly course: number
  readonly bankLimit: number
  readonly headingGain: number
  readonly vsDesired: number
  readonly targetSpeed: number
  readonly state: FlightState
  readonly heading: number
  readonly bank: number
  readonly gamma: number
  readonly turnBank: number
  readonly throttle: number
}

function airControls(input: AirControlInputs): WingmanLandingControls {
  const { course, bankLimit, headingGain, vsDesired, targetSpeed, state,
    heading, bank, gamma, turnBank, throttle } = input
  const desiredBank = clamp(wrap(course - heading) * headingGain, -bankLimit, bankLimit)
  const roll = clamp(
    TUNING.bankGain * (desiredBank - bank) - TUNING.rollDamping * state.rollRate,
    -1, 1,
  )
  const desiredGamma = Math.asin(clamp(
    vsDesired / Math.max(state.speed, 1), -Math.sin(TUNING.maxGamma), Math.sin(TUNING.maxGamma),
  ))
  const pitch = clamp((desiredGamma - gamma) * TUNING.pitchGain * Math.cos(bank), -1, 1)

  const drag = 0.0028 * targetSpeed * targetSpeed * (1 + 0.18 * turnBank * turnBank)
  const feedForward = (drag + 9.81 * Math.sin(desiredGamma)) / 7
  const desiredThrottle = clamp(
    feedForward - TUNING.speedGain * (state.speed - targetSpeed),
    0, 1,
  )
  const power = clamp((desiredThrottle - throttle) * TUNING.powerGain, -1, 1)
  return {
    roll,
    pitch,
    power,
    brake: false,
    boost: false,
    fire: false,
  }
}

function maneuverCourse(
  x: number, z: number, centerX: number, centerZ: number, orbitDirection: 1 | -1,
): number {
  const rx = x - centerX
  const rz = z - centerZ
  const distance = Math.hypot(rx, rz)
  if (distance < 1e-3) return orbitDirection > 0 ? 0 : Math.PI
  const tx = orbitDirection > 0 ? -rz / distance : rz / distance
  const tz = orbitDirection > 0 ? rx / distance : -rx / distance
  const radial = clamp(
    (TUNING.orbitRadius - distance) * TUNING.orbitRadialGain,
    -TUNING.orbitRadialLimit, TUNING.orbitRadialLimit,
  )
  const vx = tx + radial * (rx / distance)
  const vz = tz + radial * (rz / distance)
  return Math.atan2(vx, -vz)
}






