import { Quaternion, Vector3 } from 'three'
import { createSopwithCamel } from '../aircraft'
import { groundPose, readGear, type Gear } from '../flight/ground'
import { Flight } from '../flight/simulation'
import { createFlightState, STEP_SECONDS, type FlightState } from '../physics/flight'
import { sampleTerrainNormal } from '../world/terrain'
import { station } from './formation'
import {
  DEPARTURE_LEAD_LAYOUT,
  type DepartureScenario,
  type LeadProfile,
  type LeadScenario,
  type PlayerScenario,
} from './wingman-departure-manifest'
import { VERT_GALANT_FIELD, isOnRunway } from './wingman-landing-field'
import {
  departureRunwayOccupancy,
  type DepartureFieldGeometry,
  type WingmanDepartureController,
  type WingmanDepartureControls,
  type WingmanDeparturePhase,
} from './wingman-departure'

export { VERT_GALANT_FIELD, isOnRunway }

/** Acceptance limits fixed with the manifest before controller tuning. */
export const DEPARTURE_ACCEPTANCE = Object.freeze({
  timeoutSeconds: 180,
  joinErrorMeters: 20,
  joinHoldSeconds: 5,
  minSeparationMeters: 20,
  positiveClimbAglMeters: 30,
  positiveClimbSeconds: 20,
  minClimbRateMps: 1,
  minObstacleClearanceMeters: 10,
})

export interface GroundObstacle {
  readonly id: string
  readonly x: number
  readonly z: number
  readonly radius: number
}

/**
 * Approximate ground footprints of actual Vert Galant scenery from
 * src/world/airfield.ts, used only to measure clearance of real taxi paths.
 * Scenery has no collision model in Flight.tick; these circles are conservative.
 */
export const AIRFIELD_GROUND_OBSTACLES: readonly GroundObstacle[] = Object.freeze([
  { id: 'hangar-north', x: -96, z: -64, radius: 15 },
  { id: 'hangar-middle', x: -96, z: 0, radius: 15 },
  { id: 'hangar-south', x: -96, z: 64, radius: 15 },
  { id: 'operations-hut', x: -98, z: -104, radius: 7 },
  { id: 'tent-1', x: -112, z: 98, radius: 3.4 },
  { id: 'tent-2', x: -102, z: 108, radius: 3.4 },
  { id: 'tent-3', x: -116, z: 114, radius: 3.4 },
  { id: 'crates-1', x: -74, z: -44, radius: 3.5 },
  { id: 'crates-2', x: -73, z: 18, radius: 3.5 },
  { id: 'crates-3', x: -76, z: 48, radius: 3.5 },
  { id: 'crates-4', x: -82, z: -88, radius: 3.5 },
  { id: 'lewis-aa-pit', x: 62, z: -180, radius: 4.32 },
  { id: 'windsock-mast', x: -58, z: -96, radius: 0.3 },
])

let cachedGear: Gear | undefined

/** Actual production Camel landing gear anchors. */
export function trialGear(): Gear {
  if (!cachedGear) {
    const plane = createSopwithCamel({ detailLevel: 'low' })
    cachedGear = readGear(plane)
    plane.dispose()
  }
  return cachedGear
}

const headingQuaternion = (headingRad: number) =>
  new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -headingRad)

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

export function initialWingmanFlight(
  start: DepartureScenario['start'],
  gear: Gear = trialGear(),
  field: DepartureFieldGeometry = VERT_GALANT_FIELD,
): Flight {
  const flight = new Flight(gear, 'ground')
  const headingRad = start.headingDeg * Math.PI / 180
  const state = groundPose(new Vector3(start.x, field.surface(start.x, start.z), start.z), 0, -headingRad, gear)
  flight.state = flight.previous = state
  flight.phase = 'Parked'
  flight.throttle = 0
  flight.landing = undefined
  flight.fly()
  return flight
}

