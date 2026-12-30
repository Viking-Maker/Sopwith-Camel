import { Quaternion, Vector3 } from 'three'
import { createSopwithCamel } from '../aircraft'
import { readGear, type Gear } from '../flight/ground'
import { Flight, surface } from '../flight/simulation'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { WESTERN_FRONT_AIRFIELD } from '../world/terrain'
import type { LandingScenario } from './wingman-landing-manifest'
import type {
  LandingDirection,
  LandingFieldGeometry,
  WingmanLandingController,
  WingmanLandingControls,
  WingmanLandingPhase,
} from './wingman-landing'

export const VERT_GALANT_FIELD: LandingFieldGeometry = Object.freeze({
  centerX: 0,
  centerZ: 0,
  elevation: WESTERN_FRONT_AIRFIELD.elevation,
  runwayBounds: Object.freeze({ ...WESTERN_FRONT_AIRFIELD.runwayBounds }),
  runwayWidth: WESTERN_FRONT_AIRFIELD.runwayWidth,
  runwayLength: WESTERN_FRONT_AIRFIELD.runwayLength,
  surface,
})

export function isOnRunway(field: LandingFieldGeometry, x: number, z: number) {
  const b = field.runwayBounds
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ
}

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

export function headingOf(headingRad: number) {
  return new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -headingRad)
}

export function initialFlight(scenario: LandingScenario, gear: Gear = trialGear()): Flight {
  const flight = new Flight(gear)
  const state = createFlightState(scenario.speed)
  state.position.set(...scenario.position)
  state.orientation.copy(headingOf(scenario.headingDeg * Math.PI / 180))
  flight.state = flight.previous = state
  flight.throttle = scenario.throttle
  flight.phase = 'Airborne'
  flight.landing = undefined
  flight.fly()
  return flight
}

export interface RunwayRuleContext {
  readonly timeSeconds: number
  readonly tick: number
  readonly flight: Flight
  /** Controller phase from the previous tick. */
  readonly phase: WingmanLandingPhase
}

export type RunwayOccupancyRule = (context: RunwayRuleContext) => boolean

export interface TraceSample {
  readonly timeSeconds: number
  readonly phase: WingmanLandingPhase
  readonly x: number
  readonly y: number
  readonly z: number
  readonly clearance: number
  readonly speed: number
  readonly throttle: number
  readonly goArounds: number
}

export interface TouchdownRecord {
  readonly timeSeconds: number
  readonly grade: 'Smooth' | 'Acceptable' | 'Hard' | 'Crash'
  readonly x: number
  readonly z: number
  readonly onRunway: boolean
  readonly runwayOccupied: boolean
}

export interface StopRecord {
  readonly timeSeconds: number
  readonly x: number
  readonly z: number
  readonly onRunway: boolean
}

export type TrialIssue = 'crash' | 'blocked-touchdown' | 'hard-landing' | 'off-strip' | 'timeout'

export interface TrialResult {
  readonly scenarioId: string
  readonly outcome: 'safe-stop' | TrialIssue
  readonly passed: boolean
  readonly issues: readonly TrialIssue[]
  readonly grade?: 'Smooth' | 'Acceptable' | 'Hard'
  readonly touchdown?: TouchdownRecord
  readonly stop?: StopRecord
  readonly elapsedSeconds: number
  readonly goArounds: number
  readonly failure: string | null
  readonly blockedTouchdown: boolean
  readonly phasesVisited: readonly WingmanLandingPhase[]
  readonly lastControllerPhase: WingmanLandingPhase
  readonly finalFlightPhase: string
  readonly finalPosition: readonly [number, number, number]
  readonly finalSpeed: number
  readonly finalThrottle: number
  readonly finalLandingDirection: LandingDirection | null
  readonly minClearance: number
  readonly maxRange: number
  readonly replayDigest: string
  readonly renderFrames: number
  readonly trace?: readonly TraceSample[]
}

