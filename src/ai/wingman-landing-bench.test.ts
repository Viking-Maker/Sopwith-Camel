import { performance } from 'node:perf_hooks'
import { expect, it } from 'vitest'
import { STEP_SECONDS } from '../physics/flight'
import {
  runLandingTrial, summarizeTrials, trialGear, type TrialResult,
} from './wingman-landing-harness'
import { LANDING_SCENARIOS, findLandingScenario, type LandingScenario } from './wingman-landing-manifest'
import {
  createWingmanLandingController,
  type WingmanLandingController, type WingmanLandingDecision, type LandingStepInput,
} from './wingman-landing'

function timedController() {
  const inner = createWingmanLandingController()
  let controllerMs = 0
  let steps = 0
  const controller: WingmanLandingController = {
    get phase() { return inner.phase },
    get goArounds() { return inner.goArounds },
    get landingDirection() { return inner.landingDirection },
    step(input: LandingStepInput): WingmanLandingDecision {
      const started = performance.now()
      const decision = inner.step(input)
      controllerMs += performance.now() - started
      steps++
      return decision
    },
    cancel() { inner.cancel() },
    reset() { inner.reset() },
  }
  return { controller, stats: () => ({ controllerMs, steps }) }
}

function startLabel(scenario: LandingScenario) {
  const [x, y, z] = scenario.position
  return `(${x},${y.toFixed(0)},${z}) ${scenario.altitudeAgl}m ${scenario.headingDeg.toFixed(0)}deg ${scenario.speed}m/s`
}

function printTrace(id: string, result: TrialResult) {
  console.log(`\nRepresentative trace: ${id} (${result.outcome})`)
  console.log('  t(s)  phase        x     y     z    clear  speed  throttle  go')
  const trace = result.trace ?? []
  for (const [index, sample] of trace.entries()) {
    const phaseChange = index === 0 || trace[index - 1]!.phase !== sample.phase
    const regular = Math.abs(sample.timeSeconds - Math.round(sample.timeSeconds)) < 1e-6 &&
      Math.round(sample.timeSeconds) % 5 === 0
    if (!phaseChange && !regular) continue
    console.log(
      sample.timeSeconds.toFixed(1).padStart(6),
      sample.phase.padEnd(11),
      sample.x.toFixed(0).padStart(5),
      sample.y.toFixed(0).padStart(5),
      sample.z.toFixed(0).padStart(6),
      sample.clearance.toFixed(1).padStart(6),
      sample.speed.toFixed(1).padStart(6),
      sample.throttle.toFixed(2).padStart(9),
      String(sample.goArounds).padStart(3),
    )
  }
}

