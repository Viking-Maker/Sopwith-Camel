import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { createSopwithCamel } from '../aircraft'
import { approach } from '../flight/airfield-drill'
import { readGear } from '../flight/ground'
import { Flight, surface, type Controls } from '../flight/simulation'
import { TeamFlight } from '../flight/team-flight'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { currentPilot, newCampaign, posting, type Campaign } from './campaign'
import { CampaignMission } from './mission'
import { assignment, orders, type Mission } from './orders'
import { recruit } from './personnel'
import { sectorSummary } from './sector'
import { isCampaign, loadCampaigns, saveMission, saveNew } from './storage'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()

const create = (id: string) => newCampaign(id, 98, recruit(() => .25), 21)
const reload = async (id: string) => (await loadCampaigns()).campaigns.find(c => c.id === id)!

function launch(c: Campaign, kind: Mission) {
  const flight = new Flight(gear, 'ground')
  const mission = new CampaignMission(c, kind, flight, 'Recruit')
  const team = new TeamFlight(mission.session, mission)
  flight.fly()
  function advance(n: number, input: Partial<Controls> = {}) {
    const controls = { boost: false, roll: 0, pitch: 0, power: 0, ...input }
    for (let i = 0; i < n; i++) team.advance(STEP_SECONDS, flight, controls, () => {})
  }
  function land(x: number, z: number) {
    const state = createFlightState(25)
    state.position.set(x, surface(x, z) + gear.height + 1.5, z)
    state.orientation.setFromAxisAngle({ x: 1, y: 0, z: 0 }, -0.08)
    flight.state = flight.previous = state
    flight.phase = 'Airborne'
    flight.landing = undefined
    flight.throttle = 0
    advance(95, { brake: true })
    advance(160, { brake: true })
    expect(mission.stopped).toBe(true)
  }
  return { flight, mission, team, advance, land }
}

function injurePilot(flight: Flight, hits: number) {
  const damage = flight.damage!
  for (let i = 0; i < hits; i++) {
    const position = flight.state.position
    const pose = { x: position.x, y: position.y, z: position.z }
    damage.applyDamageEvent({
      tick: i,
      timeSeconds: i * STEP_SECONDS,
      shooterId: 'dr1-ds30',
      shooterTeam: 'DE',
      targetId: damage.aircraftId,
      targetTeam: 'RFC',
      projectileId: 30000 + i,
      gun: 'left',
      tracer: true,
      position: pose,
      shooterPosition: { x: pose.x, y: pose.y, z: pose.z + 50 },
      damage: 10,
      fraction: 0.5,
    }, position, flight.state.orientation, 'pilot')
  }
}

function career(c: Campaign) {
  const pilot = currentPilot(c)
  pilot.rank = 'Captain'
  pilot.victories = 7
  pilot.sorties = 12
  pilot.medals = ['Military Cross']
}

