import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { Vector3 } from 'three'
import { createSopwithCamel } from '../aircraft'
import { AIRFIELD_GROUND_OBSTACLES } from '../ai/wingman-departure-harness'
import { approach } from '../flight/airfield-drill'
import { AircraftDamage } from '../flight/damage'
import { groundPose, readGear, surface } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { TeamFlight } from '../flight/team-flight'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import type { AirfieldService } from '../simulation/airfield'
import { WINGMAN_SERVICE_SPOT } from '../simulation/wingman-return'
import { isPointOnRunway, isPointInServiceZone } from '../world/terrain'
import { newCampaign, type Campaign } from './campaign'
import { gentlePilotControls } from './campaign-flight-test-helpers'
import { CampaignMission } from './mission'
import type { Mission } from './orders'
import { recruit } from './personnel'
import { isCampaign, loadCampaigns, saveMission, saveNew } from './storage'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()
const create = (id: string) => newCampaign(id, 98, recruit(() => .25), 21)

function launch(id: string, kind: Mission = 'patrol', campaign?: Campaign) {
  const c = campaign ?? create(id)
  const flight = new Flight(gear, 'ground')
  const m = new CampaignMission(c, kind, flight, 'Recruit')
  const team = new TeamFlight(m.session, m)
  flight.fly()
  let clock = 0
  let liftoffAt = -1
  function advance(n: number, input: Partial<Controls> = {}) {
    const controls = { boost: false, roll: 0, pitch: 0, power: 0, ...input }
    for (let i = 0; i < n; i++) {
      team.advance(STEP_SECONDS, flight, controls, () => {})
      clock += STEP_SECONDS
      if (!flight.grounded && liftoffAt < 0) liftoffAt = clock
    }
  }
  function advanceGentle(n: number) {
    for (let i = 0; i < n; i++) {
      const controls = {
        boost: false, roll: 0, pitch: 0, power: 0,
        ...gentlePilotControls(flight, clock, liftoffAt),
      }
      team.advance(STEP_SECONDS, flight, controls, () => {})
      clock += STEP_SECONDS
      if (!flight.grounded && liftoffAt < 0) liftoffAt = clock
    }
  }
  function takeoffAndJoin(maxTicks = 220 * 60) {
    for (let i = 0; i < maxTicks; i++) {
      advanceGentle(1)
      const wing = team.planes.wingman
      if (!flight.grounded && wing.departure === null && !wing.damage.destroyed) return true
    }
    return false
  }
  function killEnemies() {
    for (const role of ['enemyLead', 'enemyWing'] as const) m.session.aircraft(role).state.position.y = -10
    advance(2)
  }
  function placeAirborne(x = 500, y = 300, z = 500, speed = 40) {
    const state = createFlightState(speed)
    state.position.set(x, y, z)
    flight.state = flight.previous = state
    flight.phase = 'Airborne'
    flight.landing = undefined
    flight.throttle = 0.64
  }
  function landPlayer() {
    const state = createFlightState(25)
    state.position.set(approach.x, gear.height + 1.5, approach.z)
    state.orientation.setFromAxisAngle({ x: 1, y: 0, z: 0 }, -0.08)
    flight.state = flight.previous = state
    flight.phase = 'Airborne'
    flight.landing = undefined
    flight.throttle = 0
    advance(95, { brake: true })
    advance(160, { brake: true })
  }
  function returnWingman(maxTicks = 320 * 60) {
    if (!m.session.command('return-to-base')) throw new Error('Return to Base rejected')
    const statuses = new Set<string>()
    for (let i = 0; i < maxTicks; i++) {
      advanceGentle(1)
      const snap = m.session.aircraft('wingman').returningToBase
      if (snap) statuses.add(snap.status)
      if (snap?.parked) return statuses
    }
    throw new Error('Wingman did not park')
  }
  function relaunchWingman(maxTicks = 260 * 60) {
    if (m.session.aircraft('wingman').departure === null) {
      const reason = m.rejoinWingman()
      if (reason) throw new Error('Rejoin rejected: ' + reason)
    }
    for (let i = 0; i < maxTicks; i++) {
      advanceGentle(1)
      const wing = team.planes.wingman
      if (wing.departure === null && !wing.damage.destroyed && wing.state.position.y > 50) return true
    }
    return false
  }
  function wingFrame(): AircraftDamage {
    return (m as unknown as { service: AirfieldService }).service.damageFor(c.aircraft[1]!.id)!
  }
  function damageWingman(condition: Partial<ReturnType<AircraftDamage['getSnapshot']>['condition']>) {
    const frame = wingFrame()
    const snapshot = frame.getSnapshot()
    frame.restoreCondition({ ...snapshot, condition: { ...snapshot.condition, ...condition } })
  }
  let projectile = 700000
  function hitWingman(component: 'structure' | 'engine' | 'fuel' | 'pilot' = 'structure', amount = 1) {
    const frame = wingFrame()
    const wing = m.session.aircraft('wingman')
    const position = wing.state.position
    return frame.applyDamageEvent({
      tick: m.session.tick, timeSeconds: m.session.tick * STEP_SECONDS,
      shooterId: 'dr1-test', shooterTeam: 'central', targetId: frame.aircraftId, targetTeam: 'allied',
      projectileId: ++projectile, gun: 'left', tracer: false, fraction: 0.5,
      position, shooterPosition: position, damage: amount,
    }, position, wing.state.orientation, component)
  }
  function placeOnGround(x: number, z: number) {
    const state = groundPose(new Vector3(x, surface(x, z), z), 0, 0, gear)
    flight.state = flight.previous = state
    flight.phase = 'Parked'
    flight.landing = 'Smooth'
    flight.throttle = 0
    flight.boosting = false
  }
  function placeOnRunway() { placeOnGround(0, 210) }
  return {
    c, flight, m, team, advance, advanceGentle, takeoffAndJoin,
    killEnemies, placeAirborne, landPlayer, returnWingman, relaunchWingman,
    wingFrame, damageWingman, hitWingman, placeOnRunway, placeOnGround,
  }
}

