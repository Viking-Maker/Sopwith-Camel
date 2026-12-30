import { expect, test } from 'vitest'
import { newCampaign, type Campaign, type Outcome } from '../campaign'
import { recruit } from '../personnel'
import type { SectorTurn } from '../sector'
import { buildSectorReport, formatSignedPoints } from './sector-report'

function campaign(id: string): Campaign {
  return newCampaign(id, 98, recruit(() => .25), 21)
}

function outcome(id: string, overrides: Partial<Outcome & { date: string }> = {}): Outcome & { date: string } {
  return {
    id,
    date: '1918-04-01',
    pilotId: 'P1',
    aircraftId: 'B7214',
    fate: 'returned',
    condition: 'serviceable',
    victories: 0,
    missionId: 'mission-1',
    mission: 'patrol',
    objective: 'completed',
    health: .7,
    ...overrides,
  }
}

function turn(overrides: Partial<SectorTurn> = {}): SectorTurn {
  return {
    missionId: 'mission-1',
    mission: 'patrol',
    objective: 'completed',
    startControl: 50,
    endControl: 51,
    controlChangeRequested: 1,
    enemySupply: 'denied',
    startStage: 0,
    endStage: 0,
    ...overrides,
  }
}

function withTurns(id: string, turns: SectorTurn[], history: (Outcome & { date: string })[]): Campaign {
  const c = campaign(id)
  return {
    ...c,
    version: 3,
    history,
    sectorTurns: turns,
    battlefield: { ...c.battlefield, control: turns[turns.length - 1]!.endControl },
  }
}

test('matches sectorTurns by missionId and keeps a failed mission failed despite personal kills', () => {
  const first = turn({
    missionId: 'mission-failed',
    mission: 'defence',
    objective: 'failed',
    failureReason: 'Left the 1 km defence perimeter',
    startControl: 50,
    endControl: 35,
    controlChangeRequested: -15,
    enemySupply: 'delivered',
    startStage: 1,
    endStage: 2,
    emergencySerial: 'R2',
  })
  const later = turn({
    missionId: 'mission-later',
    mission: 'defence',
    objective: 'completed',
    startControl: 35,
    endControl: 50,
    controlChangeRequested: 15,
    enemySupply: 'denied',
    startStage: 2,
    endStage: 1,
  })
  const campaignWithTurns = withTurns('failed-kills', [first, later], [
    outcome('m1-p1', {
      missionId: 'mission-failed',
      mission: 'defence',
      objective: 'failed',
      victories: 3,
    }),
    outcome('m1-p2', {
      pilotId: 'P2',
      aircraftId: 'B7218',
      missionId: 'mission-failed',
      mission: 'defence',
      objective: 'failed',
      victories: 1,
    }),
    outcome('m2-p1', {
      pilotId: 'P3',
      missionId: 'mission-later',
      mission: 'defence',
      objective: 'completed',
    }),
  ])
  const before = JSON.stringify(campaignWithTurns)

  const facts = buildSectorReport(campaignWithTurns, 'mission-failed')

  expect(facts).toMatchObject({
    missionId: 'mission-failed',
    mission: 'defence',
    title: 'Airfield Defence',
    objective: 'failed',
    resultLabel: 'Failed',
    failureReason: 'Left the 1 km defence perimeter',
    historical: false,
    enemySupply: { value: 'delivered', label: 'Delivered' },
    emergencySerial: 'R2',
  })
  expect(facts.control).toMatchObject({
    start: 50,
    end: 35,
    requestedChange: -15,
    actualChange: -15,
    clamped: false,
    rangeText: '50% \u2192 35%',
    changeText: '-15 pp',
  })
  expect(facts.control?.boundNote).toBeUndefined()
  expect(facts.stage).toMatchObject({
    start: 1,
    end: 2,
    max: 2,
    changeMetres: 75,
    atForwardCap: false,
    movementText: '75 m closer to Vert Galant',
  })
  expect(facts.stage?.movementText).not.toContain('No change')
  expect(JSON.stringify(campaignWithTurns)).toBe(before)
})

