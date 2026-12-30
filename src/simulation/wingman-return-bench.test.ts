import { performance } from 'node:perf_hooks'
import { expect, it } from 'vitest'
import { createSopwithCamel } from '../aircraft'
import { readGear, surface } from '../flight/ground'
import { createFlightState, STEP_SECONDS, type FlightState } from '../physics/flight'
import { CombatSession } from './combat-session'

const plane = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(plane)
plane.dispose()

const pose = (x: number, z: number, y: number, speed = 40) => {
  const state = createFlightState(speed)
  state.position.set(x, y, z)
  return state
}
const neutral = { flight: { throttle: 0.64, roll: 0, pitch: 0 }, trigger: false }

function mix(hash: number, value: number) {
  return Math.imul(hash ^ (Math.round(value * 1e6) | 0), 16777619) >>> 0
}

function session(withReturn: boolean) {
  return new CombatSession(surface, {
    continuous: true, difficulty: 'Recruit', seed: 1,
    poses: {
      player: pose(500, 500, 300, 40),
      wingman: pose(-150, 350, 170, 36),
      enemyLead: pose(0, -900, -10, 40),
      enemyWing: pose(100, -1000, -10, 40),
    },
    friendlyBase: { x: 0, z: 0 },
    wingmanReturn: withReturn ? { gear } : undefined,
  })
}

function prepare(s: CombatSession) {
  for (let i = 0; i < 3; i++) s.step(neutral)
  expect(s.command('return-to-base')).toBe(true)
}

function baseline() {
  const s = session(false)
  prepare(s)
  const started = performance.now()
  for (let i = 0; i < 6600; i++) s.step(neutral)
  const ms = performance.now() - started
  return { ms, ticks: 6600, final: s.aircraft('wingman').state.position.toArray() }
}

function integrated() {
  const s = session(true)
  prepare(s)
  let hash = 2166136261
  let maxStep = 0
  let previous: FlightState | undefined
  const started = performance.now()
  let ticks = 0
  for (; ticks < 18000; ticks++) {
    s.step(neutral)
    const wing = s.aircraft('wingman')
    const snap = wing.returningToBase!
    if (previous) maxStep = Math.max(maxStep, wing.state.position.distanceTo(previous.position))
    previous = wing.state
    hash = mix(hash, wing.state.position.x)
    hash = mix(hash, wing.state.position.z)
    hash = mix(hash, wing.state.speed)
    hash = mix(hash, wing.throttle)
    hash = mix(hash, snap.goArounds)
    for (let i = 0; i < snap.status.length; i++) hash = Math.imul(hash ^ snap.status.charCodeAt(i), 16777619) >>> 0
    if (snap.parked) { ticks++; break }
  }
  const ms = performance.now() - started
  const wing = s.aircraft('wingman')
  return {
    ms, ticks,
    digest: hash.toString(16).padStart(8, '0'),
    parked: wing.returningToBase?.parked ?? false,
    touchdown: wing.returningToBase?.touchdown ?? null,
    position: wing.state.position.toArray(),
    maxStep,
  }
}

it.runIf(process.env.DS20_BENCH)('DS20 integrated Return to Base replay and cost', () => {
  baseline()
  integrated()
  const beforeRuns = [baseline(), baseline(), baseline()]
  const integratedRuns = [integrated(), integrated(), integrated()]
  const before = [...beforeRuns].sort((a, b) => a.ms - b.ms)[1]!
  const after = [...integratedRuns].sort((a, b) => a.ms - b.ms)[1]!
  const first = integratedRuns[0]!
  for (const replay of integratedRuns.slice(1)) {
    expect(replay.digest).toBe(first.digest)
    expect(replay.ticks).toBe(first.ticks)
    expect(replay.parked).toBe(first.parked)
    expect(replay.touchdown).toEqual(first.touchdown)
    expect(replay.position).toEqual(first.position)
    expect(replay.maxStep).toBe(first.maxStep)
  }
  expect(first.parked).toBe(true)
  expect(first.maxStep).toBeLessThan(1)
  console.log('\nDS20 Return to Base benchmark (60 Hz fixed ticks, real Camel physics; median of 3)')
  console.log(`Before (old C10 return steering, ${before.ticks} ticks): ${before.ms.toFixed(1)} ms total, ` +
    `${(before.ms * 1000 / before.ticks).toFixed(2)} us/tick`)
  console.log(`After (DS20 landing + taxi, ${after.ticks} ticks): ${after.ms.toFixed(1)} ms total, ` +
    `${(after.ms * 1000 / after.ticks).toFixed(2)} us/tick`)
  console.log(`Replay (${first.ticks} ticks): ${first.ms.toFixed(1)} ms total, digest ${first.digest}, ` +
    `touchdown ${JSON.stringify(first.touchdown)}, park (${first.position.map(v => v.toFixed(1)).join(', ')})`)
  console.log(`Fixed-step continuity: max wingman movement ${first.maxStep.toFixed(4)} m/tick, ` +
    `elapsed ${(first.ticks * STEP_SECONDS).toFixed(1)} s`)
}, 30000)