describe('DS27 campaign wingman service and relaunch', () => {
  test('returns to the apron, services, then relaunches from its actual service pose', async () => {
    const c = create('ds27-flow')
    c.aircraft[1]!.fuel = .6
    c.aircraft[1]!.stores = .4
    const run = launch('ds27-flow', 'patrol', c)
    const { m, team, flight, advance, takeoffAndJoin, killEnemies, placeAirborne,
      returnWingman, relaunchWingman, damageWingman, wingFrame } = run
    advance(2)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    const wingPlane = c.aircraft[1]!
    // Damage/fuel after the sortie is underway.
    damageWingman({ engine: .85, structure: .9, pilot: .6 })
    expect(wingFrame().state.engine).toBeCloseTo(.85)

    placeAirborne()
    const statuses = returnWingman()
    expect(statuses.has('taxiing')).toBe(true)
    expect(statuses.has('parked')).toBe(true)
    const parked = m.session.aircraft('wingman')
    expect(parked.returningToBase).toMatchObject({
      status: 'parked', parked: true, onRunway: false, offField: false,
      taxiSpot: WINGMAN_SERVICE_SPOT,
    })
    expect(isPointOnRunway(parked.state.position.x, parked.state.position.z)).toBe(false)
    expect(isPointInServiceZone(parked.state.position.x, parked.state.position.z)).toBe(true)
    expect(Math.hypot(parked.state.position.x - WINGMAN_SERVICE_SPOT.x,
      parked.state.position.z - WINGMAN_SERVICE_SPOT.z)).toBeLessThan(2.2)
    expect(m.wingmanService).toMatchObject({
      aircraftId: wingPlane.id, pilotId: 'P2', parked: true, inServiceZone: true, job: null,
    })
    expect(m.wingmanService.rejoinBlocked).toBeNull()

    // Existing C12 durations: minor repair 5 s, refuel 3 s, rearm 3 s, treat 10 s.
    expect(m.serviceWingman('repair')).toBeNull()
    expect(m.serviceWingman('refuel')).toBe('busy')
    expect(m.wingmanService.job).toMatchObject({ kind: 'repair' })
    advance(299)
    expect(wingFrame().state.engine).toBeCloseTo(.85)
    advance(1)
    expect(wingFrame().state.engine).toBe(1)
    expect(m.wingmanService.lastEvent).toMatchObject({ result: 'completed', action: { kind: 'repair' } })
    const fuelBefore = m.snapshot.aircraft.find(a => a.id === wingPlane.id)!.fuel
    expect(fuelBefore).toBeLessThan(1)
    expect(m.serviceWingman('refuel')).toBeNull()
    advance(179)
    expect(m.snapshot.aircraft.find(a => a.id === wingPlane.id)!.fuel).toBeCloseTo(fuelBefore, 5)
    advance(1)
    expect(m.snapshot.aircraft.find(a => a.id === wingPlane.id)!.fuel).toBe(1)
    expect(m.wingmanService.stores).toBeLessThan(1)
    expect(m.serviceWingman('rearm')).toBeNull()
    advance(180)
    expect(m.wingmanService.stores).toBe(1)
    expect(m.serviceWingman('treat')).toBeNull()
    advance(599)
    expect(wingFrame().state.pilot).toBeCloseTo(.6)
    advance(1)
    expect(wingFrame().state.pilot).toBe(1)

    // Ordinary Return to Base never auto-relaunches.
    expect(m.session.aircraft('wingman').departure).toBeNull()
    expect(m.session.aircraft('wingman').returningToBase?.parked).toBe(true)
    expect(m.session.aircraft('wingman').order).toEqual({ kind: 'return-to-base' })

    // Requested departure uses the actual service spot and surveyed taxi path.
    const start = m.session.aircraft('wingman').state.position.clone()
    const reason = m.rejoinWingman()
    expect(reason).toBeNull()
    expect(m.session.aircraft('wingman').returningToBase).toBeNull()
    expect(m.session.aircraft('wingman').departure?.grounded).toBe(true)
    expect(m.session.aircraft('wingman').state.position.distanceTo(start)).toBe(0)
    let previous = start.clone()
    let maxStep = 0
    for (let i = 0; i < 180; i++) {
      advance(1)
      const position = m.session.aircraft('wingman').state.position
      maxStep = Math.max(maxStep, position.distanceTo(previous))
      previous = position.clone()
    }
    expect(maxStep).toBeGreaterThan(0)
    expect(maxStep).toBeLessThan(0.5)
    expect(previous.distanceTo(start)).toBeGreaterThan(1)
    expect(relaunchWingman()).toBe(true)
    expect(m.session.aircraft('wingman').departure).toBeNull()
    expect(m.session.aircraft('wingman').order).toEqual({ kind: 'form-up' })
    expect(team.planes.wingman.state.position.y).toBeGreaterThan(50)
    expect(flight.damage!.isDestroyed).toBe(false)
    expect(m.wingmanService).toMatchObject({ aircraftId: wingPlane.id, pilotId: 'P2' })
    expect(m.snapshot.aircraft.find(a => a.id === wingPlane.id)?.damage.condition.engine).toBe(1)
  }, 60000)

  test('cancellation, incoming damage and facility state interrupt service without free replenishment', () => {
    const c = create('ds27-interrupt')
    c.aircraft[1]!.fuel = .5
    c.aircraft[1]!.stores = .4
    const { m, advance, takeoffAndJoin, killEnemies, placeAirborne, returnWingman,
      damageWingman, hitWingman, wingFrame } = launch('ds27-interrupt', 'patrol', c)
    advance(2)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    damageWingman({ engine: .85, structure: .9, pilot: .6 })
    placeAirborne()
    returnWingman()
    const wingId = c.aircraft[1]!.id
    const frameFuel = () => m.snapshot.aircraft.find(a => a.id === wingId)!.fuel
    const fuelBefore = frameFuel()

    // Cancellation releases the job without applying anything.
    expect(m.serviceWingman('refuel')).toBeNull()
    advance(60)
    expect(m.wingmanService.job?.progress).toBeGreaterThan(0)
    expect(m.wingmanService.job?.progress).toBeLessThan(1)
    expect(m.wingmanService.rejoinBlocked).toBe('servicing')
    expect(m.cancelWingmanService()).toBe(true)
    expect(m.cancelWingmanService()).toBe(false)
    expect(m.wingmanService.lastEvent).toMatchObject({
      result: 'interrupted', reason: 'cancelled', action: { kind: 'refuel' },
    })
    expect(frameFuel()).toBeCloseTo(fuelBefore, 5)
    expect(m.snapshot.jobs).toEqual([])

    // A hit on the final tick wins: no refuel credit is granted.
    expect(m.serviceWingman('refuel')).toBeNull()
    advance(179)
    expect(frameFuel()).toBeCloseTo(fuelBefore, 5)
    expect(hitWingman('structure', 1)).not.toBeNull()
    advance(1)
    expect(m.wingmanService.lastEvent).toMatchObject({
      result: 'interrupted', reason: 'hit', action: { kind: 'refuel' },
    })
    expect(frameFuel()).toBeCloseTo(fuelBefore, 5)

    // A destroyed facility interrupts work and rejects requests; damaged works at half speed.
    expect(m.serviceWingman('refuel')).toBeNull()
    advance(30)
    m.setFacility('destroyed')
    expect(m.wingmanService.lastEvent).toMatchObject({
      result: 'interrupted', reason: 'destroyed', action: { kind: 'refuel' },
    })
    expect(frameFuel()).toBeCloseTo(fuelBefore, 5)
    expect(m.serviceWingman('refuel')).toBe('destroyed')
    expect(m.wingmanRejoinBlocked()).toBe('destroyed-facility')
    m.setFacility('damaged')
    expect(m.serviceWingman('refuel')).toBeNull()
    advance(359)
    expect(frameFuel()).toBeCloseTo(fuelBefore, 5)
    advance(1)
    expect(frameFuel()).toBe(1)
    expect(m.wingmanService.lastEvent).toMatchObject({ result: 'completed', action: { kind: 'refuel' } })
    m.setFacility('operational')
    expect(m.wingmanService.rejoinBlocked).toBeNull()
    expect(wingFrame().state.engine).toBeCloseTo(.85)
    expect(wingFrame().state.pilot).toBeCloseTo(.6)
  }, 60000)

  test('shared service advances once per tick for both aircraft, pauses cleanly and rejects double reservations', async () => {
    const c = create('ds27-shared')
    c.aircraft[1]!.fuel = .5
    await saveNew(c)
    const { m, advance, takeoffAndJoin, killEnemies, placeAirborne, returnWingman,
      damageWingman, landPlayer, wingFrame } = launch('ds27-shared', 'patrol', c)
    advance(2)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    damageWingman({ engine: .85, pilot: .6 })
    placeAirborne()
    returnWingman()
    landPlayer()
    expect(m.stopped).toBe(true)
    const wingId = c.aircraft[1]!.id
    const playerId = m.aircraftId
    const fuel = (id: string) => m.snapshot.aircraft.find(a => a.id === id)!.fuel
    const wingFuel = fuel(wingId)
    const playerFuel = fuel(playerId)
    expect(wingFuel).toBeLessThan(1)
    expect(playerFuel).toBeLessThan(1)
    expect(m.serviceWingman('refuel')).toBeNull()
    expect(m.request({ kind: 'refuel' })).toBeNull()
    expect(m.serviceWingman('rearm')).toBe('busy')
    expect(m.request({ kind: 'rearm' })).toBe('busy')

    advance(179)
    expect(fuel(wingId)).toBeCloseTo(wingFuel, 5)
    expect(fuel(playerId)).toBeCloseTo(playerFuel, 5)
    // Pause freezes both shared jobs and the simulation tick.
    m.session.paused = true
    const tick = m.session.tick
    const progress = m.wingmanService.job?.work
    advance(120)
    expect(m.session.tick).toBe(tick)
    expect(m.wingmanService.job?.work).toBe(progress)
    expect(fuel(wingId)).toBeCloseTo(wingFuel, 5)
    expect(fuel(playerId)).toBeCloseTo(playerFuel, 5)
    m.session.paused = false
    advance(1)
    expect(fuel(wingId)).toBe(1)
    expect(fuel(playerId)).toBe(1)
    expect(wingFrame().state.engine).toBeCloseTo(.85)
    expect(m.wingmanService.lastEvent).toMatchObject({ result: 'completed', action: { kind: 'refuel' } })
    expect(m.event).toMatchObject({ result: 'completed', action: { kind: 'refuel' } })
    expect(m.session.tick).toBeGreaterThan(tick)
  }, 60000)

  test('early filing keeps current service state, one mission transaction and reloads once', async () => {
    const c = create('ds27-filing')
    c.aircraft[1]!.fuel = .5
    c.aircraft[1]!.stores = .4
    await saveNew(c)
    const { m, advance, takeoffAndJoin, killEnemies, placeAirborne, returnWingman,
      damageWingman, landPlayer, wingFrame } = launch('ds27-filing', 'patrol', c)
    advance(2)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    damageWingman({ engine: .85, structure: .9, pilot: .5 })
    placeAirborne()
    returnWingman()
    landPlayer()
    expect(m.stopped).toBe(true)
    expect(m.serviceWingman('repair')).toBeNull()
    advance(100)
    const wingId = c.aircraft[1]!.id
    const before = m.snapshot.aircraft.find(a => a.id === wingId)!
    expect(wingFrame().state.engine).toBeCloseTo(.85)
    expect(before.fuel).toBeLessThan(.5)

    const result = m.result()
    const wingRow = result.crew.find(o => o.pilotId === 'P2')!
    expect(wingRow).toMatchObject({ fate: 'returned', condition: 'damaged', health: .5 })
    for (const key of ['landing', 'landed', 'parked', 'touchdown']) {
      expect(key in wingRow).toBe(false)
    }
    const frame = result.frames.find(f => f.id === wingId)!
    expect(frame.status).toBe('damaged')
    expect(frame.damage!.condition.engine).toBeCloseTo(.85)
    expect(frame.damage!.condition.pilot).toBeCloseTo(.5)
    expect(frame.fuel).toBeLessThan(.5)
    expect(frame.stores).toBeCloseTo(.4, 5)
    const saved = await saveMission(c.id, c.revision, result)
    const reload = (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
    expect(reload).toEqual(saved)
    expect(isCampaign(reload)).toBe(true)
    expect(reload.revision).toBe(2)
    expect(reload.history).toHaveLength(2)
    expect(new Set(reload.history.map(row => row.missionId))).toEqual(new Set([result.id]))
    expect(reload.history.find(row => row.pilotId === 'P2')).toMatchObject({
      fate: 'returned', condition: 'damaged', health: .5,
    })
    expect(reload.aircraft.find(a => a.id === wingId)).toMatchObject({
      status: 'damaged', damage: { condition: { engine: .85, pilot: .5 } },
    })
    expect(reload.aircraft.find(a => a.id === wingId)!.stores).toBeCloseTo(.4, 5)
    expect(await saveMission(c.id, c.revision, result)).toEqual(saved)
    expect((await loadCampaigns()).campaigns.find(slot => slot.id === c.id)).toEqual(saved)
  }, 60000)

  test('two service cycles relaunch twice and produce one campaign filing', async () => {
    const c = create('ds27-two-cycles')
    c.aircraft[1]!.fuel = .5
    c.aircraft[1]!.stores = .4
    await saveNew(c)
    const run = launch('ds27-two-cycles', 'patrol', c)
    const { m, flight, advance, advanceGentle, takeoffAndJoin, killEnemies, placeAirborne,
      returnWingman, damageWingman, landPlayer, wingFrame } = run
    advance(2)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    const wingId = c.aircraft[1]!.id

    // Cycle 1: return, repair/refuel/rearm, requested relaunch and formation handoff.
    damageWingman({ engine: .85, structure: .9, pilot: .6 })
    placeAirborne()
    returnWingman()
    expect(m.serviceWingman('repair')).toBeNull()
    advance(300)
    expect(wingFrame().state.engine).toBe(1)
    expect(m.serviceWingman('refuel')).toBeNull()
    advance(180)
    expect(run.m.wingmanService.fuel).toBe(1)
    expect(m.serviceWingman('rearm')).toBeNull()
    advance(180)
    expect(run.m.wingmanService.stores).toBe(1)
    expect(m.wingmanRejoinBlocked()).toBeNull()
    expect(m.rejoinWingman()).toBeNull()
    let joined = false
    for (let i = 0; i < 260 * 60; i++) {
      advanceGentle(1)
      const wing = m.session.aircraft('wingman')
      if (wing.departure === null && wing.state.position.y > 50 && !wing.damage.destroyed) { joined = true; break }
    }
    expect(joined).toBe(true)
    expect(m.session.aircraft('wingman').order).toEqual({ kind: 'form-up' })
    expect(m.session.aircraft('wingman').damage.destroyed).toBe(false)

    // Cycle 2: return again, treat and repair, then land the player and file once.
    damageWingman({ engine: .85, pilot: .5 })
    placeAirborne()
    const statuses = returnWingman()
    expect([...statuses]).toEqual(expect.arrayContaining(['landing', 'taxiing', 'parked']))
    expect(m.wingmanService.fuel).toBeLessThan(1)
    expect(m.serviceWingman('refuel')).toBeNull()
    advance(180)
    expect(m.wingmanService.fuel).toBe(1)
    expect(m.serviceWingman('treat')).toBeNull()
    advance(600)
    expect(wingFrame().state.pilot).toBe(1)
    expect(m.serviceWingman('repair')).toBeNull()
    advance(300)
    expect(wingFrame().state.engine).toBe(1)
    expect(m.session.aircraft('wingman').returningToBase?.parked).toBe(true)
    expect(m.session.aircraft('wingman').departure).toBeNull()
    expect(m.session.aircraft('wingman').order).toEqual({ kind: 'return-to-base' })
    landPlayer()
    expect(m.stopped).toBe(true)
    expect(flight.damage!.isDestroyed).toBe(false)
    const result = m.result()
    expect(result.objective).toBe('withdrawn')
    const wingFrameResult = result.frames.find(f => f.id === wingId)!
    expect(wingFrameResult).toMatchObject({ status: 'serviceable', fuel: 1, stores: 1 })
    expect(wingFrameResult.damage!.condition).toMatchObject({ engine: 1, pilot: 1 })
    expect(result.crew.find(o => o.pilotId === 'P2')).toMatchObject({
      fate: 'returned', condition: 'serviceable', health: 1,
    })
    const saved = await saveMission(c.id, c.revision, result)
    const reload = (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
    expect(reload).toEqual(saved)
    expect(reload.revision).toBe(2)
    expect(reload.history).toHaveLength(2)
    expect(new Set(reload.history.map(row => row.missionId))).toEqual(new Set([result.id]))
    expect(reload.aircraft.find(a => a.id === wingId)).toMatchObject({
      status: 'serviceable', fuel: 1, stores: 1, sorties: 1,
    })
    expect(await saveMission(c.id, c.revision, result)).toEqual(saved)
  }, 90000)

  test('occupied service position waits outside the zone and does not authorize service', () => {
    const c = create('ds27-contention')
    c.aircraft[1]!.fuel = .5
    const { m, advance, advanceGentle, takeoffAndJoin, killEnemies, placeAirborne,
      placeOnGround } = launch('ds27-contention', 'patrol', c)
    advance(2)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    placeOnGround(WINGMAN_SERVICE_SPOT.x, WINGMAN_SERVICE_SPOT.z)
    expect(m.session.command('return-to-base')).toBe(true)
    let waited = false
    for (let i = 0; i < 320 * 60; i++) {
      advance(1)
      const snap = m.session.aircraft('wingman').returningToBase
      if (snap?.status === 'waiting') { waited = true; break }
    }
    expect(waited).toBe(true)
    const wing = m.session.aircraft('wingman')
    expect(isPointInServiceZone(wing.state.position.x, wing.state.position.z)).toBe(false)
    expect(isPointOnRunway(wing.state.position.x, wing.state.position.z)).toBe(false)
    expect(m.wingmanService).toMatchObject({
      parked: false, inServiceZone: false, waitingForServiceSpot: true, serviceSpotOccupied: true,
    })
    expect(m.serviceWingman('refuel')).toBe('outside-zone')
    expect(m.wingmanRejoinBlocked()).toBe('not-parked')
    expect(wing.state.speed).toBe(0)
    expect(wing.throttle).toBe(0)
    placeAirborne()
    let parked = false
    for (let i = 0; i < 120 * 60; i++) {
      advanceGentle(1)
      if (m.session.aircraft('wingman').returningToBase?.parked) { parked = true; break }
    }
    expect(parked).toBe(true)
    expect(isPointInServiceZone(m.session.aircraft('wingman').state.position.x,
      m.session.aircraft('wingman').state.position.z)).toBe(true)
    expect(m.wingmanService.rejoinBlocked).toBeNull()
    expect(m.serviceWingman('refuel')).toBeNull()
  }, 90000)

  test('requested relaunch waits west of the runway for the player, then follows a clear taxi path', () => {
    const c = create('ds27-relaunch-hold')
    c.aircraft[1]!.fuel = .5
    const { m, advance, advanceGentle, takeoffAndJoin, killEnemies, placeAirborne,
      returnWingman, placeOnRunway } = launch('ds27-relaunch-hold', 'patrol', c)
    advance(2)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    placeAirborne()
    returnWingman()
    placeOnRunway()
    advance(1)
    const start = m.session.aircraft('wingman').state.position.clone()
    expect(m.rejoinWingman()).toBeNull()
    for (let i = 0; i < 20 * 60; i++) advance(1)
    const held = m.session.aircraft('wingman')
    const heldSnap = held.departure!
    expect(heldSnap.phase).toBe('taxi')
    expect(held.state.position.x).toBeLessThan(-45)
    expect(isPointOnRunway(held.state.position.x, held.state.position.z)).toBe(false)
    expect(held.state.speed).toBeLessThan(0.01)
    expect(held.state.position.distanceTo(start)).toBeLessThan(2.2)
    // The player is still parked on the runway, so the wingman never crosses.
    for (let i = 0; i < 30 * 60; i++) {
      advance(1)
      const wing = m.session.aircraft('wingman')
      expect(wing.state.position.x).toBeLessThan(-45)
    }
    // Clear the runway; the wingman physically crosses east and departs to join.
    placeAirborne()
    let previous = m.session.aircraft('wingman').state.position.clone()
    let maxStep = 0
    let minObstacle = Infinity
    const track = (grounded: boolean) => {
      const wing = m.session.aircraft('wingman')
      const point = wing.state.position
      if (grounded) {
        maxStep = Math.max(maxStep, point.distanceTo(previous))
        if (wing.state.position.y - surface(point.x, point.z) < 2) {
          for (const obstacle of AIRFIELD_GROUND_OBSTACLES) {
            minObstacle = Math.min(minObstacle,
              Math.hypot(point.x - obstacle.x, point.z - obstacle.z) - obstacle.radius)
          }
        }
      }
      previous = point.clone()
    }
    for (let i = 0; i < 60 * 60; i++) {
      advanceGentle(1)
      const departure = m.session.aircraft('wingman').departure
      track(!!departure && departure.grounded)
      if (m.session.aircraft('wingman').state.position.x > -45) break
    }
    expect(m.session.aircraft('wingman').state.position.x).toBeGreaterThan(-45)
    let cleared = false
    for (let i = 0; i < 260 * 60; i++) {
      advanceGentle(1)
      const wing = m.session.aircraft('wingman')
      track(!!wing.departure && wing.departure.grounded)
      if (wing.departure === null && wing.state.position.y > 50 && !wing.damage.destroyed) { cleared = true; break }
    }
    expect(cleared).toBe(true)
    expect(maxStep).toBeLessThan(0.5)
    expect(minObstacle).toBeGreaterThan(1)
    expect(m.session.aircraft('wingman').order).toEqual({ kind: 'form-up' })
  }, 90000)

  test('wingman loss during service interrupts work, blocks relaunch and files a replacement', async () => {
    const c = create('ds27-loss')
    c.aircraft[1]!.fuel = .5
    await saveNew(c)
    const { m, advance, takeoffAndJoin, killEnemies, placeAirborne, returnWingman,
      damageWingman, landPlayer, wingFrame } = launch('ds27-loss', 'patrol', c)
    advance(2)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    damageWingman({ engine: .85 })
    placeAirborne()
    returnWingman()
    expect(m.serviceWingman('refuel')).toBeNull()
    advance(50)
    const wingId = c.aircraft[1]!.id
    const fuelBefore = m.snapshot.aircraft.find(a => a.id === wingId)!.fuel
    expect(wingFrame().recordGroundImpact(false)).toBe(true)
    advance(1)
    expect(m.wingmanService.lastEvent).toMatchObject({
      result: 'interrupted', reason: 'lost', action: { kind: 'refuel' },
    })
    expect(m.snapshot.aircraft.find(a => a.id === wingId)!.fuel).toBeCloseTo(fuelBefore, 5)
    expect(m.session.aircraft('wingman').returningToBase).toBeNull()
    expect(m.wingmanRejoinBlocked()).toBe('lost')
    expect(m.rejoinWingman()).toBe('lost')
    expect(m.serviceWingman('repair')).toBe('lost')
    landPlayer()
    expect(m.stopped).toBe(true)
    const result = m.result()
    expect(result.crew.find(o => o.pilotId === 'P2')).toMatchObject({
      fate: 'killed', condition: 'lost', health: 0,
    })
    expect(result.frames.find(f => f.id === wingId)!.status).toBe('lost')
    const saved = await saveMission(c.id, c.revision, result)
    const reload = (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
    expect(reload).toEqual(saved)
    expect(reload.history.filter(row => row.missionId === result.id)).toHaveLength(2)
    const replacement = reload.pilots.find(p => p.role === 'wingman' && p.status === 'active' && p.id !== 'P2')
    expect(replacement).toBeDefined()
    expect(await saveMission(c.id, c.revision, result)).toEqual(saved)
  }, 60000)
})
