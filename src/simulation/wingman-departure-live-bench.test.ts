import { performance } from 'node:perf_hooks'
import { expect, it } from 'vitest'
import { createSopwithCamel } from '../aircraft'
import { readGear, surface } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { gentlePilotControls } from '../campaign/campaign-flight-test-helpers'
import { CombatSession } from './combat-session'
import { wingmanDeparturePose } from './wingman-departure'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()

function pose(x: number, z: number, y: number, speed = 40) {
  const state = createFlightState(speed)
  state.position.set(x, y, z)
  return state
}

interface TraceRow {
  second: number
  phase: string | null
  label: string
  x: number
  y: number
  z: number
  speed: number
  throttle: number
  runwayBlocked: boolean
  stationError: number | null
}

function run(delayedSeconds: number, trace: TraceRow[] = []) {
  const player = new Flight(gear, 'ground')
  player.fly()
  const s = new CombatSession(surface, {
    continuous: true, difficulty: 'Recruit', seed: 1,
    poses: {
      player: player.state,
      wingman: wingmanDeparturePose(gear),
      enemyLead: pose(0, -900, -10),
      enemyWing: pose(100, -1000, -10),
    },
    friendlyBase: { x: 0, z: 0 },
    wingmanReturn: { gear },
    wingmanDeparture: { gear },
  })
  let time = 0
  let liftoffAt = -1
  let digest = 2166136261
  const mix = (value: number) => {
    digest = Math.imul(digest ^ (Math.round(value * 1e6) | 0), 16777619) >>> 0
  }
  let previousPhase: string | null | undefined
  let nextSample = 0
  let ticks = 0
  let sawFormation = false
  let maxStep = 0
  let previousPosition = s.aircraft('wingman').state.position.clone()
  const started = performance.now()
  for (; ticks < 240 * 60; ticks++) {
    const idle = time < delayedSeconds
    const gentle = gentlePilotControls(player, time, liftoffAt)
    const ui: Controls = {
      boost: false, roll: 0, pitch: 0, power: 0, brake: false, fire: false,
      ...(idle
        ? { roll: 0, pitch: 0, power: 0, brake: true, fire: false }
        : gentle),
    }
    s.step({
      flight: { throttle: player.throttle, roll: 0, pitch: 0 },
      trigger: false,
      advancePose: () => {
        player.tick(ui, true)
        return player.state
      },
    }, player.grounded)
    time += STEP_SECONDS
    if (!player.grounded && liftoffAt < 0) liftoffAt = time
    const wing = s.aircraft('wingman')
    const snap = wing.departure
    const phase = snap?.phase ?? null
    if (phase === 'formation') sawFormation = true
    const step = wing.state.position.distanceTo(previousPosition)
    maxStep = Math.max(maxStep, step)
    previousPosition = wing.state.position.clone()
    mix(wing.state.position.x)
    mix(wing.state.position.y)
    mix(wing.state.position.z)
    mix(wing.state.speed)
    mix(wing.throttle)
    mix(wing.state.orientation.x)
    mix(wing.state.orientation.y)
    if (snap) {
      mix(snap.phase.length)
      mix(snap.runwayBlocked ? 1 : 0)
    }
    if ((trace && (phase !== previousPhase || time + 1e-9 >= nextSample))) {
      if (time + 1e-9 >= nextSample) nextSample = Math.floor(time + 1e-9) + 5
      trace.push({
        second: Math.round(time * 10) / 10,
        phase,
        label: snap?.label ?? wing.status ?? '',
        x: Math.round(wing.state.position.x * 10) / 10,
        y: Math.round(wing.state.position.y * 10) / 10,
        z: Math.round(wing.state.position.z * 10) / 10,
        speed: Math.round(wing.state.speed * 10) / 10,
        throttle: Math.round(wing.throttle * 100) / 100,
        runwayBlocked: !!snap?.runwayBlocked,
        stationError: snap?.stationError === null || snap?.stationError === undefined
          ? null : Math.round(snap.stationError * 10) / 10,
      })
    }
    previousPhase = phase
    if (sawFormation && snap === null) { ticks++; break }
  }
  const ms = performance.now() - started
  const wing = s.aircraft('wingman')
  return {
    ms, ticks, digest: digest.toString(16).padStart(8, '0'),
    elapsed: ticks * STEP_SECONDS,
    maxStep,
    final: {
      id: wing.id, pilotId: wing.pilotId, position: wing.state.position.toArray(),
      speed: wing.state.speed, throttle: wing.throttle, order: wing.order,
      status: wing.status, departure: wing.departure,
      damage: wing.damage.condition,
    },
  }
}

it.runIf(process.env.DS22_BENCH)('DS22 live wingman departure replay trace and cost', () => {
  const trace: TraceRow[] = []
  const first = run(60, trace)
  const second = run(60)
  const third = run(60)
  expect(second.digest).toBe(first.digest)
  expect(third.digest).toBe(first.digest)
  expect(second.final).toEqual(first.final)
  expect(first.final.departure).toBeNull()
  expect(first.maxStep).toBeLessThan(1)
  const times = [first.ms, second.ms, third.ms].sort((a, b) => a - b)
  const median = times[1]!
  console.log('\nDS22 live departure benchmark (60 Hz fixed ticks; player delayed 60 s; median of 3)')
  console.log(`${first.ticks} ticks (${first.elapsed.toFixed(1)} s), ` +
    `${median.toFixed(1)} ms total, ${(median * 1000 / first.ticks).toFixed(2)} us/tick, ` +
    `digest ${first.digest}, max wingman step ${first.maxStep.toFixed(4)} m/tick`)
  console.log('Trace (phase changes + 5 s samples):')
  for (const row of trace) {
    console.log([
      row.second.toFixed(1).padStart(5),
      (row.phase ?? 'handoff').padEnd(9),
      row.label.padEnd(16),
      `x=${row.x.toFixed(1).padStart(7)}`,
      `y=${row.y.toFixed(1).padStart(5)}`,
      `z=${row.z.toFixed(1).padStart(7)}`,
      `v=${row.speed.toFixed(1).padStart(4)}`,
      `thr=${row.throttle.toFixed(2)}`,
      `blocked=${row.runwayBlocked ? 'yes' : 'no'} `,
      `err=${row.stationError === null ? '-' : row.stationError.toFixed(1)}`,
    ].join(' '))
  }
}, 30000)