test('a completed victory without kills is still a recorded success with its actual control change', () => {
  const c = withTurns('victory-no-kills', [turn({ startStage: 0, endStage: 0 })], [
    outcome('m1', { objective: 'completed', victories: 0 }),
  ])
  const facts = buildSectorReport(c, 'mission-1')

  expect(facts.resultLabel).toBe('Completed')
  expect(facts.objective).toBe('completed')
  expect(facts.failureReason).toBeUndefined()
  expect(facts.control).toMatchObject({ actualChange: 1, changeText: '+1 pp', clamped: false })
  expect(facts.enemySupply).toEqual({ value: 'denied', label: 'Denied' })
  expect(facts.stage).toMatchObject({
    atForwardCap: false,
    atMinimum: true,
    changeMetres: 0,
    rangeText: '0 \u2192 0 of 2 (at minimum)',
    movementText: 'No change \u2014 already at the minimum stage (0 of 2)',
  })
  expect(facts.emergencySerial).toBeUndefined()
})

test('completed recovery at a positive stage pushes the enemy back without claiming movement at stage zero', () => {
  const c = withTurns('recovery', [turn({
    mission: 'defence',
    startControl: 47,
    endControl: 62,
    controlChangeRequested: 15,
    enemySupply: 'denied',
    startStage: 1,
    endStage: 0,
  })], [outcome('m1', { mission: 'defence', missionId: 'mission-1', objective: 'completed' })])

  const facts = buildSectorReport(c, 'mission-1')
  expect(facts.stage).toMatchObject({
    changeMetres: -75,
    rangeText: '1 \u2192 0 of 2',
    movementText: '75 m further from Vert Galant',
  })
})

test('failure at the forward stage cap records delivered supply but no further movement', () => {
  const c = withTurns('cap', [turn({
    mission: 'defence',
    objective: 'failed',
    startControl: 20,
    endControl: 5,
    controlChangeRequested: -15,
    enemySupply: 'delivered',
    startStage: 2,
    endStage: 2,
  })], [outcome('m1', { mission: 'defence', objective: 'failed' })])

  const facts = buildSectorReport(c, 'mission-1')
  expect(facts.enemySupply).toEqual({ value: 'delivered', label: 'Delivered' })
  expect(facts.stage).toMatchObject({
    start: 2,
    end: 2,
    max: 2,
    changeMetres: 0,
    atForwardCap: true,
    atMinimum: false,
    rangeText: '2 \u2192 2 of 2 (at cap)',
    movementText: 'No change \u2014 already at the forward cap (2 of 2)',
  })
  expect(facts.stage?.movementText).not.toContain('75 m')
})

test('actual percentage-point change respects clamping at both limits and retains the recorded request', () => {
  const upper = withTurns('upper', [turn({
    mission: 'defence',
    startControl: 95,
    endControl: 100,
    controlChangeRequested: 15,
    enemySupply: 'denied',
    startStage: 0,
    endStage: 0,
  })], [outcome('m1', { mission: 'defence', objective: 'completed' })])
  const upperFacts = buildSectorReport(upper, 'mission-1')
  expect(upperFacts.control).toMatchObject({
    start: 95,
    end: 100,
    requestedChange: 15,
    actualChange: 5,
    clamped: true,
    rangeText: '95% \u2192 100%',
    changeText: '+5 pp',
  })
  expect(upperFacts.control?.boundNote).toContain('+15 pp')
  expect(upperFacts.control?.boundNote).toContain('100% limit')

  const absoluteUpper = withTurns('absolute-upper', [turn({
    mission: 'defence',
    startControl: 100,
    endControl: 100,
    controlChangeRequested: 15,
  })], [outcome('m1', { mission: 'defence', objective: 'completed' })])
  expect(buildSectorReport(absoluteUpper, 'mission-1').control).toMatchObject({
    actualChange: 0,
    changeText: '0 pp',
    clamped: true,
  })

  const lower = withTurns('lower', [turn({
    mission: 'defence',
    objective: 'failed',
    startControl: 0,
    endControl: 0,
    controlChangeRequested: -15,
    enemySupply: 'delivered',
    startStage: 0,
    endStage: 1,
  })], [outcome('m1', { mission: 'defence', objective: 'failed' })])
  const lowerFacts = buildSectorReport(lower, 'mission-1')
  expect(lowerFacts.control).toMatchObject({
    start: 0,
    end: 0,
    actualChange: 0,
    clamped: true,
    changeText: '0 pp',
  })
  expect(lowerFacts.control?.boundNote).toContain('0% limit')
  expect(lowerFacts.stage?.movementText).toBe('75 m closer to Vert Galant')
})

