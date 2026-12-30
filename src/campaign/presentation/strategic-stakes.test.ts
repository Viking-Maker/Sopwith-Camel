import { expect, test } from 'vitest'
import { newCampaign, type Campaign } from '../campaign'
import { recruit } from '../personnel'
import { sectorRules } from '../sector'
import {
  buildStrategicStakes,
  formatControlRange,
  formatEnemySupplyReport,
  formatPriorityOrder,
  formatSignedPoints,
  OBJECTIVE_ORDER,
} from './strategic-stakes'

const create = (id: string) => newCampaign(id, 98, recruit(() => 0.25), 21)

function withControl(c: Campaign, control: number): Campaign {
  return { ...c, battlefield: { ...c.battlefield, control } }
}

function withStage(c: Campaign, stage: 0 | 1 | 2): Campaign {
  return {
    ...c,
    version: 3,
    sectorTurns: [{
      missionId: 'previous-turn',
      mission: 'patrol',
      objective: stage === 0 ? 'completed' : 'failed',
      startControl: 50,
      endControl: 50,
      controlChangeRequested: 0,
      enemySupply: stage === 0 ? 'denied' : 'delivered',
      startStage: 0,
      endStage: stage,
    }],
  }
}

test('fresh campaign shows control, relative priority and unbounded projections', () => {
  const c = create('fresh')
  const stakes = buildStrategicStakes(c)

  expect(stakes).toMatchObject({
    control: 50,
    balance: 'contested',
    enemyStage: 0,
    enemyMaxStage: 2,
    enemyAdvanceMetres: 0,
    enemySupply: null,
    turnsRecorded: 0,
  })
  expect(stakes.missions.patrol.priority).toBe('Low')
  expect(stakes.missions.intercept.priority).toBe('Moderate')
  expect(stakes.missions.defence.priority).toBe('High')
  expect(stakes.missions.patrol.priorityRank).toBe(5)
  expect(stakes.missions.intercept.priorityRank).toBe(3)
  expect(stakes.missions.defence.priorityRank).toBe(1)
  expect(stakes.missions.patrol.stake).toBe(1)
  expect(stakes.missions.intercept.stake).toBe(5)
  expect(stakes.missions.defence.stake).toBe(15)
  expect(stakes.priorityOrder).toEqual(['defence', 'escort', 'intercept', 'recon', 'patrol'])

  expect(stakes.missions.patrol.outcomes.completed).toMatchObject({
    actualChange: 1, projectedControl: 51, enemySupply: 'denied', enemyStage: 0, enemyAdvanceMetres: 0,
  })
  expect(stakes.missions.patrol.outcomes.failed).toMatchObject({
    actualChange: -1, projectedControl: 49, enemySupply: 'delivered', enemyStage: 1, enemyAdvanceMetres: 75,
  })
  expect(stakes.missions.patrol.outcomes.withdrawn).toMatchObject({
    actualChange: -1, projectedControl: 49, enemySupply: 'unchanged', enemyStage: 0, enemyAdvanceMetres: 0,
  })
  expect(stakes.missions.intercept.outcomes.completed).toMatchObject({
    actualChange: 5, projectedControl: 55, enemySupply: 'denied', enemyStage: 0,
  })
  expect(stakes.missions.intercept.outcomes.failed).toMatchObject({
    actualChange: -4, projectedControl: 46, enemySupply: 'delivered', enemyStage: 1,
  })
  expect(stakes.missions.defence.outcomes.completed).toMatchObject({
    actualChange: 15, projectedControl: 65, enemySupply: 'denied', enemyStage: 0,
  })
  expect(stakes.missions.defence.outcomes.failed).toMatchObject({
    actualChange: -15, projectedControl: 35, enemySupply: 'delivered', enemyStage: 1,
  })
  expect(Object.keys(stakes.missions.defence.outcomes)).toEqual(OBJECTIVE_ORDER)
  expect(formatSignedPoints(15)).toBe('+15 pp')
  expect(formatSignedPoints(0)).toBe('0 pp')
  expect(formatSignedPoints(-4)).toBe('-4 pp')
  expect(formatControlRange(50, 51)).toBe('50% \u2192 51%')
  expect(formatPriorityOrder(stakes)).toBe(
    'Airfield Defence (High) \u00b7 Escort (Moderate) \u00b7 Interception (Moderate) \u00b7 Reconnaissance (Moderate) \u00b7 Combat Patrol (Low)',
  )
  expect(formatEnemySupplyReport(stakes)).toBe('No prior sector reports')
})

