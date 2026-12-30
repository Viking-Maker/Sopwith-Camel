import { performance } from 'node:perf_hooks'
import { expect, it } from 'vitest'
import { Vector3 } from 'three'
import { createSopwithCamel } from '../aircraft'
import { approach } from '../flight/airfield-drill'
import { AircraftDamage } from '../flight/damage'
import { readGear, surface } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { TeamFlight } from '../flight/team-flight'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { gentlePilotControls } from '../campaign/campaign-flight-test-helpers'
import { newCampaign } from '../campaign/campaign'
import { CampaignMission } from '../campaign/mission'
import { recruit } from '../campaign/personnel'
import { CombatSession, aircraftIds } from './combat-session'
import { WINGMAN_EMERGENCY_CRITERIA, wingmanDeparturePose } from './wingman-departure'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()

function pose(x: number, z: number, y: number, speed = 40, heading = 0) {
  const state = createFlightState(speed)
  state.position.set(x, y, z)
  state.orientation.setFromAxisAngle(new Vector3(0, 1, 0), heading)
  return state
}

function createRun() {
  const playerDamage = new AircraftDamage(aircraftIds.player)
  const playerFlight = new Flight(gear, 'ground', playerDamage)
  playerFlight.fly()
  const wingDamage = new AircraftDamage(aircraftIds.wingman)
  const s = new CombatSession(surface, {
    continuous: true, difficulty: 'Recruit', seed: 1,
    poses: {
      player: playerFlight.state,
      wingman: wingmanDeparturePose(gear),
      enemyLead: pose(5000, 5000, 500, 40, Math.PI),
      enemyWing: pose(5100, 5100, 500, 40, Math.PI),
    },
    friendlyBase: { x: 0, z: 0 },
    wingmanReturn: { gear },
    wingmanDeparture: { gear },
  })
  s.bindFriendly('player', 'P1', playerDamage)
  s.bindFriendly('wingman', 'P2', wingDamage)
  return { s, playerFlight, playerDamage, wingDamage, time: 0, liftoffAt: -1 }
}
type Run = ReturnType<typeof createRun>

function stepRun(run: Run) {
  const lost = !!run.playerDamage.isDestroyed
  const partial = gentlePilotControls(run.playerFlight, run.time, run.liftoffAt)
  const ui: Controls = {
    boost: false, roll: 0, pitch: 0, power: 0, brake: false, fire: false, ...partial,
  }
  const events = lost
    ? run.s.step({ flight: { throttle: 0, roll: 0, pitch: 0 }, trigger: false })
    : run.s.step({
        flight: { throttle: run.playerFlight.throttle, roll: 0, pitch: 0 },
        trigger: false,
        advancePose: () => {
          run.playerFlight.tick(ui, true)
          return run.playerFlight.state
        },
      }, run.playerFlight.grounded)
  run.time += STEP_SECONDS
  if (!lost && !run.playerFlight.grounded && run.liftoffAt < 0) run.liftoffAt = run.time
  return events
}

function placeEnemy(
  s: CombatSession,
  role: 'enemyLead' | 'enemyWing',
  position: { x: number; y: number; z: number },
  heading = 0,
  speed = 40,
) {
  const state = s.aircraft(role).state as unknown as {
    position: { set(x: number, y: number, z: number): void }
    orientation: { setFromAxisAngle(axis: Vector3, angle: number): void }
    speed: number
  }
  state.position.set(position.x, position.y, position.z)
  state.orientation.setFromAxisAngle(new Vector3(0, 1, 0), heading)
  state.speed = speed
}

function criteriaOf(run: Run) {
  const wing = run.s.aircraft('wingman')
  const pos = wing.state.position
  const clearance = pos.y - surface(pos.x, pos.z)
  const airspeed = wing.state.speed
  const separation = pos.distanceTo(run.s.aircraft('player').state.position)
  return { clearance, airspeed, separation }
}

function toFormation(run: Run) {
  let maxStep = 0
  let previous = run.s.aircraft('wingman').state.position.clone()
  for (let tick = 0; tick < 240 * 60; tick++) {
    stepRun(run)
    const wing = run.s.aircraft('wingman')
    const step = wing.state.position.distanceTo(previous)
    maxStep = Math.max(maxStep, step)
    previous = wing.state.position.clone()
    if (wing.departure?.phase === 'formation') return { tick: run.s.tick, maxStep }
  }
  throw new Error('Departure did not reach formation')
}

function tickDigest(values: number[]) {
  let digest = 2166136261
  for (const value of values) {
    digest = Math.imul(digest ^ (Math.round(value * 1e6) | 0), 16777619) >>> 0
  }
  return digest.toString(16).padStart(8, '0')
}

