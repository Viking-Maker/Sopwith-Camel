import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { createSopwithCamel } from '../aircraft'
import { approach } from '../flight/airfield-drill'
import { readGear } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { TeamFlight } from '../flight/team-flight'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { currentPilot, newCampaign, resolveMission } from './campaign'
import { CampaignMission } from './mission'
import { orders, type Mission } from './orders'
import { recruit } from './personnel'
import { buildStrategicStakes } from './presentation/strategic-stakes'
import { isCampaign, loadCampaigns, saveMission, saveNew, saveOutcome } from './storage'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()
const create = (id: string) => newCampaign(id, 98, recruit(() => .25), 21)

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
    expect(m.ready).toBe(false)
    advance(160, { brake: true })
    expect(m.stopped).toBe(true)
  }
  return { flight, m, team, advance, land }
}

test.each(['patrol', 'intercept', 'defence'] as const)('%s continues into a landing after the last loss', kind => {
  const { m, flight, advance, land } = launch(kind)
  expect(m.ready).toBe(false)
  expect(m.session.aircraft('wingman').pilotId).toBe('P2')
  advance(420, { power: 1, pitch: .2 })
  expect(flight.phase).toBe('Airborne')
  for (const role of ['enemyLead', 'enemyWing'] as const) m.session.aircraft(role).state.position.y = -10
  if (kind === 'patrol') flight.state.position.z = -800
  advance(2)
  expect(m.objective).toBe('completed')
  expect(m.session.report).toBeNull()
  expect(() => m.result()).toThrow()
  land()
  expect(m.result().objective).toBe('completed')
  expect(m.session.tick).toBe(677)
})

test('landing, service under live AI, transfer and relaunch keep injuries, damage and supplies separate', async () => {
  const c = create('service')
  currentPilot(c).health = .6
  await saveNew(c)
  const { m, advance, land, flight } = launch('intercept', c)
  expect(m.request({ kind: 'treat' })).toBe('not-landed')
  land()
  const damage = flight.damage!
  const snapshot = damage.getSnapshot()
  damage.restoreCondition({ ...snapshot, condition: { ...snapshot.condition, engine: .75 } })
  expect(m.request({ kind: 'switch', targetId: 'B7218' })).toBe('unavailable')
  expect(m.request({ kind: 'switch', targetId: 'B7225' })).toBeNull()
  const before = m.session.aircraft('enemyLead').state.position.clone()
  advance(180)
  expect(m.session.aircraft('enemyLead').state.position).not.toEqual(before)
  expect(m.aircraftId).toBe('B7225')
  expect(flight.damage!.state.pilot).toBe(.6)
  expect(m.blocked({ kind: 'switch', targetId: 'B7214' })).toBe('unavailable')
  advance(420, { pitch: .2, power: 1, fire: true })
  expect(flight.phase).toBe('Airborne')
  land()
  const result = m.result()
  expect(result.objective).toBe('withdrawn')
  const next = await saveMission(c.id, 1, result)
  expect(next.aircraft[0]).toMatchObject({ status: 'damaged', damage: { condition: { engine: .75 } } })
  expect(next.aircraft[2]!.stores).toBeLessThan(1)
  expect(next.date).toBe('1918-04-02')
  expect(next.history).toHaveLength(2)
  expect(await saveMission(c.id, 1, result)).toEqual(next)
  await expect(saveMission(c.id, 1, { ...result, id: 'stale' })).rejects.toThrow()
  const reload = (await loadCampaigns()).campaigns.find(s => s.id === c.id)!
  expect(reload).toEqual(next)
  const second = launch('defence', reload)
  expect(second.m.aircraftId).toBe('B7218')
  expect(second.flight.damage!.state.pilot).toBe(.6)
  second.land()
  expect(second.m.request({ kind: 'treat' })).toBeNull()
  second.advance(600)
  expect(second.flight.damage!.state.pilot).toBe(1)
  expect((await saveMission(c.id, 2, second.m.result())).date).toBe('1918-04-03')
})

test('defeat replaces both pilots once and allows a solo emergency issue', () => {
  const c = create('loss')
  c.aircraft = c.aircraft.slice(0, 2)
  const { m, advance } = launch('defence', c)
  destroyAircraft(m.session, 'camel-2')
  advance(1)
  advance(420, { power: 1, pitch: .2 })
  advance(240, { pitch: -1 })
  expect(m.objective).toBe('failed')
  const next = resolveMission(c, m.result())
  expect(next.pilots.slice(0, 2).map(p => p.status)).toEqual(['killed', 'killed'])
  expect(next.pilots.slice(4).map(p => p.role)).toEqual(['player', 'wingman'])
  expect(currentPilot(next).victories).toBe(0)
  expect(launch('patrol', next).m.crew.wing).toBeUndefined()
})

