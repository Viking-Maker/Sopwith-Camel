import { describe, expect, test } from 'vitest'
import { Vector3 } from 'three'
import { createSopwithCamel } from '../aircraft'
import { VERT_GALANT_FIELD, isOnRunway } from '../ai/wingman-landing-field'
import { AircraftDamage } from '../flight/damage'
import { groundPose, readGear, surface } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { createFlightState, STEP_SECONDS, type FlightState } from '../physics/flight'
import { gentlePilotControls } from '../campaign/campaign-flight-test-helpers'
import { CombatSession, aircraftIds } from './combat-session'
import { WINGMAN_DEPARTURE_START, wingmanDeparturePose } from './wingman-departure'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()

function pose(x: number, z: number, y: number, speed = 40, heading = 0) {
  const state = createFlightState(speed)
  state.position.set(x, y, z)
  state.orientation.setFromAxisAngle(new Vector3(0, 1, 0), heading)
  return state
}

function headingOf(state: FlightState) {
  const nose = new Vector3(0, 0, -1).applyQuaternion(state.orientation)
  return Math.atan2(nose.x, -nose.z)
}

interface RunOptions {
  playerFlight?: Flight
  playerDamage?: AircraftDamage
  wingDamage?: AircraftDamage
  holdLimitSeconds?: number
  handoffSeconds?: number
}

function createRun(options: RunOptions = {}) {
  const playerDamage = options.playerDamage
  const playerFlight = options.playerFlight ?? new Flight(gear, 'ground', playerDamage)
  if (playerDamage) playerFlight.damage = playerDamage
  playerFlight.fly()
  const wingDamage = options.wingDamage ?? new AircraftDamage(aircraftIds.wingman)
  const s = new CombatSession(surface, {
    continuous: true, difficulty: 'Recruit', seed: 1,
    poses: {
      player: playerFlight.state,
      wingman: wingmanDeparturePose(gear),
      enemyLead: pose(0, -900, -10, 40),
      enemyWing: pose(100, -1000, -10, 40),
    },
    friendlyBase: { x: 0, z: 0 },
    wingmanReturn: { gear },
    wingmanDeparture: {
      gear,
      holdLimitSeconds: options.holdLimitSeconds,
      handoffSeconds: options.handoffSeconds,
    },
  })
  if (playerDamage) s.bindFriendly('player', 'P1', playerDamage)
  s.bindFriendly('wingman', 'P2', wingDamage)
  return { s, playerFlight, playerDamage, wingDamage, time: 0, liftoffAt: -1 }
}

type Pilot = (flight: Flight, time: number, liftoffAt: number) => Partial<Controls>
type Run = ReturnType<typeof createRun>

const idlePilot: Pilot = () => ({ roll: 0, pitch: 0, power: 0, brake: true, fire: false })
const gentlePilot: Pilot = (flight, time, liftoffAt) => gentlePilotControls(flight, time, liftoffAt)
const delayedGentle = (delay: number): Pilot => (flight, time, liftoffAt) =>
  time < delay ? idlePilot(flight, time, liftoffAt) : gentlePilot(flight, time, liftoffAt)

function stepRun(run: Run, pilot: Pilot = gentlePilot) {
  if (run.s.paused) return null
  const lost = !!run.playerDamage?.isDestroyed
  const partial = pilot(run.playerFlight, run.time, run.liftoffAt)
  const ui: Controls = {
    boost: false, roll: 0, pitch: 0, power: 0, brake: false, fire: false,
    ...partial,
  }
  let events
  if (lost) {
    events = run.s.step({ flight: { throttle: 0, roll: 0, pitch: 0 }, trigger: false })
  } else {
    events = run.s.step({
      flight: { throttle: run.playerFlight.throttle, roll: 0, pitch: 0 },
      trigger: false,
      advancePose: () => {
        run.playerFlight.tick(ui, true)
        return run.playerFlight.state
      },
    }, run.playerFlight.grounded)
  }
  run.time += STEP_SECONDS
  if (!lost && !run.playerFlight.grounded && run.liftoffAt < 0) run.liftoffAt = run.time
  return events
}

