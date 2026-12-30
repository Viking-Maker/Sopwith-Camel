import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { createSopwithCamel } from '../aircraft'
import { approach } from '../flight/airfield-drill'
import { parseMissionWing } from '../flight/brass-hud'
import { readGear } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { createSnapshotFromMission, recommendMapCoverage } from '../flight/tactical-map-model'
import { TeamFlight } from '../flight/team-flight'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { ESCORT_AIRCRAFT_ID } from '../simulation/combat-session'
import { newCampaign } from './campaign'
import { CampaignMission } from './mission'
import { orders, type Mission } from './orders'
import { recruit } from './personnel'
import { sectorRules, sectorSummary } from './sector'
import { isCampaign, loadCampaigns, saveMission, saveNew } from './storage'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()

const create = (id: string) => newCampaign(id, 102, recruit(() => 0.25), 21)

function destroyAircraft(session: CampaignMission['session'], id: string) {
  const sim = (session as unknown as {
    sim: { aircraft: ReadonlyMap<string, { damage: { recordGroundImpact(safe?: boolean): boolean } }> }
  }).sim
  sim.aircraft.get(id)!.damage.recordGroundImpact(false)
}

function launch(kind: Mission, c = create(kind)) {
  const flight = new Flight(gear, 'ground')
  const m = new CampaignMission(c, kind, flight, 'Recruit')
  const team = new TeamFlight(m.session, m)
  flight.fly()
  function advance(n: number, input: Partial<Controls> = {}) {
    const controls = { boost: false, roll: 0, pitch: 0, power: 0, ...input }
    for (let i = 0; i < n; i++) team.advance(STEP_SECONDS, flight, controls, () => {})
  }
  function land(z = approach.z) {
    const state = createFlightState(25)
    state.position.set(approach.x, gear.height + 1.5, z)
    state.orientation.setFromAxisAngle({ x: 1, y: 0, z: 0 }, -0.08)
    flight.state = state
    flight.phase = 'Airborne'
    flight.throttle = 0
    advance(95, { brake: true })
    advance(160, { brake: true })
    expect(m.stopped).toBe(true)
  }
  return { flight, m, team, advance, land }
}

