import { Vector3 } from 'three'
import { STEP_SECONDS, type FlightState } from '../physics/flight'
import type { Phase as FlightPhase, Landing } from '../flight/ground'
import { station, type Layout } from './formation'

export type DepartureDirection = 'north' | 'south'

export type WingmanDeparturePhase =
  | 'taxi'
  | 'hold'
  | 'lineup'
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
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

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
  /** Actual runway/final traffic, without the grounded-lead launch hold. */
  readonly taxiRunway?: RunwayOccupancy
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

const TUNING = {
  corridorOffset: 37,
  holdShortOffset: 10,
  lineupInset: 50,
  holdShortInset: 25,
  taxiSpeed: 6,
  taxiCornerSpeed: 2.5,
  taxiTurnGain: 2.5,
  taxiPowerGain: 4,
  taxiWaypointRadius: 3.5,
  taxiHoldRadius: 2.5,
  lineupApproachSpeed: 5,
  rotateSpeed: 24,
  groundSteerGain: 2.5,
  groundCrossGain: 0.006,
  groundCrossLimit: 0.25,
  joinStartAgl: 55,
  climbTargetAgl: 65,
  climbSpeed: 36,
  climbAltGain: 0.25,
  joinSpeedMin: 25,
  joinSpeedMax: 45,
  joinPositionGain: 0.28,
  joinSpeedGain: 0.14,
  joinAltGain: 0.28,
  joinAltRateDamping: 0.22,
  joinMaxClimb: 4.5,
  joinMaxSink: 5,
  maxBankClimb: 0.35,
  maxBankJoin: 0.65,
  maxBankAbort: 0.40,
  headingGain: 2.6,
  bankGain: 2.0,
  rollDamping: 0.25,
  pitchGain: 2.8,
  powerGain: 8,
  speedGain: 0.06,
  maxGamma: 0.45,
  formationError: 12,
  joinExitError: 26,
  abortAgl: 85,
  abortSpeed: 30,
} as const

interface DepartureGeometry {
  readonly direction: DepartureDirection
  readonly axisHeading: number
  readonly zSign: -1 | 1
  readonly holdShortZ: number
  readonly holdShortX: number
  readonly corridorX: number
}

interface Waypoint {
  readonly x: number
  readonly z: number
}

function isOnRunway(field: DepartureFieldGeometry, x: number, z: number) {
  const b = field.runwayBounds
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ
}

