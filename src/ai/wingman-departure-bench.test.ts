import { performance } from 'node:perf_hooks'
import { expect, it } from 'vitest'
import { STEP_SECONDS } from '../physics/flight'
import {
  DEPARTURE_ACCEPTANCE,
  runDepartureTrial,
  summarizeDepartureTrials,
  trialGear,
  type DepartureResult,
} from './wingman-departure-harness'
import {
  DEPARTURE_SCENARIOS,
  findDepartureScenario,
  type DepartureScenario,
} from './wingman-departure-manifest'
import {
  createWingmanDepartureController,
  type DepartureStepInput,
  type WingmanDepartureController,
  type WingmanDepartureDecision,
} from './wingman-departure'

function timedController() {
  const inner = createWingmanDepartureController()
  let controllerMs = 0
  let steps = 0
  const controller: WingmanDepartureController = {
    get phase() { return inner.phase },
    get departureDirection() { return inner.departureDirection },
    get joined() { return inner.joined },
    step(input: DepartureStepInput): WingmanDepartureDecision {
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

function startLabel(scenario: DepartureScenario) {
  const player = scenario.player
    ? `${scenario.player.kind}@${scenario.player.delaySeconds}s`
    : 'clear'
  return `${scenario.start.kind} (${scenario.start.x},${scenario.start.z}) ${scenario.departureDirection} ` +
    `lead=${scenario.lead.profile} player=${player}`
}

function printTrace(id: string, result: DepartureResult) {
  console.log(`\nRepresentative trace: ${id} (${result.outcome})`)
  console.log('  t(s)  phase       x     y     z   clear  speed  thr    err  rx    rz')
  const trace = result.trace ?? []
  for (const [index, sample] of trace.entries()) {
    const phaseChange = index === 0 || trace[index - 1]!.phase !== sample.phase
    const regular = Math.abs(sample.timeSeconds - Math.round(sample.timeSeconds)) < 1e-6 &&
      Math.round(sample.timeSeconds) % 5 === 0
    if (!phaseChange && !regular) continue
    console.log(
      sample.timeSeconds.toFixed(1).padStart(6),
      sample.phase.padEnd(10),
      sample.x.toFixed(0).padStart(6),
      sample.y.toFixed(0).padStart(5),
      sample.z.toFixed(0).padStart(6),
      sample.clearance.toFixed(1).padStart(6),
      sample.speed.toFixed(1).padStart(6),
      sample.throttle.toFixed(2).padStart(5),
      (sample.stationError ?? 0).toFixed(1).padStart(6),
      (sample.station?.[0] ?? 0).toFixed(0).padStart(5),
      (sample.station?.[2] ?? 0).toFixed(0).padStart(5),
    )
  }
}

function checkLine(label: string, result: DepartureResult) {
  console.log(
    label.padEnd(26),
    `outcome=${result.outcome}`.padEnd(24),
    `t=${result.elapsedSeconds.toFixed(1)}s`.padEnd(10),
    `lift=${result.liftoffSeconds === null ? '-' : result.liftoffSeconds.toFixed(1)}`.padEnd(11),
    `phase=${result.lastControllerPhase}`.padEnd(20),
    `groundMotion=${result.blockedLaunch ? 'YES' : 'no'}`,
    `incursions=${result.runwayIncursions}`,
    `minSep=${result.minSeparationLead.toFixed(1)}m`,
    `final=${result.finalFlightPhase}/${result.finalSpeed.toFixed(1)}mps`,
  )
}

it.runIf(process.env.DS21_BENCH)('DS21 fixed-manifest departure benchmark', () => {
  const gear = trialGear()
  const traceIds = new Set([
    'baseline-clear-north',
    'south-player-delay-20',
    'east-parked-player-delay-15',
  ])
  // Warm up shared physics and controller paths before measuring.
  runDepartureTrial(findDepartureScenario('baseline-clear-north'), {
    controller: createWingmanDepartureController(), gear,
  })

  const results: DepartureResult[] = []
  let totalFullMs = 0
  let totalTicks = 0
  for (const scenario of DEPARTURE_SCENARIOS) {
    const started = performance.now()
    const result = runDepartureTrial(scenario, {
      controller: createWingmanDepartureController(), gear,
      trace: traceIds.has(scenario.id),
    })
    totalFullMs += performance.now() - started
    totalTicks += Math.round(result.elapsedSeconds / STEP_SECONDS)
    results.push(result)
  }

  let totalControllerMs = 0
  let totalControllerSteps = 0
  for (const scenario of DEPARTURE_SCENARIOS) {
    const { controller, stats } = timedController()
    runDepartureTrial(scenario, { controller, gear })
    const measured = stats()
    totalControllerMs += measured.controllerMs
    totalControllerSteps += measured.steps
  }

  console.log('\nDS21 departure benchmark table (fixed 10-start manifest, 60 Hz physics, real Camel Flight.tick)')
  console.log('scenario                        start                                      outcome       time(s) lift  join  err   sepL  sepP  alt  joinAlt obs   phases')
  for (const result of results) {
    const scenario = DEPARTURE_SCENARIOS.find(s => s.id === result.scenarioId)!
    console.log(
      result.scenarioId.padEnd(31),
      startLabel(scenario).padEnd(58),
      result.outcome.padEnd(14),
      result.elapsedSeconds.toFixed(1).padStart(6),
      (result.liftoffSeconds === null ? '-' : result.liftoffSeconds.toFixed(1)).padStart(5),
      (result.stableJoinSeconds === null ? '-' : result.stableJoinSeconds.toFixed(1)).padStart(5),
      (result.stationErrorAtJoin === null ? '-' : result.stationErrorAtJoin.toFixed(1)).padStart(5),
      result.minSeparationLead.toFixed(1).padStart(5),
      (result.minSeparationPlayer === null ? '-' : result.minSeparationPlayer.toFixed(1)).padStart(5),
      result.maxAltitudeAgl.toFixed(1).padStart(4),
      (result.joinAltitudeAgl === null ? '-' : result.joinAltitudeAgl.toFixed(1)).padStart(6),
      (result.minGroundObstacleClearance === null ? '-' : result.minGroundObstacleClearance.toFixed(1)).padStart(5),
      result.phasesVisited.join('>'),
    )
  }

  const summary = summarizeDepartureTrials(results)
  console.log('\nAcceptance:', JSON.stringify(DEPARTURE_ACCEPTANCE))
  console.log('Summary:', JSON.stringify(summary))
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
    printTrace(id, results.find(result => result.scenarioId === id)!)
  }

  console.log('\nBlocked / aborted-player / cancellation checks')
  const northBlocked = runDepartureTrial(findDepartureScenario('baseline-clear-north'), {
    controller: createWingmanDepartureController(), gear, maxSeconds: 180,
    runwayOccupied: ({ timeSeconds }) => timeSeconds < 25,
  })
  const eastBlocked = runDepartureTrial(findDepartureScenario('east-parked-gentle-left'), {
    controller: createWingmanDepartureController(), gear, maxSeconds: 180,
    runwayOccupied: ({ timeSeconds }) => timeSeconds < 70,
  })
  const abortedPlayer = results.find(result => result.scenarioId === 'north-player-abort-clear')!
  const persistent = runDepartureTrial(findDepartureScenario('baseline-clear-north'), {
    controller: createWingmanDepartureController({ holdLimitSeconds: 10 }),
    gear, maxSeconds: 40, runwayOccupied: true,
  })
  const cancelRoll = runDepartureTrial(findDepartureScenario('baseline-clear-north'), {
    controller: createWingmanDepartureController(), gear, maxSeconds: 20, cancelAtSeconds: 3,
  })
  const cancelAirborne = runDepartureTrial(findDepartureScenario('baseline-clear-north'), {
    controller: createWingmanDepartureController(), gear, maxSeconds: 45, cancelAtSeconds: 20,
  })
  checkLine('north-blocked-25s', northBlocked)
  checkLine('east-hold-short-70s', eastBlocked)
  checkLine('player-abort-clear', abortedPlayer)
  checkLine('persistent-block-10s', persistent)
  checkLine('cancel-roll-3s', cancelRoll)
  checkLine('cancel-airborne-20s', cancelAirborne)
  console.log('\nSafety detail:')
  for (const [label, result] of [
    ['north-blocked-25s', northBlocked],
    ['east-hold-short-70s', eastBlocked],
    ['player-abort-clear', abortedPlayer],
    ['persistent-block-10s', persistent],
    ['cancel-roll-3s', cancelRoll],
    ['cancel-airborne-20s', cancelAirborne],
  ] as const) {
    console.log(
      label.padEnd(24),
      `runwayIncursions=${result.runwayIncursions}`,
      `blockedSpeed=${result.maxBlockedRunwaySpeed.toFixed(2)}`,
      `blockedThrottle=${result.maxBlockedRunwayThrottle.toFixed(2)}`,
      `minSepL=${result.minSeparationLead.toFixed(1)}m`,
      `minSepP=${result.minSeparationPlayer === null ? '-' : result.minSeparationPlayer.toFixed(1) + 'm'}`,
      `obs=${result.minGroundObstacleClearance?.toFixed(1) ?? '-'}m`,
      `issues=${result.issues.join(',') || '-'}`,
    )
  }

  expect(summary.joined).toBe(10)
  expect(summary.crash).toBe(0)
  expect(summary.timeout).toBe(0)
  expect(summary.blockedLaunch).toBe(0)
  expect(summary.runwayIncursion).toBe(0)
  expect(summary.unsafeSeparation).toBe(0)
  expect(summary.obstacleClearance).toBe(0)
  expect(northBlocked.passed).toBe(true)
  expect(eastBlocked.passed).toBe(true)
  expect(abortedPlayer.passed).toBe(true)
  expect(persistent.liftoffSeconds).toBeNull()
  expect(persistent.lastControllerPhase).toBe('aborted')
  expect(cancelRoll.liftoffSeconds).toBeNull()
  expect(cancelRoll.lastControllerPhase).toBe('aborted')
  expect(cancelAirborne.lastControllerPhase).toBe('aborted')
  expect(cancelAirborne.issues).not.toContain('crash')
}, 30000)
