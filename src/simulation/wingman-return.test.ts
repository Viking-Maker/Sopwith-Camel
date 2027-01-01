import { describe, expect, test } from 'vitest'
import { createSopwithCamel } from '../aircraft'
import { LANDING_SCENARIOS } from '../ai/wingman-landing-manifest'
import { VERT_GALANT_FIELD, isOnRunway } from '../ai/wingman-landing-field'
import { AircraftDamage } from '../flight/damage'
import { readGear, surface } from '../flight/ground'
import { Flight, type Controls as FlightControls } from '../flight/simulation'
import { TeamFlight } from '../flight/team-flight'
import { createFlightState, STEP_SECONDS, type FlightState } from '../physics/flight'
import { isPointInServiceZone, sampleTerrainNormal } from '../world/terrain'
import { CombatSession, aircraftIds, roles } from './combat-session'
import {
  runwayOccupancy, serviceSpotOccupied, WINGMAN_SERVICE_SPOT, WINGMAN_SERVICE_WAIT,
  type RunwayTraffic, type WingmanReturnTouchdown,
} from './wingman-return'
import { AIRFIELD_GROUND_OBSTACLES } from '../ai/wingman-departure-harness'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()

const neutral = { flight: { throttle: 0.64, roll: 0, pitch: 0 }, trigger: false }

function pose(x: number, z: number, y: number, speed = 40, heading = 0) {
  const state = createFlightState(speed)
  state.position.set(x, y, z)
  state.orientation.setFromAxisAngle({ x: 0, y: 1, z: 0 }, heading)
  return state
}

const aglPose = (x: number, z: number, agl: number, speed = 40, heading = 0) =>
  pose(x, z, surface(x, z) + agl, speed, heading)

const safePlayer = () => pose(500, 500, 300, 40)
const campaignWingman = () => pose(-150, 350, 170, 36)

function setup(options: {
  wingman?: FlightState
  player?: () => FlightState
  holdLimitSeconds?: number
  taxiSpot?: { x: number; z: number }
} = {}) {
  const player = options.player ?? safePlayer
  const s = new CombatSession(surface, {
    continuous: true,
    difficulty: 'Recruit',
    seed: 1,
    poses: {
      player: player(),
      wingman: options.wingman ?? campaignWingman(),
      enemyLead: pose(0, -900, -10, 40),
      enemyWing: pose(100, -1000, -10, 40),
    },
    friendlyBase: { x: 0, z: 0 },
    wingmanReturn: {
      gear,
      holdLimitSeconds: options.holdLimitSeconds,
      taxiSpot: options.taxiSpot,
    },
  })
  const input = options.player
    ? { ...neutral, advancePose: () => options.player!() }
    : neutral
  for (let i = 0; i < 3; i++) s.step(input)
  expect(s.command('return-to-base')).toBe(true)
  return { s, input, step: () => s.step(input) }
}

