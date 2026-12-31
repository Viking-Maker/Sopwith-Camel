import { expect, it } from 'vitest'
import { createSopwithCamel } from '../aircraft'
import { AircraftDamage } from '../flight/damage'
import { readGear } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { TeamFlight } from '../flight/team-flight'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import type { AirfieldService } from '../simulation/airfield'
import { newCampaign } from './campaign'
import { gentlePilotControls } from './campaign-flight-test-helpers'
import { CampaignMission } from './mission'
import { recruit } from './personnel'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()

interface TraceRow {
  tick: number
  label: string
  x: number
  z: number
  grounded: boolean
  departure: string | null
  returning: string | null
  job: string | null
  progress: number
  status: string
}

function mix(hash: number, value: number) {
  return Math.imul(hash ^ (Math.round(value * 1e6) | 0), 16777619) >>> 0
}

function runTrace() {
  const c = newCampaign('ds27-trace', 98, recruit(() => .25), 21)
  c.aircraft[1]!.fuel = .5
  c.aircraft[1]!.stores = .4
  const flight = new Flight(gear, 'ground')
  const m = new CampaignMission(c, 'patrol', flight, 'Recruit')
  const team = new TeamFlight(m.session, m)
  flight.fly()
  let clock = 0
  let liftoffAt = -1
  let hash = 2166136261
  let lastStatus = ''
  const rows: TraceRow[] = []
  let previousPosition = m.session.aircraft('wingman').state.position.clone()
  let maxGroundStep = 0
  function sample(label: string, force = false) {
    const wing = m.session.aircraft('wingman')
    const service = m.wingmanService
    const status = [service.label, wing.returningToBase?.controllerPhase ?? '',
      wing.departure?.phase ?? '', wing.departureHandoff?.reason ?? ''].join('|')
    if (!force && status === lastStatus && m.session.tick % 300 !== 0) return
    lastStatus = status
    rows.push({
      tick: m.session.tick, label,
      x: Math.round(wing.state.position.x * 10) / 10,
      z: Math.round(wing.state.position.z * 10) / 10,
      grounded: flight.grounded,
      departure: wing.departure?.phase ?? null,
      returning: wing.returningToBase?.status ?? null,
      job: service.job?.kind ?? null,
      progress: service.job ? Math.round(service.job.progress * 100) / 100 : 0,
      status,
    })
  }
  function tick(controls: Controls) {
    team.advance(STEP_SECONDS, flight, controls, () => {})
    clock += STEP_SECONDS
    if (!flight.grounded && liftoffAt < 0) liftoffAt = clock
    const wing = m.session.aircraft('wingman')
    const p = wing.state.position
    const ground = wing.departure?.grounded || wing.returningToBase?.status === 'taxiing'
    if (ground) maxGroundStep = Math.max(maxGroundStep, p.distanceTo(previousPosition))
    previousPosition = p.clone()
    hash = mix(hash, p.x)
    hash = mix(hash, p.y)
    hash = mix(hash, p.z)
    hash = mix(hash, wing.state.speed)
    hash = mix(hash, wing.throttle)
    hash = mix(hash, wing.returningToBase?.status.length ?? 0)
    hash = mix(hash, wing.departure?.phase.length ?? 0)
    hash = mix(hash, m.wingmanService.fuel ?? -1)
    hash = mix(hash, m.wingmanService.stores ?? -1)
  }
  const ZERO: Controls = { boost: false, roll: 0, pitch: 0, power: 0 }
  function advance(count: number, controls: Controls = ZERO) {
    for (let i = 0; i < count; i++) tick(controls)
  }
  function advanceGentle(count: number) {
    for (let i = 0; i < count; i++) {
      tick({ ...ZERO, ...gentlePilotControls(flight, clock, liftoffAt) })
    }
  }
  function placeAirborne() {
    const state = createFlightState(40)
    state.position.set(500, 300, 500)
    flight.state = flight.previous = state
    flight.phase = 'Airborne'
    flight.landing = undefined
    flight.throttle = .64
  }
  const service = (m as unknown as { service: AirfieldService }).service
  const frame = service.damageFor(c.aircraft[1]!.id) as AircraftDamage

  advance(2)
  for (const role of ['enemyLead', 'enemyWing'] as const) m.session.aircraft(role).state.position.y = -10
  advance(2)
  sample('mission start', true)
  for (let i = 0; i < 220 * 60; i++) {
    advanceGentle(1)
    const wing = m.session.aircraft('wingman')
    if (!flight.grounded && wing.departure === null && !wing.damage.destroyed) break
  }
  sample('joined', true)
  const snapshot = frame.getSnapshot()
  frame.restoreCondition({
    ...snapshot,
    condition: { ...snapshot.condition, engine: .85, structure: .9, pilot: .6 },
  })
  placeAirborne()
  expect(m.session.command('return-to-base')).toBe(true)
  sample('return ordered', true)
  for (let i = 0; i < 320 * 60; i++) {
    advanceGentle(1)
    sample('')
    if (m.session.aircraft('wingman').returningToBase?.parked) break
  }
  sample('parked at apron', true)
  for (const job of ['repair', 'refuel', 'rearm', 'treat'] as const) {
    expect(m.serviceWingman(job)).toBeNull()
    sample(`${job} requested`, true)
    const ticks = job === 'repair' ? 300 : job === 'refuel' || job === 'rearm' ? 180 : 600
    for (let i = 0; i < ticks; i++) {
      advance(1)
      if (i === Math.floor(ticks / 2)) sample(`${job} midpoint`, true)
    }
    sample(`${job} complete`, true)
  }
  expect(m.rejoinWingman()).toBeNull()
  sample('rejoin requested', true)
  for (let i = 0; i < 260 * 60; i++) {
    advanceGentle(1)
    sample('')
    const wing = m.session.aircraft('wingman')
    if (wing.departure === null && wing.state.position.y > 50 && !wing.damage.destroyed) break
  }
  sample('rejoined handoff', true)
  return {
    rows, hash: hash.toString(16).padStart(8, '0'), maxGroundStep,
    final: m.session.aircraft('wingman').state.position.toArray(),
    fuel: m.wingmanService.fuel, stores: m.wingmanService.stores,
    tick: m.session.tick,
  }
}

