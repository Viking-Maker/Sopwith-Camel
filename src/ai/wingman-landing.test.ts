import { describe, expect, test } from 'vitest'
import { LANDING_SCENARIOS, findLandingScenario } from './wingman-landing-manifest'
import { runLandingTrial, summarizeTrials, trialGear } from './wingman-landing-harness'
import { createWingmanLandingController } from './wingman-landing'

const gear = trialGear()

describe('DS19 autonomous wingman landing', () => {
  test('fixed 24-start manifest meets the safe-stop target with no blocked touchdowns', () => {
    const results = LANDING_SCENARIOS.map(scenario => runLandingTrial(scenario, {
      controller: createWingmanLandingController(), gear, maxSeconds: 180,
    }))
    const summary = summarizeTrials(results)
    expect(summary.safeStop, JSON.stringify(results.filter(r => !r.passed).map(r => ({
      id: r.scenarioId, outcome: r.outcome, grade: r.grade, elapsed: r.elapsedSeconds,
      touchdown: r.touchdown, stop: r.stop, issues: r.issues,
    })))).toBeGreaterThanOrEqual(22)
    expect(summary.blockedTouchdown).toBe(0)
    for (const result of results) {
      expect(result.maxRange).toBeLessThan(1600)
      if (result.passed) {
        expect(['Smooth', 'Acceptable']).toContain(result.grade)
        expect(result.touchdown?.onRunway).toBe(true)
        expect(result.stop?.onRunway).toBe(true)
        expect(result.elapsedSeconds).toBeLessThanOrEqual(180)
        expect(result.phasesVisited).toEqual(expect.arrayContaining(['final', 'flare', 'rollout', 'parked']))
      }
    }
  })

  test('runway blocked before final holds, retries after clearance, and lands safely', () => {
    const scenario = findLandingScenario('north-120-toward')
    const result = runLandingTrial(scenario, {
      controller: createWingmanLandingController(), gear, maxSeconds: 180,
      runwayOccupied: ({ timeSeconds }) => timeSeconds < 20,
    })
    expect(result.passed).toBe(true)
    expect(result.blockedTouchdown).toBe(false)
    expect(result.goArounds).toBe(0)
    expect(result.phasesVisited).toContain('hold')
    expect(result.phasesVisited).toEqual(expect.arrayContaining(['approach', 'final', 'flare', 'rollout', 'parked']))
    expect(result.touchdown?.runwayOccupied).toBe(false)
    expect(result.touchdown?.onRunway).toBe(true)
    expect(result.stop?.onRunway).toBe(true)
    expect(['Smooth', 'Acceptable']).toContain(result.grade)
    expect(result.elapsedSeconds).toBeLessThan(180)
  })

  test('runway becoming blocked on final triggers a safe go-around and retry after clearance', () => {
    const scenario = findLandingScenario('south-120-toward')
    let blockedAt: number | undefined
    let clearedAt: number | undefined
    const result = runLandingTrial(scenario, {
      controller: createWingmanLandingController(), gear, maxSeconds: 180,
      runwayOccupied: ({ timeSeconds, phase, flight }) => {
        if (blockedAt === undefined && phase === 'final' && flight.clearance <= 30) blockedAt = timeSeconds
        if (blockedAt === undefined) return false
        if (timeSeconds < blockedAt + 12) return true
        clearedAt ??= timeSeconds
        return false
      },
    })
    expect(blockedAt).toBeDefined()
    expect(clearedAt).toBeDefined()
    expect(result.passed).toBe(true)
    expect(result.blockedTouchdown).toBe(false)
    expect(result.goArounds).toBeGreaterThanOrEqual(1)
    expect(result.phasesVisited).toEqual(expect.arrayContaining(['go-around', 'approach', 'final', 'flare', 'rollout', 'parked']))
    expect(result.touchdown?.timeSeconds).toBeGreaterThan(clearedAt!)
    expect(result.touchdown?.onRunway).toBe(true)
    expect(result.touchdown?.runwayOccupied).toBe(false)
    expect(result.stop?.onRunway).toBe(true)
    expect(['Smooth', 'Acceptable']).toContain(result.grade)
    expect(result.elapsedSeconds).toBeLessThan(180)
  })

  test('permanently blocked runway bounds the hold and enters explicit abort without touchdown', () => {
    const scenario = findLandingScenario('north-120-toward')
    const result = runLandingTrial(scenario, {
      controller: createWingmanLandingController(), gear, maxSeconds: 100,
      runwayOccupied: true,
    })
    expect(result.touchdown).toBeUndefined()
    expect(result.blockedTouchdown).toBe(false)
    expect(result.finalFlightPhase).toBe('Airborne')
    expect(result.lastControllerPhase).toBe('aborted')
    expect(result.phasesVisited).toEqual(expect.arrayContaining(['navigate', 'aborted']))
    expect(result.minClearance).toBeGreaterThan(10)
    expect(result.maxRange).toBeLessThan(1600)
    expect(result.issues).toContain('timeout')
    expect(result.passed).toBe(false)
  })

  test('cancellation aborts safely without landing and reset restores a clean controller', () => {
    const scenario = findLandingScenario('south-120-toward')
    const controller = createWingmanLandingController()
    const aborted = runLandingTrial(scenario, {
      controller, gear, maxSeconds: 120, cancelAtSeconds: 60,
    })
    expect(aborted.touchdown).toBeUndefined()
    expect(aborted.finalFlightPhase).toBe('Airborne')
    expect(aborted.lastControllerPhase).toBe('aborted')
    expect(aborted.phasesVisited).toContain('aborted')
    expect(aborted.minClearance).toBeGreaterThan(2)
    expect(aborted.maxRange).toBeLessThan(1600)

    controller.reset()
    expect(controller.phase).toBe('navigate')
    expect(controller.goArounds).toBe(0)
    expect(controller.landingDirection).toBeNull()
    const replayed = runLandingTrial(scenario, { controller, gear, maxSeconds: 120 })
    expect(replayed.passed).toBe(true)
    expect(replayed.touchdown?.onRunway).toBe(true)
  })

  test('reset and fresh controllers replay identically', () => {
    const scenario = findLandingScenario('south-220-toward')
    const fresh = createWingmanLandingController()
    const first = runLandingTrial(scenario, { controller: fresh, gear, maxSeconds: 180, trace: true })
    expect(first.passed).toBe(true)
    fresh.reset()
    const second = runLandingTrial(scenario, { controller: fresh, gear, maxSeconds: 180, trace: true })
    expect(second.replayDigest).toBe(first.replayDigest)
    expect(second.trace).toEqual(first.trace)
    expect(second.finalPosition).toEqual(first.finalPosition)
    expect(second.grade).toBe(first.grade)

    const other = createWingmanLandingController()
    const third = runLandingTrial(findLandingScenario('north-220-away'), {
      controller: other, gear, maxSeconds: 180, runwayOccupied: ({ timeSeconds }) => timeSeconds < 15,
    })
    expect(third.passed).toBe(true)
    other.reset()
    const replay = runLandingTrial(scenario, { controller: other, gear, maxSeconds: 180, trace: true })
    expect(replay.replayDigest).toBe(first.replayDigest)
    expect(replay.trace).toEqual(first.trace)
  })

  test('render cadence cannot change fixed-step physics or landing outcomes', () => {
    const scenario = findLandingScenario('west-220-away')
    const digests = new Set<string>()
    const frames: number[] = []
    for (const renderCadenceHz of [30, 60, 144]) {
      const result = runLandingTrial(scenario, {
        controller: createWingmanLandingController(), gear, maxSeconds: 180, renderCadenceHz,
      })
      expect(result.passed).toBe(true)
      digests.add(result.replayDigest)
      frames.push(result.renderFrames)
    }
    expect(digests.size).toBe(1)
    expect(frames[0]).not.toBe(frames[1])
    expect(frames[1]).not.toBe(frames[2])

    const blockedDigests = new Set<string>()
    const blockedScenario = findLandingScenario('north-120-toward')
    for (const renderCadenceHz of [30, 60, 144]) {
      const result = runLandingTrial(blockedScenario, {
        controller: createWingmanLandingController(), gear, maxSeconds: 180, renderCadenceHz,
        runwayOccupied: ({ timeSeconds }) => timeSeconds < 20,
      })
      expect(result.passed).toBe(true)
      blockedDigests.add(result.replayDigest)
    }
    expect(blockedDigests.size).toBe(1)
  })
})