export function initialLeadFlight(
  lead: LeadScenario,
  gear: Gear = trialGear(),
  field: DepartureFieldGeometry = VERT_GALANT_FIELD,
): Flight {
  const flight = new Flight(gear)
  const state = createFlightState(lead.speed)
  state.position.set(lead.x, field.surface(lead.x, lead.z) + lead.altitudeAgl, lead.z)
  state.orientation.copy(headingQuaternion(lead.headingDeg * Math.PI / 180))
  flight.state = flight.previous = state
  flight.throttle = lead.throttle
  flight.phase = 'Airborne'
  flight.landing = undefined
  flight.fly()
  return flight
}

export function initialPlayerFlight(
  player: PlayerScenario,
  gear: Gear = trialGear(),
  field: DepartureFieldGeometry = VERT_GALANT_FIELD,
): Flight {
  const flight = new Flight(gear, 'ground')
  const headingRad = player.headingDeg * Math.PI / 180
  const state = groundPose(new Vector3(player.x, field.surface(player.x, player.z), player.z), 0, -headingRad, gear)
  flight.state = flight.previous = state
  flight.phase = 'Parked'
  flight.throttle = 0
  flight.landing = undefined
  flight.fly()
  return flight
}

export interface RunwayRuleContext {
  readonly timeSeconds: number
  readonly tick: number
  readonly flight: Flight
  readonly phase: WingmanDeparturePhase
}

export type RunwayOccupancyRule = (context: RunwayRuleContext) => boolean

export interface TraceSample {
  readonly timeSeconds: number
  readonly phase: WingmanDeparturePhase
  readonly x: number
  readonly y: number
  readonly z: number
  readonly clearance: number
  readonly speed: number
  readonly throttle: number
  readonly stationError: number | null
  readonly station: readonly [number, number, number] | null
  readonly lead: readonly [number, number, number]
  readonly runwayBlocked: boolean
  readonly grounded: boolean
}

export type DepartureIssue =
  | 'crash'
  | 'unsafe-separation'
  | 'blocked-launch'
  | 'runway-incursion'
  | 'obstacle-clearance'
  | 'weak-climb'
  | 'timeout'

export interface DepartureResult {
  readonly scenarioId: string
  readonly outcome: 'joined' | DepartureIssue
  readonly passed: boolean
  readonly issues: readonly DepartureIssue[]
  readonly joined: boolean
  readonly elapsedSeconds: number
  readonly joinSeconds: number | null
  readonly stableJoinSeconds: number | null
  readonly liftoffSeconds: number | null
  readonly maxClimbRate: number
  readonly maxAltitudeAgl: number
  readonly joinAltitudeAgl: number | null
  readonly stationErrorAtJoin: number | null
  readonly finalStationError: number | null
  readonly maxStationErrorDuringHold: number | null
  readonly minSeparationLead: number
  readonly minSeparationPlayer: number | null
  readonly minClearance: number
  readonly minGroundObstacleClearance: number | null
  readonly maxGroundTerrainTiltDeg: number
  readonly maxBlockedRunwaySpeed: number
  readonly maxBlockedRunwayThrottle: number
  readonly blockedLaunch: boolean
  readonly runwayIncursions: number
  readonly playerCrashed: boolean
  readonly failure: string | null
  readonly phasesVisited: readonly WingmanDeparturePhase[]
  readonly lastControllerPhase: WingmanDeparturePhase
  readonly finalFlightPhase: string
  readonly finalPosition: readonly [number, number, number]
  readonly finalSpeed: number
  readonly finalThrottle: number
  readonly departureDirection: string | null
  readonly replayDigest: string
  readonly renderFrames: number
  readonly trace?: readonly TraceSample[]
}

export interface DepartureTrialOptions {
  readonly controller: WingmanDepartureController
  readonly gear?: Gear
  readonly field?: DepartureFieldGeometry
  readonly maxSeconds?: number
  /** Calls controller.cancel() once when this simulation time is reached. */
  readonly cancelAtSeconds?: number
  /** Extra synthetic blockage OR-ed with live player runway occupancy. */
  readonly runwayOccupied?: boolean | RunwayOccupancyRule
  /** Render sampling cadence only; physics and controller always advance at 60 Hz. */
  readonly renderCadenceHz?: number
  readonly trace?: boolean
}