function trackStep(state: { previous: Vector3 | null; max: number; wing: Vector3 }, position: Vector3) {
  if (state.previous) state.max = Math.max(state.max, position.distanceTo(state.previous))
  state.previous = position.clone()
  state.wing.copy(position)
}

describe('DS22 live campaign wingman departure', () => {
  test('starts on the ground, holds for delayed player priority, takes off, joins and hands off without jumps', () => {
    const run = createRun()
    const wing = run.s.aircraft('wingman')
    expect(wing).toMatchObject({ id: aircraftIds.wingman, pilotId: 'P2', present: true })
    expect(wing.state.position.x).toBeCloseTo(WINGMAN_DEPARTURE_START.x, 4)
    expect(wing.state.position.z).toBeCloseTo(WINGMAN_DEPARTURE_START.z, 4)
    expect(wing.state.position.y).toBeCloseTo(surface(WINGMAN_DEPARTURE_START.x, WINGMAN_DEPARTURE_START.z) + gear.height, 4)
    expect(headingOf(wing.state)).toBeCloseTo(Math.PI / 2, 4)
    expect(wing.state.speed).toBe(0)
    expect(wing.throttle).toBe(0)
    expect(wing.returningToBase).toBeNull()

    const phases = new Set<string>()
    const motion = { previous: wing.state.position.clone() as Vector3 | null, max: 0, wing: wing.state.position.clone() }
    let heldShown = false
    let sawFormation = false
    let handoffTick = -1
    let maxWingAltitude = 0
    for (let tick = 0; tick < 240 * 60; tick++) {
      stepRun(run, delayedGentle(60))
      const current = run.s.aircraft('wingman')
      if (tick === 0) {
        expect(current.departure).toMatchObject({
          phase: 'taxi', label: 'Taxiing', grounded: true, departureDirection: 'south', joined: false,
        })
      }
      if (current.departure) {
        phases.add(current.departure.phase)
        expect(current.returningToBase).toBeNull()
        if (current.departure.phase === 'formation') sawFormation = true
        if (current.departure.phase === 'hold' && current.departure.runwayBlocked && run.time < 60) {
          expect(current.departure.runwayReason).toBe('runway:camel-1')
          expect(current.state.speed).toBeLessThanOrEqual(0.1)
          expect(current.throttle).toBeLessThanOrEqual(0.01)
          expect(current.departure.grounded).toBe(true)
          heldShown = true
        }
      } else if (sawFormation && handoffTick < 0) {
        handoffTick = tick
      }
      if (run.time < 60) {
        expect(isOnRunway(VERT_GALANT_FIELD, current.state.position.x, current.state.position.z)).toBe(false)
      }
      maxWingAltitude = Math.max(maxWingAltitude,
        current.state.position.y - surface(current.state.position.x, current.state.position.z))
      trackStep(motion, current.state.position)
      if (handoffTick >= 0) break
    }
    expect(heldShown).toBe(true)
    expect(sawFormation).toBe(true)
    expect(handoffTick).toBeGreaterThan(0)
    expect([...phases]).toEqual(expect.arrayContaining([
      'taxi', 'hold', 'lineup', 'takeoff', 'climb', 'join', 'formation',
    ]))
    expect(motion.max).toBeLessThan(1)
    expect(maxWingAltitude).toBeGreaterThan(50)
    const afterHandoff = run.s.aircraft('wingman')
    expect(afterHandoff.departure).toBeNull()
    expect(afterHandoff.returningToBase).toBeNull()
    expect(afterHandoff.order).toEqual({ kind: 'engage-freely' })
    expect(afterHandoff.damage.destroyed).toBe(false)
    expect(afterHandoff.pilotId).toBe('P2')
    expect(afterHandoff.id).toBe(aircraftIds.wingman)

    for (let tick = 0; tick < 180; tick++) {
      stepRun(run)
      const current = run.s.aircraft('wingman')
      expect(current.departure).toBeNull()
      trackStep(motion, current.state.position)
    }
    expect(motion.max).toBeLessThan(1)
    expect(run.s.aircraft('wingman').damage.destroyed).toBe(false)
  }, 30000)

  test('player abort on the strip holds the wingman with zero power until a second takeoff clears', () => {
    const run = createRun()
    const abortPilot: Pilot = (flight, time, liftoffAt) => {
      if (time < 3) return { roll: 0, pitch: 0.2, power: 1, brake: false, fire: false }
      if (time < 70) return { roll: 0, pitch: 0, power: -1, brake: true, fire: false }
      return gentlePilot(flight, time, liftoffAt)
    }
    let stopped = false
    let heldAborted = false
    let liftoffAt = -1
    const phases = new Set<string>()
    const motion = { previous: null as Vector3 | null, max: 0, wing: new Vector3() }
    for (let tick = 0; tick < 240 * 60; tick++) {
      stepRun(run, abortPilot)
      const current = run.s.aircraft('wingman')
      if (current.departure) phases.add(current.departure.phase)
      if (run.time >= 4 && run.time < 69) {
        if (run.playerFlight.grounded && run.playerFlight.state.speed === 0) stopped = true
        if (current.departure?.phase === 'hold' && current.departure.runwayBlocked &&
            current.departure.runwayReason === 'runway:camel-1' && run.time > 50) {
          heldAborted = true
          expect(current.state.speed).toBeLessThanOrEqual(0.1)
          expect(current.throttle).toBeLessThanOrEqual(0.01)
          expect(current.departure.grounded).toBe(true)
          expect(isOnRunway(VERT_GALANT_FIELD, current.state.position.x, current.state.position.z)).toBe(false)
        }
        if (liftoffAt < 0) {
          expect(current.state.position.y - surface(current.state.position.x, current.state.position.z)).toBeLessThan(5)
        }
      }
      if (run.time >= 70 && !run.playerFlight.grounded && liftoffAt < 0) liftoffAt = run.time
      trackStep(motion, current.state.position)
      if (liftoffAt > 0 && current.departure === null && phases.has('formation')) break
    }
    expect(stopped).toBe(true)
    expect(heldAborted).toBe(true)
    expect(liftoffAt).toBeGreaterThan(70)
    expect(phases.has('takeoff')).toBe(true)
    expect(phases.has('join')).toBe(true)
    expect(phases.has('formation')).toBe(true)
    expect(motion.max).toBeLessThan(1)
    expect(run.s.aircraft('wingman').damage.destroyed).toBe(false)
  }, 30000)

  test('blocked strip prevents incursion and persistent blockage aborts on the ground', () => {
    const run = createRun({ holdLimitSeconds: 10 })
    const phases = new Set<string>()
    let blockedAt = -1
    let abortedAt = -1
    let maxSpeedWhileAborted = 0
    let maxThrottleWhileAborted = 0
    for (let tick = 0; tick < 90 * 60; tick++) {
      stepRun(run, idlePilot)
      const wing = run.s.aircraft('wingman')
      const snapshot = wing.departure!
      phases.add(snapshot.phase)
      if (snapshot.grounded) {
        expect(isOnRunway(VERT_GALANT_FIELD, wing.state.position.x, wing.state.position.z)).toBe(false)
      }
      if (snapshot.phase === 'hold' && snapshot.runwayBlocked) {
        if (blockedAt < 0) blockedAt = tick
        expect(snapshot.runwayReason).toBe('runway:camel-1')
        expect(wing.state.speed).toBeLessThanOrEqual(0.1)
        expect(wing.throttle).toBeLessThanOrEqual(0.01)
      }
      if (snapshot.phase === 'aborted') {
        if (abortedAt < 0) abortedAt = tick
        maxSpeedWhileAborted = Math.max(maxSpeedWhileAborted, wing.state.speed)
        maxThrottleWhileAborted = Math.max(maxThrottleWhileAborted, wing.throttle)
        expect(snapshot.label).toBe('Unable to depart')
        expect(snapshot.grounded).toBe(true)
        expect(isOnRunway(VERT_GALANT_FIELD, wing.state.position.x, wing.state.position.z)).toBe(false)
      }
      if (abortedAt >= 0 && tick >= abortedAt + 120) break
    }
    expect(blockedAt).toBeGreaterThan(0)
    expect(abortedAt).toBeGreaterThan(blockedAt)
    expect(phases.has('takeoff')).toBe(false)
    expect(phases.has('lineup')).toBe(false)
    expect(maxSpeedWhileAborted).toBe(0)
    expect(maxThrottleWhileAborted).toBe(0)
    expect(run.s.aircraft('wingman').damage.destroyed).toBe(false)
    expect(run.s.aircraft('wingman').returningToBase).toBeNull()
  }, 30000)

  test('a grounded player off the strip still keeps the departure safely held', () => {
    const run = createRun()
    // Taxi the player clear of the runway but keep the aircraft on the ground.
    const offStrip = groundPose(new Vector3(64, surface(64, 170), 170), 0, 0, gear)
    run.playerFlight.state = run.playerFlight.previous = offStrip
    run.playerFlight.phase = 'Parked'
    run.playerFlight.throttle = 0
    let heldOffStrip = false
    for (let tick = 0; tick < 75 * 60; tick++) {
      stepRun(run, idlePilot)
      const snapshot = run.s.aircraft('wingman').departure!
      if (snapshot.phase === 'hold' && snapshot.runwayBlocked && run.time > 50) {
        expect(snapshot.runwayReason).toBe('lead-grounded:camel-1')
        expect(run.s.aircraft('wingman').state.speed).toBeLessThanOrEqual(0.1)
        expect(run.s.aircraft('wingman').throttle).toBeLessThanOrEqual(0.01)
        heldOffStrip = true
        break
      }
      expect(isOnRunway(VERT_GALANT_FIELD, run.s.aircraft('wingman').state.position.x,
        run.s.aircraft('wingman').state.position.z)).toBe(false)
    }
    expect(heldOffStrip).toBe(true)
  }, 20000)

  test('player loss safely cancels grounded and airborne departure into the existing AI or abort controls', () => {
    const groundedDamage = new AircraftDamage(aircraftIds.player)
    const grounded = createRun({ playerDamage: groundedDamage })
    expect(grounded.s.wingmanDeparture).not.toBeNull()
    for (let i = 0; i < 60; i++) stepRun(grounded, idlePilot)
    groundedDamage.recordGroundImpact(false)
    const lossTick = stepRun(grounded, idlePilot)!
    expect(lossTick.losses.some(loss => loss.aircraftId === aircraftIds.player)).toBe(true)
    const groundedWing = grounded.s.aircraft('wingman')
    expect(groundedWing.order).toEqual({ kind: 'engage-freely' })
    expect(groundedWing.departure).toMatchObject({
      phase: 'aborted', label: 'Unable to depart', grounded: true,
    })
    expect(groundedWing.returningToBase).toBeNull()
    const groundedPosition = groundedWing.state.position.clone()
    for (let i = 0; i < 120; i++) stepRun(grounded, idlePilot)
    const settled = grounded.s.aircraft('wingman')
    expect(settled.state.position.distanceTo(groundedPosition)).toBeLessThan(1)
    expect(settled.state.speed).toBe(0)
    expect(settled.throttle).toBe(0)
    expect(settled.damage.destroyed).toBe(false)

    const airborneDamage = new AircraftDamage(aircraftIds.player)
    const airborne = createRun({ playerDamage: airborneDamage })
    let reachedAir = false
    for (let tick = 0; tick < 180 * 60; tick++) {
      stepRun(airborne)
      const wing = airborne.s.aircraft('wingman')
      if (wing.departure && !wing.departure.grounded && wing.departure.phase === 'climb') {
        reachedAir = true
        break
      }
    }
    expect(reachedAir).toBe(true)
    airborneDamage.recordGroundImpact(false)
    const airborneLoss = stepRun(airborne)!
    expect(airborneLoss.losses.some(loss => loss.aircraftId === aircraftIds.player)).toBe(true)
    const released = airborne.s.aircraft('wingman')
    expect(released.order).toEqual({ kind: 'engage-freely' })
    expect(released.departure).toMatchObject({ phase: 'aborted', label: 'Unable to depart', grounded: false })
    expect(released.returningToBase).toBeNull()
    for (let i = 0; i < 120; i++) stepRun(airborne)
    const after = airborne.s.aircraft('wingman')
    expect(after.departure).toMatchObject({ phase: 'aborted', grounded: false })
    expect(after.returningToBase).toBeNull()
    expect(after.damage.destroyed).toBe(false)
  }, 30000)

  test('preserves live damage, ammunition and order handling across departure and Return to Base', () => {
    const damage = new AircraftDamage(aircraftIds.wingman)
    const snapshot = damage.getSnapshot()
    damage.restoreCondition({
      ...snapshot,
      condition: { ...snapshot.condition, engine: .85, structure: .9 },
    })
    const run = createRun({ wingDamage: damage })
    run.s.limitWing(true, false)
    for (let i = 0; i < 60; i++) stepRun(run, idlePilot)
    const taxiing = run.s.aircraft('wingman')
    expect(taxiing.departure?.phase).toBe('taxi')
    expect(taxiing.damage.condition.engine).toBeCloseTo(.85)
    expect(taxiing.damage.condition.structure).toBeCloseTo(.9)
    damage.applyDamageEvent({
      tick: run.s.tick, timeSeconds: run.s.tick * STEP_SECONDS,
      shooterId: 'dr1-test', shooterTeam: 'DE', targetId: aircraftIds.wingman, targetTeam: 'RFC',
      projectileId: 1, gun: 'left', tracer: false,
      position: taxiing.state.position, shooterPosition: taxiing.state.position,
      damage: 10, fraction: 0.5,
    }, taxiing.state.position, taxiing.state.orientation, 'engine')
    const damaged = run.s.aircraft('wingman').damage
    expect(damaged.hitCount).toBe(1)
    const damagedEngine = damaged.condition.engine
    expect(damagedEngine).toBeLessThan(.85)
    expect(run.s.command('cover-me')).toBe(true)
    expect(run.s.aircraft('wingman').order).toEqual({ kind: 'cover-me', allyId: aircraftIds.player })
    for (let i = 0; i < 30; i++) stepRun(run, idlePilot)
    expect(run.s.aircraft('wingman').stats.shots).toBe(0)
    expect(run.s.aircraft('wingman').departure?.phase).toBe('taxi')

    // Return to Base while still grounded holds safely instead of starting a landing approach.
    expect(run.s.command('return-to-base')).toBe(true)
    expect(run.s.aircraft('wingman').returningToBase).toBeNull()
    expect(run.s.aircraft('wingman').departure).toMatchObject({ held: true, label: 'Holding', grounded: true })
    for (let i = 0; i < 120; i++) stepRun(run, idlePilot)
    expect(run.s.aircraft('wingman').state.speed).toBe(0)
    expect(run.s.aircraft('wingman').throttle).toBe(0)
    expect(run.s.aircraft('wingman').damage.condition.engine).toBeCloseTo(damagedEngine)
    expect(run.s.aircraft('wingman').departure?.held).toBe(true)

    // A new order releases the hold and preserves the live order and damage state.
    expect(run.s.command('form-up')).toBe(true)
    expect(run.s.aircraft('wingman').order).toEqual({ kind: 'form-up' })
    expect(run.s.aircraft('wingman').departure?.held).toBe(false)
    for (let i = 0; i < 60; i++) stepRun(run, idlePilot)
    expect(run.s.aircraft('wingman').departure?.held).toBe(false)

    const airborneRun = createRun()
    let reachedClimb = false
    for (let tick = 0; tick < 180 * 60; tick++) {
      stepRun(airborneRun)
      const wing = airborneRun.s.aircraft('wingman')
      if (wing.departure?.phase === 'climb' && !wing.departure.grounded) {
        reachedClimb = true
        break
      }
    }
    expect(reachedClimb).toBe(true)
    const beforeCommand = airborneRun.s.aircraft('wingman').state.position.clone()
    expect(airborneRun.s.command('return-to-base')).toBe(true)
    const returning = airborneRun.s.aircraft('wingman')
    expect(returning.order).toEqual({ kind: 'return-to-base' })
    expect(returning.departure).toBeNull()
    expect(returning.returningToBase).toMatchObject({ status: 'landing', controllerPhase: 'navigate' })
    stepRun(airborneRun)
    const moving = airborneRun.s.aircraft('wingman')
    expect(moving.departure).toBeNull()
    expect(moving.returningToBase).not.toBeNull()
    expect(moving.state.position.distanceTo(beforeCommand)).toBeLessThan(1)
  }, 30000)

  test('pause and resume keep fixed-step departure traces identical', () => {
    const script = delayedGentle(30)
    const runScenario = (pauseAt?: number) => {
      const run = createRun()
      const trace: unknown[] = []
      let digest = 2166136261
      const mix = (value: number) => {
        digest = Math.imul(digest ^ (Math.round(value * 1e6) | 0), 16777619) >>> 0
      }
      let paused = false
      const maxTicks = 220 * 60
      for (let tick = 0; tick < maxTicks; tick++) {
        if (pauseAt !== undefined && !paused && tick === pauseAt) {
          run.s.paused = true
          const beforeTick = run.s.tick
          const beforeState = JSON.stringify(run.s.aircraft('wingman').state)
          const beforeSnapshot = JSON.stringify(run.s.aircraft('wingman').departure)
          for (let i = 0; i < 120; i++) {
            expect(stepRun(run, script)).toBeNull()
          }
          expect(run.s.tick).toBe(beforeTick)
          expect(JSON.stringify(run.s.aircraft('wingman').state)).toBe(beforeState)
          expect(JSON.stringify(run.s.aircraft('wingman').departure)).toBe(beforeSnapshot)
          run.s.paused = false
          paused = true
        }
        stepRun(run, script)
        const wing = run.s.aircraft('wingman')
        mix(wing.state.position.x)
        mix(wing.state.position.y)
        mix(wing.state.position.z)
        mix(wing.state.speed)
        mix(wing.throttle)
        mix(wing.state.orientation.x)
        mix(wing.state.orientation.y)
        mix(wing.state.orientation.z)
        mix(wing.state.orientation.w)
        if (wing.departure) {
          mix(wing.departure.phase.length)
          mix(wing.departure.grounded ? 1 : 0)
          mix(wing.departure.runwayBlocked ? 1 : 0)
        }
        if (tick % 30 === 0 || wing.departure?.phase !== (trace[trace.length - 1] as { phase?: string } | undefined)?.phase) {
          trace.push({
            timeSeconds: Math.round(run.time * 10) / 10,
            phase: wing.departure?.phase ?? null,
            label: wing.departure?.label ?? wing.status,
            position: wing.state.position.toArray().map(value => Math.round(value * 1000) / 1000),
            speed: Math.round(wing.state.speed * 1000) / 1000,
            throttle: Math.round(wing.throttle * 1e4) / 1e4,
            order: wing.order,
          })
        }
        if (wing.departure === null && trace.some(entry => (entry as { phase?: string }).phase === 'formation')) break
      }
      const final = run.s.aircraft('wingman')
      return {
        digest: digest.toString(16).padStart(8, '0'),
        trace,
        final: {
          position: final.state.position.toArray(),
          orientation: final.state.orientation.toArray(),
          speed: final.state.speed,
          throttle: final.throttle,
          status: final.status,
          order: final.order,
          departure: final.departure,
        },
        tick: run.s.tick,
      }
    }
    const first = runScenario()
    const second = runScenario()
    const paused = runScenario(1800)
    expect(first.trace.some(entry => (entry as { phase?: string }).phase === 'formation')).toBe(true)
    expect(second).toEqual(first)
    expect(paused).toEqual(first)
  }, 30000)
})
