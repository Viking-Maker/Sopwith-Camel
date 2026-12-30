import { describe, expect, test } from 'vitest'
import { Vector3 } from 'three'
import { createSopwithCamel } from '../aircraft'
import { VERT_GALANT_FIELD, isOnRunway } from '../ai/wingman-landing-field'
import { AircraftDamage } from '../flight/damage'
import { readGear, surface } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { gentlePilotControls } from '../campaign/campaign-flight-test-helpers'
import { CombatSession, aircraftIds } from './combat-session'
import { station } from '../ai/formation'
import {
  WINGMAN_EMERGENCY_CRITERIA,
  wingmanDeparturePose,
} from './wingman-departure'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()

function pose(x: number, z: number, y: number, speed = 40, heading = 0) {
  const state = createFlightState(speed)
  state.position.set(x, y, z)
  state.orientation.setFromAxisAngle(new Vector3(0, 1, 0), heading)
  return state
}



interface RunOptions {
  playerPilot?: Pilot
  holdLimitSeconds?: number
  handoffSeconds?: number
  terrain?: (x: number, z: number) => number
}

function createRun(options: RunOptions = {}) {
  const playerDamage = new AircraftDamage(aircraftIds.player)
  const playerFlight = new Flight(gear, 'ground', playerDamage)
  playerFlight.fly()
  const wingDamage = new AircraftDamage(aircraftIds.wingman)
  const s = new CombatSession(options.terrain ?? surface, {
    continuous: true, difficulty: 'Recruit', seed: 1,
    poses: {
      player: playerFlight.state,
      wingman: wingmanDeparturePose(gear),
      enemyLead: pose(5000, 5000, 500, 40, Math.PI),
      enemyWing: pose(5100, 5100, 500, 40, Math.PI),
    },
    friendlyBase: { x: 0, z: 0 },
    wingmanReturn: { gear },
    wingmanDeparture: {
      gear,
      holdLimitSeconds: options.holdLimitSeconds,
      handoffSeconds: options.handoffSeconds,
    },
  })
  s.bindFriendly('player', 'P1', playerDamage)
  s.bindFriendly('wingman', 'P2', wingDamage)
  return { s, playerFlight, playerDamage, wingDamage, time: 0, liftoffAt: -1 }
}

type Pilot = (flight: Flight, time: number, liftoffAt: number) => Partial<Controls>
type Run = ReturnType<typeof createRun>

const idlePilot: Pilot = () => ({ roll: 0, pitch: 0, power: 0, brake: true, fire: false })
const gentlePilot: Pilot = (flight, time, liftoffAt) => gentlePilotControls(flight, time, liftoffAt)