describe('DS20 wingman Return to Base', () => {
  test('runway occupancy uses field geometry, excludes the returning wingman and includes a player committed to final', () => {
    const runway = (id: string, state: FlightState, destroyed = false): RunwayTraffic => ({ id, state, destroyed })
    const self = runway('camel-2', pose(0, 210, 1, 0))
    expect(runwayOccupancy(VERT_GALANT_FIELD, [self], 'camel-2').occupied).toBe(false)
    expect(runwayOccupancy(VERT_GALANT_FIELD, [
      runway('camel-1', pose(0, 210, 1, 0)),
    ], 'camel-2')).toEqual({ occupied: true, reason: 'runway:camel-1' })
    expect(runwayOccupancy(VERT_GALANT_FIELD, [
      runway('dr1-1', pose(0, 210, 1, 0), true),
    ], 'camel-2').occupied).toBe(false)
    expect(runwayOccupancy(VERT_GALANT_FIELD, [
      runway('camel-1', pose(0, 500, 35, 28, 0)),
    ], 'camel-2')).toEqual({ occupied: true, reason: 'final:camel-1' })
    expect(runwayOccupancy(VERT_GALANT_FIELD, [
      runway('camel-1', pose(0, -500, 35, 28, Math.PI)),
    ], 'camel-2')).toEqual({ occupied: true, reason: 'final:camel-1' })
    expect(runwayOccupancy(VERT_GALANT_FIELD, [
      runway('camel-1', pose(0, 500, 150, 28, 0)),
    ], 'camel-2').occupied).toBe(false)
    expect(runwayOccupancy(VERT_GALANT_FIELD, [
      runway('camel-1', pose(0, 500, 35, 28, Math.PI / 2)),
    ], 'camel-2').occupied).toBe(false)
    expect(runwayOccupancy(VERT_GALANT_FIELD, [
      runway('camel-1', pose(-90, 500, 35, 28, 0)),
    ], 'camel-2').occupied).toBe(false)
  })

  test('takes over the actual wingman pose, speed, rates and throttle without spawning another aircraft', () => {
    const { s, step } = setup()
    expect(roles).toHaveLength(4)
    expect(s.aircraft('wingman')).toMatchObject({
      id: aircraftIds.wingman, pilotId: 'pilot-camel-2', present: true,
    })
    expect(s.aircraft('player').id).toBe(aircraftIds.player)
    const before = s.aircraft('wingman')
    const state = {
      position: before.state.position.clone(), orientation: before.state.orientation.clone(),
      speed: before.state.speed, pitchRate: before.state.pitchRate, rollRate: before.state.rollRate,
    }
    const throttle = before.throttle
    expect(LANDING_SCENARIOS.some(scenario =>
      Math.hypot(scenario.position[0] - state.position.x, scenario.position[2] - state.position.z) < 1)).toBe(false)
    step()
    const after = s.aircraft('wingman')
    const moved = after.state.position.distanceTo(state.position)
    expect(moved).toBeGreaterThan(0.25)
    expect(moved).toBeLessThan(state.speed * STEP_SECONDS + 0.8)
    expect(Math.abs(after.state.speed - state.speed)).toBeLessThan(2)
    expect(Math.abs(after.throttle - throttle)).toBeLessThanOrEqual(0.35 * STEP_SECONDS + 1e-9)
    expect(Number.isFinite(after.state.rollRate)).toBe(true)
    expect(Number.isFinite(after.state.pitchRate)).toBe(true)
    expect(after.returningToBase?.status).toBe('landing')
    expect(s.tick).toBe(4)
  })

  test('lands from a start outside the DS19 manifest, taxis clear with ground controls and parks on the west apron', () => {
    const { s, step } = setup()
    const statuses = new Set<string>()
    const positions: number[][] = []
    let taxiStart = -1
    let maxTaxiStep = 0
    let parkedWhileOnRunway = false
    let previousPosition: number[] | undefined
    let touchdown: WingmanReturnTouchdown | undefined
    for (let i = 0; i < 240 * 60; i++) {
      step()
      const wing = s.aircraft('wingman')
      const snap = wing.returningToBase!
      statuses.add(snap.status)
      if (snap.status === 'taxiing' && taxiStart < 0) taxiStart = s.tick
      if (snap.parked && snap.onRunway) parkedWhileOnRunway = true
      if (snap.touchdown && !touchdown) {
        touchdown = snap.touchdown
        expect(s.command('form-up')).toBe(false)
        expect(s.command('return-to-base')).toBe(false)
      }
      const position = wing.state.position.toArray()
      if (snap.status === 'taxiing' && previousPosition) {
        maxTaxiStep = Math.max(maxTaxiStep, Math.hypot(
          position[0]! - previousPosition[0]!, position[1]! - previousPosition[1]!, position[2]! - previousPosition[2]!,
        ))
      }
      if (snap.status === 'taxiing') positions.push(position)
      previousPosition = position
      if (snap.parked) break
    }
    const wing = s.aircraft('wingman')
    const snap = wing.returningToBase!
    expect(snap.status).toBe('parked')
    expect(snap.label).toBe('Parked')
    expect(snap.parked).toBe(true)
    expect(snap.onRunway).toBe(false)
    expect(snap.offField).toBe(false)
    expect(parkedWhileOnRunway).toBe(false)
    expect(statuses).toEqual(new Set(['landing', 'taxiing', 'parked']))
    expect(snap.touchdown).not.toBeNull()
    expect(touchdown).toMatchObject({ onRunway: true, runwayBlocked: false })
    expect(['Smooth', 'Acceptable']).toContain(snap.touchdown!.grade)
    expect(snap.landing).toBe(snap.touchdown!.grade)
    expect(taxiStart).toBeGreaterThan(0)
    expect(s.tick - taxiStart).toBeGreaterThan(300)
    expect(maxTaxiStep).toBeLessThan(0.5)
    expect(positions.length).toBeGreaterThan(300)
    expect(isOnRunway(VERT_GALANT_FIELD, wing.state.position.x, wing.state.position.z)).toBe(false)
    expect(isPointInServiceZone(wing.state.position.x, wing.state.position.z)).toBe(true)
    expect(snap.taxiSpot).toEqual(WINGMAN_SERVICE_SPOT)
    expect(Math.hypot(wing.state.position.x - snap.taxiSpot!.x, wing.state.position.z - snap.taxiSpot!.z)).toBeLessThan(2.2)
    expect(Math.hypot(snap.taxiSpot!.x - snap.touchdown!.x, snap.taxiSpot!.z - snap.touchdown!.z)).toBeGreaterThan(50)
    expect(wing.state.speed).toBe(0)
    expect(wing.throttle).toBe(0)
    expect(wing.damage.destroyed).toBe(false)
    expect(wing.id).toBe(aircraftIds.wingman)
    expect(s.command('engage-freely')).toBe(false)
    expect(s.command('return-to-base')).toBe(false)
    for (let i = 0; i < 60; i++) step()
    expect(s.wingmanReturn?.parked).toBe(true)
    expect(s.aircraft('wingman').damage.destroyed).toBe(false)
  })

  test('service spot occupancy waits clear of runway and service zone, then retries physically', () => {
    const spotPose = () => pose(WINGMAN_SERVICE_SPOT.x, WINGMAN_SERVICE_SPOT.z, 1.1, 0)
    let occupant: FlightState | undefined = spotPose()
    const traffic = () => occupant
      ? [{ id: 'camel-1', state: occupant, destroyed: false }]
      : []
    expect(serviceSpotOccupied(VERT_GALANT_FIELD, WINGMAN_SERVICE_SPOT, traffic(), 'camel-2')).toBe(true)
    expect(serviceSpotOccupied(VERT_GALANT_FIELD, WINGMAN_SERVICE_SPOT, [], 'camel-2')).toBe(false)
    const { s, step } = setup({ player: () => occupant ?? safePlayer() })
    let previous = s.aircraft('wingman').state.position.clone()
    let maxStep = 0
    const track = () => {
      const current = s.aircraft('wingman').state.position
      const status = s.aircraft('wingman').returningToBase?.status
      if (status === 'taxiing' || status === 'waiting' || status === 'parked') {
        maxStep = Math.max(maxStep, current.distanceTo(previous))
      }
      previous = current.clone()
    }
    let waitedAt = -1
    for (let i = 0; i < 240 * 60; i++) {
      step()
      track()
      const snap = s.aircraft('wingman').returningToBase!
      if (snap.status === 'waiting') {
        waitedAt = s.tick
        expect(snap.waiting).toBe(true)
        expect(snap.parked).toBe(false)
        expect(snap.serviceSpotOccupied).toBe(true)
        expect(isOnRunway(VERT_GALANT_FIELD, s.aircraft('wingman').state.position.x,
          s.aircraft('wingman').state.position.z)).toBe(false)
        expect(isPointInServiceZone(s.aircraft('wingman').state.position.x,
          s.aircraft('wingman').state.position.z)).toBe(false)
        expect(s.aircraft('wingman').state.speed).toBe(0)
        expect(s.aircraft('wingman').throttle).toBe(0)
        break
      }
    }
    expect(waitedAt).toBeGreaterThan(0)
    expect(Math.hypot(s.aircraft('wingman').state.position.x - WINGMAN_SERVICE_WAIT.x,
      s.aircraft('wingman').state.position.z - WINGMAN_SERVICE_WAIT.z)).toBeLessThan(2.3)

    // The occupied spot clearing is not enough while the player occupies the runway.
    occupant = pose(0, 210, 1, 0)
    for (let i = 0; i < 120; i++) { step(); track() }
    const held = s.aircraft('wingman').returningToBase!
    expect(held.status).toBe('waiting')
    expect(isOnRunway(VERT_GALANT_FIELD, s.aircraft('wingman').state.position.x,
      s.aircraft('wingman').state.position.z)).toBe(false)
    expect(s.aircraft('wingman').state.speed).toBe(0)

    // Clear both; the wingman physically crosses, reaches and parks at the service spot.
    occupant = undefined
    let minObstacle = Infinity
    let parked = false
    for (let i = 0; i < 120 * 60; i++) {
      const wing = s.aircraft('wingman')
      const point = wing.state.position
      const clearance = point.y - VERT_GALANT_FIELD.surface(point.x, point.z)
      if (wing.returningToBase?.status === 'taxiing' && clearance < 2) {
        for (const obstacle of AIRFIELD_GROUND_OBSTACLES) {
          minObstacle = Math.min(minObstacle,
            Math.hypot(point.x - obstacle.x, point.z - obstacle.z) - obstacle.radius)
        }
        expect(sampleTerrainNormal(point.x, point.z)[1]).toBeCloseTo(1, 6)
      }
      step()
      track()
      if (s.aircraft('wingman').returningToBase?.parked) { parked = true; break }
    }
    expect(parked).toBe(true)
    expect(maxStep).toBeLessThan(0.5)
    expect(minObstacle).toBeGreaterThan(1)
    const wing = s.aircraft('wingman')
    expect(Math.hypot(wing.state.position.x - WINGMAN_SERVICE_SPOT.x,
      wing.state.position.z - WINGMAN_SERVICE_SPOT.z)).toBeLessThan(2.2)
    expect(isPointInServiceZone(wing.state.position.x, wing.state.position.z)).toBe(true)
    expect(isOnRunway(VERT_GALANT_FIELD, wing.state.position.x, wing.state.position.z)).toBe(false)
    expect(wing.returningToBase).toMatchObject({ status: 'parked', parked: true, serviceSpotOccupied: false })
    expect(wing.state.speed).toBe(0)
    expect(wing.throttle).toBe(0)
  })

  test('holds for a blocked field, then lands only after clearance', () => {
    let blocked = true
    const { s, step } = setup({
      player: () => blocked ? aglPose(0, 210, 1, 0) : safePlayer(),
    })
    let minClearance = Infinity
    for (let i = 0; i < 20 * 60; i++) {
      step()
      const wing = s.aircraft('wingman')
      const snap = wing.returningToBase!
      expect(snap.touchdown).toBeNull()
      expect(snap.parked).toBe(false)
      minClearance = Math.min(minClearance, wing.state.position.y - surface(wing.state.position.x, wing.state.position.z))
    }
    expect(s.aircraft('wingman').returningToBase).toMatchObject({
      status: 'holding', label: 'Holding', runwayBlocked: true, runwayReason: 'runway:camel-1',
    })
    expect(minClearance).toBeGreaterThan(10)
    blocked = false
    let parked = false
    for (let i = 0; i < 240 * 60; i++) {
      s.step({ ...neutral, advancePose: () => safePlayer() })
      const snap = s.aircraft('wingman').returningToBase!
      if (snap.parked) { parked = true; break }
    }
    expect(parked).toBe(true)
    const snap = s.aircraft('wingman').returningToBase!
    expect(snap.touchdown).toMatchObject({ onRunway: true, runwayBlocked: false })
  })

  test('goes around when the player commits to final, then lands after the obstruction clears', () => {
    let obstructing = false
    let blockedAt = -1
    let clearedAt = -1
    const obstructed = () => aglPose(0, 500, 35, 25, 0)
    const { s, step } = setup({ player: () => obstructing ? obstructed() : safePlayer() })
    const statuses = new Set<string>()
    let touchdownWhileObstructed = false
    let parked = false
    for (let i = 0; i < 300 * 60; i++) {
      const before = s.aircraft('wingman')
      const snapBefore = before.returningToBase!
      if (!obstructing && blockedAt < 0 && snapBefore.controllerPhase === 'final' &&
          before.state.position.y - surface(before.state.position.x, before.state.position.z) <= 30) {
        expect(s.command('return-to-base')).toBe(true)
        for (const command of ['form-up', 'hold-position', 'circle-airfield', 'defend-airfield'] as const) {
          expect(s.command(command)).toBe(false)
        }
        expect(s.formation({ shape: 'trail', spacing: 60 })).toBe(false)
        expect(s.wingmanReturn).toEqual(snapBefore)
        expect(s.aircraft('wingman').order?.kind).toBe('return-to-base')
        obstructing = true
        blockedAt = s.tick
      }
      if (obstructing && s.tick >= blockedAt + 12 * 60) {
        obstructing = false
        clearedAt = s.tick
      }
      step()
      const snap = s.aircraft('wingman').returningToBase!
      statuses.add(snap.status)
      if (obstructing && snap.touchdown) touchdownWhileObstructed = true
      if (snap.parked) { parked = true; break }
    }
    expect(blockedAt).toBeGreaterThan(0)
    expect(clearedAt).toBeGreaterThan(blockedAt)
    expect(touchdownWhileObstructed).toBe(false)
    expect([...statuses]).toEqual(expect.arrayContaining(['going-around', 'holding', 'landing', 'taxiing', 'parked']))
    const snap = s.aircraft('wingman').returningToBase!
    expect(parked).toBe(true)
    expect(snap.goArounds).toBeGreaterThanOrEqual(1)
    expect(snap.touchdown).toMatchObject({ onRunway: true, runwayBlocked: false })
    expect(snap.touchdown!.seconds * 60).toBeGreaterThan(clearedAt)
    expect(['Smooth', 'Acceptable']).toContain(snap.touchdown!.grade)
  })

  test('persistent obstruction enters the controller aborted phase explicitly without touchdown', () => {
    const { s, step } = setup({
      holdLimitSeconds: 10,
      player: () => aglPose(0, 210, 1, 0),
    })
    let abortedAt = -1
    for (let i = 0; i < 15 * 60; i++) {
      step()
      const snap = s.aircraft('wingman').returningToBase!
      if (snap.status === 'aborted') { abortedAt = s.tick; break }
    }
    expect(abortedAt).toBeGreaterThan(0)
    for (let i = 0; i < 20 * 60; i++) {
      step()
      const wing = s.aircraft('wingman')
      const snap = wing.returningToBase!
      expect(snap).toMatchObject({
        status: 'aborted', label: 'Unable to land', controllerPhase: 'aborted',
        runwayBlocked: true, runwayReason: 'runway:camel-1', parked: false, offField: false,
      })
      expect(snap.touchdown).toBeNull()
      expect(wing.damage.destroyed).toBe(false)
      expect(wing.state.position.y - surface(wing.state.position.x, wing.state.position.z)).toBeGreaterThan(10)
    }
    expect(s.command('form-up')).toBe(true)
    expect(s.aircraft('wingman').returningToBase).toBeNull()
    expect(s.aircraft('wingman').order?.kind).toBe('form-up')
  })

  test('cancellation and reissue before touchdown resume from the live aircraft state', () => {
    const { s, step } = setup()
    let maxStep = 0
    let previous = s.aircraft('wingman').state.position.clone()
    const track = () => {
      const current = s.aircraft('wingman').state.position
      maxStep = Math.max(maxStep, current.distanceTo(previous))
      previous = current.clone()
    }
    for (let i = 0; i < 10 * 60; i++) { step(); track() }
    expect(s.aircraft('wingman').returningToBase).not.toBeNull()
    expect(s.command('form-up')).toBe(true)
    expect(s.aircraft('wingman').returningToBase).toBeNull()
    expect(s.aircraft('wingman').order?.kind).toBe('form-up')
    for (let i = 0; i < 2 * 60; i++) { step(); track() }
    expect(s.aircraft('wingman').status).not.toBe('returning')
    expect(maxStep).toBeLessThan(2)
    const beforeReissue = s.aircraft('wingman')
    const state = {
      position: beforeReissue.state.position.clone(), orientation: beforeReissue.state.orientation.clone(),
      speed: beforeReissue.state.speed,
    }
    const throttle = beforeReissue.throttle
    expect(s.command('return-to-base')).toBe(true)
    expect(s.aircraft('wingman').returningToBase?.status).toBe('landing')
    step()
    const after = s.aircraft('wingman')
    expect(after.state.position.distanceTo(state.position)).toBeLessThan(state.speed * STEP_SECONDS + 0.8)
    expect(Math.abs(after.throttle - throttle)).toBeLessThanOrEqual(0.35 * STEP_SECONDS + 1e-9)
    expect(after.returningToBase).not.toBeNull()
    // Reissuing the same order restarts from the live aircraft, not from a teleported pose.
    expect(s.command('return-to-base')).toBe(true)
    expect(s.aircraft('wingman').returningToBase?.controllerPhase).toBe('navigate')
    let parked = false
    for (let i = 0; i < 260 * 60; i++) {
      step()
      if (s.aircraft('wingman').returningToBase?.parked) { parked = true; break }
    }
    expect(parked).toBe(true)
    expect(s.aircraft('wingman').returningToBase?.onRunway).toBe(false)
  })

  test('pause and resume leave the wingman return replay identical', () => {
    const first = setup()
    const second = setup()
    const finish = (run: ReturnType<typeof setup>, pauseAt?: number) => {
      let pausedChecked = false
      for (let i = 0; i < 260 * 60; i++) {
        if (pauseAt !== undefined && !pausedChecked && run.s.tick >= pauseAt) {
          run.s.paused = true
          const tick = run.s.tick
          const snapshot = JSON.stringify(run.s.aircraft('wingman').returningToBase)
          const position = run.s.aircraft('wingman').state.position.toArray()
          for (let j = 0; j < 120; j++) {
            expect(run.s.step(run.input)).toBeNull()
          }
          expect(run.s.tick).toBe(tick)
          expect(JSON.stringify(run.s.aircraft('wingman').returningToBase)).toBe(snapshot)
          expect(run.s.aircraft('wingman').state.position.toArray()).toEqual(position)
          run.s.paused = false
          pausedChecked = true
        }
        run.step()
        if (run.s.aircraft('wingman').returningToBase?.parked) break
      }
      if (pauseAt !== undefined) expect(pausedChecked).toBe(true)
      const wing = run.s.aircraft('wingman')
      return {
        tick: run.s.tick,
        position: wing.state.position.toArray(),
        orientation: wing.state.orientation.toArray(),
        speed: wing.state.speed,
        throttle: wing.throttle,
        snapshot: wing.returningToBase,
      }
    }
    const uninterrupted = finish(first)
    const paused = finish(second, 300)
    expect(uninterrupted.snapshot?.parked).toBe(true)
    expect(paused).toEqual(uninterrupted)
  })

  test('loss during the approach stops the controller and preserves shooter attribution', () => {
    const { s } = setup()
    for (let i = 0; i < 120 * 60; i++) {
      const wing = s.aircraft('wingman')
      if (wing.damage.destroyed) break
      const player = s.aircraft('player')
      const q = wing.state.orientation
      const vx = 0, vy = 0, vz = -1
      const tx = 2 * (q.y * vz - q.z * vy)
      const ty = 2 * (q.z * vx - q.x * vz)
      const tz = 2 * (q.x * vy - q.y * vx)
      const forward = {
        x: vx + q.w * tx + (q.y * tz - q.z * ty),
        y: vy + q.w * ty + (q.z * tx - q.x * tz),
        z: vz + q.w * tz + (q.x * ty - q.y * tx),
      }
      player.state.position.set(
        wing.state.position.x - forward.x * 40,
        wing.state.position.y - forward.y * 40,
        wing.state.position.z - forward.z * 40,
      )
      player.state.orientation.copy(q)
      player.state.speed = wing.state.speed
      s.step({ ...neutral, trigger: true })
    }
    const wing = s.aircraft('wingman')
    expect(wing.damage.destroyed).toBe(true)
    expect(wing.stats.loss).toMatchObject({ aircraftId: aircraftIds.wingman, shooterId: aircraftIds.player })
    expect(wing.stats.loss?.cause).not.toBe('ground-impact')
    expect(s.aircraft('player').stats.friendlyKills).toBe(1)
    expect(wing.returningToBase).toBeNull()
  })

  test('fuel starvation can end off-field without pretending the wingman parked safely', () => {
    const { s, step } = setup({
      wingman: aglPose(0, 900, 15, 18, 0),
    })
    s.limitWing(false, true)
    let parked = false
    for (let i = 0; i < 90 * 60; i++) {
      step()
      const snap = s.aircraft('wingman').returningToBase
      if (snap?.parked) parked = true
      if ((snap?.status === 'aborted' && s.aircraft('wingman').state.speed === 0) ||
          s.aircraft('wingman').damage.destroyed) break
    }
    const wing = s.aircraft('wingman')
    const snap = wing.returningToBase
    expect(parked).toBe(false)
    if (wing.damage.destroyed) {
      expect(wing.stats.loss?.cause).toBe('ground-impact')
    } else {
      expect(snap?.touchdown).not.toBeNull()
      expect(snap?.touchdown?.onRunway).toBe(false)
      expect(snap).toMatchObject({
        status: 'aborted', label: 'Unable to land', offField: true, parked: false, onRunway: false,
      })
      expect(wing.state.speed).toBe(0)
    }
  })

  test('damaged aircraft that cannot fly the approach crashes rather than parking', () => {
    const wingman = aglPose(0, 900, 0.5, 30, 0)
    wingman.orientation.setFromAxisAngle({ x: 0, y: 0, z: 1 }, 0.6)
    const s = new CombatSession(surface, {
      continuous: true, difficulty: 'Recruit', seed: 1,
      poses: {
        player: safePlayer(),
        wingman,
        enemyLead: pose(0, -900, -10, 40),
        enemyWing: pose(100, -1000, -10, 40),
      },
      friendlyBase: { x: 0, z: 0 },
      wingmanReturn: { gear },
    })
    const damage = new AircraftDamage(aircraftIds.wingman)
    const snapshot = damage.getSnapshot()
    damage.restoreCondition({
      ...snapshot,
      condition: { ...snapshot.condition, engine: 0.05, structure: 0.2 },
    })
    s.bindFriendly('wingman', 'pilot-camel-2', damage)
    expect(s.command('return-to-base')).toBe(true)
    for (let i = 0; i < 30 * 60 && !s.aircraft('wingman').damage.destroyed; i++) s.step(neutral)
    const wing = s.aircraft('wingman')
    expect(wing.damage.destroyed).toBe(true)
    expect(wing.returningToBase).toBeNull()
    expect(wing.stats.loss?.cause).toBe('ground-impact')
  })

  test('TeamFlight advances wingman return once per fixed tick regardless of render cadence', () => {
    const run = (hz: number) => {
      const s = new CombatSession(surface, {
        continuous: true, difficulty: 'Recruit', seed: 1,
        poses: {
          player: safePlayer(), wingman: campaignWingman(),
          enemyLead: pose(0, -900, -10, 40), enemyWing: pose(100, -1000, -10, 40),
        },
        friendlyBase: { x: 0, z: 0 }, wingmanReturn: { gear },
      })
      const flight = new Flight(gear)
      flight.fly()
      const team = new TeamFlight(s)
      const input: FlightControls = { boost: false, roll: 0, pitch: 0, power: 0, fire: false }
      for (let i = 0; i < 3; i++) team.advance(STEP_SECONDS, flight, input, () => {})
      expect(s.command('return-to-base')).toBe(true)
      for (let i = 0; i < hz * 5; i++) team.advance(1 / hz, flight, input, () => {})
      const wing = team.planes.wingman
      return {
        tick: s.tick,
        position: wing.state.position.toArray(),
        orientation: wing.state.orientation.toArray(),
        speed: wing.state.speed,
        throttle: wing.throttle,
        returning: wing.returningToBase,
      }
    }
    const at30 = run(30)
    const at144 = run(144)
    expect(at30.tick).toBe(303)
    expect(at144).toEqual(at30)
  })
})