function visibleThreatAtFormation() {
  const run = createRun()
  const formation = toFormation(run)
  const wing = run.s.aircraft('wingman')
  const p = wing.state.position
  placeEnemy(run.s, 'enemyLead', { x: p.x + 220, y: p.y + 10, z: p.z - 80 }, 1.1, 40)
  const injectedTick = run.s.tick
  let previous = wing.state.position.clone()
  let maxStep = 0
  let minClearance = Infinity
  let minSeparation = Infinity
  let decision = { clearance: 0, airspeed: 0, separation: 0 }
  let handoffTick = injectedTick
  let reason: string | null = null
  const values: number[] = []
  for (let tick = 0; tick < 120; tick++) {
    const pre = run.s.aircraft('wingman')
    if (pre.departure) decision = criteriaOf(run)
    stepRun(run)
    const current = run.s.aircraft('wingman')
    maxStep = Math.max(maxStep, current.state.position.distanceTo(previous))
    previous = current.state.position.clone()
    const pos = current.state.position
    minClearance = Math.min(minClearance, pos.y - surface(pos.x, pos.z))
    minSeparation = Math.min(minSeparation,
      pos.distanceTo(run.s.aircraft('player').state.position),
      pos.distanceTo(run.s.aircraft('enemyLead').state.position))
    values.push(pos.x, pos.y, pos.z, current.state.speed, current.velocity.x, current.velocity.y, current.velocity.z)
    if (current.departure === null) {
      handoffTick = run.s.tick
      reason = current.departureHandoff?.reason ?? null
      break
    }
  }
  return {
    formationTick: formation.tick, injectedTick, handoffTick,
    responseTicks: handoffTick - injectedTick,
    responseMs: (handoffTick - injectedTick) * STEP_SECONDS * 1000,
    reason, decision, maxStep, minClearance, minSeparation,
    digest: tickDigest(values),
  }
}

function lowClimbGate() {
  const run = createRun()
  let alertTick = -1
  let readyTick = -1
  let handoffTick = -1
  let alertAt = 0
  let decision = { clearance: 0, airspeed: 0, separation: 0 }
  let placed = false
  let maxStep = 0
  let previous = run.s.aircraft('wingman').state.position.clone()
  for (let tick = 0; tick < 200 * 60 && handoffTick < 0; tick++) {
    if (!placed) {
      stepRun(run)
      const wing = run.s.aircraft('wingman')
      const pos = wing.state.position
      if (wing.departure?.phase === 'climb' && !wing.departure.grounded &&
          pos.y - surface(pos.x, pos.z) >= 4) {
        placeEnemy(run.s, 'enemyLead', { x: pos.x + 320, y: pos.y + 60, z: pos.z }, 0, 40)
        placed = true
      }
      const step = wing.state.position.distanceTo(previous)
      maxStep = Math.max(maxStep, step)
      previous = wing.state.position.clone()
      continue
    }
    const pre = run.s.aircraft('wingman')
    if (alertTick < 0 && pre.departure?.emergency.reason === 'visible-threat') {
      alertTick = run.s.tick
      alertAt = criteriaOf(run).clearance
    }
    if (alertTick >= 0 && pre.departure && readyTick < 0) {
      const criteria = criteriaOf(run)
      if (criteria.clearance >= WINGMAN_EMERGENCY_CRITERIA.clearance &&
          criteria.airspeed >= WINGMAN_EMERGENCY_CRITERIA.airspeed &&
          criteria.separation >= WINGMAN_EMERGENCY_CRITERIA.separation) {
        readyTick = run.s.tick
        decision = criteria
      }
    }
    stepRun(run)
    const wing = run.s.aircraft('wingman')
    maxStep = Math.max(maxStep, wing.state.position.distanceTo(previous))
    previous = wing.state.position.clone()
    if (wing.departure === null) handoffTick = run.s.tick
  }
  return {
    alertClearance: alertAt, alertTick, readyTick, handoffTick,
    afterSafeTicks: handoffTick - readyTick,
    afterSafeMs: (handoffTick - readyTick) * STEP_SECONDS * 1000,
    alertToHandoffTicks: handoffTick - alertTick,
    decision, maxStep,
    reason: run.s.aircraft('wingman').departureHandoff?.reason ?? null,
  }
}

