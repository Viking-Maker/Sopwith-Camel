import { describe, expect, test } from 'vitest'
import {
  DEPARTURE_ACCEPTANCE,
  initialWingmanFlight,
  VERT_GALANT_FIELD,
  runDepartureTrial,
  summarizeDepartureTrials,
  trialGear,
} from './wingman-departure-harness'
import {
  DEPARTURE_SCENARIOS,
  findDepartureScenario,
} from './wingman-departure-manifest'
import { createWingmanDepartureController } from './wingman-departure'

const gear = trialGear()

describe('DS21 autonomous wingman departure and formation join', () => {
  test('fixed 10-scenario manifest joins with positive climb, safe separation and clear ground starts', () => {
    const results = DEPARTURE_SCENARIOS.map(scenario => runDepartureTrial(scenario, {
      controller: createWingmanDepartureController(), gear,
    }))
    const summary = summarizeDepartureTrials(results)
    expect(summary.joined, JSON.stringify(results.filter(r => !r.passed).map(r => ({
      id: r.scenarioId, outcome: r.outcome, issues: r.issues, elapsed: r.elapsedSeconds,
      lift: r.liftoffSeconds, join: r.joinSeconds, stationError: r.stationErrorAtJoin,
      minSeparation: r.minSeparationLead, phases: r.phasesVisited,
    })))).toBe(10)
    expect(summary.crash).toBe(0)
    expect(summary.timeout).toBe(0)
    expect(summary.weakClimb).toBe(0)
    expect(summary.unsafeSeparation).toBe(0)
    expect(summary.blockedLaunch).toBe(0)
    expect(summary.runwayIncursion).toBe(0)
    expect(summary.obstacleClearance).toBe(0)
    for (const result of results) {
      expect(result.passed).toBe(true)
      expect(result.joined).toBe(true)
      expect(result.issues).toEqual([])
      expect(result.elapsedSeconds).toBeLessThanOrEqual(DEPARTURE_ACCEPTANCE.timeoutSeconds)
      expect(result.stationErrorAtJoin!).toBeLessThanOrEqual(DEPARTURE_ACCEPTANCE.joinErrorMeters)
      expect(result.maxStationErrorDuringHold!).toBeLessThanOrEqual(DEPARTURE_ACCEPTANCE.joinErrorMeters)
      expect(result.minSeparationLead).toBeGreaterThanOrEqual(DEPARTURE_ACCEPTANCE.minSeparationMeters)
      if (result.minSeparationPlayer !== null) {
        expect(result.minSeparationPlayer).toBeGreaterThanOrEqual(DEPARTURE_ACCEPTANCE.minSeparationMeters)
      }
      expect(result.phasesVisited).toEqual(expect.arrayContaining([
        'hold', 'takeoff', 'climb', 'join', 'formation',
      ]))
      expect(result.minGroundObstacleClearance!).toBeGreaterThanOrEqual(
        DEPARTURE_ACCEPTANCE.minObstacleClearanceMeters,
      )
      expect(result.maxGroundTerrainTiltDeg).toBeLessThan(0.01)
      expect(result.finalFlightPhase).toBe('Airborne')
      expect(result.playerCrashed).toBe(false)
    }
    const east = results.filter(r => r.scenarioId.startsWith('east-'))
    expect(east).toHaveLength(2)
    for (const result of east) {
      expect(result.phasesVisited).toContain('taxi')
      expect(result.phasesVisited).toContain('lineup')
      expect(result.minGroundObstacleClearance!).toBeGreaterThanOrEqual(15)
    }
  })

  test('blocked runway waits clear with zero ground motion, then resumes takeoff and join', () => {
    const result = runDepartureTrial(findDepartureScenario('baseline-clear-north'), {
      controller: createWingmanDepartureController(), gear, maxSeconds: 180,
      runwayOccupied: ({ timeSeconds }) => timeSeconds < 25,
    })
    expect(result.passed).toBe(true)
    expect(result.phasesVisited).toEqual(expect.arrayContaining(['hold', 'takeoff', 'climb', 'join']))
    expect(result.blockedLaunch).toBe(false)
    expect(result.maxBlockedRunwaySpeed).toBe(0)
    expect(result.maxBlockedRunwayThrottle).toBe(0)
    expect(result.runwayIncursions).toBe(0)
    expect(result.liftoffSeconds!).toBeGreaterThan(25)
    expect(result.elapsedSeconds).toBeLessThan(180)
  })

  test('east taxi waits at hold-short while blocked without entering the runway, then resumes', () => {
    const result = runDepartureTrial(findDepartureScenario('east-parked-gentle-left'), {
      controller: createWingmanDepartureController(), gear, maxSeconds: 180,
      runwayOccupied: ({ timeSeconds }) => timeSeconds < 70,
    })
    expect(result.passed).toBe(true)
    expect(result.phasesVisited).toEqual(expect.arrayContaining([
      'taxi', 'hold', 'lineup', 'takeoff', 'climb', 'join', 'formation',
    ]))
    expect(result.blockedLaunch).toBe(false)
    expect(result.runwayIncursions).toBe(0)
    expect(result.maxBlockedRunwaySpeed).toBe(0)
    expect(result.maxBlockedRunwayThrottle).toBe(0)
    expect(result.liftoffSeconds!).toBeGreaterThan(70)
    expect(result.elapsedSeconds).toBeLessThan(180)
  })

  test('a blockage during lineup on the strip allows alignment to resume after clearance', () => {
    const flight = initialWingmanFlight(findDepartureScenario('east-parked-gentle-left').start, gear)
    const controller = createWingmanDepartureController()
    function advance(occupied: boolean) {
      const decision = controller.step({
        field: VERT_GALANT_FIELD, runway: { occupied },
        flight: { state: flight.state, throttle: flight.throttle, phase: flight.phase,
          grounded: flight.grounded, lead: null },
      })
      flight.tick({ ...decision.controls })
      return decision
    }

    for (let i = 0; i < 100 * 60 && flight.state.position.x > 34; i++) advance(false)
    expect(controller.phase).toBe('lineup')
    expect(flight.state.position.x).toBeLessThanOrEqual(34)
    for (let i = 0; i < 5 * 60; i++) {
      const decision = advance(true)
      expect(decision.phase).toBe('hold')
      expect(decision.controls.brake).toBe(true)
    }
    expect(flight.state.speed).toBe(0)
    expect(advance(false).phase).toBe('lineup')
    for (let i = 0; i < 40 * 60 && flight.grounded; i++) advance(false)
    expect(flight.grounded).toBe(false)
    expect(flight.phase).toBe('Airborne')
  })

  test('aborted player takeoff is waited out safely before the wingman launches', () => {
    const result = runDepartureTrial(findDepartureScenario('north-player-abort-clear'), {
      controller: createWingmanDepartureController(), gear, maxSeconds: 180,
    })
    expect(result.passed).toBe(true)
    expect(result.playerCrashed).toBe(false)
    expect(result.phasesVisited).toEqual(expect.arrayContaining(['hold', 'takeoff', 'climb', 'join', 'formation']))
    expect(result.blockedLaunch).toBe(false)
    expect(result.maxBlockedRunwaySpeed).toBe(0)
    expect(result.maxBlockedRunwayThrottle).toBe(0)
    expect(result.runwayIncursions).toBe(0)
    expect(result.minSeparationPlayer!).toBeGreaterThanOrEqual(DEPARTURE_ACCEPTANCE.minSeparationMeters)
    expect(result.liftoffSeconds!).toBeGreaterThan(4 + 3)
  })

  test('persistent blockage enters explicit aborted state on the ground without launching', () => {
    const scenario = findDepartureScenario('baseline-clear-north')
    const result = runDepartureTrial(scenario, {
      controller: createWingmanDepartureController({ holdLimitSeconds: 10 }),
      gear, maxSeconds: 40, runwayOccupied: true,
    })
    expect(result.joined).toBe(false)
    expect(result.passed).toBe(false)
    expect(result.outcome).toBe('timeout')
    expect(result.liftoffSeconds).toBeNull()
    expect(result.lastControllerPhase).toBe('aborted')
    expect(result.phasesVisited).toEqual(expect.arrayContaining(['hold', 'aborted']))
    expect(result.finalFlightPhase).toBe('Parked')
    expect(result.finalSpeed).toBe(0)
    expect(result.finalThrottle).toBe(0)
    expect(result.finalPosition[0]).toBeCloseTo(scenario.start.x, 3)
    expect(result.finalPosition[2]).toBeCloseTo(scenario.start.z, 3)
    expect(result.blockedLaunch).toBe(false)
    expect(result.maxBlockedRunwaySpeed).toBe(0)
    expect(result.maxBlockedRunwayThrottle).toBe(0)
    expect(result.runwayIncursions).toBe(0)
    expect(result.issues).not.toContain('crash')
    expect(result.issues).not.toContain('unsafe-separation')
  })

  test('cancellation during takeoff roll brakes to a stop and never lifts off', () => {
    const result = runDepartureTrial(findDepartureScenario('baseline-clear-north'), {
      controller: createWingmanDepartureController(), gear, maxSeconds: 20,
      cancelAtSeconds: 3,
    })
    expect(result.lastControllerPhase).toBe('aborted')
    expect(result.phasesVisited).toContain('aborted')
    expect(result.liftoffSeconds).toBeNull()
    expect(result.finalFlightPhase).toBe('Parked')
    expect(result.finalSpeed).toBe(0)
    expect(result.finalThrottle).toBe(0)
    expect(result.issues).not.toContain('crash')
    expect(result.issues).not.toContain('blocked-launch')
    expect(result.issues).not.toContain('runway-incursion')
  })

  test('cancellation in the air aborts safely without crashing or joining', () => {
    const result = runDepartureTrial(findDepartureScenario('baseline-clear-north'), {
      controller: createWingmanDepartureController(), gear, maxSeconds: 45,
      cancelAtSeconds: 20,
    })
    expect(result.lastControllerPhase).toBe('aborted')
    expect(result.phasesVisited).toContain('aborted')
    expect(result.joined).toBe(false)
    expect(result.finalFlightPhase).toBe('Airborne')
    expect(result.finalPosition[1]).toBeGreaterThan(40)
    expect(result.finalSpeed).toBeGreaterThan(20)
    expect(result.issues).not.toContain('crash')
    expect(result.issues).not.toContain('unsafe-separation')
    expect(result.elapsedSeconds).toBeLessThanOrEqual(45)
  })

  test('cancellation while holding behind a blocked player keeps the wingman stopped', () => {
    const result = runDepartureTrial(findDepartureScenario('north-player-delay-12'), {
      controller: createWingmanDepartureController(), gear, maxSeconds: 30,
      cancelAtSeconds: 5,
    })
    expect(result.lastControllerPhase).toBe('aborted')
    expect(result.liftoffSeconds).toBeNull()
    expect(result.finalFlightPhase).toBe('Parked')
    expect(result.finalSpeed).toBe(0)
    expect(result.finalThrottle).toBe(0)
    expect(result.blockedLaunch).toBe(false)
    expect(result.issues).not.toContain('crash')
  })

  test('reset and fresh controllers replay identically from the live manifest start', () => {
    const scenario = findDepartureScenario('south-player-delay-20')
    const controller = createWingmanDepartureController()
    const first = runDepartureTrial(scenario, { controller, gear, trace: true })
    expect(first.passed).toBe(true)
    controller.reset()
    expect(controller.phase).toBe('hold')
    expect(controller.departureDirection).toBeNull()
    expect(controller.joined).toBe(false)
    const second = runDepartureTrial(scenario, { controller, gear, trace: true })
    expect(second.replayDigest).toBe(first.replayDigest)
    expect(second.trace).toEqual(first.trace)
    expect(second.finalPosition).toEqual(first.finalPosition)

    const dirty = createWingmanDepartureController()
    runDepartureTrial(findDepartureScenario('baseline-clear-north'), {
      controller: dirty, gear, maxSeconds: 30, runwayOccupied: true,
    })
    dirty.reset()
    const replay = runDepartureTrial(scenario, { controller: dirty, gear, trace: true })
    expect(replay.replayDigest).toBe(first.replayDigest)
    expect(replay.trace).toEqual(first.trace)
  })

  test('reset restores a cancelled controller to clean replay parity', () => {
    const scenario = findDepartureScenario('clear-north-left')
    const fresh = createWingmanDepartureController()
    const expected = runDepartureTrial(scenario, { controller: fresh, gear })
    expect(expected.passed).toBe(true)
    const cancelled = createWingmanDepartureController()
    const aborted = runDepartureTrial(scenario, {
      controller: cancelled, gear, maxSeconds: 20, cancelAtSeconds: 5,
    })
    expect(aborted.lastControllerPhase).toBe('aborted')
    cancelled.reset()
    const replayed = runDepartureTrial(scenario, { controller: cancelled, gear })
    expect(replayed.replayDigest).toBe(expected.replayDigest)
    expect(replayed.finalPosition).toEqual(expected.finalPosition)
    expect(replayed.passed).toBe(true)
  })

  test('render cadence cannot change fixed-step physics, traffic or join outcome', () => {
    const scenario = findDepartureScenario('north-player-abort-clear')
    const results = [30, 60, 144].map(renderCadenceHz => runDepartureTrial(scenario, {
      controller: createWingmanDepartureController(), gear, renderCadenceHz,
    }))
    expect(results[0]!.passed).toBe(true)
    const digests = new Set(results.map(r => r.replayDigest))
    expect(digests.size).toBe(1)
    expect(results[0]!.finalPosition).toEqual(results[1]!.finalPosition)
    expect(results[1]!.finalPosition).toEqual(results[2]!.finalPosition)
    const frames = results.map(r => r.renderFrames)
    expect(frames[0]).not.toBe(frames[1])
    expect(frames[1]).not.toBe(frames[2])

    const blockedDigests = new Set<string>()
    for (const renderCadenceHz of [30, 60, 144]) {
      const result = runDepartureTrial(findDepartureScenario('baseline-clear-north'), {
        controller: createWingmanDepartureController(), gear, renderCadenceHz,
        runwayOccupied: ({ timeSeconds }) => timeSeconds < 25,
      })
      expect(result.passed).toBe(true)
      blockedDigests.add(result.replayDigest)
    }
    expect(blockedDigests.size).toBe(1)
  })

  test('east-side trials clear surveyed terrain and obstacle limits in actual physics', () => {
    const scenarios = DEPARTURE_SCENARIOS.filter(s => s.start.kind === 'east-ds20-parking')
    for (const scenario of scenarios) {
      const result = runDepartureTrial(scenario, {
        controller: createWingmanDepartureController(), gear,
      })
      expect(result.passed).toBe(true)
      expect(result.minGroundObstacleClearance!).toBeGreaterThanOrEqual(15)
      expect(result.maxGroundTerrainTiltDeg).toBeLessThan(0.01)
      expect(result.runwayIncursions).toBe(0)
    }
  })
})