export function createWingmanDepartureController(options: WingmanDepartureOptions = {}): WingmanDepartureController {
  const holdLimitSeconds = options.holdLimitSeconds ?? 60
  const layout: Layout = options.layout ? { ...options.layout } : { shape: 'v', spacing: 60 }
  let phase: WingmanDeparturePhase = 'hold'
  let direction: DepartureDirection | null = null
  let geometry: DepartureGeometry | null = null
  let initialized = false
  let cancelled = false
  let blockedSeconds = 0
  let waypoints: Waypoint[] = []
  let waypointIndex = 0
  let gateIndex: number | null = null
  let joinedFlag = false
  let previousStation: Vector3 | null = null
  let previousStationVelocity: Vector3 | null = null
  let previousStationY: number | null = null

  function reset() {
    phase = 'hold'
    direction = null
    geometry = null
    initialized = false
    cancelled = false
    blockedSeconds = 0
    waypoints = []
    waypointIndex = 0
    gateIndex = null
    joinedFlag = false
    previousStation = null
    previousStationVelocity = null
    previousStationY = null
  }

  function cancel() {
    cancelled = true
    phase = 'aborted'
    joinedFlag = false
  }

  function initialize(field: DepartureFieldGeometry, state: FlightState, grounded: boolean, heading: number) {
    const b = field.runwayBounds
    const onRunway = isOnRunway(field, state.position.x, state.position.z)
    let chosen: DepartureDirection
    if (!grounded || onRunway) {
      chosen = Math.abs(wrap(heading)) <= Math.PI / 2 ? 'north' : 'south'
    } else {
      const northLineup = b.maxZ - TUNING.lineupInset
      const southLineup = b.minZ + TUNING.lineupInset
      chosen = Math.abs(state.position.z - northLineup) <= Math.abs(state.position.z - southLineup)
        ? 'north' : 'south'
    }
    direction = chosen
    const axisHeading = chosen === 'north' ? 0 : Math.PI
    const zSign = chosen === 'north' ? -1 : 1
    const holdShortZ = chosen === 'north' ? b.maxZ - TUNING.holdShortInset : b.minZ + TUNING.holdShortInset
    const holdShortX = b.maxX + TUNING.holdShortOffset
    const corridorX = b.maxX + TUNING.corridorOffset
    geometry = { direction: chosen, axisHeading, zSign, holdShortZ, holdShortX, corridorX }
    if (!onRunway && grounded) {
      waypoints = []
      gateIndex = null
      const westApron = state.position.x < b.minX
      if (westApron) {
        // West-apron relaunch: taxi to a hold point clear of the runway edge,
        // wait there for actual runway traffic, then cross and join the east
        // corridor before the normal hold-short and lineup sequence.
        const westHoldX = Math.min(state.position.x, b.minX - 10)
        waypoints.push({ x: westHoldX, z: state.position.z })
        gateIndex = 0
        waypoints.push({ x: corridorX, z: state.position.z })
        waypoints.push({ x: corridorX, z: holdShortZ })
        waypoints.push({ x: holdShortX, z: holdShortZ })
      } else {
        if (Math.abs(state.position.x - corridorX) > 0.75) {
          waypoints.push({ x: corridorX, z: state.position.z })
        }
        waypoints.push({ x: corridorX, z: holdShortZ })
        waypoints.push({ x: holdShortX, z: holdShortZ })
      }
      waypointIndex = 0
      phase = 'taxi'
    } else if (grounded) {
      phase = 'hold'
    } else {
      phase = 'climb'
    }
    initialized = true
  }

  function decision(
    controls: WingmanDepartureControls,
    runwayBlocked: boolean,
    stationError: number | null,
  ): WingmanDepartureDecision {
    return {
      controls,
      phase,
      departureDirection: direction,
      runwayBlocked,
      stationError,
      joined: joinedFlag && phase === 'formation',
    }
  }

  function holdControls(
    field: DepartureFieldGeometry,
    state: FlightState,
    throttle: number,
    heading: number,
  ): WingmanDepartureControls {
    let roll = 0
    if (geometry && isOnRunway(field, state.position.x, state.position.z) && state.speed > 0.2) {
      const crossTrack = state.position.x - field.centerX
      const desired = geometry.axisHeading + geometry.zSign *
        clamp(TUNING.groundCrossGain * crossTrack, -TUNING.groundCrossLimit, TUNING.groundCrossLimit)
      roll = clamp(wrap(desired - heading) * TUNING.groundSteerGain, -1, 1)
    }
    return {
      roll,
      pitch: 0,
      power: throttle > 0 ? -1 : 0,
      brake: true,
      boost: false,
      fire: false,
    }
  }

  function driveHeading(
    state: FlightState,
    throttle: number,
    heading: number,
    desiredHeading: number,
    desiredSpeed: number,
  ): WingmanDepartureControls {
    const error = wrap(desiredHeading - heading)
    const steer = clamp(error * TUNING.taxiTurnGain, -1, 1)
    const brake = state.speed > desiredSpeed + 1.5
    const feedForward = (1 + 0.003 * desiredSpeed * desiredSpeed + 0.45 * (desiredSpeed - state.speed)) / 7
    const desiredThrottle = clamp(feedForward, 0, 0.55)
    const power = brake ? -1 : clamp((desiredThrottle - throttle) * TUNING.taxiPowerGain, -1, 1)
    return { roll: steer, pitch: 0, power, brake, boost: false, fire: false }
  }

  function taxiToward(
    field: DepartureFieldGeometry,
    state: FlightState,
    throttle: number,
    heading: number,
    targetX: number,
    targetZ: number,
    stop: boolean,
    maxSpeed: number,
  ): WingmanDepartureControls {
    const dx = targetX - state.position.x
    const dz = targetZ - state.position.z
    const distance = Math.hypot(dx, dz)
    if (stop && distance <= TUNING.taxiHoldRadius) {
      return holdControls(field, state, throttle, heading)
    }
    if (distance < 0.2) return holdControls(field, state, throttle, heading)
    const desiredHeading = Math.atan2(dx, -dz)
    const error = wrap(desiredHeading - heading)
    const turning = Math.abs(error) > 0.4
    let desiredSpeed = turning ? TUNING.taxiCornerSpeed : maxSpeed
    if (distance < 10) desiredSpeed = Math.min(desiredSpeed, Math.max(1.6, distance * 0.45))
    if (stop && distance < 5) desiredSpeed = Math.min(desiredSpeed, Math.max(1.0, distance * 0.45))
    if (stop && distance < 2.8 && state.speed < 1.2) {
      return holdControls(field, state, throttle, heading)
    }
    return driveHeading(state, throttle, heading, desiredHeading, desiredSpeed)
  }

  function takeoffControls(
    field: DepartureFieldGeometry,
    state: FlightState,
    heading: number,
  ): WingmanDepartureControls {
    const g = geometry!
    const crossTrack = state.position.x - field.centerX
    const desired = g.axisHeading + g.zSign *
      clamp(TUNING.groundCrossGain * crossTrack, -TUNING.groundCrossLimit, TUNING.groundCrossLimit)
    const roll = clamp(wrap(desired - heading) * TUNING.groundSteerGain, -1, 1)
    const pitch = state.speed >= TUNING.rotateSpeed ? 0.55 : 0
    return { roll, pitch, power: 1, brake: false, boost: false, fire: false }
  }

  function climbControls(
    field: DepartureFieldGeometry,
    state: FlightState,
    throttle: number,
    heading: number,
    bank: number,
    gamma: number,
    turnBank: number,
  ): WingmanDepartureControls {
    const g = geometry!
    const x = state.position.x
    const y = state.position.y
    const z = state.position.z
    const targetY = Math.max(field.surface(x, z) + TUNING.climbTargetAgl, field.elevation + TUNING.climbTargetAgl)
    const vsDesired = clamp((targetY - y) * TUNING.climbAltGain, -2, TUNING.joinMaxClimb)
    return airControls({
      course: g.axisHeading,
      bankLimit: TUNING.maxBankClimb,
      vsDesired,
      targetSpeed: TUNING.climbSpeed,
      state,
      heading,
      bank,
      gamma,
      turnBank,
      throttle,
    })
  }

  function joinControls(
    state: FlightState,
    throttle: number,
    heading: number,
    bank: number,
    gamma: number,
    turnBank: number,
    lead: FlightState,
    stationPoint: Vector3,
  ): WingmanDepartureControls {
    const noseLead = new Vector3(0, 0, -1).applyQuaternion(lead.orientation)
    const leadVelocity = noseLead.multiplyScalar(lead.speed)
    let stationVelocity = leadVelocity
    if (previousStation) {
      const measured = stationPoint.clone().sub(previousStation).divideScalar(STEP_SECONDS)
      if (measured.length() < 80) stationVelocity = measured
    }
    previousStation = stationPoint.clone()
    let bankFeedForward = 0
    if (previousStationVelocity) {
      const acceleration = stationVelocity.clone().sub(previousStationVelocity).divideScalar(STEP_SECONDS)
      const vx = stationVelocity.x
      const vz = stationVelocity.z
      const speedSq = vx * vx + vz * vz
      if (speedSq > 4 && acceleration.length() < 40) {
        const turnRate = (vx * acceleration.z - vz * acceleration.x) / speedSq
        bankFeedForward = clamp(1.16 * turnRate * state.speed / 9.81, -0.5, 0.5)
      }
    }
    previousStationVelocity = stationVelocity.clone()
    const error = stationPoint.clone().sub(state.position)
    const horizontalError = new Vector3(error.x, 0, error.z)
    const desiredHorizontal = new Vector3(stationVelocity.x, 0, stationVelocity.z)
      .addScaledVector(horizontalError, TUNING.joinPositionGain)
    const horizontalSpeed = desiredHorizontal.length()
    const course = horizontalSpeed > 0.01
      ? Math.atan2(desiredHorizontal.x, -desiredHorizontal.z)
      : Math.atan2(new Vector3(0, 0, -1).applyQuaternion(state.orientation).x,
        -new Vector3(0, 0, -1).applyQuaternion(state.orientation).z)
    const stationHorizontal = new Vector3(stationVelocity.x, 0, stationVelocity.z)
    const stationForward = stationHorizontal.lengthSq() > 0.01
      ? stationHorizontal.normalize()
      : new Vector3(0, 0, -1).applyQuaternion(lead.orientation).setY(0).normalize()
    const alongError = horizontalError.dot(stationForward)
    const stationSpeed = Math.hypot(stationVelocity.x, stationVelocity.z)
    const feedForwardSpeed = stationSpeed > 5 ? stationSpeed : lead.speed
    let targetSpeed = clamp(
      feedForwardSpeed + alongError * TUNING.joinSpeedGain,
      TUNING.joinSpeedMin,
      TUNING.joinSpeedMax,
    )
    const courseError = Math.abs(wrap(course - heading))
    const turnPenalty = clamp((courseError - 0.35) / 0.9, 0, 1)
    targetSpeed -= turnPenalty * Math.max(0, targetSpeed - TUNING.joinSpeedMin)
    const verticalSpeed = Math.sin(gamma) * state.speed
    const stationVerticalSpeed = previousStationY === null
      ? 0 : clamp((stationPoint.y - previousStationY) / STEP_SECONDS, -4, 4)
    previousStationY = stationPoint.y
    const vsDesired = clamp(
      stationVerticalSpeed + error.y * TUNING.joinAltGain -
        (verticalSpeed - stationVerticalSpeed) * TUNING.joinAltRateDamping,
      -TUNING.joinMaxSink, TUNING.joinMaxClimb,
    )
    return airControls({
      course,
      bankLimit: TUNING.maxBankJoin,
      bankFeedForward,
      vsDesired,
      targetSpeed,
      state,
      heading,
      bank,
      gamma,
      turnBank,
      throttle,
    })
  }

  function abortedControls(
    field: DepartureFieldGeometry,
    state: FlightState,
    grounded: boolean,
    throttle: number,
    heading: number,
    bank: number,
    gamma: number,
    turnBank: number,
  ): WingmanDepartureControls {
    if (grounded) return holdControls(field, state, throttle, heading)
    const x = state.position.x
    const y = state.position.y
    const z = state.position.z
    const targetY = Math.max(field.surface(x, z) + TUNING.abortAgl, field.elevation + TUNING.abortAgl)
    const vsDesired = clamp((targetY - y) * 0.28, -2, TUNING.joinMaxClimb)
    return airControls({
      course: heading,
      bankLimit: TUNING.maxBankAbort,
      vsDesired,
      targetSpeed: TUNING.abortSpeed,
      state,
      heading,
      bank,
      gamma,
      turnBank,
      throttle,
    })
  }

  function step(input: DepartureStepInput): WingmanDepartureDecision {
    const { flight, field, runway } = input
    const taxiRunway = input.taxiRunway ?? runway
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
    const lead = flight.lead
    const stationPoint = lead ? station(lead, 1, layout) : null
    const stationError = stationPoint ? stationPoint.distanceTo(state.position) : null

    if (!initialized) initialize(field, state, flight.grounded, heading)
    if (cancelled) phase = 'aborted'

    const grounded = flight.grounded
    const onRunwayNow = isOnRunway(field, x, z)
    if (!grounded && (phase === 'taxi' || phase === 'hold' || phase === 'lineup' || phase === 'takeoff')) {
      phase = 'climb'
    }
    if (grounded && (phase === 'climb' || phase === 'join' || phase === 'formation')) {
      phase = 'aborted'
    }

    if (phase !== 'aborted') {
      if (phase === 'hold' && runway.occupied) {
        blockedSeconds += STEP_SECONDS
        if (blockedSeconds >= holdLimitSeconds) phase = 'aborted'
      } else if (!runway.occupied) {
        blockedSeconds = 0
      }
    }

    let controls: WingmanDepartureControls | null = null

    if (phase === 'aborted') {
      controls = abortedControls(field, state, grounded, flight.throttle, heading, bank, gamma, turnBank)
    } else if (phase === 'taxi') {
      const target = waypoints[waypointIndex]
      if (!target) {
        phase = 'hold'
        controls = holdControls(field, state, flight.throttle, heading)
      } else {
        const distance = Math.hypot(target.x - x, target.z - z)
        const finalWaypoint = waypointIndex === waypoints.length - 1
        if (gateIndex === waypointIndex && taxiRunway.occupied) {
          // Wait clear of the runway before crossing; keep braking at the gate.
          controls = taxiToward(
            field, state, flight.throttle, heading, target.x, target.z, true, TUNING.taxiCornerSpeed,
          )
        } else {
          if (!finalWaypoint && distance < TUNING.taxiWaypointRadius) {
            waypointIndex++
          }
          if (finalWaypoint && distance < TUNING.taxiWaypointRadius) {
            controls = holdControls(field, state, flight.throttle, heading)
            if (speed < 0.35) phase = 'hold'
          } else {
            const active = waypoints[waypointIndex]!
            const activeFinal = waypointIndex === waypoints.length - 1
            const maxSpeed = activeFinal && Math.hypot(active.x - x, active.z - z) < 10
              ? TUNING.taxiCornerSpeed : TUNING.taxiSpeed
            controls = taxiToward(field, state, flight.throttle, heading, active.x, active.z, activeFinal, maxSpeed)
            if (activeFinal && Math.hypot(active.x - x, active.z - z) < TUNING.taxiHoldRadius && speed < 0.5) {
              phase = 'hold'
            }
          }
        }
      }
    }

    if (!controls && phase === 'hold') {
      if (!runway.occupied) {
        if (onRunwayNow && Math.abs(wrap(heading - geometry!.axisHeading)) < 0.2) {
          phase = 'takeoff'
        } else if (speed < 0.4) {
          // Traffic may have interrupted lineup after crossing the runway edge.
          phase = 'lineup'
        }
      }
      if (phase === 'hold') controls = holdControls(field, state, flight.throttle, heading)
    }

    if (!controls && phase === 'lineup') {
      if (runway.occupied) {
        phase = 'hold'
        controls = holdControls(field, state, flight.throttle, heading)
      } else {
        const g = geometry!
        const crossTrack = x - field.centerX
        const headingError = Math.abs(wrap(heading - g.axisHeading))
        if (onRunwayNow && Math.abs(crossTrack) < 6 && headingError < 0.12) {
          phase = 'takeoff'
        } else if (Math.abs(crossTrack) > 8) {
          const dx = field.centerX - x
          const dz = g.holdShortZ - z
          const approachHeading = Math.atan2(dx, -dz)
          const approachError = Math.abs(wrap(approachHeading - heading))
          const desiredSpeed = approachError > 0.4 ? TUNING.taxiCornerSpeed : TUNING.lineupApproachSpeed
          controls = driveHeading(state, flight.throttle, heading, approachHeading, desiredSpeed)
        } else {
          const desired = g.axisHeading + g.zSign *
            clamp(TUNING.groundCrossGain * crossTrack, -TUNING.groundCrossLimit, TUNING.groundCrossLimit)
          const alignError = Math.abs(wrap(desired - heading))
          const desiredSpeed = alignError > 0.4 ? TUNING.taxiCornerSpeed : 4.5
          controls = driveHeading(state, flight.throttle, heading, desired, desiredSpeed)
        }
      }
    }

    if (!controls && phase === 'takeoff') {
      if (runway.occupied && speed < 20) {
        phase = 'hold'
        controls = holdControls(field, state, flight.throttle, heading)
      } else {
        controls = takeoffControls(field, state, heading)
      }
    }

    if (!controls && phase === 'climb') {
      if (lead && clearance >= TUNING.joinStartAgl && speed >= 26) {
        phase = 'join'
      } else {
        controls = climbControls(field, state, flight.throttle, heading, bank, gamma, turnBank)
      }
    }

    if (!controls && (phase === 'join' || phase === 'formation')) {
      if (stationError !== null) {
        if (phase === 'join' && stationError <= TUNING.formationError) phase = 'formation'
        else if (phase === 'formation' && stationError > TUNING.joinExitError) phase = 'join'
      }
      joinedFlag = phase === 'formation'
      if (lead && stationPoint) {
        controls = joinControls(
          state, flight.throttle, heading, bank, gamma, turnBank, lead, stationPoint,
        )
      } else {
        phase = 'climb'
        joinedFlag = false
        controls = climbControls(field, state, flight.throttle, heading, bank, gamma, turnBank)
      }
    }

    if (!controls) controls = holdControls(field, state, flight.throttle, heading)
    return decision(controls, runway.occupied, stationError)
  }

  return {
    get phase() { return phase },
    get departureDirection() { return direction },
    get joined() { return joinedFlag },
    step,
    cancel,
    reset,
  }
}

interface AirControlInputs {
  readonly course: number
  readonly bankLimit: number
  readonly bankFeedForward?: number
  readonly vsDesired: number
  readonly targetSpeed: number
  readonly state: FlightState
  readonly heading: number
  readonly bank: number
  readonly gamma: number
  readonly turnBank: number
  readonly throttle: number
}

function airControls(input: AirControlInputs): WingmanDepartureControls {
  const {
    course, bankLimit, bankFeedForward = 0, vsDesired, targetSpeed, state,
    heading, bank, gamma, turnBank, throttle,
  } = input
  const desiredBank = clamp(
    bankFeedForward + wrap(course - heading) * TUNING.headingGain,
    -bankLimit, bankLimit,
  )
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