function assistanceAndRepeats() {
  const run = createRun()
  run.s.command('help-me')
  let safeTick = -1
  let handoffTick = -1
  let decision = { clearance: 0, airspeed: 0, separation: 0 }
  let handoffReason = ''
  for (let tick = 0; tick < 240 * 60 && handoffTick < 0; tick++) {
    if (tick > 0 && tick % 30 === 0 && run.s.aircraft('wingman').departure) run.s.command('help-me')
    const pre = run.s.aircraft('wingman')
    if (pre.departure && safeTick < 0) {
      const criteria = criteriaOf(run)
      if (criteria.clearance >= WINGMAN_EMERGENCY_CRITERIA.clearance &&
          criteria.airspeed >= WINGMAN_EMERGENCY_CRITERIA.airspeed &&
          criteria.separation >= WINGMAN_EMERGENCY_CRITERIA.separation) {
        safeTick = run.s.tick
        decision = criteria
      }
    }
    stepRun(run)
    const wing = run.s.aircraft('wingman')
    if (wing.departure === null) {
      handoffTick = run.s.tick
      handoffReason = wing.departureHandoff?.reason ?? ''
    }
  }
  let repeatsStable = true
  for (let i = 0; i < 5; i++) {
    if (!run.s.command('help-me')) repeatsStable = false
    if (run.s.aircraft('wingman').departureHandoff?.tick !== handoffTick) repeatsStable = false
  }
  return {
    safeTick, handoffTick, afterSafeTicks: handoffTick - safeTick,
    afterSafeMs: (handoffTick - safeTick) * STEP_SECONDS * 1000,
    decision, handoffReason, repeatsStable,
    order: run.s.aircraft('wingman').order,
  }
}

function campaignDemo() {
  const c = newCampaign('ds26-bench', 98, recruit(() => 0.25), 21)
  const wingPlane = c.aircraft[1]!
  wingPlane.fuel = 0.8
  wingPlane.stores = 0.6
  const flight = new Flight(gear, 'ground')
  const m = new CampaignMission(c, 'intercept', flight, 'Recruit')
  const team = new TeamFlight(m.session, m)
  flight.fly()
  let clock = 0
  let liftoffAt = -1
  const advance = (n: number, input: boolean | Partial<Controls> = true) => {
    for (let i = 0; i < n; i++) {
      const preset = input === true ? gentlePilotControls(flight, clock, liftoffAt) : input === false ? {} : input
      const controls: Controls = { boost: false, roll: 0, pitch: 0, power: 0, ...preset }
      team.advance(STEP_SECONDS, flight, controls, () => {})
      clock += STEP_SECONDS
      if (!flight.grounded && liftoffAt < 0) liftoffAt = clock
    }
  }
  const stage = (role: 'enemyLead' | 'enemyWing', position: { x: number; y: number; z: number }, heading: number) => {
    const state = m.session.aircraft(role).state as unknown as {
      position: { set(x: number, y: number, z: number): void }
      orientation: { setFromAxisAngle(axis: Vector3, angle: number): void }
      speed: number
    }
    state.position.set(position.x, position.y, position.z)
    state.orientation.setFromAxisAngle(new Vector3(0, 1, 0), heading)
    state.speed = 40
  }
  stage('enemyLead', { x: 5000, y: 500, z: 5000 }, Math.PI)
  stage('enemyWing', { x: 5100, y: 500, z: 5100 }, Math.PI)
  let formationTick = -1
  for (let tick = 0; tick < 240 * 60 && formationTick < 0; tick++) {
    advance(1)
    if (m.session.aircraft('wingman').departure?.phase === 'formation') formationTick = m.session.tick
  }
  const wingPos = m.session.aircraft('wingman').state.position
  stage('enemyLead', { x: wingPos.x + 230, y: wingPos.y + 10, z: wingPos.z - 90 }, 1.1)
  stage('enemyWing', { x: wingPos.x + 300, y: wingPos.y + 30, z: wingPos.z + 60 }, -0.8)
  const elapsedBefore = (m as unknown as { elapsed: number }).elapsed
  let handoffTicks = 0
  while (m.session.aircraft('wingman').departure && handoffTicks < 30) {
    advance(1)
    handoffTicks++
  }
  const handoff = m.session.aircraft('wingman').departureHandoff
  let shotTick = -1
  for (let tick = 0; tick < 90 * 60 && shotTick < 0; tick++) {
    advance(1)
    if (m.session.aircraft('wingman').stats.shots > 0) shotTick = tick
  }
  const elapsedAfter = (m as unknown as { elapsed: number }).elapsed
  stage('enemyLead', { x: 0, y: -10, z: -1200 }, 0)
  stage('enemyWing', { x: 100, y: -10, z: -1200 }, 0)
  advance(2)
  const landing = createFlightState(25)
  landing.position.set(approach.x, gear.height + 1.5, approach.z)
  landing.orientation.setFromAxisAngle({ x: 1, y: 0, z: 0 }, -0.08)
  flight.state = flight.previous = landing
  flight.phase = 'Airborne'
  flight.landing = undefined
  flight.throttle = 0
  advance(95, { brake: true })
  advance(160, { brake: true })
  const result = m.result()
  const frame = result.frames.find(entry => entry.id === wingPlane.id)!
  return {
    formationTick, handoffTicks, reason: handoff?.reason, shotTick,
    timerTicks: elapsedAfter - elapsedBefore,
    shots: m.session.aircraft('wingman').stats.shots,
    fuel: wingPlane.fuel, frameFuel: frame.fuel ?? 1, frameStores: frame.stores ?? 1,
    objective: result.objective,
  }
}