test('safe forced landing beyond the northern line loses the aircraft and posts a replacement', () => {
  const { flight, m, advance } = launch('patrol')
  flight.landing = 'Hard'
  flight.state.position.z = -1200
  advance(1)
  const next = resolveMission(m.campaign, m.result())
  expect(next.history[0]).toMatchObject({ fate: 'captured', condition: 'lost', replacementPilotId: 'P5' })
  expect(currentPilot(next).id).toBe('P5')
})

test('live Camel rounds earn a personal victory independently of the objective', () => {
  const { m, advance, flight, land } = launch('intercept')
  advance(360, { power: 1 })
  advance(3, { pitch: 1 })
  for (let tick = 0; tick < 300 && !m.session.lost('enemyLead'); tick++) {
    const target = m.session.aircraft('enemyLead').state
    target.position.set(0, 0, -35).applyQuaternion(flight.state.orientation).add(flight.state.position)
    target.orientation.copy(flight.state.orientation)
    advance(1, { fire: true })
  }
  expect(m.session.aircraft('player').stats.kills).toBe(1)
  expect(m.objective).toBe('completed')
  land()
  const next = resolveMission(m.campaign, m.result())
  expect(currentPilot(next).victories).toBe(1)
  expect(next.history[0]!.victories).toBe(1)
})

test('patrol with both enemies down still guides the player to the point', () => {
  const { m, flight, advance } = launch('patrol')
  advance(420, { power: 1, pitch: .2 })
  flight.state.position.set(0, 300, 0)
  for (const role of ['enemyLead', 'enemyWing'] as const) m.session.aircraft(role).state.position.y = -10
  advance(2)
  expect(m.objective).toBeUndefined()
  expect(m.guidance()).toMatch(/^Patrol point .*Both down/)
  flight.state.position.z = -850
  advance(1)
  expect(m.objective).toBe('completed')
  expect(m.guidance()).toMatch(/^completed · Vert Galant/)
})

test('interception needs the lead, even after the second fighter is down', () => {
  const { m, advance } = launch('intercept')
  advance(420, { power: 1, pitch: .2 })
  m.session.aircraft('enemyWing').state.position.y = -10
  advance(2)
  expect(m.objective).toBeUndefined()
  expect(m.guidance()).toContain('Dr.I 1')
  m.session.aircraft('enemyLead').state.position.y = -10
  advance(2)
  expect(m.objective).toBe('completed')
})

test('failed defence brings resupplied raiders closer on the next launch after reload', async () => {
  const { m, advance, flight, land } = launch('defence')
  await saveNew(m.campaign)
  advance(420, { pitch: .2, power: 1 })
  flight.state.position.x = 1050
  flight.state.position.y = 300
  advance(1)
  expect(m.objective).toBe('failed')
  expect(m.pauseGuidance()).toContain('Left the 1 km defence perimeter')
  land()
  expect(m.result().crew[0]!.fate).toBe('returned')
  const failed = m.result()
  const filed = await saveMission(m.campaign.id, 1, failed)
  expect(await saveMission(m.campaign.id, 1, failed)).toEqual(filed)
  const saved = (await loadCampaigns()).campaigns.find(c => c.id === m.campaign.id)!
  expect(saved.sectorTurns).toMatchObject([{
    missionId: failed.id, objective: 'failed', failureReason: 'Left the 1 km defence perimeter',
    startControl: 50, endControl: 35, startStage: 0, endStage: 1,
  }])
  const next = launch('patrol', saved)
  expect(next.m.session.aircraft('enemyLead').state.position.z).toBe(orders.patrol.z + 75)
  expect(next.m.pauseGuidance()).toContain(orders.patrol.objective)
  expect(next.m.pauseGuidance()).toContain('75 m closer')
  for (const role of ['enemyLead', 'enemyWing'] as const) next.m.session.aircraft(role).state.position.y = -10
  next.advance(2)
  expect(next.m.guidance()).toMatch(/^Patrol point .*Both down$/)
  expect(next.m.objective).toBeUndefined()
})

