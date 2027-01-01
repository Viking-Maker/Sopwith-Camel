import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { createSopwithCamel } from '../aircraft'
import { AircraftDamage } from '../flight/damage'
import { readGear } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { TeamFlight } from '../flight/team-flight'
import { buildWingmanMenu, WINGMAN_ORDER_LABELS } from '../flight/wingman-orders'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { WINGMAN_SERVICE_SPOT } from '../simulation/wingman-return'
import { newCampaign, type Campaign } from './campaign'
import { gentlePilotControls } from './campaign-flight-test-helpers'
import { CampaignMission } from './mission'
import type { Mission } from './orders'
import { recruit } from './personnel'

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
      const controls = { boost: false, roll: 0, pitch: 0, power: 0, ...gentlePilotControls(flight, clock, liftoffAt) }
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
  function wingFrame(): AircraftDamage {
    return (m as unknown as { service: { damageFor(id: string): AircraftDamage } }).service.damageFor(c.aircraft[1]!.id)!
  }
  function damageWingman(condition: Partial<ReturnType<AircraftDamage['getSnapshot']>['condition']>) {
    const frame = wingFrame()
    const snapshot = frame.getSnapshot()
    frame.restoreCondition({ ...snapshot, condition: { ...snapshot.condition, ...condition } })
  }
  function menuInput() {
    const wing = team.planes.wingman
    return {
      playerDown: team.planes.player.damage.destroyed,
      present: wing.present,
      destroyed: wing.damage.destroyed,
      grounded: wing.grounded ?? false,
      order: wing.order,
      status: wing.status,
      departure: wing.departure,
      returning: wing.returningToBase,
      service: m.wingmanService,
      targetAvailable: !!m.session.targetId,
      hasAirfield: true,
    }
  }
  function parkWithPlainReturn(maxTicks = 340 * 60) {
    if (!m.session.command('return-to-base')) throw new Error('Return rejected')
    for (let i = 0; i < maxTicks; i++) {
      advanceGentle(1)
      if (m.session.aircraft('wingman').returningToBase?.parked) return true
    }
    return false
  }
  function spendWingFuel() {
    const id = c.aircraft[1]!.id
    const service = (m as unknown as {
      service: { snapshot(): { aircraft: { id: string, fuel: number, stores: number }[] }, expend(id: string, fuel: number, stores: number): boolean }
    }).service
    const frame = service.snapshot().aircraft.find(a => a.id === id)!
    expect(service.expend(id, frame.fuel, 0)).toBe(true)
    m.session.limitWing(false, true)
  }
  return {
    c, flight, m, team, advance, advanceGentle, takeoffAndJoin, killEnemies,
    placeAirborne, wingFrame, damageWingman, menuInput, parkWithPlainReturn, spendWingFuel,
  }
}

