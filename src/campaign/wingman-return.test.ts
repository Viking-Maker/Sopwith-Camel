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
      const controls = { boost: false, roll: 0, pitch: 0, power: 0, ...gentlePilotControls(flight, clock, liftoffAt) }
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
  function parkOnRunway() {
    const state = groundPose(new Vector3(0, surface(0, 100), 100), 0, 0, gear)
    flight.state = flight.previous = state
    flight.phase = 'Parked'
    flight.landing = 'Smooth'
    flight.throttle = 0
    flight.boosting = false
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
  return {
    c, flight, m, team, advance, advanceGentle, takeoffAndJoin,
    killEnemies, landPlayer, parkOnRunway,
  }
}

function placeAirborne(flight: Flight, x: number, y: number, z: number, speed = 40) {
  const state = createFlightState(speed)
  state.position.set(x, y, z)
  flight.state = flight.previous = state
  flight.phase = 'Airborne'
  flight.landing = undefined
  flight.throttle = 0.64
}

describe('DS20 campaign Return to Base integration', () => {
  test('blocks for the player, lands, taxis clear and lets the player land and service', async () => {
    const c = create('ds20-safe')
    await saveNew(c)
    const {
      m, flight, advance, advanceGentle, takeoffAndJoin, killEnemies, landPlayer, parkOnRunway,
    } = launch('ds20-safe', 'patrol', c)
    advance(2)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    expect(m.stopped).toBe(false)
    parkOnRunway()
    advance(1)
    expect(m.session.command('return-to-base')).toBe(true)
    for (let i = 0; i < 15 * 60; i++) advance(1)
    const held = m.session.aircraft('wingman').returningToBase!
    expect(held).toMatchObject({
      status: 'holding', label: 'Holding', runwayBlocked: true, runwayReason: 'runway:camel-1',
    })
    expect(held.touchdown).toBeNull()
    expect(held.parked).toBe(false)

    placeAirborne(flight, 0, 300, -850)
    advanceGentle(1)
    placeAirborne(flight, -700, 300, 910)
    const statuses = new Set<string>()
    let parked = false
    let parkedOnRunway = false
    for (let i = 0; i < 240 * 60; i++) {
      advanceGentle(1)
      const snap = m.session.aircraft('wingman').returningToBase!
      statuses.add(snap.status)
      if (snap.parked && snap.onRunway) parkedOnRunway = true
      if (snap.parked) { parked = true; break }
    }
    expect(parked).toBe(true)
    expect(parkedOnRunway).toBe(false)
    expect([...statuses]).toEqual(expect.arrayContaining(['landing', 'taxiing', 'parked']))
    const wingPosition = m.session.aircraft('wingman').state.position
    const wingSnap = m.session.aircraft('wingman').returningToBase!
    expect(wingSnap).toMatchObject({ status: 'parked', label: 'Parked', parked: true, offField: false })
    expect(wingSnap.touchdown).toMatchObject({ onRunway: true, runwayBlocked: false })
    expect(['Smooth', 'Acceptable']).toContain(wingSnap.touchdown!.grade)
    expect(isPointOnRunway(wingPosition.x, wingPosition.z)).toBe(false)
    expect(isPointInServiceZone(wingPosition.x, wingPosition.z)).toBe(false)
    expect(wingPosition.x).toBeGreaterThan(45)
    const beforeFiling = (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
    expect(m.objective).toBe('completed')
    expect(beforeFiling.revision).toBe(c.revision)
    expect(beforeFiling.history).toHaveLength(0)
    expect(beforeFiling.sectorTurns).toBeUndefined()
    expect(beforeFiling.battlefield.control).toBe(50)

    landPlayer()
    expect(m.stopped).toBe(true)
    expect(m.atBase).toBe(true)
    expect(flight.serviceEligible).toBe(true)
    const damage = flight.damage!
    damage.restoreCondition({
      ...damage.getSnapshot(),
      condition: { ...damage.state, engine: .75 },
    })
    expect(m.request({ kind: 'repair' })).toBeNull()
    for (let i = 0; i < 300; i++) advance(1)
    expect(flight.damage!.state.engine).toBe(1)
    expect(m.stopped).toBe(true)
    expect(m.session.aircraft('wingman').returningToBase?.parked).toBe(true)

    const result = m.result()
    expect(result.crew.map(o => o.fate)).toEqual(['returned', 'returned'])
    expect(result.frames.find(f => f.id === c.aircraft[1]!.id)?.status).toBe('serviceable')
    const saved = await saveMission(c.id, c.revision, result)
    const reload = (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
    expect(reload).toEqual(saved)
    expect(isCampaign(reload)).toBe(true)
    expect(reload.history).toHaveLength(2)
    expect(reload).toMatchObject({ date: '1918-04-02', revision: 2 })
    expect(reload.sectorTurns).toMatchObject([{
      missionId: result.id, objective: 'completed', startControl: 50, endControl: 51, endStage: 0,
    }])
    expect(new Set(reload.history.map(h => h.missionId))).toEqual(new Set([result.id]))
    expect(await saveMission(c.id, c.revision, result)).toEqual(saved)
  })

  test('early filing with the wingman airborne records the observed damage and supplies once without inventing a landing', async () => {
    const c = create('ds20-early')
    const wingPlane = c.aircraft[1]!
    const damage = new AircraftDamage(wingPlane.id)
    const snap = damage.getSnapshot()
    damage.restoreCondition({
      ...snap,
      condition: { ...snap.condition, engine: .85, structure: .9 },
    })
    wingPlane.damage = damage.getSnapshot()
    wingPlane.fuel = .8
    wingPlane.stores = .6
    await saveNew(c)
    const { m, flight, advance } = launch('ds20-early', 'patrol', c)
    flight.landing = 'Smooth'
    flight.phase = 'Parked'
    flight.throttle = 0
    advance(1)
    expect(m.stopped).toBe(true)
    expect(m.atBase).toBe(true)
    advance(10 * 60)
    expect(m.session.command('return-to-base')).toBe(true)
    advance(60)
    const wing = m.session.aircraft('wingman')
    expect(wing.returningToBase).toBeNull()
    expect(wing.departure).toMatchObject({
      held: true, label: 'Holding', grounded: true, runwayBlocked: true,
    })
    expect(wing.pilotId).toBe('P2')
    expect(wing.damage.condition.engine).toBeCloseTo(.85)
    expect(wing.damage.condition.structure).toBeCloseTo(.9)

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

    const saved = await saveMission(c.id, c.revision, result)
    const reload = (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
    expect(reload).toEqual(saved)
    expect(isCampaign(reload)).toBe(true)
    expect(reload.history).toHaveLength(2)
    expect(reload).toMatchObject({ date: '1918-04-02', revision: 2 })
    expect(reload.sectorTurns).toMatchObject([{
      missionId: result.id, objective: 'withdrawn', startControl: 50, endControl: 49, endStage: 0,
    }])
    expect(reload.history.filter(h => h.missionId === result.id)).toHaveLength(2)
    expect(reload.history.find(h => h.pilotId === 'P2')).toMatchObject({ fate: 'returned', condition: 'damaged' })
    expect(reload.aircraft.find(a => a.id === wingPlane.id)).toMatchObject({
      status: 'damaged', stores: .6,
      damage: { condition: { engine: .85, structure: .9 } },
    })
    expect(await saveMission(c.id, c.revision, result)).toEqual(saved)
  })

  test('solo campaign rejects Return to Base and still lands and files', async () => {
    const c = create('ds20-solo')
    c.aircraft = c.aircraft.slice(0, 1)
    await saveNew(c)
    const { m, landPlayer, advance, killEnemies } = launch('ds20-solo', 'patrol', c)
    advance(2)
    killEnemies()
    expect(m.crew.wing).toBeUndefined()
    expect(m.session.solo).toBe(true)
    expect(m.session.aircraft('wingman').present).toBe(false)
    expect(m.session.command('return-to-base')).toBe(false)
    expect(m.session.wingmanReturn).toBeNull()
    landPlayer()
    expect(m.stopped).toBe(true)
    const result = m.result()
    expect(result.crew).toHaveLength(1)
    expect(result.frames).toHaveLength(1)
    const saved = await saveMission(c.id, c.revision, result)
    expect(saved.history).toHaveLength(1)
    expect((await loadCampaigns()).campaigns.find(slot => slot.id === c.id)).toEqual(saved)
  })

  test('persistent runway obstruction aborts explicitly and never soft-locks filing', async () => {
    const c = create('ds20-abort')
    await saveNew(c)
    const {
      m, advance, takeoffAndJoin, killEnemies, parkOnRunway,
    } = launch('ds20-abort', 'patrol', c)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    parkOnRunway()
    advance(1)
    expect(m.stopped).toBe(true)
    expect(m.session.command('return-to-base')).toBe(true)
    advance(65 * 60)
    const wing = m.session.aircraft('wingman')
    expect(wing.returningToBase).toMatchObject({
      status: 'aborted', label: 'Unable to land', controllerPhase: 'aborted',
      runwayBlocked: true, parked: false, offField: false, touchdown: null,
    })
    expect(wing.damage.destroyed).toBe(false)
    expect(m.stopped).toBe(true)
    const result = m.result()
    expect(result.crew.find(o => o.pilotId === 'P2')?.fate).toBe('returned')
    expect(result.frames.find(f => f.id === c.aircraft[1]!.id)?.status).toBe('serviceable')
    const saved = await saveMission(c.id, c.revision, result)
    const reload = (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
    expect(reload).toEqual(saved)
    expect(reload.history.filter(h => h.missionId === result.id)).toHaveLength(2)
  })

  test('wingman loss during the approach records killed and lost, assigns a replacement and files once', async () => {
    const c = create('ds20-loss')
    await saveNew(c)
    const { m, advance, advanceGentle, takeoffAndJoin, killEnemies, landPlayer } = launch('ds20-loss', 'patrol', c)
    advance(2)
    killEnemies()
    expect(takeoffAndJoin()).toBe(true)
    expect(m.session.command('return-to-base')).toBe(true)
    advanceGentle(5 * 60)
    expect(m.session.aircraft('wingman').returningToBase?.touchdown).toBeNull()
    m.session.aircraft('wingman').state.position.y = -10
    advanceGentle(1)
    const wing = m.session.aircraft('wingman')
    expect(wing.damage.destroyed).toBe(true)
    expect(wing.returningToBase).toBeNull()
    expect(wing.stats.loss).toMatchObject({ aircraftId: 'camel-2', cause: 'ground-impact', shooterId: null })

    landPlayer()
    expect(m.stopped).toBe(true)
    const result = m.result()
    expect(result.crew.find(o => o.pilotId === 'P2')).toMatchObject({
      fate: 'killed', condition: 'lost', health: 0,
    })
    const frame = result.frames.find(f => f.id === c.aircraft[1]!.id)!
    expect(frame.status).toBe('lost')
    expect(frame.damage!.destroyed).toBe(true)
    const saved = await saveMission(c.id, c.revision, result)
    const reload = (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
    expect(reload).toEqual(saved)
    expect(isCampaign(reload)).toBe(true)
    expect(reload.history.filter(h => h.missionId === result.id)).toHaveLength(2)
    expect(reload.history.find(h => h.pilotId === 'P2')).toMatchObject({ fate: 'killed', condition: 'lost' })
    expect(reload.pilots.find(p => p.id === 'P2')?.status).toBe('killed')
    const replacement = reload.pilots.find(p => p.role === 'wingman' && p.status === 'active' && p.id !== 'P2' && p.id !== 'P3' && p.id !== 'P4')
    expect(replacement).toBeDefined()
    expect(await saveMission(c.id, c.revision, result)).toEqual(saved)
  })
})