it.runIf(process.env.DS27_TRACE)('DS27 fixed-step service and relaunch trace', () => {
  const first = runTrace()
  const second = runTrace()
  expect(second.hash).toBe(first.hash)
  expect(second.final).toEqual(first.final)
  expect(second.tick).toBe(first.tick)
  expect(first.maxGroundStep).toBeLessThan(0.5)
  expect(first.fuel).toBeGreaterThan(.8)
  expect(first.fuel).toBeLessThan(1)
  expect(first.stores).toBe(1)
  console.log('\nDS27 fixed-step wingman service and relaunch trace (60 Hz)')
  console.log('t(s)    tick   x      z      dep        return    job      prog  status')
  for (const row of first.rows) {
    console.log(
      (row.tick * STEP_SECONDS).toFixed(1).padStart(6) + ' ' +
      String(row.tick).padStart(6) + ' ' +
      row.x.toFixed(1).padStart(6) + ' ' +
      row.z.toFixed(1).padStart(6) + ' ' +
      (row.departure ?? '-').padEnd(10) + ' ' +
      (row.returning ?? '-').padEnd(9) + ' ' +
      (row.job ?? '-').padEnd(8) + ' ' +
      row.progress.toFixed(2).padStart(4) + '  ' +
      row.label + ' [' + row.status + ']',
    )
  }
  console.log(`Digest ${first.hash}, ${first.tick} ticks, max grounded movement ` +
    `${first.maxGroundStep.toFixed(4)} m/tick, final (${first.final.map(v => v.toFixed(1)).join(', ')})`)
}, 60000)