test('withdrawal leaves enemy logistics unchanged and reports no movement', () => {
  const c = withTurns('withdrawn', [turn({
    mission: 'intercept',
    objective: 'withdrawn',
    startControl: 50,
    endControl: 49,
    controlChangeRequested: -1,
    enemySupply: 'unchanged',
    startStage: 1,
    endStage: 1,
  })], [outcome('m1', { mission: 'intercept', objective: 'withdrawn', victories: 1 })])
  const facts = buildSectorReport(c, 'mission-1')

  expect(facts).toMatchObject({
    mission: 'intercept',
    title: 'Interception',
    resultLabel: 'Withdrawn',
    objective: 'withdrawn',
  })
  expect(facts.control).toMatchObject({ actualChange: -1, changeText: '-1 pp' })
  expect(facts.enemySupply).toEqual({ value: 'unchanged', label: 'Unchanged' })
  expect(facts.stage).toMatchObject({
    changeMetres: 0,
    rangeText: '1 \u2192 1 of 2',
    movementText: 'No change',
  })
})

test('historical saves omit unsupported consequences instead of inferring them from later turns or kills', () => {
  const c = campaign('historical')
  const legacy: Campaign = {
    ...c,
    version: 2,
    history: [
      outcome('old-p1', { missionId: 'mission-old', mission: 'patrol', objective: 'completed', victories: 4 }),
      outcome('old-p2', {
        pilotId: 'P2',
        aircraftId: 'B7218',
        missionId: 'mission-old',
        mission: 'patrol',
        objective: 'completed',
        victories: 0,
      }),
    ],
  }
  const before = JSON.stringify(legacy)
  const facts = buildSectorReport(legacy, 'mission-old')

  expect(facts).toMatchObject({
    missionId: 'mission-old',
    mission: 'patrol',
    title: 'Combat Patrol',
    objective: 'completed',
    resultLabel: 'Completed',
    historical: true,
  })
  expect(facts.failureReason).toBeUndefined()
  expect(facts.control).toBeUndefined()
  expect(facts.enemySupply).toBeUndefined()
  expect(facts.stage).toBeUndefined()
  expect(facts.emergencySerial).toBeUndefined()
  expect(JSON.stringify(legacy)).toBe(before)

  const laterOnly = withTurns('later-only', [turn({ missionId: 'mission-later' })], legacy.history)
  const matched = buildSectorReport(laterOnly, 'mission-old')
  expect(matched.historical).toBe(true)
  expect(matched.control).toBeUndefined()
  expect(matched.stage).toBeUndefined()
})

test('neutral fallback handles unrecorded mission facts and formatting stays signed', () => {
  const facts = buildSectorReport(campaign('empty'), 'missing')
  expect(facts).toMatchObject({
    missionId: 'missing',
    title: 'Operation',
    resultLabel: 'Outcome not recorded',
    historical: true,
  })
  expect(facts.mission).toBeUndefined()
  expect(facts.objective).toBeUndefined()
  expect(formatSignedPoints(5)).toBe('+5 pp')
  expect(formatSignedPoints(0)).toBe('0 pp')
  expect(formatSignedPoints(-15)).toBe('-15 pp')
})