function validateControls(controls: WingmanDepartureControls) {
  for (const [name, value] of [
    ['roll', controls.roll], ['pitch', controls.pitch], ['power', controls.power],
  ] as const) {
    if (!Number.isFinite(value) || value < -1 || value > 1) {
      throw new RangeError(`Invalid ${name} control: ${value}`)
    }
  }
  if (controls.boost !== false || controls.fire !== false) {
    throw new RangeError('Departure controller may not boost or fire')
  }
  if (typeof controls.brake !== 'boolean') throw new RangeError('Invalid brake control')
}

function mix(hash: number, value: number) {
  return Math.imul(hash ^ (Math.round(value * 1e6) | 0), 16777619) >>> 0
}

function mixText(hash: number, value: string) {
  let next = hash
  for (let i = 0; i < value.length; i++) next = Math.imul(next ^ value.charCodeAt(i), 16777619) >>> 0
  return next
}

type SimpleControls = WingmanDepartureControls

function idleBrake(throttle: number): SimpleControls {
  return { roll: 0, pitch: 0, power: throttle > 0 ? -1 : 0, brake: true, boost: false, fire: false }
}

function autopilotControls(
  state: FlightState,
  throttle: number,
  desiredHeading: number,
  targetY: number,
  targetSpeed: number,
  maxBank = 0.26,
): SimpleControls {
  const nose = new Vector3(0, 0, -1).applyQuaternion(state.orientation)
  const right = new Vector3(1, 0, 0).applyQuaternion(state.orientation)
  const up = new Vector3(0, 1, 0).applyQuaternion(state.orientation)
  const heading = Math.atan2(nose.x, -nose.z)
  const bank = Math.atan2(-right.y, up.y)
  const gamma = Math.asin(clamp(nose.y, -1, 1))
  const turnBank = -right.y * up.y / (up.y * up.y + 0.16)
  const desiredBank = clamp(wrap(desiredHeading - heading) * 1.5, -maxBank, maxBank)
  const roll = clamp(2.0 * (desiredBank - bank) - 0.18 * state.rollRate, -1, 1)
  const vsDesired = clamp((targetY - state.position.y) * 0.18, -3, 4)
  const desiredGamma = Math.asin(clamp(vsDesired / Math.max(state.speed, 1), -0.35, 0.35))
  const pitch = clamp((desiredGamma - gamma) * 2.2, -0.7, 0.7)
  const drag = 0.0028 * targetSpeed * targetSpeed * (1 + 0.18 * turnBank * turnBank)
  const feedForward = (drag + 9.81 * Math.sin(desiredGamma)) / 7
  const desiredThrottle = clamp(feedForward - 0.08 * (state.speed - targetSpeed), 0, 1)
  const power = clamp((desiredThrottle - throttle) * 6, -1, 1)
  return { roll, pitch, power, brake: false, boost: false, fire: false }
}

function createLeadPilot(
  plan: LeadScenario,
  gear: Gear,
  field: DepartureFieldGeometry,
) {
  const flight = initialLeadFlight(plan, gear, field)
  const initialHeading = plan.headingDeg * Math.PI / 180
  const turnRate = plan.turnRateDegPerSec * Math.PI / 180
  const step = (timeSeconds: number) => {
    const s = flight.state
    const desiredHeading = initialHeading + turnRate * Math.max(0, timeSeconds - plan.turnStartSeconds)
    const targetY = field.surface(s.position.x, s.position.z) + plan.altitudeAgl
    return autopilotControls(s, flight.throttle, desiredHeading, targetY, plan.speed)
  }
  return { flight, step }
}

type PlayerMode = 'wait' | 'roll' | 'brake' | 'clear-wait' | 'taxi' | 'clear-stop' | 'airborne'