test('at the apron repairs, fuel and ammunition require separate completed jobs', () => {
  const { m, advance, flight, land } = launch('patrol')
  advance(420, { pitch: .2, power: 1, fire: true })
  land()
  const damage = flight.damage!
  const snapshot = damage.getSnapshot()
  damage.restoreCondition({ ...snapshot, condition: { ...snapshot.condition, engine: .85, pilot: .7 } })
  expect(m.request({ kind: 'repair' })).toBeNull()
  advance(300)
  expect(damage.state).toMatchObject({ engine: 1, pilot: .7 })
  expect(m.request({ kind: 'refuel' })).toBeNull()
  advance(180)
  expect(m.snapshot.aircraft[0]!.stores).toBeLessThan(1)
  expect(m.request({ kind: 'rearm' })).toBeNull()
  advance(180)
  expect(m.snapshot.aircraft[0]).toMatchObject({ fuel: 1, stores: 1 })
})

test('migration preserves a v1 history and rejects corrupted supplies, damage and career records', async () => {
  const c = create('upgrade')
  await saveNew(c)
  const old = await saveOutcome(c.id, 1, {
    id: 'legacy', aircraftId: 'B7214', pilotId: 'P1', fate: 'returned', condition: 'lost', victories: 2,
  })
  const { m, land } = launch('patrol', old)
  expect(m.aircraftId).toBe('B7218')
  land()
  const result = m.result()
  const next = await saveMission(c.id, 2, result)
  expect(next).toMatchObject({ version: 3, revision: 3, parentRevision: 2, date: '1918-04-03' })
  expect(next.history[0]).toEqual(old.history[0])
  expect(old.version).toBe(1)
  expect(currentPilot(next).victories).toBe(2)
  for (const value of [-1, NaN, 1.1]) {
    const bad = structuredClone(next)
    bad.aircraft[1]!.fuel = value
    expect(isCampaign(bad)).toBe(false)
  }
  const bad = structuredClone(next)
  bad.aircraft[1]!.damage = next.aircraft[2]!.damage
  expect(isCampaign(bad)).toBe(false)
  currentPilot(next).health = 0
  expect(isCampaign(next)).toBe(false)
  expect(isCampaign((await loadCampaigns()).campaigns.find(slot => slot.id === c.id))).toBe(true)
})

test.each([1, 2])('Picardy continuity across three filings with %i pilot(s)', async size => {
  let c = create('continuity-' + size)
  c.aircraft = c.aircraft.slice(0, size)
  await saveNew(c)
  const reload = async () => (await loadCampaigns()).campaigns.find(slot => slot.id === c.id)!
  for (const [kind, objective, date, control, stage] of [
    ['defence', 'failed', '1918-04-02', 35, 1],
    ['patrol', 'withdrawn', '1918-04-03', 34, 1],
    ['intercept', 'completed', '1918-04-04', 39, 0],
  ] as const) {
    const { m, flight, advance, land } = launch(kind, c)
    expect(m.session.solo).toBe(size === 1)
    advance(420, { pitch: .2, power: 1 })
    if (kind === 'defence') flight.state.position.set(1050, 300, 0)
    if (kind === 'intercept') m.session.aircraft('enemyLead').state.position.y = -10
    advance(2)
    land()
    const report = m.result()
    expect(report.crew).toHaveLength(size)
    expect(report).toMatchObject({ id: 'mission-' + c.revision + '-' + kind, objective })
    const filed = await saveMission(c.id, c.revision, report)
    expect(filed).toMatchObject({ date, revision: c.revision + 1, battlefield: { control } })
    expect(filed.history).toHaveLength(c.history.length + size)
    expect(filed.sectorTurns).toHaveLength((c.sectorTurns?.length ?? 0) + 1)
    expect(filed.sectorTurns!.at(-1)).toMatchObject({
      missionId: report.id, objective, startControl: c.battlefield.control, endControl: control,
      startStage: c.sectorTurns?.at(-1)?.endStage ?? 0, endStage: stage,
    })
    const saved = await reload()
    expect(saved).toEqual(filed)
    expect(await saveMission(c.id, c.revision, report)).toEqual(saved)
    await expect(saveMission(c.id, c.revision, { ...report, id: report.id + '-other' }))
      .rejects.toThrow('Campaign changed')
    c = await reload()
    expect(c).toEqual(saved)
    expect(buildStrategicStakes(c)).toMatchObject({ control, enemyStage: stage, enemyAdvanceMetres: stage * 75 })
    const next = launch('patrol', c).m
    expect(next.session.aircraft('enemyLead').state.position.z).toBe(orders.patrol.z + stage * 75)
    expect(next.pauseGuidance().includes('75 m closer')).toBe(stage === 1)
  }
})