test('control is bounded at 0 and 100 and reports actual percentage-point changes', () => {
  const fresh = create('bounds')

  const low = buildStrategicStakes(withControl(fresh, 0))
  expect(low.control).toBe(0)
  expect(low.balance).toBe('central')
  expect(low.missions.patrol.outcomes.completed).toMatchObject({ actualChange: 1, projectedControl: 1 })
  expect(low.missions.patrol.outcomes.failed).toMatchObject({ actualChange: 0, projectedControl: 0 })
  expect(low.missions.defence.outcomes.failed).toMatchObject({ actualChange: 0, projectedControl: 0 })
  expect(low.missions.defence.outcomes.completed).toMatchObject({ actualChange: 15, projectedControl: 15 })
  expect(low.missions.defence.outcomes.withdrawn).toMatchObject({ actualChange: 0, projectedControl: 0 })

  const high = buildStrategicStakes(withControl(fresh, 100))
  expect(high.control).toBe(100)
  expect(high.balance).toBe('allied')
  expect(high.missions.defence.outcomes.completed).toMatchObject({ actualChange: 0, projectedControl: 100 })
  expect(high.missions.defence.outcomes.failed).toMatchObject({ actualChange: -15, projectedControl: 85 })
  expect(high.missions.intercept.outcomes.completed).toMatchObject({ actualChange: 0, projectedControl: 100 })
  expect(high.missions.patrol.outcomes.withdrawn).toMatchObject({ actualChange: -1, projectedControl: 99 })
  expect(high.missions.patrol.outcomes.completed).toMatchObject({ actualChange: 0, projectedControl: 100 })

  // The requested stakes stay visible for documentation and audits even when bounded.
  expect(high.missions.defence.outcomes.completed.requestedChange).toBe(sectorRules.defence.completed)
})

test('enemy resupply is bounded at stage 0 and stage 2 and legacy saves show stage 0', () => {
  const fresh = create('resupply')

  const low = buildStrategicStakes(withStage(fresh, 0))
  expect(low).toMatchObject({
    enemyStage: 0, enemyAdvanceMetres: 0, enemySupply: 'denied', turnsRecorded: 1,
  })
  expect(formatEnemySupplyReport(low)).toBe('Last report: denied')
  expect(low.missions.defence.outcomes.completed).toMatchObject({
    enemySupply: 'denied', enemyStage: 0, enemyAdvanceMetres: 0,
  })
  expect(low.missions.defence.outcomes.failed).toMatchObject({
    enemySupply: 'delivered', enemyStage: 1, enemyAdvanceMetres: 75,
  })
  expect(low.missions.defence.outcomes.withdrawn).toMatchObject({
    enemySupply: 'unchanged', enemyStage: 0, enemyAdvanceMetres: 0,
  })

  const high = buildStrategicStakes(withStage(fresh, 2))
  expect(high).toMatchObject({
    enemyStage: 2, enemyAdvanceMetres: 150, enemySupply: 'delivered', turnsRecorded: 1,
  })
  expect(formatEnemySupplyReport(high)).toBe('Last report: delivered')
  expect(high.missions.defence.outcomes.failed).toMatchObject({
    enemySupply: 'delivered', enemyStage: 2, enemyAdvanceMetres: 150,
  })
  expect(high.missions.defence.outcomes.completed).toMatchObject({
    enemySupply: 'denied', enemyStage: 1, enemyAdvanceMetres: 75,
  })
  expect(high.missions.defence.outcomes.withdrawn).toMatchObject({
    enemySupply: 'unchanged', enemyStage: 2, enemyAdvanceMetres: 150,
  })

  const legacy = { ...withControl(fresh, 38), version: 2 as const }
  delete legacy.sectorTurns
  const legacyStakes = buildStrategicStakes(legacy)
  expect(legacyStakes).toMatchObject({
    control: 38, enemyStage: 0, enemyAdvanceMetres: 0, enemySupply: null, turnsRecorded: 0,
  })
  expect(formatEnemySupplyReport(legacyStakes)).toBe('No prior sector reports')
})

test('browsing stakes does not mutate the campaign record', () => {
  const c = withStage(create('read-only'), 1)
  const snapshot = JSON.stringify(c)
  const stakes = buildStrategicStakes(c)
  createMissionProjectionCheck(stakes)
  expect(JSON.stringify(c)).toBe(snapshot)
})

function createMissionProjectionCheck(stakes: ReturnType<typeof buildStrategicStakes>) {
  expect(stakes.control).toBe(50)
  expect(stakes.missions.defence.outcomes.completed.projectedControl).toBe(65)
}