describe('AG18 · Reconnaissance and Escort campaign missions', () => {
  test('orders define explicit briefing, rules, routes, and sector weights without balloons', () => {
    for (const key of ['patrol', 'intercept', 'defence', 'recon', 'escort'] as const) {
      const spec = orders[key]
      expect(spec.title.length).toBeGreaterThan(0)
      expect(spec.objective.length).toBeGreaterThan(0)
      expect(spec.successRule.length).toBeGreaterThan(0)
      expect(spec.failureRule.length).toBeGreaterThan(0)
      expect(spec.withdrawalRule.length).toBeGreaterThan(0)
      expect(spec.knownThreats.length).toBeGreaterThan(0)
      expect(spec.objective.toLowerCase()).not.toContain('balloon')
    }
    expect(orders.recon.briefingMapView).toBe('sector')
    expect(orders.escort.briefingMapView).toBe('sector')
    expect(sectorRules.recon).toEqual({ completed: 3, failed: -2, withdrawn: -1 })
    expect(sectorRules.escort).toEqual({ completed: 8, failed: -6, withdrawn: -1 })
  })

  test('recon completes by observation alone without kills, and files +3 once across reload and repeat', async () => {
    const c = create('ag18-recon-win')
    await saveNew(c)
    const { m, flight, team, advance, land } = launch('recon', c)
    expect(m.session.escort).toBeNull()
    advance(420, { power: 1, pitch: 0.2 })
    expect(flight.phase).toBe('Airborne')

    const snap = createSnapshotFromMission(m, team, flight)
    expect(recommendMapCoverage(snap)).toBe('sector')
    expect(snap.recon?.label).toBe('Bapaume Forward Strip')

    const target = orders.recon.reconTarget
    flight.state.position.set(target.x, 320, target.z)
    flight.state.orientation.setFromAxisAngle({ x: 0, y: 1, z: 0 }, 0)
    flight.previous = flight.state
    advance(2)
    expect(m.objective).toBeUndefined()
    expect(m.guidance()).toMatch(/^Observe · \d+ s · Bapaume Forward Strip/)
    expect(parseMissionWing(m.guidance(), 'Recon').label).toMatch(/^Observe · \d+ s/)

    // Keep player inside the 450 m observation zone for 5 airborne seconds without firing.
    for (let i = 0; i < 6; i++) {
      flight.state.position.set(target.x, 320, target.z)
      advance(55)
    }
    expect(m.objective).toBe('completed')
    expect(m.reconProgress?.completed).toBe(true)
    expect(m.session.aircraft('player').stats.kills).toBe(0)
    expect(m.guidance()).toMatch(/^completed · Vert Galant/)

    land()
    const result = m.result()
    expect(result.objective).toBe('completed')
    expect(result.crew).toHaveLength(2)
    const filed = await saveMission(c.id, 1, result)
    expect(filed.battlefield.control).toBe(53)
    expect(filed.sectorTurns).toHaveLength(1)
    expect(sectorSummary(filed)).toMatchObject({ control: 53, enemyAdvanceMetres: 0 })
    // Repeat filing is idempotent even with both crew members returned.
    expect(await saveMission(c.id, 1, result)).toEqual(filed)
    const reloaded = (await loadCampaigns()).campaigns.find(s => s.id === c.id)!
    expect(isCampaign(reloaded)).toBe(true)
    expect(reloaded.battlefield.control).toBe(53)
    expect(reloaded.history).toHaveLength(2)
  })

  test('recon with both enemies destroyed still requires objective observation', () => {
    const { m, advance } = launch('recon')
    advance(420, { power: 1, pitch: 0.2 })
    for (const role of ['enemyLead', 'enemyWing'] as const) {
      m.session.aircraft(role).state.position.y = -10
    }
    advance(2)
    expect(m.objective).toBeUndefined()
    expect(m.guidance()).toContain('Bapaume Forward Strip')
    expect(m.guidance()).toContain('Both down')
    expect(parseMissionWing(m.guidance(), 'Recon').label).toContain('Both down · Observe')
  })

  test('escort completes when protected aircraft finishes route without kills, and files +8 once', async () => {
    const c = create('ag18-escort-win')
    await saveNew(c)
    const { m, flight, team, advance, land } = launch('escort', c)
    expect(m.session.escort).not.toBeNull()
    expect(m.session.escort?.totalWaypoints).toBe(3)
    advance(420, { power: 1, pitch: 0.2 })

    const snap = createSnapshotFromMission(m, team, flight)
    expect(recommendMapCoverage(snap)).toBe('sector')
    expect(snap.escort?.destroyed).toBe(false)
    expect(m.guidance()).toMatch(/^Escort · WP \d\/3/)
    expect(parseMissionWing(m.guidance(), 'Escort').label).toMatch(/^Escort · WP \d\/3/)

    // Keep player airborne and safe; move enemy aircraft far away so the route runs cleanly with 0 kills.
    for (const role of ['enemyLead', 'enemyWing'] as const) {
      m.session.aircraft(role).state.position.set(3000, 300, 3000)
    }
    for (let i = 0; i < 120 * 60 && !m.objective; i++) {
      flight.state.position.set(0, 350, -300)
      flight.state.orientation.setFromAxisAngle({ x: 0, y: 1, z: 0 }, 0)
      advance(1)
    }
    expect(m.objective).toBe('completed')
    expect(m.escortProgress?.completed).toBe(true)
    expect(m.escortProgress?.destroyed).toBe(false)
    expect(m.session.aircraft('player').stats.kills).toBe(0)

    land()
    const result = m.result()
    const filed = await saveMission(c.id, 1, result)
    expect(filed.battlefield.control).toBe(58)
    expect(filed.sectorTurns).toHaveLength(1)
    expect(await saveMission(c.id, 1, result)).toEqual(filed)
    const reloaded = (await loadCampaigns()).campaigns.find(s => s.id === c.id)!
    expect(isCampaign(reloaded)).toBe(true)
    expect(reloaded.battlefield.control).toBe(58)
  })

  test('escort with both enemies destroyed mid-route still awaits route completion', () => {
    const { m, advance } = launch('escort')
    advance(420, { power: 1, pitch: 0.2 })
    for (const role of ['enemyLead', 'enemyWing'] as const) {
      m.session.aircraft(role).state.position.y = -10
    }
    advance(2)
    expect(m.objective).toBeUndefined()
    expect(m.guidance()).toMatch(/^Escort · WP \d\/3/)
    expect(m.guidance()).toContain('Both down')
    expect(parseMissionWing(m.guidance(), 'Escort').label).toContain('Both down · Escort WP')
  })

  test('escort fails immediately if the protected aircraft is destroyed (-6 control)', async () => {
    const c = create('ag18-escort-loss')
    await saveNew(c)
    const { m, advance, land } = launch('escort', c)
    advance(420, { power: 1, pitch: 0.2 })
    destroyAircraft(m.session, ESCORT_AIRCRAFT_ID)
    advance(2)
    expect(m.objective).toBe('failed')
    expect(m.pauseGuidance()).toContain('Protected aircraft lost')

    land()
    const result = m.result()
    expect(result.objective).toBe('failed')
    expect(result.failureReason).toBe('Protected aircraft lost')
    const filed = await saveMission(c.id, 1, result)
    expect(filed.battlefield.control).toBe(44)
    expect(filed.sectorTurns?.[0]).toMatchObject({
      mission: 'escort',
      objective: 'failed',
      failureReason: 'Protected aircraft lost',
      startControl: 50,
      endControl: 44,
    })
  })

  test('early return (withdrawal) records -1 control without advancing enemy supply stage', async () => {
    for (const key of ['recon', 'escort'] as const) {
      const c = create('ag18-withdraw-' + key)
      await saveNew(c)
      const { m, advance, land } = launch(key, c)
      advance(420, { power: 1, pitch: 0.2 })
      m.withdraw()
      expect(m.objective).toBe('withdrawn')
      land()
      const filed = await saveMission(c.id, 1, m.result())
      expect(filed.battlefield.control).toBe(49)
      expect(sectorSummary(filed).last).toMatchObject({
        mission: key,
        objective: 'withdrawn',
        enemySupply: 'unchanged',
      })
      expect(await saveMission(c.id, 1, m.result())).toEqual(filed)
    }
  })
})