function createPlayerPilot(
  plan: PlayerScenario,
  gear: Gear,
  field: DepartureFieldGeometry,
) {
  const flight = initialPlayerFlight(plan, gear, field)
  const initialHeading = plan.headingDeg * Math.PI / 180
  let mode: PlayerMode = 'wait'
  let liftoffTime: number | undefined
  let stoppedAt: number | undefined
  let abortAt: number | undefined

  const step = (timeSeconds: number): SimpleControls => {
    const state = flight.state
    if (mode === 'wait') {
      if (timeSeconds + 1e-9 >= plan.delaySeconds) {
        mode = plan.kind === 'abort-clear' ? 'roll' : 'roll'
        if (plan.kind === 'abort-clear') abortAt = plan.delaySeconds + (plan.abortAfterSeconds ?? 3)
      }
      return idleBrake(flight.throttle)
    }

    if (plan.kind === 'abort-clear') {
      if (mode === 'roll') {
        if (abortAt !== undefined && timeSeconds + 1e-9 >= abortAt) {
          mode = 'brake'
          return idleBrake(flight.throttle)
        }
        return { roll: 0, pitch: 0, power: 1, brake: false, boost: false, fire: false }
      }
      if (mode === 'brake') {
        if (flight.grounded && state.speed === 0) {
          stoppedAt ??= timeSeconds
          if (timeSeconds - stoppedAt >= 1) mode = 'clear-wait'
        }
        return idleBrake(flight.throttle)
      }
      if (mode === 'clear-wait') {
        if (stoppedAt !== undefined && timeSeconds - stoppedAt >= 1.8) mode = 'taxi'
        return idleBrake(flight.throttle)
      }
      if (mode === 'taxi') {
        if (state.position.x >= (plan.clearX ?? 64)) {
          mode = 'clear-stop'
          return idleBrake(flight.throttle)
        }
        const nose = new Vector3(0, 0, -1).applyQuaternion(state.orientation)
        const heading = Math.atan2(nose.x, -nose.z)
        const desiredHeading = Math.PI / 2
        const error = wrap(desiredHeading - heading)
        const turning = Math.abs(error) > 0.4
        const desiredSpeed = turning ? 2.2 : 4.5
        const steer = clamp(error * 1.8, -1, 1)
        const feedForward = (1 + 0.003 * desiredSpeed * desiredSpeed + 0.45 * (desiredSpeed - state.speed)) / 7
        const desiredThrottle = clamp(feedForward, 0, 0.5)
        const power = clamp((desiredThrottle - flight.throttle) * 5, -1, 1)
        const brake = state.speed > desiredSpeed + 1.5
        return { roll: steer, pitch: 0, power, brake, boost: false, fire: false }
      }
      if (mode === 'clear-stop') return idleBrake(flight.throttle)
    }

    if (flight.grounded) {
      if (mode !== 'roll') mode = 'roll'
      const pitch = state.speed >= 23 ? 0.45 : 0
      return { roll: 0, pitch, power: 1, brake: false, boost: false, fire: false }
    }

    if (liftoffTime === undefined) liftoffTime = timeSeconds
    const targetY = field.surface(state.position.x, state.position.z) + 45
    let desiredHeading = initialHeading
    if (timeSeconds - liftoffTime >= 3) {
      const rx = state.position.x - field.centerX
      const rz = state.position.z - field.centerZ
      const distance = Math.hypot(rx, rz) || 1
      const radius = 550
      const tx = -rz / distance
      const tz = rx / distance
      const radial = clamp((radius - distance) * 0.012, -0.5, 0.5)
      const vx = tx + radial * (rx / distance)
      const vz = tz + radial * (rz / distance)
      desiredHeading = Math.atan2(vx, -vz)
    }
    return autopilotControls(state, flight.throttle, desiredHeading, targetY, 32, 0.25)
  }
  return { flight, step }
}

function obstacleClearance(x: number, z: number) {
  let best = Infinity
  for (const obstacle of AIRFIELD_GROUND_OBSTACLES) {
    const distance = Math.hypot(x - obstacle.x, z - obstacle.z) - obstacle.radius
    if (distance < best) best = distance
  }
  return best
}

/**
 * Runs one deterministic departure trial against the real Flight.tick at
 * 60 Hz. The wingman, moving lead and optional player all use production Camel
 * physics. No wingman pose is written after initialization and render cadence
 * cannot affect physics.
 */