function stepRun(run: Run, pilot: Pilot = gentlePilot) {
  if (run.s.paused) return null
  const lost = !!run.playerDamage.isDestroyed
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

function trackStep(state: { previous: Vector3 | null; max: number }, position: Vector3) {
  if (state.previous) state.max = Math.max(state.max, position.distanceTo(state.previous))
  state.previous = position.clone()
}

function hitPlayer(run: Run, damage = 10) {
  const player = run.s.aircraft('player')
  return run.playerDamage.applyDamageEvent({
    tick: run.s.tick,
    timeSeconds: run.s.tick * STEP_SECONDS,
    shooterId: aircraftIds.enemyLead,
    shooterTeam: 'DE',
    targetId: aircraftIds.player,
    targetTeam: 'RFC',
    projectileId: 90_000 + run.s.tick,
    gun: 'left',
    tracer: true,
    position: player.state.position,
    shooterPosition: player.state.position.clone().add(new Vector3(0, 0, -100)),
    damage,
    fraction: 0.5,
  }, player.state.position, player.state.orientation)
}

describe('DS26 emergency wingman response during departure', () => {
  test('a visible threat before the five-second formation handoff transfers control once to combat AI', () => {
    const run = createRun()
    const motion = { previous: null as Vector3 | null, max: 0 }
    let formationTick = -1
    let handoffTick = -1
    let handoffReason: string | null = null
    let threatTick = -1
    let ticks = 0
    for (; ticks < 220 * 60; ticks++) {
      stepRun(run)
      const wing = run.s.aircraft('wingman')
      trackStep(motion, wing.state.position)
      if (formationTick < 0 && wing.departure?.phase === 'formation') {
        formationTick = run.s.tick
        const enemy = run.s.aircraft('enemyLead')
        const p = wing.state.position
        placeEnemy(run.s, 'enemyLead', { x: p.x + 220, y: p.y + 10, z: p.z - 80 }, 1.1, 40)
        expect(enemy.damage.destroyed).toBe(false)
        threatTick = run.s.tick
      }
      if (formationTick >= 0 && wing.departure === null) {
        handoffTick = run.s.tick
        handoffReason = wing.departureHandoff?.reason ?? null
        break
      }
    }
    expect(formationTick).toBeGreaterThan(0)
    expect(threatTick).toBe(formationTick)
    expect(handoffTick).toBeGreaterThan(formationTick)
    expect(handoffTick - formationTick).toBeLessThan(5 * 60)
    expect(handoffReason).toBe('visible-threat')
    const wing = run.s.aircraft('wingman')
    expect(wing.departure).toBeNull()
    expect(wing.order).toEqual({ kind: 'engage-freely' })
    expect(wing.id).toBe(aircraftIds.wingman)
    expect(wing.pilotId).toBe('P2')
    expect(wing.damage.destroyed).toBe(false)
    expect(motion.max).toBeLessThan(1)

    // The existing combat AI observes, aims and fires after the single handoff.
    let shots = 0
    for (let tick = 0; tick < 1800 && shots === 0; tick++) {
      stepRun(run)
      const current = run.s.aircraft('wingman')
      expect(current.departure).toBeNull()
      trackStep(motion, current.state.position)
      shots = current.stats.shots
      if (shots === 0) expect(current.targetId).toBe(aircraftIds.enemyLead)
    }
    expect(shots).toBeGreaterThan(0)
    expect(run.s.aircraft('wingman').status).toBe('engaging')
    expect(motion.max).toBeLessThan(1)
    expect(run.s.aircraft('wingman').damage.destroyed).toBe(false)
  }, 30000)

  test('an attack on the lead triggers emergency handoff once safely airborne', () => {
    const run = createRun()
    let formation = false
    for (let tick = 0; tick < 220 * 60 && !formation; tick++) {
      stepRun(run)
      formation = run.s.aircraft('wingman').departure?.phase === 'formation'
    }
    expect(formation).toBe(true)
    expect(hitPlayer(run)).toBeTruthy()
    stepRun(run)
    const wing = run.s.aircraft('wingman')
    expect(wing.departure).toBeNull()
    expect(wing.departureHandoff?.reason).toBe('lead-attacked')
    expect(wing.order).toEqual({ kind: 'engage-freely' })
  }, 30000)

  test('emergency handoff preserves fuel and ammunition limits and remains damageable', () => {
    const run = createRun()
    const pre = run.wingDamage.getSnapshot()
    run.wingDamage.restoreCondition({
      ...pre,
      condition: { ...pre.condition, engine: 0.85, structure: 0.9 },
    })
    let formation = false
    for (let tick = 0; tick < 220 * 60 && !formation; tick++) {
      stepRun(run)
      formation = run.s.aircraft('wingman').departure?.phase === 'formation'
    }
    expect(formation).toBe(true)
    const p = run.s.aircraft('wingman').state.position
    placeEnemy(run.s, 'enemyLead', { x: p.x + 220, y: p.y + 10, z: p.z - 80 }, 1.1, 40)
    for (let i = 0; i < 30 && run.s.aircraft('wingman').departure !== null; i++) stepRun(run)
    const wing = run.s.aircraft('wingman')
    expect(wing.departure).toBeNull()
    expect(wing.departureHandoff?.reason).toBe('visible-threat')
    expect(wing.damage.condition.engine).toBeCloseTo(0.85)
    expect(wing.damage.condition.structure).toBeCloseTo(0.9)
    run.s.limitWing(false, false)
    for (let i = 0; i < 120; i++) stepRun(run)
    expect(run.s.aircraft('wingman').throttle).toBe(0)
    expect(run.s.aircraft('wingman').stats.shots).toBe(0)
    expect(run.s.aircraft('wingman').targetId).toBe(aircraftIds.enemyLead)
    const applied = run.wingDamage.applyDamageEvent({
      tick: run.s.tick, timeSeconds: run.s.tick * STEP_SECONDS,
      shooterId: aircraftIds.enemyLead, shooterTeam: 'DE',
      targetId: aircraftIds.wingman, targetTeam: 'RFC',
      projectileId: 99_001, gun: 'right', tracer: true,
      position: run.s.aircraft('wingman').state.position,
      shooterPosition: run.s.aircraft('enemyLead').state.position,
      damage: 10, fraction: 0.5,
    }, run.s.aircraft('wingman').state.position, run.s.aircraft('wingman').state.orientation, 'engine')
    expect(applied).not.toBeNull()
    expect(run.s.aircraft('wingman').damage.hitCount).toBe(1)
    expect(run.s.aircraft('wingman').damage.condition.engine).toBeLessThan(0.85)
  }, 30000)

  test('calm departure still joins ordinarily and hands off for formation', () => {
    const run = createRun()
    let formationTick = -1
    let handoffTick = -1
    let handoffReason = ''
    for (let tick = 0; tick < 220 * 60; tick++) {
      stepRun(run)
      const wing = run.s.aircraft('wingman')
      if (formationTick < 0 && wing.departure?.phase === 'formation') formationTick = run.s.tick
      if (wing.departure === null) {
        handoffTick = run.s.tick
        handoffReason = wing.departureHandoff?.reason ?? ''
        break
      }
    }
    expect(formationTick).toBeGreaterThan(0)
    expect(handoffTick - formationTick).toBeGreaterThanOrEqual(5 * 60 - 1)
    expect(handoffReason).toBe('formation')
    expect(run.s.aircraft('wingman').order).toEqual({ kind: 'engage-freely' })
  }, 30000)

  test('unsafe low climb waits for clearance, airspeed and separation before emergency handoff', () => {
    const run = createRun()
    let alertTick = -1
    let readyTick = -1
    let handoffTick = -1
    let readyClearance = 0
    let readyAirspeed = 0
    let readySeparation = 0
    let placed = false
    let sawUnsafe = false
    for (let tick = 0; tick < 180 * 60 && handoffTick < 0; tick++) {
      if (!placed) {
        stepRun(run)
        const wing = run.s.aircraft('wingman')
        if (wing.departure?.phase === 'climb' && !wing.departure.grounded) {
          const p = wing.state.position
          if (p.y - surface(p.x, p.z) >= 3) {
            placeEnemy(run.s, 'enemyLead', { x: p.x + 320, y: p.y + 60, z: p.z }, 0, 40)
            placed = true
          }
        }
        if (!placed) continue
      }
      // Alert is sampled by prepare before each physics step.
      const pre = run.s.aircraft('wingman')
      if (placed && pre.departure?.emergency.reason === 'visible-threat') {
        if (alertTick < 0) alertTick = run.s.tick
        if (!pre.departure.emergency.safe) {
          sawUnsafe = true
          expect(pre.departure.emergency.blockedBy.some(reason =>
            reason === 'clearance' || reason === 'airspeed' || reason === 'separation')).toBe(true)
          expect(pre.departureHandoff).toBeNull()
        }
      }
      if (alertTick >= 0 && pre.departure) {
        const p = pre.state.position
        const clearance = p.y - surface(p.x, p.z)
        const separation = p.distanceTo(run.s.aircraft('player').state.position)
        if (readyTick < 0 && clearance >= WINGMAN_EMERGENCY_CRITERIA.clearance &&
            pre.state.speed >= WINGMAN_EMERGENCY_CRITERIA.airspeed &&
            separation >= WINGMAN_EMERGENCY_CRITERIA.separation) {
          readyTick = run.s.tick
          readyClearance = clearance
          readyAirspeed = pre.state.speed
          readySeparation = separation
        }
      }
      stepRun(run)
      const wing = run.s.aircraft('wingman')
      if (wing.departure === null) {
        handoffTick = run.s.tick
        expect(wing.departureHandoff?.reason).toBe('visible-threat')
      }
    }
    expect(placed).toBe(true)
    expect(alertTick).toBeGreaterThan(0)
    expect(sawUnsafe).toBe(true)
    expect(readyTick).toBeGreaterThanOrEqual(alertTick)
    expect(handoffTick).toBe(readyTick + 1)
    expect(readyClearance).toBeGreaterThanOrEqual(WINGMAN_EMERGENCY_CRITERIA.clearance)
    expect(readyAirspeed).toBeGreaterThanOrEqual(WINGMAN_EMERGENCY_CRITERIA.airspeed)
    expect(readySeparation).toBeGreaterThanOrEqual(WINGMAN_EMERGENCY_CRITERIA.separation)
  }, 30000)

  test('a ground attack alert never releases a grounded hold or taxi', () => {
    const run = createRun()
    stepRun(run, idlePilot)
    hitPlayer(run)
    for (let i = 0; i < 30; i++) stepRun(run, idlePilot)
    const wing = run.s.aircraft('wingman')
    expect(wing.departure).not.toBeNull()
    expect(wing.departure!.grounded).toBe(true)
    expect(wing.departure!.phase).toBe('taxi')
    expect(wing.departure!.emergency.reason).toBe('lead-attacked')
    expect(wing.departure!.emergency.safe).toBe(false)
    expect(wing.departure!.emergency.blockedBy).toContain('grounded')
    expect(wing.departureHandoff).toBeNull()
    expect(wing.order).toEqual({ kind: 'engage-freely' })
    expect(wing.stats.shots).toBe(0)
    expect(isOnRunway(VERT_GALANT_FIELD, wing.state.position.x, wing.state.position.z)).toBe(false)
  }, 30000)

  test('separation from a close turning lead defers emergency handoff until clear', () => {
    const run = createRun()
    let formation = false
    for (let tick = 0; tick < 220 * 60 && !formation; tick++) {
      stepRun(run)
      formation = run.s.aircraft('wingman').departure?.phase === 'formation'
    }
    expect(formation).toBe(true)
    const wing = run.s.aircraft('wingman')
    const p = wing.state.position
    placeEnemy(run.s, 'enemyLead', { x: p.x + 260, y: p.y + 10, z: p.z - 60 }, 0.8, 40)
    let prompted = false
    for (let i = 0; i < 30; i++) {
      const current = run.s.aircraft('wingman')
      if (current.departure?.emergency.reason === 'visible-threat') {
        prompted = true
        break
      }
      const player = run.playerFlight.state
      player.position.copy(current.state.position).add(new Vector3(12, 0, 8))
      stepRun(run)
    }
    expect(prompted).toBe(true)
    const blocked = run.s.aircraft('wingman')
    expect(blocked.departure).not.toBeNull()
    expect(blocked.departure!.emergency.reason).toBe('visible-threat')
    expect(blocked.departure!.emergency.safe).toBe(false)
    expect(blocked.departure!.emergency.separation).not.toBeNull()
    expect(blocked.departure!.emergency.separation!).toBeLessThan(WINGMAN_EMERGENCY_CRITERIA.separation)
    expect(blocked.departure!.emergency.blockedBy).toContain('separation')
    expect(blocked.departureHandoff).toBeNull()

    const far = run.playerFlight.state
    far.position.copy(blocked.state.position).add(new Vector3(70, 0, 0))
    stepRun(run)
    const released = run.s.aircraft('wingman')
    expect(released.departure).toBeNull()
    expect(released.departureHandoff?.reason).toBe('visible-threat')
  }, 30000)

  test('a disappearing contact clears the alert and calm formation join still completes', () => {
    const run = createRun()
    let alertTick = -1
    for (let tick = 0; tick < 160 * 60 && alertTick < 0; tick++) {
      stepRun(run)
      const wing = run.s.aircraft('wingman')
      if (wing.departure?.phase === 'climb' && !wing.departure.grounded) {
        const p = wing.state.position
        if (p.y - surface(p.x, p.z) >= 4) {
          placeEnemy(run.s, 'enemyLead', { x: p.x + 320, y: p.y + 60, z: p.z }, 0, 40)
          for (let wait = 0; wait < 30; wait++) {
            stepRun(run)
            const prompted = run.s.aircraft('wingman')
            if (prompted.departure?.emergency.reason === 'visible-threat') {
              alertTick = run.s.tick
              break
            }
          }
          break
        }
      }
    }
    expect(alertTick).toBeGreaterThan(0)
    // The contact withdraws far beyond sight before clearance is reached.
    placeEnemy(run.s, 'enemyLead', { x: 5000, y: 500, z: 5000 }, 0, 40)
    for (let wait = 0; wait < 30 && run.s.aircraft('wingman').departure?.emergency.reason !== null; wait++) {
      stepRun(run)
    }
    expect(run.s.aircraft('wingman').departure?.emergency.reason).toBeNull()
    expect(run.s.aircraft('wingman').departureHandoff).toBeNull()
    let handoffReason = ''
    let handoffTick = -1
    for (let tick = 0; tick < 220 * 60 && handoffTick < 0; tick++) {
      stepRun(run)
      const wing = run.s.aircraft('wingman')
      if (wing.departure === null) {
        handoffTick = run.s.tick
        handoffReason = wing.departureHandoff?.reason ?? ''
      }
    }
    expect(handoffTick).toBeGreaterThan(alertTick)
    expect(handoffReason).toBe('formation')
  }, 30000)

  test('repeated assistance orders hand off once and preserve the order, identity and damage', () => {
    const run = createRun()
    const pre = run.wingDamage.getSnapshot()
    run.wingDamage.restoreCondition({
      ...pre,
      condition: { ...pre.condition, engine: 0.85, structure: 0.9 },
    })
    expect(run.s.command('help-me')).toBe(true)
    expect(run.s.command('help-me')).toBe(true)
    expect(run.s.command('help-me')).toBe(true)
    expect(run.s.aircraft('wingman').order).toEqual({ kind: 'help-me', allyId: aircraftIds.player })
    let handoffTick = -1
    let sawPending = false
    for (let tick = 0; tick < 220 * 60 && handoffTick < 0; tick++) {
      stepRun(run)
      const wing = run.s.aircraft('wingman')
      if (wing.departure?.emergency.reason === 'assistance-order') {
        sawPending = true
        expect(wing.departure.emergency.reasons).toEqual(['assistance-order'])
        expect(wing.departureHandoff).toBeNull()
      }
      if (wing.departure === null) {
        handoffTick = run.s.tick
        expect(wing.departureHandoff?.reason).toBe('assistance-order')
      }
    }
    expect(sawPending).toBe(true)
    expect(handoffTick).toBeGreaterThan(0)
    expect(run.s.command('help-me')).toBe(true)
    expect(run.s.command('help-me')).toBe(true)
    expect(run.s.aircraft('wingman').order).toEqual({ kind: 'help-me', allyId: aircraftIds.player })
    expect(run.s.aircraft('wingman').departureHandoff?.tick).toBe(handoffTick)
    const damage = run.s.aircraft('wingman').damage
    expect(damage.condition.engine).toBeCloseTo(0.85)
    expect(damage.condition.structure).toBeCloseTo(0.9)
    expect(damage.hitCount).toBe(0)
    expect(run.s.aircraft('wingman').id).toBe(aircraftIds.wingman)
    expect(run.s.aircraft('wingman').pilotId).toBe('P2')
  }, 30000)

  test('through-terrain contacts do not trigger emergency handoff until line of sight clears', () => {
    let ridge = true
    const terrain = (x: number, z: number) => ridge && x >= 150 && x <= 180 && z >= -500 && z <= 500 ? 400 : 0
    const run = createRun({ terrain })
    let formation = false
    for (let tick = 0; tick < 220 * 60 && !formation; tick++) {
      stepRun(run)
      formation = run.s.aircraft('wingman').departure?.phase === 'formation'
    }
    expect(formation).toBe(true)
    const wing = run.s.aircraft('wingman')
    const p = wing.state.position
    placeEnemy(run.s, 'enemyLead', { x: 360, y: p.y + 5, z: p.z }, 0, 40)
    for (let i = 0; i < 30; i++) stepRun(run)
    const blocked = run.s.aircraft('wingman')
    expect(blocked.departure).not.toBeNull()
    expect(blocked.departure!.emergency.visibleThreat).toBe(false)
    expect(blocked.departure!.emergency.reason).toBeNull()
    expect(blocked.departureHandoff).toBeNull()
    ridge = false
    for (let i = 0; i < 30 && run.s.aircraft('wingman').departure !== null; i++) stepRun(run)
    const released = run.s.aircraft('wingman')
    expect(released.departure).toBeNull()
    expect(released.departureHandoff?.reason).toBe('visible-threat')
  }, 30000)

  test('regroups at the lead station after an emergency contact clears', () => {
    const run = createRun()
    let handoff = false
    for (let tick = 0; tick < 220 * 60 && !handoff; tick++) {
      stepRun(run)
      const wing = run.s.aircraft('wingman')
      if (wing.departure?.phase === 'formation') {
        const p = wing.state.position
        placeEnemy(run.s, 'enemyLead', { x: p.x + 220, y: p.y + 10, z: p.z - 80 }, 1.1, 40)
      }
      if (wing.departure === null) {
        expect(wing.departureHandoff?.reason).toBe('visible-threat')
        handoff = true
      }
    }
    expect(handoff).toBe(true)
    // Destroy the contact; the default engage-freely order returns No. 2 to station.
    run.s.aircraft('enemyLead').state.position.y = -10
    let regrouped = false
    let closest = Infinity
    for (let tick = 0; tick < 120 * 60; tick++) {
      stepRun(run)
      const wing = run.s.aircraft('wingman')
      expect(wing.departure).toBeNull()
      expect(wing.order).toEqual({ kind: 'engage-freely' })
      const slot = station(run.s.aircraft('player').state, 1, { shape: 'v', spacing: 60 })
      const distance = wing.state.position.distanceTo(slot)
      closest = Math.min(closest, distance)
      if (wing.targetId === null && distance < 25) {
        regrouped = true
        expect(['forming', 'holding']).toContain(wing.status)
        break
      }
    }
    expect(regrouped).toBe(true)
    expect(closest).toBeLessThan(25)
  }, 30000)

  test('loss overrides emergency response on the ground and in the air', () => {
    const grounded = createRun()
    stepRun(grounded, idlePilot)
    const wingPos = grounded.s.aircraft('wingman').state.position
    placeEnemy(grounded.s, 'enemyLead', { x: wingPos.x + 220, y: 70, z: wingPos.z }, 0, 40)
    hitPlayer(grounded)
    stepRun(grounded, idlePilot)
    expect(grounded.s.aircraft('wingman').departure?.emergency.reasons.length).toBeGreaterThan(0)
    grounded.playerDamage.recordGroundImpact(false)
    const loss = stepRun(grounded, idlePilot)!
    expect(loss.losses.some(entry => entry.aircraftId === aircraftIds.player)).toBe(true)
    const groundedWing = grounded.s.aircraft('wingman')
    expect(groundedWing.order).toEqual({ kind: 'engage-freely' })
    expect(groundedWing.departure).toMatchObject({ phase: 'aborted', grounded: true })
    expect(groundedWing.departureHandoff).toBeNull()
    expect(groundedWing.stats.shots).toBe(0)

    const airborne = createRun()
    let climbing = false
    for (let tick = 0; tick < 160 * 60 && !climbing; tick++) {
      stepRun(airborne)
      const wing = airborne.s.aircraft('wingman')
      if (wing.departure?.phase === 'climb' && !wing.departure.grounded) {
        const p = wing.state.position
        placeEnemy(airborne.s, 'enemyLead', { x: p.x + 320, y: p.y + 60, z: p.z }, 0, 40)
        climbing = true
      }
    }
    expect(climbing).toBe(true)
    for (let i = 0; i < 30 && airborne.s.aircraft('wingman').departure?.emergency.reason !== 'visible-threat'; i++) {
      stepRun(airborne)
    }
    expect(airborne.s.aircraft('wingman').departure?.emergency.reason).toBe('visible-threat')
    airborne.wingDamage.recordGroundImpact(false)
    stepRun(airborne)
    const lostWing = airborne.s.aircraft('wingman')
    expect(lostWing.departure).toBeNull()
    expect(lostWing.departureHandoff).toBeNull()
    expect(lostWing.damage.destroyed).toBe(true)
  }, 30000)

  test('Return to Base preserves grounded hold and airborne landing handoff', () => {
    const held = createRun()
    stepRun(held, idlePilot)
    const p = held.s.aircraft('wingman').state.position
    placeEnemy(held.s, 'enemyLead', { x: p.x + 220, y: 70, z: p.z }, 0, 40)
    hitPlayer(held)
    expect(held.s.command('return-to-base')).toBe(true)
    for (let i = 0; i < 20; i++) stepRun(held, idlePilot)
    const heldWing = held.s.aircraft('wingman')
    expect(heldWing.order).toEqual({ kind: 'return-to-base' })
    expect(heldWing.returningToBase).toBeNull()
    expect(heldWing.departure).toMatchObject({ held: true, grounded: true, label: 'Holding' })
    expect(heldWing.departure!.emergency.safe).toBe(false)
    expect(heldWing.departure!.emergency.blockedBy).toEqual(expect.arrayContaining(['held', 'grounded']))
    expect(heldWing.departureHandoff).toBeNull()

    const airborne = createRun()
    let climbing = false
    for (let tick = 0; tick < 160 * 60 && !climbing; tick++) {
      stepRun(airborne)
      const wing = airborne.s.aircraft('wingman')
      if (wing.departure?.phase === 'climb' && !wing.departure.grounded) {
        const pos = wing.state.position
        placeEnemy(airborne.s, 'enemyLead', { x: pos.x + 320, y: pos.y + 60, z: pos.z }, 0, 40)
        climbing = true
      }
    }
    expect(climbing).toBe(true)
    for (let i = 0; i < 30 && airborne.s.aircraft('wingman').departure?.emergency.reason !== 'visible-threat'; i++) {
      stepRun(airborne)
    }
    expect(airborne.s.aircraft('wingman').departure?.emergency.reason).toBe('visible-threat')
    expect(airborne.s.command('return-to-base')).toBe(true)
    const returning = airborne.s.aircraft('wingman')
    expect(returning.order).toEqual({ kind: 'return-to-base' })
    expect(returning.departure).toBeNull()
    expect(returning.departureHandoff).toBeNull()
    expect(returning.returningToBase).toMatchObject({ status: 'landing', controllerPhase: 'navigate' })
    for (let i = 0; i < 10; i++) stepRun(airborne)
    expect(airborne.s.aircraft('wingman').departure).toBeNull()
    expect(airborne.s.aircraft('wingman').departureHandoff).toBeNull()
    expect(airborne.s.aircraft('wingman').returningToBase).not.toBeNull()
  }, 30000)

  test('solo flight has no departure owner and rejects assistance orders', () => {
    const player = new Flight(gear, 'ground')
    player.fly()
    const s = new CombatSession(surface, {
      continuous: true, solo: true, difficulty: 'Recruit', seed: 1,
      poses: {
        player: player.state,
        wingman: wingmanDeparturePose(gear),
        enemyLead: pose(0, -900, 300, 40),
        enemyWing: pose(100, -1000, 300, 40),
      },
      wingmanDeparture: { gear },
    })
    const step = () => s.step({
      flight: { throttle: player.throttle, roll: 0, pitch: 0 },
      trigger: false,
      advancePose: () => {
        player.tick({ roll: 0, pitch: 0.2, power: 1, boost: false }, true)
        return player.state
      },
    }, true)
    step()
    expect(s.wingmanDeparture).toBeNull()
    expect(s.aircraft('wingman')).toMatchObject({ present: false, departure: null, departureHandoff: null })
    expect(s.command('help-me')).toBe(false)
    expect(s.command('return-to-base')).toBe(false)
    for (let i = 0; i < 60; i++) step()
    expect(s.wingmanDeparture).toBeNull()
    expect(s.aircraft('wingman').departureHandoff).toBeNull()
  }, 30000)

  test('pause and resume during a pending alert preserve the fixed-step trace', () => {
    const scenario = (pause: boolean) => {
      const run = createRun()
      let placed = false
      let paused = false
      let digest = 2166136261
      const mix = (value: number) => {
        digest = Math.imul(digest ^ (Math.round(value * 1e6) | 0), 16777619) >>> 0
      }
      const trace: unknown[] = []
      const maxTicks = 220 * 60
      for (let tick = 0; tick < maxTicks; tick++) {
        if (!placed) {
          stepRun(run)
          const wing = run.s.aircraft('wingman')
          if (wing.departure?.phase === 'climb' && !wing.departure.grounded &&
              wing.state.position.y - surface(wing.state.position.x, wing.state.position.z) >= 4) {
            const p = wing.state.position
            placeEnemy(run.s, 'enemyLead', { x: p.x + 320, y: p.y + 60, z: p.z }, 0, 40)
            stepRun(run)
            placed = true
          }
        } else {
          stepRun(run)
        }
        const wing = run.s.aircraft('wingman')
        if (placed && pause && !paused && wing.departure?.emergency.reason === 'visible-threat') {
          expect(wing.departure!.emergency.safe).toBe(false)
          const beforeTick = run.s.tick
          const beforeState = JSON.stringify(wing.state)
          const beforeSnapshot = JSON.stringify(wing.departure)
          const beforeHandoff = wing.departureHandoff
          run.s.paused = true
          for (let i = 0; i < 120; i++) expect(stepRun(run)).toBeNull()
          expect(run.s.tick).toBe(beforeTick)
          expect(JSON.stringify(run.s.aircraft('wingman').state)).toBe(beforeState)
          expect(JSON.stringify(run.s.aircraft('wingman').departure)).toBe(beforeSnapshot)
          expect(run.s.aircraft('wingman').departureHandoff).toEqual(beforeHandoff)
          run.s.paused = false
          paused = true
        }
        mix(wing.state.position.x)
        mix(wing.state.position.y)
        mix(wing.state.position.z)
        mix(wing.state.speed)
        mix(wing.throttle)
        mix(wing.state.orientation.x)
        mix(wing.state.orientation.y)
        mix(wing.state.orientation.z)
        mix(wing.state.orientation.w)
        mix(wing.stats.shots)
        mix(wing.targetId ? wing.targetId.length : 0)
        if (wing.departure) {
          mix(wing.departure.phase.length)
          mix(wing.departure.emergency.reason ? wing.departure.emergency.reason.length : 0)
          mix(wing.departure.emergency.safe ? 1 : 0)
        }
        if (tick % 30 === 0 || (wing.departure === null && trace.length < 3) ||
            (wing.departure && trace[trace.length - 1] === undefined)) {
          trace.push({
            tick: run.s.tick,
            phase: wing.departure?.phase ?? null,
            emergency: wing.departure?.emergency.reason ?? null,
            handoff: wing.departureHandoff,
            position: wing.state.position.toArray().map(value => Math.round(value * 1000) / 1000),
            speed: Math.round(wing.state.speed * 1000) / 1000,
            shots: wing.stats.shots,
          })
        }
        if (wing.departureHandoff?.reason === 'visible-threat' && tick > 0) {
          // Continue a little after handoff then stop at deterministic horizon.
          for (let i = 0; i < 180; i++) {
            stepRun(run)
            const current = run.s.aircraft('wingman')
            mix(current.state.position.x)
            mix(current.state.position.y)
            mix(current.state.position.z)
            mix(current.state.speed)
            mix(current.stats.shots)
          }
          break
        }
      }
      const final = run.s.aircraft('wingman')
      return {
        digest: digest.toString(16).padStart(8, '0'),
        trace,
        tick: run.s.tick,
        handoff: final.departureHandoff,
        position: final.state.position.toArray(),
        speed: final.state.speed,
        shots: final.stats.shots,
        damage: final.damage.hitCount,
      }
    }
    const first = scenario(false)
    const second = scenario(false)
    const paused = scenario(true)
    expect(first.handoff?.reason).toBe('visible-threat')
    expect(second).toEqual(first)
    expect(paused).toEqual(first)
  }, 30000)
})