describe('DS28 context-sensitive wingman orders', () => {
  test('ground hold brakes safely, repeats idempotently and rejects conflicting controllers', () => {
    const run = launch('ds28-ground-hold')
    const { m, team, advance, menuInput } = run
    advance(120)
    const taxiing = m.session.aircraft('wingman')
    expect(taxiing.departure).toMatchObject({ grounded: true })
    expect(taxiing.grounded).toBe(true)
    expect(taxiing.state.speed).toBeGreaterThan(0)
    const groundMenu = buildWingmanMenu(menuInput())
    expect(groundMenu.phase).toBe('departure-ground')
    expect(groundMenu.orders.map(o => o.label)).toEqual([
      'Hold position', 'Help me', 'Cover me', 'Return to base',
    ])
    expect(m.session.command('hold-position')).toBe(true)
    expect(m.session.aircraft('wingman').order).toEqual({ kind: 'hold-position' })
    advance(240)
    const held = m.session.aircraft('wingman')
    expect(held.state.speed).toBe(0)
    expect(held.throttle).toBe(0)
    expect(held.departure).toMatchObject({ grounded: true, held: true, label: 'Holding' })
    // No launch, firing or crew loss while held, even with a threat nearby.
    const shots = held.stats.shots
    advance(180)
    expect(m.session.aircraft('wingman').departure?.grounded).toBe(true)
    expect(m.session.aircraft('wingman').stats.shots).toBe(shots)
    expect(m.session.aircraft('wingman').damage.destroyed).toBe(false)
    // Conflicting orders are rejected during ground control.
    expect(m.session.command('circle-airfield')).toBe(false)
    expect(m.session.command('defend-airfield')).toBe(false)
    expect(m.returnServiceRejoin()).toBe('departing')
    // Repeated input is stable and does not reset the held position.
    const before = m.session.aircraft('wingman').state.position.clone()
    expect(m.session.command('hold-position')).toBe(true)
    advance(1)
    expect(m.session.aircraft('wingman').state.position.distanceTo(before)).toBeLessThan(0.05)
    // Selecting another signal releases the hold and resumes the departure controller.
    expect(m.session.command('cover-me')).toBe(true)
    advance(120)
    const resumed = m.session.aircraft('wingman')
    expect(resumed.departure?.held).toBe(false)
    expect(resumed.state.speed).toBeGreaterThan(0)
    expect(team.planes.wingman.damage.destroyed).toBe(false)
  }, 30000)

  test('return, service and rejoin completes automatically with busy-service cancellation', () => {
    const c = create('ds28-cycle')
    c.aircraft[1]!.fuel = .5
    c.aircraft[1]!.stores = .5
    const run = launch('ds28-cycle', 'patrol', c)
    const {
      m, flight, advance, advanceGentle, takeoffAndJoin, killEnemies, placeAirborne,
      damageWingman, menuInput,
    } = run
    advance(2)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    damageWingman({ engine: .85, structure: .9, pilot: .6 })
    placeAirborne()
    const wingShots = m.session.aircraft('wingman').stats.shots
    const playerShots = m.session.aircraft('player').stats.shots
    expect(m.returnServiceRejoin()).toBeNull()
    expect(m.wingmanAutoOrder).toMatchObject({ active: true, blocked: null })
    expect(m.session.aircraft('wingman').order).toEqual({ kind: 'return-to-base' })
    // Repeated request during the return cycle is idempotent.
    const returnBefore = JSON.stringify(m.session.aircraft('wingman').returningToBase)
    expect(m.returnServiceRejoin()).toBeNull()
    expect(JSON.stringify(m.session.aircraft('wingman').returningToBase)).toBe(returnBefore)

    let parked = false
    for (let i = 0; i < 340 * 60; i++) {
      advanceGentle(1)
      if (m.wingmanService.parked) { parked = true; break }
    }
    expect(parked).toBe(true)
    expect(m.wingmanService.inServiceZone).toBe(true)
    expect(m.wingmanService.job).not.toBeNull()
    const position = m.session.aircraft('wingman').state.position
    expect(Math.hypot(position.x - WINGMAN_SERVICE_SPOT.x, position.z - WINGMAN_SERVICE_SPOT.z)).toBeLessThan(2.2)
    // Busy service: takeoff is not offered as eligible and rejoin is rejected.
    const busyMenu = buildWingmanMenu(menuInput())
    expect(busyMenu.phase).toBe('servicing')
    expect(busyMenu.orders.find(o => o.label === 'Take off and rejoin')).toMatchObject({
      disabled: true, reason: 'Service in progress',
    })
    expect(busyMenu.orders.find(o => o.label === 'Cancel service')).toBeTruthy()
    expect(m.rejoinWingman()).toBe('servicing')
    expect(m.session.aircraft('wingman').departure).toBeNull()
    // Cancel stops the automatic cycle with no replenishment and no launch.
    expect(m.cancelWingmanService()).toBe(true)
    expect(m.wingmanAutoOrder).toBeNull()
    advance(60)
    const cancelled = m.wingmanService
    expect(cancelled.job).toBeNull()
    expect(cancelled.lastEvent).toMatchObject({ result: 'interrupted', reason: 'cancelled' })
    expect(cancelled.parked).toBe(true)
    expect(m.session.aircraft('wingman').departure).toBeNull()
    expect(cancelled.fuel).toBeLessThan(1)
    expect(m.session.aircraft('wingman').damage.condition.engine).toBeCloseTo(.85)

    // Restart the complete cycle; it services every needed job then relaunches to formation.
    expect(m.returnServiceRejoin()).toBeNull()
    const completed = new Set<string>()
    let relaunched = false
    for (let i = 0; i < 360 * 60; i++) {
      advanceGentle(1)
      const service = m.wingmanService
      if (service.job) completed.add(service.job.kind)
      if (service.lastEvent?.result === 'completed') completed.add(service.lastEvent.action.kind)
      const wing = m.session.aircraft('wingman')
      if (wing.order?.kind === 'form-up' && wing.departure === null && wing.state.position.y > 50) {
        relaunched = true
        break
      }
    }
    expect(relaunched).toBe(true)
    expect([...completed]).toEqual(expect.arrayContaining(['repair', 'treat', 'refuel', 'rearm']))
    const wing = m.session.aircraft('wingman')
    expect(wing.order).toEqual({ kind: 'form-up' })
    expect(wing.damage.condition.engine).toBe(1)
    expect(wing.damage.condition.pilot).toBe(1)
    expect(m.wingmanService.fuel).toBeGreaterThan(.9)
    expect(m.wingmanService.stores).toBe(1)
    expect(m.wingmanAutoOrder).toBeNull()
    expect(wing.stats.shots).toBe(wingShots)
    expect(m.session.aircraft('player').stats.shots).toBe(playerShots)
    expect(flight.damage!.isDestroyed).toBe(false)
  }, 120000)

  test('covers solo, lost, unavailable target and fuel-starved launch checks', () => {
    // Solo campaign: no wingman commands, service or relaunch.
    const soloCampaign = create('ds28-solo')
    for (const plane of soloCampaign.aircraft.slice(1)) plane.status = 'lost'
    const solo = launch('ds28-solo', 'patrol', soloCampaign)
    solo.advance(2)
    expect(solo.m.session.solo).toBe(true)
    expect(solo.m.wingmanService).toMatchObject({ present: false, rejoinBlocked: 'solo' })
    expect(solo.m.returnServiceRejoin()).toBe('solo')
    expect(solo.m.rejoinWingman()).toBe('solo')
    expect(solo.m.session.command('hold-position')).toBe(false)
    expect(buildWingmanMenu(solo.menuInput()).phase).toBe('solo')

    // Unavailable target: attack button disabled and no shots fired.
    const targetRun = launch('ds28-target')
    targetRun.advance(2)
    targetRun.killEnemies()
    targetRun.advance(10)
    expect(targetRun.m.session.targetId).toBeNull()
    const targetMenu = buildWingmanMenu({ ...targetRun.menuInput(), grounded: false, departure: null })
    const attack = targetMenu.orders.find(o => o.label === WINGMAN_ORDER_LABELS['attack-my-target'])!
    expect(attack).toMatchObject({ disabled: true, reason: 'No enemy target selected' })
    expect(targetRun.m.session.command('attack-my-target')).toBe(false)
    const playerShots = targetRun.m.session.aircraft('player').stats.shots
    targetRun.advance(30)
    expect(targetRun.m.session.aircraft('player').stats.shots).toBe(playerShots)
    const targetWing = targetRun.m.session.aircraft('wingman').stats.shots
    expect(targetRun.m.session.aircraft('wingman').stats.shots).toBe(targetWing)

    // Lost wingman: no orders, service or launch.
    const lostRun = launch('ds28-lost')
    lostRun.advance(2)
    lostRun.wingFrame().recordGroundImpact()
    lostRun.advance(2)
    expect(lostRun.m.session.aircraft('wingman').damage.destroyed).toBe(true)
    expect(buildWingmanMenu(lostRun.menuInput()).phase).toBe('lost')
    expect(lostRun.m.wingmanService.rejoinBlocked).toBe('lost')
    expect(lostRun.m.rejoinWingman()).toBe('lost')
    expect(lostRun.m.returnServiceRejoin()).toBe('destroyed')
    expect(lostRun.m.session.command('hold-position')).toBe(false)
    expect(lostRun.m.session.command('return-to-base')).toBe(false)

    // Fuel-starved parked wingman: launch blocked until automatic service refuels it.
    const fuelCampaign = create('ds28-fuel')
    fuelCampaign.aircraft[1]!.fuel = .6
    const fuelRun = launch('ds28-fuel', 'patrol', fuelCampaign)
    fuelRun.advance(2)
    fuelRun.killEnemies()
    expect(fuelRun.takeoffAndJoin()).toBe(true)
    fuelRun.placeAirborne()
    expect(fuelRun.parkWithPlainReturn()).toBe(true)
    fuelRun.spendWingFuel()
    expect(fuelRun.m.wingmanService.fuel).toBe(0)
    expect(fuelRun.m.wingmanService.rejoinBlocked).toBe('no-fuel')
    const fuelMenu = buildWingmanMenu(fuelRun.menuInput())
    expect(fuelMenu.phase).toBe('parked')
    expect(fuelMenu.orders.find(o => o.label === WINGMAN_ORDER_LABELS['take-off-rejoin'])).toMatchObject({
      disabled: true, reason: 'No fuel',
    })
    expect(fuelRun.m.rejoinWingman()).toBe('no-fuel')
    expect(fuelRun.m.session.aircraft('wingman').departure).toBeNull()
    expect(fuelRun.m.returnServiceRejoin()).toBeNull()
    let launched = false
    for (let i = 0; i < 240 * 60; i++) {
      fuelRun.advanceGentle(1)
      const wing = fuelRun.m.session.aircraft('wingman')
      if (wing.order?.kind === 'form-up' && wing.departure === null && wing.state.position.y > 50) {
        launched = true
        break
      }
    }
    expect(launched).toBe(true)
    expect(fuelRun.m.wingmanService.fuel).toBeGreaterThan(.9)
    expect(fuelRun.m.session.aircraft('wingman').damage.destroyed).toBe(false)
  }, 180000)
})