it.runIf(process.env.DS26_BENCH)('DS26 emergency response timings, safety margins, cost and campaign demo', () => {
  const started = performance.now()
  const a = visibleThreatAtFormation()
  const b = visibleThreatAtFormation()
  expect(a.digest).toBe(b.digest)
  expect(a.reason).toBe('visible-threat')
  expect(a.responseTicks).toBeLessThanOrEqual(14)
  expect(a.maxStep).toBeLessThan(1)
  expect(a.decision.clearance).toBeGreaterThanOrEqual(WINGMAN_EMERGENCY_CRITERIA.clearance)
  expect(a.decision.airspeed).toBeGreaterThanOrEqual(WINGMAN_EMERGENCY_CRITERIA.airspeed)
  expect(a.decision.separation).toBeGreaterThanOrEqual(WINGMAN_EMERGENCY_CRITERIA.separation)
  const low = lowClimbGate()
  expect(low.reason).toBe('visible-threat')
  expect(low.afterSafeTicks).toBe(1)
  const assist = assistanceAndRepeats()
  expect(assist.handoffReason).toBe('assistance-order')
  expect(assist.afterSafeTicks).toBe(1)
  expect(assist.repeatsStable).toBe(true)
  expect(assist.order).toEqual({ kind: 'help-me', allyId: aircraftIds.player })
  const demo = campaignDemo()
  expect(demo.reason).toBe('visible-threat')
  expect(demo.handoffTicks).toBeLessThanOrEqual(15)
  expect(demo.shots).toBeGreaterThan(0)
  expect(demo.frameStores).toBeLessThan(0.6)
  expect(demo.frameFuel).toBeLessThan(0.8)
  const elapsed = performance.now() - started

  console.log('\nDS26 emergency departure benchmark (60 Hz fixed steps, real Camel Flight.tick)')
  console.log(`Total benchmark (2 visible + low climb + assistance + campaign): ${elapsed.toFixed(0)} ms`)
  console.log('\nFixed-step response times and safety margins:')
  const rows = [
    ['visible threat before 5 s handoff', `${a.responseTicks} ticks (${a.responseMs.toFixed(1)} ms)`,
      `${a.decision.clearance.toFixed(1)} m`, `${a.decision.airspeed.toFixed(1)} m/s`, `${a.decision.separation.toFixed(1)} m`],
    ['unsafe low climb alert -> handoff', `${low.alertToHandoffTicks} ticks (${(low.alertToHandoffTicks * STEP_SECONDS * 1000).toFixed(1)} ms)`,
      `${low.decision.clearance.toFixed(1)} m`, `${low.decision.airspeed.toFixed(1)} m/s`, `${low.decision.separation.toFixed(1)} m`],
    ['safe criteria met -> handoff (low climb)', `${low.afterSafeTicks} tick (${low.afterSafeMs.toFixed(1)} ms)`,
      `${low.decision.clearance.toFixed(1)} m`, `${low.decision.airspeed.toFixed(1)} m/s`, `${low.decision.separation.toFixed(1)} m`],
    ['safe criteria met -> handoff (Help me)', `${assist.afterSafeTicks} tick (${assist.afterSafeMs.toFixed(1)} ms)`,
      `${assist.decision.clearance.toFixed(1)} m`, `${assist.decision.airspeed.toFixed(1)} m/s`, `${assist.decision.separation.toFixed(1)} m`],
  ]
  for (const row of rows) console.log(row.join(' | '))
  console.log(`Thresholds: clearance >= ${WINGMAN_EMERGENCY_CRITERIA.clearance} m AGL, ` +
    `airspeed >= ${WINGMAN_EMERGENCY_CRITERIA.airspeed} m/s, separation >= ${WINGMAN_EMERGENCY_CRITERIA.separation} m`)
  console.log(`Visible-threat run margins: min clearance ${a.minClearance.toFixed(1)} m, ` +
    `min separation to lead/enemy ${a.minSeparation.toFixed(1)} m, max wingman step ${a.maxStep.toFixed(4)} m/tick`)
  console.log(`Deterministic replay digest: ${a.digest}`)
  console.log('\nCampaign demo (live Interception with two Dr.Is):')
  console.log(`formation tick ${demo.formationTick}, injection -> handoff ${demo.handoffTicks} ticks, ` +
    `reason ${demo.reason}, first burst after ${demo.shotTick} ticks, ${demo.shots} shots`)
  console.log(`mission timer advanced ${demo.timerTicks} ticks while player airborne; ` +
    `wing fuel ${demo.frameFuel.toFixed(3)} (start 0.8), stores ${demo.frameStores.toFixed(3)} (start 0.6), objective ${demo.objective}`)
}, 60000)
