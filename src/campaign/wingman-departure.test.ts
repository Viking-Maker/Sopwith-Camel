import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { Vector3 } from 'three'
import { createSopwithCamel } from '../aircraft'
import { approach } from '../flight/airfield-drill'
import { AircraftDamage } from '../flight/damage'
import { groundPose, readGear, surface } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { TeamFlight } from '../flight/team-flight'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { isPointOnRunway, isPointInServiceZone } from '../world/terrain'
import { WINGMAN_DEPARTURE_START } from '../simulation/wingman-departure'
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

function launch(id: string, kind: Mission, campaign?: Campaign) {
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
  function takeoffAndJoin(maxTicks = 200 * 60) {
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
  function parkPlayerOffField() {
    const state = groundPose(new Vector3(64, surface(64, 170), 170), 0, 0, gear)
    flight.state = flight.previous = state
    flight.phase = 'Parked'
    flight.landing = 'Smooth'
    flight.throttle = 0
    flight.boosting = false
  }
  return {
    c, flight, m, team, advance, advanceGentle, takeoffAndJoin,
    killEnemies, landPlayer, parkPlayerOffField,
  }
}

function destroyAircraft(session: CampaignMission['session'], id: string) {
  const sim = (session as unknown as {
    sim: { aircraft: ReadonlyMap<string, { damage: { recordGroundImpact(safe?: boolean): boolean } }> }
  }).sim
  sim.aircraft.get(id)!.damage.recordGroundImpact(false)
}

describe('DS22 live campaign wingman departure', () => {
  test('starts a present wingman on the ground at the clear east spot with actual gear; solo has no ground wingman', () => {
    const { m, advance } = launch('ds22-start', 'patrol')
    const initialWing = m.session.aircraft('wingman')
    expect(initialWing).toMatchObject({
      id: 'camel-2', pilotId: 'P2', present: true, order: { kind: 'engage-freely' },
    })
    expect(initialWing.state.position.x).toBeCloseTo(WINGMAN_DEPARTURE_START.x, 3)
    expect(initialWing.state.position.z).toBeCloseTo(WINGMAN_DEPARTURE_START.z, 3)
    expect(initialWing.state.position.y).toBeCloseTo(
      surface(WINGMAN_DEPARTURE_START.x, WINGMAN_DEPARTURE_START.z) + gear.height, 3,
    )
    expect(initialWing.state.speed).toBe(0)
    expect(initialWing.throttle).toBe(0)
    expect(initialWing.returningToBase).toBeNull()
    expect(isPointOnRunway(initialWing.state.position.x, initialWing.state.position.z)).toBe(false)
    expect(isPointInServiceZone(initialWing.state.position.x, initialWing.state.position.z)).toBe(false)
    advance(1)
    const wing = m.session.aircraft('wingman')
    expect(wing.departure).toMatchObject({
      phase: 'taxi', label: 'Taxiing', grounded: true, departureDirection: 'south',
    })
    expect(wing.throttle).toBeLessThanOrEqual(0.01)

    const solo = create('ds22-solo')
    solo.aircraft = solo.aircraft.slice(0, 1)
    const soloRun = launch('ds22-solo', 'patrol', solo)
    soloRun.advance(1)
    expect(soloRun.m.crew.wing).toBeUndefined()
    expect(soloRun.m.session.solo).toBe(true)
    expect(soloRun.m.session.aircraft('wingman')).toMatchObject({ present: false, departure: null })
    expect(soloRun.m.session.wingmanDeparture).toBeNull()
  }, 30000)

  test('player can land, service and issue Return to Base without resetting the sortie', async () => {
    const c = create('ds22-service')
    await saveNew(c)
    const {
      m, flight, advance, takeoffAndJoin, killEnemies, landPlayer,
    } = launch('ds22-service', 'patrol', c)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    expect(m.session.aircraft('wingman').departure).toBeNull()
    const tickAfterJoin = m.session.tick
    expect(tickAfterJoin).toBeGreaterThan(0)

    landPlayer()
    expect(m.stopped).toBe(true)
    expect(m.atBase).toBe(true)
    const tickAfterLanding = m.session.tick
    expect(tickAfterLanding).toBeGreaterThan(tickAfterJoin)
    const damage = flight.damage!
    damage.restoreCondition({
      ...damage.getSnapshot(),
      condition: { ...damage.state, engine: .75 },
    })
    expect(m.request({ kind: 'repair' })).toBeNull()
    advance(300)
    expect(flight.damage!.state.engine).toBe(1)
    expect(m.stopped).toBe(true)
    const tickAfterService = m.session.tick
    expect(tickAfterService).toBeGreaterThan(tickAfterLanding)
    expect(m.session.aircraft('wingman').damage.destroyed).toBe(false)
    expect(m.session.aircraft('wingman').departure).toBeNull()

    expect(m.session.command('return-to-base')).toBe(true)
    expect(m.session.aircraft('wingman')).toMatchObject({
      order: { kind: 'return-to-base' },
    })
    expect(m.session.aircraft('wingman').departure).toBeNull()
    expect(m.session.aircraft('wingman').returningToBase).toMatchObject({
      status: 'landing', controllerPhase: 'navigate',
    })
    expect(m.session.tick).toBe(tickAfterService)
    expect(m.campaign.revision).toBe(c.revision)

    let parked = false
    const statuses = new Set<string>()
    for (let i = 0; i < 240 * 60; i++) {
      advance(1)
      const snap = m.session.aircraft('wingman').returningToBase!
      statuses.add(snap.status)
      if (snap.parked) { parked = true; break }
    }
    expect(parked).toBe(true)
    expect(m.session.tick).toBeGreaterThan(tickAfterService)
    expect([...statuses]).toEqual(expect.arrayContaining(['landing', 'taxiing', 'parked']))
    const wing = m.session.aircraft('wingman')
    expect(wing.returningToBase).toMatchObject({ status: 'parked', onRunway: false, offField: false })
    expect(isPointOnRunway(wing.state.position.x, wing.state.position.z)).toBe(false)
    expect(isPointInServiceZone(wing.state.position.x, wing.state.position.z)).toBe(false)
    expect(m.stopped).toBe(true)
    expect(m.atBase).toBe(true)
    expect(flight.serviceEligible).toBe(true)

    const result = m.result()
    expect(result.crew.map(o => o.fate)).toEqual(['returned', 'returned'])
    const saved = await saveMission(c.id, c.revision, result)
    const reload = (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
    expect(reload).toEqual(saved)
    expect(isCampaign(reload)).toBe(true)
    expect(reload.history).toHaveLength(2)
    expect(new Set(reload.history.map(row => row.missionId)).size).toBe(1)
    expect(reload.revision).toBe(2)
    expect(await saveMission(c.id, c.revision, result)).toEqual(saved)
  }, 30000)

  test('early filing after departure preserves observed damage, fuel, ammunition and order without inventing landing', async () => {
    const c = create('ds22-early')
    const wingPlane = c.aircraft[1]!
    const damage = new AircraftDamage(wingPlane.id)
    const snapshot = damage.getSnapshot()
    damage.restoreCondition({
      ...snapshot,
      condition: { ...snapshot.condition, engine: .85, structure: .9 },
    })
    wingPlane.damage = damage.getSnapshot()
    wingPlane.fuel = .8
    wingPlane.stores = .6
    await saveNew(c)
    const {
      m, takeoffAndJoin, killEnemies, landPlayer,
    } = launch('ds22-early', 'patrol', c)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    expect(m.session.command('form-up')).toBe(true)
    expect(m.session.aircraft('wingman').order).toEqual({ kind: 'form-up' })
    expect(m.session.aircraft('wingman').departure).toBeNull()
    expect(m.session.aircraft('wingman').damage.condition.engine).toBeCloseTo(.85)
    expect(m.session.aircraft('wingman').damage.condition.structure).toBeCloseTo(.9)
    landPlayer()
    const result = m.result()
    const outcome = result.crew.find(o => o.pilotId === 'P2')!
    expect(outcome).toMatchObject({ fate: 'returned', condition: 'damaged', health: 1 })
    for (const key of ['landing', 'landed', 'parked', 'touchdown']) {
      expect(key in outcome).toBe(false)
    }
    const frame = result.frames.find(f => f.id === wingPlane.id)!
    expect(frame.status).toBe('damaged')
    expect(frame.damage!.condition.engine).toBeCloseTo(.85)
    expect(frame.damage!.condition.structure).toBeCloseTo(.9)
    expect(frame.stores).toBe(.6)
    expect(frame.fuel).toBeLessThan(.8)
    expect(frame.fuel).toBeGreaterThan(.7)
    expect(m.session.aircraft('wingman').stats.shots).toBe(0)
    const saved = await saveMission(c.id, c.revision, result)
    const reload = (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
    expect(reload).toEqual(saved)
    expect(reload.history).toHaveLength(2)
    expect(reload.history.find(row => row.pilotId === 'P2')).toMatchObject({
      fate: 'returned', condition: 'damaged',
    })
    expect(reload.aircraft.find(a => a.id === wingPlane.id)).toMatchObject({
      status: 'damaged', stores: .6,
      damage: { condition: { engine: .85, structure: .9 } },
    })
    expect(await saveMission(c.id, c.revision, result)).toEqual(saved)
  }, 30000)

  test.each(['patrol', 'intercept', 'defence'] as const)(
    '%s objective uses the player takeoff trigger and filing updates the squadron once',
    async kind => {
      const c = create('ds22-' + kind)
      await saveNew(c)
      const { m, flight, advance, killEnemies } = launch('ds22-' + kind, kind, c)
      expect(flight.grounded).toBe(true)
      advance(1)
      expect(m.session.aircraft('wingman').departure?.phase).toBe('taxi')
      advance(119)
      expect(flight.grounded).toBe(true)
      expect(m.session.aircraft('wingman').departure?.phase).toBe('taxi')
      expect(m.objective).toBeUndefined()
      if (kind === 'patrol') {
        expect(m.patrolVisited).toBe(false)
        expect(m.guidance()).toMatch(/^Patrol point/)
      } else if (kind === 'intercept') {
        expect(m.guidance()).toMatch(/^Intercept .* 180 s/)
      } else {
        expect(m.guidance()).toMatch(/^Defend .* 90 s/)
      }

      advance(420, { power: 1, pitch: .2 })
      expect(flight.grounded).toBe(false)
      expect(m.objective).toBeUndefined()
      if (kind === 'intercept') {
        expect(m.guidance()).not.toMatch(/^Intercept .* 180 s/)
      } else if (kind === 'defence') {
        killEnemies()
      }
      if (kind === 'patrol') {
        killEnemies()
        flight.state.position.set(0, 300, -850)
        advance(1)
      } else if (kind === 'intercept') {
        destroyAircraft(m.session, 'dr1-1')
        advance(2)
      } else {
        advance(2)
      }
      expect(m.objective).toBe('completed')

      const state = createFlightState(25)
      state.position.set(approach.x, gear.height + 1.5, approach.z)
      state.orientation.setFromAxisAngle({ x: 1, y: 0, z: 0 }, -0.08)
      flight.state = flight.previous = state
      flight.phase = 'Airborne'
      flight.landing = undefined
      flight.throttle = 0
      advance(95, { brake: true })
      advance(160, { brake: true })
      expect(m.stopped).toBe(true)
      const result = m.result()
      expect(result.objective).toBe('completed')
      const saved = await saveMission(c.id, c.revision, result)
      const reload = (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
      expect(reload).toEqual(saved)
      expect(isCampaign(reload)).toBe(true)
      expect(reload.revision).toBe(2)
      expect(reload.date).toBe('1918-04-02')
      expect(reload.history).toHaveLength(2)
      expect(new Set(reload.history.map(row => row.missionId))).toEqual(new Set([result.id]))
      expect(reload.sectorTurns).toMatchObject([{
        missionId: result.id, objective: 'completed', startControl: 50,
      }])
      expect(await saveMission(c.id, c.revision, result)).toEqual(saved)
      expect((await loadCampaigns()).campaigns.find(slot => slot.id === c.id)).toEqual(saved)
    },
    30000,
  )
})