describe('DS30 replacement continuity', () => {
  test('killed player files once, archives the career and launches the unique successor with the surviving wingman', async () => {
    const c = create('ds30-killed')
    career(c)
    c.squadron.reputation = 23
    await saveNew(c)
    const { flight, mission, advance } = launch(c, 'patrol')

    expect(assignment(c)).toMatchObject({
      pilot: { id: 'P1' },
      plane: { id: 'B7214' },
      wing: { pilot: { id: 'P2' }, plane: { id: 'B7218' } },
    })
    advance(2)
    flight.damage!.recordGroundImpact(false)
    advance(1)
    expect(mission.objective).toBe('failed')
    const result = mission.result()
    expect(result.crew).toHaveLength(2)
    expect(result.crew[0]).toMatchObject({ pilotId: 'P1', fate: 'killed', condition: 'lost', health: 0 })
    expect(result.crew[1]).toMatchObject({ pilotId: 'P2', fate: 'returned', condition: 'serviceable' })

    const filed = await saveMission(c.id, 1, result)
    const next = currentPilot(filed)
    expect(next).toMatchObject({
      id: 'P5', role: 'player', status: 'active', rank: posting.rank,
      victories: 0, sorties: 0, medals: [], posted: '1918-04-02',
    })
    expect(filed.pilots.map(p => p.id)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5'])
    expect(next.id).not.toBe(currentPilot(c).id)
    expect(filed.pilots[0]).toMatchObject({
      id: 'P1', name: 'Hugh Murphy', role: 'player', status: 'killed',
      rank: 'Captain', victories: 7, sorties: 13, medals: ['Military Cross'], health: 0,
    })
    expect(filed.pilots[1]).toMatchObject({ id: 'P2', status: 'active', role: 'wingman' })
    expect(filed.squadron).toMatchObject({ reputation: 23, playerId: 'P5' })
    expect(filed.history).toHaveLength(2)
    expect(filed.history.find(h => h.pilotId === 'P1')).toMatchObject({
      missionId: result.id, mission: 'patrol', objective: 'failed',
      fate: 'killed', condition: 'lost', replacementPilotId: 'P5',
    })
    expect(filed.history.find(h => h.pilotId === 'P2')?.replacementPilotId).toBeUndefined()
    expect(filed.date).toBe('1918-04-02')
    expect(filed.revision).toBe(2)
    expect(filed.aircraft.find(a => a.id === 'B7214')).toMatchObject({ status: 'lost', sorties: 1 })
    expect(filed.aircraft.find(a => a.id === 'B7218')).toMatchObject({ status: 'serviceable', sorties: 1 })
    expect(sectorSummary(filed)).toMatchObject({
      control: 49, enemyAdvanceMetres: 75,
      last: {
        missionId: result.id, mission: 'patrol', objective: 'failed',
        failureReason: 'Aircraft lost', startControl: 50, endControl: 49,
        enemySupply: 'delivered', startStage: 0, endStage: 1,
      },
    })
    expect(assignment(filed)).toMatchObject({
      pilot: { id: 'P5' },
      plane: { id: 'B7218' },
      wing: { pilot: { id: 'P2' }, plane: { id: 'B7225' } },
    })
    expect(isCampaign(filed)).toBe(true)

    // Reloading and replaying the same filing never posts a second recruit or advances twice.
    expect(await reload(c.id)).toEqual(filed)
    expect(await saveMission(c.id, 1, result)).toEqual(filed)
    expect((await reload(c.id)).pilots).toHaveLength(5)
    expect(isCampaign(await reload(c.id))).toBe(true)

    const launchAgain = launch(filed, 'patrol')
    expect(launchAgain.mission.crew.pilot.id).toBe('P5')
    expect(launchAgain.mission.aircraftId).toBe('B7218')
    expect(launchAgain.mission.crew.wing?.pilot.id).toBe('P2')
    expect(launchAgain.mission.crew.wing?.plane.id).toBe('B7225')
    expect(launchAgain.flight.damage!.state.pilot).toBe(1)
    expect(launchAgain.mission.session.aircraft('enemyLead').state.position.z)
      .toBe(orders.patrol.z + 75)
  })

  test('captured player is archived separately, inherits the sector and gives the successor the next ready aircraft', async () => {
    const c = create('ds30-captured')
    career(c)
    await saveNew(c)
    const { flight, mission, land } = launch(c, 'patrol')
    expect(assignment(c)?.wing?.pilot.id).toBe('P2')

    // Intact aircraft stopped north of the 1 km line: the pilot is captured, not killed.
    land(0, -1300)
    expect(mission.atBase).toBe(false)
    expect(flight.damage!.isDestroyed).toBe(false)
    const result = mission.result()
    expect(result.objective).toBe('withdrawn')
    expect(result.crew[0]).toMatchObject({ pilotId: 'P1', fate: 'captured', condition: 'lost' })
    expect(result.crew[0]!.health).toBeGreaterThan(0)
    expect(result.crew[1]).toMatchObject({ pilotId: 'P2', fate: 'returned', condition: 'serviceable' })

    const filed = await saveMission(c.id, 1, result)
    expect(currentPilot(filed)).toMatchObject({
      id: 'P5', role: 'player', status: 'active', rank: posting.rank,
      victories: 0, sorties: 0, medals: [], posted: '1918-04-02',
    })
    expect(filed.pilots[0]).toMatchObject({
      id: 'P1', name: 'Hugh Murphy', role: 'player', status: 'captured',
      rank: 'Captain', victories: 7, sorties: 13, medals: ['Military Cross'],
    })
    expect(filed.history.find(h => h.pilotId === 'P1')).toMatchObject({
      missionId: result.id, fate: 'captured', condition: 'lost', replacementPilotId: 'P5',
    })
    expect(filed.history.find(h => h.pilotId === 'P2')?.fate).toBe('returned')
    expect(sectorSummary(filed)).toMatchObject({
      control: 49, enemyAdvanceMetres: 0,
      last: {
        missionId: result.id, mission: 'patrol', objective: 'withdrawn',
        startControl: 50, endControl: 49, enemySupply: 'unchanged', startStage: 0, endStage: 0,
      },
    })
    expect(assignment(filed)).toMatchObject({
      pilot: { id: 'P5' },
      plane: { id: 'B7218' },
      wing: { pilot: { id: 'P2' }, plane: { id: 'B7225' } },
    })
    expect(isCampaign(filed)).toBe(true)
    expect(await saveMission(c.id, 1, result)).toEqual(filed)
    expect(await reload(c.id)).toEqual(filed)
    expect((await reload(c.id)).pilots).toHaveLength(5)

    const launchAgain = launch(filed, 'patrol')
    expect(launchAgain.mission.crew.pilot.id).toBe('P5')
    expect(launchAgain.mission.aircraftId).toBe('B7218')
    expect(launchAgain.mission.crew.wing?.pilot.id).toBe('P2')
    expect(launchAgain.mission.crew.wing?.plane.id).toBe('B7225')
    expect(launchAgain.mission.session.aircraft('enemyLead').state.position.z)
      .toBe(orders.patrol.z)
  })

  test('injured survivor keeps identity, health and aircraft with no replacement recruit', async () => {
    const c = create('ds30-injured')
    career(c)
    await saveNew(c)
    const { flight, mission, land, advance } = launch(c, 'patrol')
    injurePilot(flight, 1)
    expect(flight.damage!.state.pilot).toBeCloseTo(0.76)
    advance(1)
    land(approach.x, approach.z)
    expect(mission.atBase).toBe(true)
    const result = mission.result()
    expect(result.crew[0]).toMatchObject({ pilotId: 'P1', fate: 'returned', condition: 'damaged' })
    expect(result.crew[0]!.health).toBeCloseTo(0.76)
    expect(result.crew[1]).toMatchObject({ pilotId: 'P2', fate: 'returned' })

    const filed = await saveMission(c.id, 1, result)
    expect(currentPilot(filed)).toMatchObject({
      id: 'P1', role: 'player', status: 'active', rank: 'Captain',
      victories: 7, sorties: 13, medals: ['Military Cross'],
    })
    expect(currentPilot(filed).health).toBeCloseTo(0.76)
    expect(filed.pilots.map(p => p.id)).toEqual(['P1', 'P2', 'P3', 'P4'])
    expect(filed.history.every(h => h.fate === 'returned')).toBe(true)
    expect(filed.history.every(h => h.replacementPilotId === undefined)).toBe(true)
    expect(filed.squadron.playerId).toBe('P1')
    expect(filed.aircraft.find(a => a.id === 'B7214')).toMatchObject({ status: 'damaged', sorties: 1 })
    expect(assignment(filed)).toMatchObject({
      pilot: { id: 'P1' },
      plane: { id: 'B7218' },
      wing: { pilot: { id: 'P2' }, plane: { id: 'B7225' } },
    })
    expect(sectorSummary(filed)).toMatchObject({
      control: 49, enemyAdvanceMetres: 0,
      last: { objective: 'withdrawn', enemySupply: 'unchanged', endStage: 0 },
    })
    expect(isCampaign(filed)).toBe(true)
    expect(await saveMission(c.id, 1, result)).toEqual(filed)
    expect(await reload(c.id)).toEqual(filed)

    const launchAgain = launch(filed, 'patrol')
    expect(launchAgain.mission.crew.pilot.id).toBe('P1')
    expect(launchAgain.mission.aircraftId).toBe('B7218')
    expect(launchAgain.mission.crew.pilot.health).toBeCloseTo(0.76)
    expect(launchAgain.mission.crew.wing?.pilot.id).toBe('P2')
    expect(launchAgain.flight.damage!.state.pilot).toBeCloseTo(0.76)
  })
})