it.runIf(process.env.DS19_BENCH)('DS19 fixed-manifest landing benchmark', () => {
  const gear = trialGear()
  const results: TrialResult[] = []
  const traceIds = new Set(['south-120-toward', 'north-320-away'])

  // Warm up the shared JIT paths before measuring.
  runLandingTrial(findLandingScenario('south-120-toward'), {
    controller: createWingmanLandingController(), gear, maxSeconds: 180,
  })

  let totalFullMs = 0
  let totalTicks = 0
  for (const scenario of LANDING_SCENARIOS) {
    const started = performance.now()
    const result = runLandingTrial(scenario, {
      controller: createWingmanLandingController(), gear, maxSeconds: 180,
      trace: traceIds.has(scenario.id),
    })
    totalFullMs += performance.now() - started
    totalTicks += Math.round(result.elapsedSeconds / STEP_SECONDS)
    results.push(result)
  }

  let totalControllerMs = 0
  let totalControllerSteps = 0
  for (const scenario of LANDING_SCENARIOS) {
    const { controller, stats } = timedController()
    runLandingTrial(scenario, { controller, gear, maxSeconds: 180 })
    const measured = stats()
    totalControllerMs += measured.controllerMs
    totalControllerSteps += measured.steps
  }

  console.log('\nDS19 benchmark table (fixed manifest, 60 Hz physics, real Camel Flight.tick)')
  console.log('scenario           start                                      grade      time(s) go  touchdown        stop             failure')
  for (const result of results) {
    const scenario = LANDING_SCENARIOS.find(s => s.id === result.scenarioId)!
    const td = result.touchdown
    const stop = result.stop
    const grade = td?.grade ?? '-'
    const touchdown = td ? `(${td.x.toFixed(0)},${td.z.toFixed(0)})` : '-'
    const stopText = stop ? `(${stop.x.toFixed(0)},${stop.z.toFixed(0)})` : '-'
    console.log(
      result.scenarioId.padEnd(18),
      startLabel(scenario).padEnd(42),
      grade.padEnd(10),
      result.elapsedSeconds.toFixed(1).padStart(7),
      String(result.goArounds).padStart(2),
      ' ' + touchdown.padEnd(15),
      stopText.padEnd(16),
      result.failure ?? '-',
    )
  }

  const summary = summarizeTrials(results)
  console.log('\nSummary', JSON.stringify(summary))
  const failed = results.filter(result => !result.passed)
  console.log(failed.length === 0
    ? 'Failures: none'
    : 'Failures: ' + failed.map(result => `${result.scenarioId}: ${result.failure}`).join('; '))
  console.log(
    `CPU: full harness ${totalFullMs.toFixed(1)} ms total, ` +
    `${(totalFullMs / results.length).toFixed(2)} ms/trial, ` +
    `${((totalFullMs * 1000) / totalTicks).toFixed(2)} us/fixed tick; ` +
    `controller step ${(totalControllerMs * 1000 / totalControllerSteps).toFixed(2)} us/tick ` +
    `(${totalControllerSteps} ticks).`,
  )

  for (const id of traceIds) {
    const result = results.find(entry => entry.scenarioId === id)!
    printTrace(id, result)
  }

  console.log('\nBlocked / cancellation checks')
  const before = runLandingTrial(findLandingScenario('north-120-toward'), {
    controller: createWingmanLandingController(), gear, maxSeconds: 180,
    runwayOccupied: ({ timeSeconds }) => timeSeconds < 20,
  })
  let blockedAt: number | undefined
  const onFinal = runLandingTrial(findLandingScenario('south-120-toward'), {
    controller: createWingmanLandingController(), gear, maxSeconds: 180,
    runwayOccupied: ({ timeSeconds, phase, flight }) => {
      if (blockedAt === undefined && phase === 'final' && flight.clearance <= 30) blockedAt = timeSeconds
      return blockedAt !== undefined && timeSeconds < blockedAt + 12
    },
  })
  const permanent = runLandingTrial(findLandingScenario('north-120-toward'), {
    controller: createWingmanLandingController(), gear, maxSeconds: 100, runwayOccupied: true,
  })
  const cancelled = runLandingTrial(findLandingScenario('south-120-toward'), {
    controller: createWingmanLandingController(), gear, maxSeconds: 120, cancelAtSeconds: 60,
  })
  for (const [label, result] of [
    ['blocked-before-final', before],
    ['blocked-on-final', onFinal],
    ['permanently-blocked', permanent],
    ['cancelled', cancelled],
  ] as const) {
    console.log(
      label.padEnd(22),
      `outcome=${result.outcome}`.padEnd(24),
      `grade=${result.grade ?? '-'}`.padEnd(16),
      `t=${result.elapsedSeconds.toFixed(1)}s`.padEnd(10),
      `go=${result.goArounds}`,
      `blockedTouchdown=${result.blockedTouchdown}`,
      `lastPhase=${result.lastControllerPhase}`,
      `minClearance=${result.minClearance.toFixed(1)}m`,
      `maxRange=${result.maxRange.toFixed(0)}m`,
    )
  }

  expect(summary.safeStop).toBeGreaterThanOrEqual(22)
  expect(summary.blockedTouchdown).toBe(0)
})