export interface TrialOptions {
  readonly controller: WingmanLandingController
  readonly gear?: Gear
  readonly field?: LandingFieldGeometry
  /** Defaults to unoccupied. */
  readonly runwayOccupied?: boolean | RunwayOccupancyRule
  readonly maxSeconds?: number
  /** Calls controller.cancel() once when this simulation time is reached. */
  readonly cancelAtSeconds?: number
  /** Render sampling cadence only; physics and controller always advance at 60 Hz. */
  readonly renderCadenceHz?: number
  readonly trace?: boolean
}

function validateControls(controls: WingmanLandingControls) {
  for (const [name, value] of [
    ['roll', controls.roll], ['pitch', controls.pitch], ['power', controls.power],
  ] as const) {
    if (!Number.isFinite(value) || value < -1 || value > 1) {
      throw new RangeError(`Invalid ${name} control: ${value}`)
    }
  }
  if (controls.boost !== false || controls.fire !== false) {
    throw new RangeError('Landing controller may not boost or fire')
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

/**
 * Runs one deterministic landing trial against the real Flight.tick at 60 Hz.
 * No pose is written after initialization and render cadence cannot affect physics.
 */
export function runLandingTrial(scenario: LandingScenario, options: TrialOptions): TrialResult {
  const field = options.field ?? VERT_GALANT_FIELD
  const flight = initialFlight(scenario, options.gear)
  const controller = options.controller
  const maxSeconds = options.maxSeconds ?? 180
  const maxTicks = Math.round(maxSeconds / STEP_SECONDS)
  const renderHz = options.renderCadenceHz ?? 60
  const frameSeconds = 1 / renderHz

  let renderAccumulator = 0
  let renderFrames = 0
  let digest = 2166136261
  let cancelled = false
  let touchRecord: TouchdownRecord | undefined
  let stopRecord: StopRecord | undefined
  let crashed = false
  let stopped = false
  let blockedTouchdown = false
  let stableParkedTicks = 0
  let goArounds = 0
  let elapsedSeconds = 0
  let minClearance = Infinity
  let maxRange = 0
  let nextTraceSecond = 0
  let previousPhase: WingmanLandingPhase | undefined
  let lastPhase: WingmanLandingPhase = controller.phase
  const phases = new Set<WingmanLandingPhase>([controller.phase])
  const trace: TraceSample[] = []

  for (let tick = 0; tick < maxTicks; tick++) {
    const timeSeconds = tick * STEP_SECONDS
    if (!cancelled && options.cancelAtSeconds !== undefined &&
      timeSeconds + 1e-9 >= options.cancelAtSeconds) {
      cancelled = true
      controller.cancel()
    }

    const occupied = typeof options.runwayOccupied === 'boolean'
      ? options.runwayOccupied
      : options.runwayOccupied
        ? options.runwayOccupied({ timeSeconds, tick, flight, phase: controller.phase })
        : false

    const decision = controller.step({
      flight: {
        state: flight.state,
        throttle: flight.throttle,
        phase: flight.phase,
        grounded: flight.grounded,
        landing: flight.landing,
      },
      field,
      runway: occupied ? { occupied: true, reason: 'blocked' } : { occupied: false },
    })
    validateControls(decision.controls)
    goArounds = decision.goArounds
    lastPhase = decision.phase
    phases.add(decision.phase)

    flight.tick({ ...decision.controls })
    const currentTime = (tick + 1) * STEP_SECONDS
    elapsedSeconds = currentTime

    // Render cadence only samples the completed fixed tick; it never drives physics.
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
    digest = mix(digest, flight.state.position.x)
    digest = mix(digest, flight.state.position.y)
    digest = mix(digest, flight.state.position.z)
    digest = mix(digest, flight.state.orientation.x)
    digest = mix(digest, flight.state.orientation.y)
    digest = mix(digest, flight.state.orientation.z)
    digest = mix(digest, flight.state.orientation.w)
    digest = mix(digest, flight.state.speed)
    digest = mix(digest, flight.throttle)

    const { x, y, z } = flight.state.position
    const clearance = y - field.surface(x, z)
    minClearance = Math.min(minClearance, clearance)
    maxRange = Math.max(maxRange, Math.max(Math.abs(x), Math.abs(z)))

    if (!touchRecord && flight.landing) {
      const onRunway = isOnRunway(field, x, z)
      touchRecord = {
        timeSeconds: currentTime,
        grade: flight.landing,
        x,
        z,
        onRunway,
        runwayOccupied: occupied,
      }
      if (occupied) blockedTouchdown = true
    }
    if (flight.phase === 'Crashed') crashed = true

    const parkedIdle = flight.phase === 'Parked' && flight.state.speed === 0 &&
      flight.throttle === 0 && !flight.boosting
    if (parkedIdle) {
      stableParkedTicks++
      if (stableParkedTicks >= Math.round(3 / STEP_SECONDS)) {
        stopped = true
        stopRecord = {
          timeSeconds: currentTime,
          x,
          z,
          onRunway: isOnRunway(field, x, z),
        }
      }
    } else {
      stableParkedTicks = 0
    }

    if (options.trace && (decision.phase !== previousPhase || currentTime + 1e-9 >= nextTraceSecond)) {
      if (currentTime + 1e-9 >= nextTraceSecond) nextTraceSecond = Math.floor(currentTime + 1e-9) + 1
      trace.push({
        timeSeconds: currentTime,
        phase: decision.phase,
        x, y, z,
        clearance,
        speed: flight.state.speed,
        throttle: flight.throttle,
        goArounds,
      })
    }
    previousPhase = decision.phase

    if (crashed || stopped) break
  }

  const issues: TrialIssue[] = []
  if (crashed) issues.push('crash')
  if (touchRecord?.runwayOccupied) issues.push('blocked-touchdown')
  if (touchRecord?.grade === 'Hard') issues.push('hard-landing')
  const offStrip = (touchRecord !== undefined && !touchRecord.onRunway) ||
    (stopRecord !== undefined && !stopRecord.onRunway)
  // A crash on open ground is still a crash; off-strip only classifies non-crash outcomes.
  if (!crashed && offStrip) issues.push('off-strip')
  if (!stopped && !crashed) issues.push('timeout')
  const outcome: TrialResult['outcome'] = issues[0] ?? 'safe-stop'
  const grade = touchRecord && touchRecord.grade !== 'Crash' ? touchRecord.grade : undefined
  const p = flight.state.position
  return {
    scenarioId: scenario.id,
    outcome,
    passed: issues.length === 0,
    issues,
    grade,
    touchdown: touchRecord,
    stop: stopRecord,
    elapsedSeconds,
    goArounds,
    failure: issues.length ? issues.join(', ') : null,
    blockedTouchdown,
    phasesVisited: [...phases],
    lastControllerPhase: lastPhase,
    finalFlightPhase: flight.phase,
    finalPosition: [p.x, p.y, p.z],
    finalSpeed: flight.state.speed,
    finalThrottle: flight.throttle,
    finalLandingDirection: controller.landingDirection,
    minClearance,
    maxRange,
    replayDigest: digest.toString(16).padStart(8, '0'),
    renderFrames,
    ...(options.trace ? { trace } : {}),
  }
}

export function summarizeTrials(results: readonly TrialResult[]) {
  const counts = {
    total: results.length,
    safeStop: 0,
    hardLanding: 0,
    crash: 0,
    offStrip: 0,
    timeout: 0,
    blockedTouchdown: 0,
    goArounds: 0,
  }
  for (const result of results) {
    if (result.passed) counts.safeStop++
    if (result.outcome === 'hard-landing') counts.hardLanding++
    if (result.outcome === 'crash') counts.crash++
    if (result.outcome === 'off-strip') counts.offStrip++
    if (result.outcome === 'timeout') counts.timeout++
    if (result.blockedTouchdown) counts.blockedTouchdown++
    counts.goArounds += result.goArounds
  }
  return counts
}