export function runDepartureTrial(
  scenario: DepartureScenario,
  options: DepartureTrialOptions,
): DepartureResult {
  const field = options.field ?? VERT_GALANT_FIELD
  const gear = options.gear ?? trialGear()
  const wingman = initialWingmanFlight(scenario.start, gear, field)
  const leadPilot = createLeadPilot(scenario.lead, gear, field)
  const lead = leadPilot.flight
  const playerPilot = scenario.player ? createPlayerPilot(scenario.player, gear, field) : undefined
  const player = playerPilot?.flight
  const controller = options.controller
  const maxSeconds = options.maxSeconds ?? DEPARTURE_ACCEPTANCE.timeoutSeconds
  const maxTicks = Math.round(maxSeconds / STEP_SECONDS)
  const renderHz = options.renderCadenceHz ?? 60
  const frameSeconds = 1 / renderHz
  const holdTicksRequired = Math.round(DEPARTURE_ACCEPTANCE.joinHoldSeconds / STEP_SECONDS)

  let renderAccumulator = 0
  let renderFrames = 0
  let digest = 2166136261
  let cancelled = false
  let joined = false
  let joinSeconds: number | null = null
  let stableJoinSeconds: number | null = null
  let stationErrorAtJoin: number | null = null
  let maxStationErrorDuringHold: number | null = null
  let holdTicks = 0
  let holdPeakError = 0
  let liftoffSeconds: number | null = null
  let climbReachedAt: number | null = null
  let maxClimbRate = 0
  let maxAltitudeAgl = 0
  let joinAltitudeAgl: number | null = null
  let minClearance = Infinity
  let minSeparationLead = Infinity
  let minSeparationPlayer: number | null = null
  let minGroundObstacleClearance: number | null = null
  let maxGroundTerrainTiltDeg = 0
  let maxBlockedRunwaySpeed = 0
  let maxBlockedRunwayThrottle = 0
  let blockedLaunch = false
  let runwayIncursions = 0
  let crashed = false
  let playerCrashed = false
  let elapsedSeconds = 0
  let nextTraceSecond = 0
  let previousPhase: WingmanDeparturePhase | undefined
  let lastPhase: WingmanDeparturePhase = controller.phase
  let finalStationError: number | null = null
  const phases = new Set<WingmanDeparturePhase>([controller.phase])
  const trace: TraceSample[] = []
  let wasOnRunway = isOnRunway(field, wingman.state.position.x, wingman.state.position.z)
  const leadLayout = { ...DEPARTURE_LEAD_LAYOUT }

  for (let tick = 0; tick < maxTicks; tick++) {
    const timeSeconds = tick * STEP_SECONDS
    if (!cancelled && options.cancelAtSeconds !== undefined &&
      timeSeconds + 1e-9 >= options.cancelAtSeconds) {
      cancelled = true
      controller.cancel()
    }

    const leadControls = leadPilot.step(timeSeconds)
    const playerControls = playerPilot?.step(timeSeconds)

    let liveOccupancy = { occupied: false } as { occupied: boolean; reason?: string }
    if (player) {
      liveOccupancy = departureRunwayOccupancy(field, [{
        id: 'player',
        state: player.state,
        grounded: player.grounded,
        destroyed: player.phase === 'Crashed',
      }], 'wingman')
    }
    const override = typeof options.runwayOccupied === 'boolean'
      ? options.runwayOccupied
      : options.runwayOccupied
        ? options.runwayOccupied({ timeSeconds, tick, flight: wingman, phase: controller.phase })
        : false
    const runway = override
      ? { occupied: true, reason: liveOccupancy.reason ?? 'blocked' }
      : liveOccupancy

    const decision = controller.step({
      flight: {
        state: wingman.state,
        throttle: wingman.throttle,
        phase: wingman.phase,
        grounded: wingman.grounded,
        landing: wingman.landing,
        lead: lead.state,
      },
      field,
      runway,
    })
    validateControls(decision.controls)
    lastPhase = decision.phase
    phases.add(decision.phase)

    const wasGrounded = wingman.grounded
    const blockedOnRunway = runway.occupied && wasGrounded && wasOnRunway
    if (blockedOnRunway && decision.controls.power > 1e-9) blockedLaunch = true

    lead.tick(leadControls)
    if (player && playerControls) player.tick(playerControls)
    wingman.tick({ ...decision.controls })

    const currentTime = (tick + 1) * STEP_SECONDS
    elapsedSeconds = currentTime

    renderAccumulator += STEP_SECONDS
    while (renderAccumulator + 1e-12 >= frameSeconds) {
      renderAccumulator -= frameSeconds
      renderFrames++
    }

    digest = mixText(digest, decision.phase)
    digest = mix(digest, decision.controls.roll)
    digest = mix(digest, decision.controls.pitch)
    digest = mix(digest, decision.controls.power)
    digest = mix(digest, decision.controls.brake ? 1 : 0)
    digest = mix(digest, decision.joined ? 1 : 0)
    for (const state of [lead.state, player?.state, wingman.state]) {
      if (!state) continue
      digest = mix(digest, state.position.x)
      digest = mix(digest, state.position.y)
      digest = mix(digest, state.position.z)
      digest = mix(digest, state.orientation.x)
      digest = mix(digest, state.orientation.y)
      digest = mix(digest, state.orientation.z)
      digest = mix(digest, state.orientation.w)
      digest = mix(digest, state.speed)
    }
    digest = mix(digest, lead.throttle)
    if (player) digest = mix(digest, player.throttle)
    digest = mix(digest, wingman.throttle)

    const { x, y, z } = wingman.state.position
    const clearance = y - field.surface(x, z)
    minClearance = Math.min(minClearance, clearance)
    maxAltitudeAgl = Math.max(maxAltitudeAgl, clearance)
    const grounded = wingman.grounded

    if (!grounded && liftoffSeconds === null) liftoffSeconds = currentTime
    if (!grounded && liftoffSeconds !== null) {
      const climbRate = (wingman.state.position.y - wingman.previous.position.y) / STEP_SECONDS
      if (climbRate > maxClimbRate) maxClimbRate = climbRate
      if (climbReachedAt === null && clearance >= DEPARTURE_ACCEPTANCE.positiveClimbAglMeters) {
        climbReachedAt = currentTime
      }
    } else if (grounded) {
      const obstacleGap = obstacleClearance(x, z)
      minGroundObstacleClearance = minGroundObstacleClearance === null
        ? obstacleGap : Math.min(minGroundObstacleClearance, obstacleGap)
      const normalY = clamp(sampleTerrainNormal(x, z)[1], -1, 1)
      const tilt = Math.acos(normalY) * 180 / Math.PI
      if (tilt > maxGroundTerrainTiltDeg) maxGroundTerrainTiltDeg = tilt
    }

    if (blockedOnRunway) {
      maxBlockedRunwaySpeed = Math.max(maxBlockedRunwaySpeed, wingman.state.speed)
      maxBlockedRunwayThrottle = Math.max(maxBlockedRunwayThrottle, wingman.throttle)
      if (wingman.state.speed > 0.1) blockedLaunch = true
    }

    const stationPoint = station(lead.state, 1, leadLayout)
    const stationError = wingman.state.position.distanceTo(stationPoint)
    finalStationError = stationError
    if (stationError <= DEPARTURE_ACCEPTANCE.joinErrorMeters) {
      joinSeconds ??= currentTime
      holdTicks++
      holdPeakError = Math.max(holdPeakError, stationError)
      if (!joined && holdTicks >= holdTicksRequired) {
        joined = true
        stableJoinSeconds = currentTime
        stationErrorAtJoin = stationError
        maxStationErrorDuringHold = holdPeakError
        joinAltitudeAgl = clearance
      }
    } else {
      holdTicks = 0
      holdPeakError = 0
    }

    const separationLead = wingman.state.position.distanceTo(lead.state.position)
    minSeparationLead = Math.min(minSeparationLead, separationLead)
    if (player) {
      const separationPlayer = wingman.state.position.distanceTo(player.state.position)
      minSeparationPlayer = minSeparationPlayer === null
        ? separationPlayer : Math.min(minSeparationPlayer, separationPlayer)
      if (player.phase === 'Crashed') playerCrashed = true
    }

    const onRunwayNow = isOnRunway(field, x, z)
    if (!wasOnRunway && onRunwayNow && runway.occupied) runwayIncursions++
    wasOnRunway = onRunwayNow

    if (wingman.phase === 'Crashed') crashed = true

    if (options.trace && (decision.phase !== previousPhase || currentTime + 1e-9 >= nextTraceSecond)) {
      if (currentTime + 1e-9 >= nextTraceSecond) nextTraceSecond = Math.floor(currentTime + 1e-9) + 1
      trace.push({
        timeSeconds: currentTime,
        phase: decision.phase,
        x, y, z,
        clearance,
        speed: wingman.state.speed,
        throttle: wingman.throttle,
        stationError,
        station: stationPoint ? [stationPoint.x, stationPoint.y, stationPoint.z] : null,
        lead: [lead.state.position.x, lead.state.position.y, lead.state.position.z],
        runwayBlocked: runway.occupied,
        grounded,
      })
    }
    previousPhase = decision.phase

    if (joined || crashed) break
  }

  const climbOk = liftoffSeconds !== null && climbReachedAt !== null &&
    climbReachedAt - liftoffSeconds <= DEPARTURE_ACCEPTANCE.positiveClimbSeconds + 1e-9 &&
    maxClimbRate >= DEPARTURE_ACCEPTANCE.minClimbRateMps
  const issues: DepartureIssue[] = []
  if (crashed) issues.push('crash')
  if (blockedLaunch) issues.push('blocked-launch')
  if (runwayIncursions > 0) issues.push('runway-incursion')
  if (minGroundObstacleClearance !== null &&
      minGroundObstacleClearance < DEPARTURE_ACCEPTANCE.minObstacleClearanceMeters) {
    issues.push('obstacle-clearance')
  }
  if (liftoffSeconds !== null && !climbOk) issues.push('weak-climb')
  if (minSeparationLead < DEPARTURE_ACCEPTANCE.minSeparationMeters ||
      (minSeparationPlayer !== null && minSeparationPlayer < DEPARTURE_ACCEPTANCE.minSeparationMeters)) {
    issues.push('unsafe-separation')
  }
  if (!joined && !crashed) issues.push('timeout')

  const outcome: DepartureResult['outcome'] = joined && issues.length === 0
    ? 'joined'
    : issues[0] ?? 'timeout'
  const p = wingman.state.position
  return {
    scenarioId: scenario.id,
    outcome,
    passed: joined && issues.length === 0,
    issues,
    joined,
    elapsedSeconds,
    joinSeconds,
    stableJoinSeconds,
    liftoffSeconds,
    maxClimbRate,
    maxAltitudeAgl,
    joinAltitudeAgl,
    stationErrorAtJoin,
    finalStationError,
    maxStationErrorDuringHold,
    minSeparationLead,
    minSeparationPlayer,
    minClearance,
    minGroundObstacleClearance,
    maxGroundTerrainTiltDeg,
    maxBlockedRunwaySpeed,
    maxBlockedRunwayThrottle,
    blockedLaunch,
    runwayIncursions,
    playerCrashed,
    failure: issues.length ? issues.join(', ') : null,
    phasesVisited: [...phases],
    lastControllerPhase: lastPhase,
    finalFlightPhase: wingman.phase,
    finalPosition: [p.x, p.y, p.z],
    finalSpeed: wingman.state.speed,
    finalThrottle: wingman.throttle,
    departureDirection: controller.departureDirection,
    replayDigest: digest.toString(16).padStart(8, '0'),
    renderFrames,
    ...(options.trace ? { trace } : {}),
  }
}

export function summarizeDepartureTrials(results: readonly DepartureResult[]) {
  const counts = {
    total: results.length,
    joined: 0,
    crash: 0,
    timeout: 0,
    weakClimb: 0,
    unsafeSeparation: 0,
    blockedLaunch: 0,
    runwayIncursion: 0,
    obstacleClearance: 0,
  }
  for (const result of results) {
    if (result.passed) counts.joined++
    if (result.outcome === 'crash') counts.crash++
    if (result.outcome === 'timeout') counts.timeout++
    if (result.issues.includes('weak-climb')) counts.weakClimb++
    if (result.issues.includes('unsafe-separation')) counts.unsafeSeparation++
    if (result.issues.includes('blocked-launch')) counts.blockedLaunch++
    if (result.issues.includes('runway-incursion')) counts.runwayIncursion++
    if (result.issues.includes('obstacle-clearance')) counts.obstacleClearance++
  }
  return counts
}

export type { LeadProfile }
