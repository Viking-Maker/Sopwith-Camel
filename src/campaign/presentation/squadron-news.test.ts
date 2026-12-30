import { expect, test } from 'vitest'
import {
  buildSquadronNews,
  type SquadronNewsCondition,
  type SquadronNewsFate,
  type SquadronNewsHistoryRow,
  type SquadronNewsInput,
  type SquadronNewsPilot,
  type SquadronNewsSectorTurn,
} from './squadron-news'

const DAY = '1918-04-03'

const PILOTS: readonly SquadronNewsPilot[] = [
  { id: 'p1', name: 'Arthur William Bigglesworth' },
  { id: 'p2', name: 'René Paul Fonck' },
  { id: 'p3', name: 'Hugh Fraser Campbell' },
  { id: 'p4', name: 'Arjan Singh Chand' },
]

function row(
  id: string,
  overrides: Partial<SquadronNewsHistoryRow> = {},
): SquadronNewsHistoryRow {
  return {
    id,
    date: DAY,
    pilotId: 'p1',
    aircraftId: 'B3889',
    fate: 'returned',
    condition: 'serviceable',
    victories: 0,
    ...overrides,
  }
}

function input(
  history: readonly SquadronNewsHistoryRow[],
  overrides: Partial<SquadronNewsInput> = {},
): SquadronNewsInput {
  return {
    day: DAY,
    displayDate: '3 April 1918',
    squadronName: 'No. 43 Squadron',
    pilots: PILOTS,
    history,
    ...overrides,
  }
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

test('mixed dates produce separate totals and ordered losses, victories and returns items', () => {
  const issue = buildSquadronNews(input([
    row('o1', { pilotId: 'p1', aircraftId: 'B3889', fate: 'returned', condition: 'serviceable', victories: 1 }),
    row('o2', { pilotId: 'p2', aircraftId: 'B6289', fate: 'killed', condition: 'lost', victories: 2 }),
    row('o3', { pilotId: 'p3', aircraftId: 'B1111', fate: 'captured', condition: 'damaged', victories: 0 }),
    row('o4', { pilotId: 'p4', aircraftId: 'B2222', fate: 'returned', condition: 'lost', victories: 1 }),
    row('old', { date: '1918-04-02', pilotId: 'p2', fate: 'captured', condition: 'lost', victories: 5 }),
    row('future', { date: '1918-04-04', pilotId: 'p4', fate: 'killed', condition: 'lost', victories: 3 }),
  ]))

  expect(issue.day).toBe(DAY)
  expect(issue.displayDate).toBe('3 April 1918')
  expect(issue.squadronName).toBe('No. 43 Squadron')
  expect(issue.headline).toBe('Losses and captures')
  expect(issue.quiet).toBe(false)
  expect(issue.totals).toEqual({
    pilotsLostOrCaptured: 2,
    killed: 1,
    captured: 1,
    aircraftLost: 2,
    victories: 4,
    returned: 2,
  })

  expect(issue.items.map(item => item.kind)).toEqual(['losses', 'victories', 'returns'])
  expect(issue.items.map(item => item.heading)).toEqual(['Losses and captures', 'Confirmed victories', 'Returns'])
  expect(issue.items.length).toBeLessThanOrEqual(3)

  expect(issue.items[0]!.entries.map(entry => entry.id)).toEqual(['o2', 'o3', 'o4'])
  expect(issue.items[0]!.entries.map(entry => entry.fate)).toEqual(['killed', 'captured', 'returned'])
  expect(issue.items[0]!.entries[0]).toMatchObject({
    pilotName: 'René Paul Fonck',
    aircraftId: 'B6289',
    fate: 'killed',
    condition: 'lost',
  })

  expect(issue.items[1]!.entries.map(entry => [entry.id, entry.victories])).toEqual([
    ['o1', 1],
    ['o2', 2],
    ['o4', 1],
  ])
  expect(issue.items[2]!.entries.map(entry => [entry.id, entry.condition])).toEqual([
    ['o1', 'serviceable'],
    ['o4', 'lost'],
  ])
})

test('filtering by the selected ISO day and counting each outcome ID once makes duplicates harmless', () => {
  const first = buildSquadronNews(input([
    row('o1', { pilotId: 'p1', fate: 'returned', condition: 'serviceable', victories: 1 }),
    row('o2', { pilotId: 'p2', fate: 'killed', condition: 'lost', victories: 2 }),
  ]))

  const duplicate = buildSquadronNews(input([
    row('o1', { date: '1918-04-02', pilotId: 'p4', fate: 'killed', condition: 'lost', victories: 99 }),
    row('o1', { pilotId: 'p1', fate: 'returned', condition: 'serviceable', victories: 1 }),
    row('o2', { pilotId: 'p2', fate: 'killed', condition: 'lost', victories: 2 }),
    row('o2', { pilotId: 'p3', fate: 'captured', condition: 'serviceable', victories: 50 }),
    row('o1', { pilotId: 'p4', aircraftId: 'B9999', fate: 'captured', condition: 'damaged', victories: 0 }),
  ]))

  expect(duplicate).toEqual(first)
  expect(duplicate.totals).toEqual({
    pilotsLostOrCaptured: 1,
    killed: 1,
    captured: 0,
    aircraftLost: 1,
    victories: 3,
    returned: 1,
  })
  expect(duplicate.items[0]!.entries).toHaveLength(1)
  expect(duplicate.items[0]!.entries[0]!.id).toBe('o2')
  expect(duplicate.items[1]!.entries.map(entry => entry.id)).toEqual(['o1', 'o2'])
})

test('missing or blank pilot records use a neutral fallback', () => {
  const issue = buildSquadronNews(input([
    row('m1', { pilotId: 'ghost', fate: 'captured', condition: 'serviceable', victories: 0 }),
    row('m2', { pilotId: 'blank', fate: 'killed', condition: 'damaged', victories: 1 }),
  ], {
    pilots: [{ id: 'blank', name: '   ' }],
  }))

  expect(issue.totals).toEqual({
    pilotsLostOrCaptured: 2,
    killed: 1,
    captured: 1,
    aircraftLost: 0,
    victories: 1,
    returned: 0,
  })
  expect(issue.items[0]!.entries.map(entry => entry.pilotName)).toEqual(['Unknown pilot', 'Unknown pilot'])
  expect(issue.items[1]!.entries[0]!.pilotName).toBe('Unknown pilot')
  expect(issue.items[0]!.entries.map(entry => entry.pilotId)).toEqual(['ghost', 'blank'])
})

test('replacements and former pilots are matched strictly by pilot ID', () => {
  const pilots: readonly SquadronNewsPilot[] = [
    { id: 'former', name: 'Edward George Pearce' },
    { id: 'old', name: 'Arthur William Bigglesworth' },
    { id: 'new', name: 'Arthur William Bigglesworth' },
  ]
  const issue = buildSquadronNews(input([
    row('old-row', { pilotId: 'old', fate: 'killed', condition: 'lost', victories: 3 }),
    row('new-row', { pilotId: 'new', fate: 'returned', condition: 'damaged', victories: 1 }),
    row('former-row', { pilotId: 'former', fate: 'captured', condition: 'serviceable', victories: 0 }),
  ], { pilots }))

  expect(issue.totals).toEqual({
    pilotsLostOrCaptured: 2,
    killed: 1,
    captured: 1,
    aircraftLost: 1,
    victories: 4,
    returned: 1,
  })
  expect(issue.items[0]!.entries.map(entry => [entry.pilotId, entry.pilotName, entry.fate])).toEqual([
    ['old', 'Arthur William Bigglesworth', 'killed'],
    ['former', 'Edward George Pearce', 'captured'],
  ])
  expect(issue.items[2]!.entries.map(entry => [entry.pilotId, entry.pilotName, entry.fate])).toEqual([
    ['new', 'Arthur William Bigglesworth', 'returned'],
  ])
})

test('aircraft losses and returned pilots stay distinct in totals, headline and items', () => {
  const lostAircraft = buildSquadronNews(input([
    row('returned-with-loss', { pilotId: 'p1', aircraftId: 'B3889', fate: 'returned', condition: 'lost', victories: 0 }),
  ]))

  expect(lostAircraft.quiet).toBe(false)
  expect(lostAircraft.headline).toBe('Aircraft losses')
  expect(lostAircraft.totals).toEqual({
    pilotsLostOrCaptured: 0,
    killed: 0,
    captured: 0,
    aircraftLost: 1,
    victories: 0,
    returned: 1,
  })
  expect(lostAircraft.items.map(item => item.kind)).toEqual(['losses', 'returns'])
  expect(lostAircraft.items[0]!.heading).toBe('Aircraft losses')
  expect(lostAircraft.items[0]!.entries[0]).toMatchObject({ fate: 'returned', condition: 'lost' })
  expect(lostAircraft.items[1]!.entries[0]).toMatchObject({ fate: 'returned', condition: 'lost' })

  const quietReturn = buildSquadronNews(input([
    row('returned-intact', { pilotId: 'p1', aircraftId: 'B3889', fate: 'returned', condition: 'serviceable', victories: 0 }),
  ]))
  expect(quietReturn.headline).toBe('Pilots return')
  expect(quietReturn.items.map(item => item.kind)).toEqual(['returns'])
  expect(quietReturn.totals.aircraftLost).toBe(0)
  expect(quietReturn.totals.pilotsLostOrCaptured).toBe(0)
})

test('quiet days use neutral fallback copy and only supplied dates', () => {
  const fromOtherDays = buildSquadronNews(input([
    row('yesterday', { date: '1918-04-02', pilotId: 'p1', fate: 'killed', condition: 'lost', victories: 4 }),
    row('tomorrow', { date: '1918-04-04', pilotId: 'p2', fate: 'captured', condition: 'lost', victories: 2 }),
  ]))
  const fromEmpty = buildSquadronNews(input([]))

  expect(fromOtherDays).toEqual(fromEmpty)
  expect(fromEmpty.quiet).toBe(true)
  expect(fromEmpty.headline).toBe('No sorties recorded')
  expect(fromEmpty.day).toBe(DAY)
  expect(fromEmpty.displayDate).toBe('3 April 1918')
  expect(fromEmpty.squadronName).toBe('No. 43 Squadron')
  expect(fromEmpty.totals).toEqual({
    pilotsLostOrCaptured: 0,
    killed: 0,
    captured: 0,
    aircraftLost: 0,
    victories: 0,
    returned: 0,
  })
  expect(fromEmpty.items).toEqual([{ kind: 'quiet', heading: 'Quiet day', entries: [] }])
})

test('output is deterministic, accepts frozen input and owns independent copies', () => {
  const frozen = deepFreeze(input([
    row('o1', { pilotId: 'p1', fate: 'returned', condition: 'lost', victories: 1 }),
    row('o2', { pilotId: 'p2', fate: 'captured', condition: 'damaged', victories: 0 }),
    row('o3', { date: '1918-04-04', pilotId: 'p3', fate: 'killed', condition: 'lost', victories: 8 }),
  ]))
  const before = JSON.stringify(frozen)

  const first = buildSquadronNews(frozen)
  const second = buildSquadronNews(frozen)
  expect(second).toEqual(first)
  expect(JSON.stringify(frozen)).toBe(before)

  const mutableHistory: {
    id: string
    date: string
    pilotId: string
    aircraftId: string
    fate: SquadronNewsFate
    condition: SquadronNewsCondition
    victories: number
  }[] = [{
    id: 'm1',
    date: DAY,
    pilotId: 'p1',
    aircraftId: 'B3889',
    fate: 'returned',
    condition: 'serviceable',
    victories: 1,
  }]
  const mutablePilots = [{ id: 'p1', name: 'Arthur William Bigglesworth' }]
  const issue = buildSquadronNews({
    day: DAY,
    displayDate: '3 April 1918',
    squadronName: 'No. 43 Squadron',
    pilots: mutablePilots,
    history: mutableHistory,
  })
  const snapshot = JSON.stringify(issue)
  mutableHistory[0]!.fate = 'killed'
  mutableHistory[0]!.pilotId = 'p4'
  mutablePilots[0]!.name = 'Replacement Pilot'
  expect(JSON.stringify(issue)).toBe(snapshot)
  expect(first.items[0]!.entries.map(entry => entry.id)).toEqual(['o1', 'o2'])
  expect(first.items.length).toBe(3)
})

test('two crew rows sharing a missionId form one recorded operation with personal credits intact', () => {
  const frozen = deepFreeze(input([
    row('m1-a', {
      pilotId: 'p1', aircraftId: 'B3889', fate: 'returned', condition: 'serviceable', victories: 1,
      missionId: 'm1', mission: 'patrol', objective: 'completed',
    }),
    row('m1-b', {
      pilotId: 'p3', aircraftId: 'B6289', fate: 'killed', condition: 'lost', victories: 0,
      missionId: 'm1', mission: 'patrol', objective: 'completed',
    }),
  ]))
  const before = JSON.stringify(frozen)
  const issue = buildSquadronNews(frozen)

  expect(JSON.stringify(frozen)).toBe(before)
  expect(issue.operations).toHaveLength(1)
  const operation = issue.operations![0]!
  expect(operation).toMatchObject({
    missionId: 'm1',
    mission: 'patrol',
    objective: 'completed',
    title: 'Combat Patrol',
    outcomeLabel: 'Completed',
    recordState: 'recorded',
    aircraftLost: 1,
    killed: 1,
    captured: 0,
    returned: 1,
    victories: 1,
  })
  expect(operation.crew.map(entry => entry.id)).toEqual(['m1-a', 'm1-b'])
  expect(operation.account).toBe(
    'Arthur William Bigglesworth and Hugh Fraser Campbell flew a Combat Patrol. ' +
    'The objective was completed. One aircraft was lost. ' +
    'One pilot was killed; no pilots were captured. ' +
    'Arthur William Bigglesworth was credited with 1 confirmed victory. ' +
    'No strategic record was filed for this earlier sortie.',
  )
  expect(issue.totals).toEqual({
    pilotsLostOrCaptured: 1,
    killed: 1,
    captured: 0,
    aircraftLost: 1,
    victories: 1,
    returned: 1,
  })
  expect(issue.items.map(item => item.kind)).toEqual(['losses', 'victories', 'returns'])
  expect(issue.items[0]!.entries.map(entry => entry.id)).toEqual(['m1-b'])
  expect(issue.items[1]!.entries.map(entry => entry.id)).toEqual(['m1-a'])
  expect(issue.items[2]!.entries.map(entry => entry.id)).toEqual(['m1-a'])
})

test('distinct missions stay separate in first-seen order after date filtering and row deduplication', () => {
  const issue = buildSquadronNews(input([
    row('a1', {
      pilotId: 'p1', fate: 'returned', condition: 'serviceable', victories: 3,
      missionId: 'm1', mission: 'patrol', objective: 'completed',
    }),
    row('a1', {
      pilotId: 'p2', fate: 'captured', condition: 'lost', victories: 99,
      missionId: 'm-dup', mission: 'defence', objective: 'withdrawn',
    }),
    row('old', {
      date: '1918-04-02', missionId: 'm-old', mission: 'intercept', objective: 'failed',
    }),
    row('a2', {
      pilotId: 'p1', missionId: 'm2', mission: 'intercept', objective: 'failed',
    }),
    row('a3', {
      pilotId: 'p3', missionId: 'm3', mission: 'defence', objective: 'withdrawn',
    }),
    row('a4', {
      pilotId: 'p4', missionId: 'm2', mission: 'intercept', objective: 'failed',
    }),
  ]))

  expect(issue.operations!.map(operation => [
    operation.missionId,
    operation.title,
    operation.outcomeLabel,
    operation.crew.length,
  ])).toEqual([
    ['m1', 'Combat Patrol', 'Completed', 1],
    ['m2', 'Interception', 'Failed', 2],
    ['m3', 'Airfield Defence', 'Withdrawn', 1],
  ])
  expect(issue.operations!.some(operation => operation.missionId === 'm-dup')).toBe(false)
  expect(issue.operations!.some(operation => operation.missionId === 'm-old')).toBe(false)
  expect(issue.totals.victories).toBe(3)
  expect(issue.operations![0]!.account).toContain('The objective was completed.')
  expect(issue.operations![1]!.account).toContain('The objective failed.')
  expect(issue.operations![2]!.account).toContain('The objective was withdrawn.')
})

test('withdrawal with a kill keeps the personal credit without claiming mission success', () => {
  const issue = buildSquadronNews(input([
    row('w1', {
      pilotId: 'p1', fate: 'returned', condition: 'serviceable', victories: 1,
      missionId: 'm-w', mission: 'intercept', objective: 'withdrawn',
    }),
  ]))
  const operation = issue.operations![0]!

  expect(operation.objective).toBe('withdrawn')
  expect(operation.outcomeLabel).toBe('Withdrawn')
  expect(operation.victories).toBe(1)
  expect(operation.account).toBe(
    'Arthur William Bigglesworth flew an Interception. The objective was withdrawn. ' +
    'No aircraft were lost. No pilots were killed or captured. ' +
    'Arthur William Bigglesworth was credited with 1 confirmed victory. ' +
    'No strategic record was filed for this earlier sortie.',
  )
  expect(operation.account).toContain('The objective was withdrawn.')
  expect(operation.account).not.toMatch(/objective was completed|objective failed|objective was failed/i)
  expect(issue.items.map(item => item.kind)).toEqual(['victories', 'returns'])
  expect(issue.items[0]!.entries[0]).toMatchObject({ id: 'w1', victories: 1 })
  expect(issue.items[1]!.entries[0]).toMatchObject({ id: 'w1', fate: 'returned' })
})

test('missing or contradictory mission data stays neutral and missionless rows keep the legacy shape', () => {
  const issue = buildSquadronNews(input([
    row('u1', {
      pilotId: 'ghost', missionId: 'm-unknown', mission: 'patrol', objective: 'completed',
    }),
    row('m-missing-1', { pilotId: 'p1', missionId: 'm-missing' }),
    row('m-partial-1', { pilotId: 'p2', missionId: 'm-partial', mission: 'defence' }),
    row('m-conflict-1', {
      pilotId: 'p1', missionId: 'm-conflict', mission: 'patrol', objective: 'completed',
    }),
    row('m-conflict-2', {
      pilotId: 'p2', missionId: 'm-conflict', mission: 'intercept', objective: 'failed',
    }),
    row('legacy', { pilotId: 'p1', mission: 'patrol', objective: 'completed' }),
  ]))

  expect(issue.operations!.map(operation => operation.missionId)).toEqual([
    'm-unknown',
    'm-missing',
    'm-partial',
    'm-conflict',
  ])

  const unknown = issue.operations![0]!
  expect(unknown.crew[0]!.pilotName).toBe('Unknown pilot')
  expect(unknown.account).toContain('Unknown pilot flew a Combat Patrol.')
  expect(unknown.account).toContain('The objective was completed.')

  const missing = issue.operations![1]!
  expect(missing).toMatchObject({
    title: 'Operation',
    outcomeLabel: 'Outcome not recorded',
    recordState: 'incomplete',
  })
  expect(missing.mission).toBeUndefined()
  expect(missing.objective).toBeUndefined()
  expect(missing.account).toContain('the mission type was not recorded')
  expect(missing.account).toContain('The objective outcome was not recorded.')
  expect(missing.account).not.toMatch(/completed|failed|withdrawn/i)

  const partial = issue.operations![2]!
  expect(partial).toMatchObject({
    mission: 'defence',
    objective: undefined,
    title: 'Airfield Defence',
    outcomeLabel: 'Outcome not recorded',
    recordState: 'incomplete',
  })
  expect(partial.account).toContain('The objective outcome was not recorded.')
  expect(partial.account).not.toMatch(/completed|failed|withdrawn/i)

  const conflict = issue.operations![3]!
  expect(conflict).toMatchObject({
    title: 'Operation',
    outcomeLabel: 'Outcome unclear',
    recordState: 'contradictory',
  })
  expect(conflict.mission).toBeUndefined()
  expect(conflict.objective).toBeUndefined()
  expect(conflict.account).toContain('the records disagree on the mission type')
  expect(conflict.account).toContain('The records disagree on the objective outcome.')
  expect(conflict.account).not.toMatch(/completed|failed|withdrawn|Combat Patrol|Interception/i)

  expect(issue.items.some(item => item.entries.some(entry => entry.id === 'legacy'))).toBe(true)
  expect(issue.operations!.some(operation => operation.crew.some(entry => entry.id === 'legacy'))).toBe(false)

  const legacy = buildSquadronNews(input([
    row('legacy-only', { pilotId: 'p1', fate: 'returned', condition: 'serviceable', victories: 0 }),
  ]))
  expect('operations' in legacy).toBe(false)
  expect(legacy.operations).toBeUndefined()

  const quiet = buildSquadronNews(input([
    row('other-day', { date: '1918-04-02', missionId: 'm1', mission: 'patrol', objective: 'completed' }),
  ]))
  expect(quiet.quiet).toBe(true)
  expect(quiet.operations).toBeUndefined()
})

function turn(overrides: Partial<SquadronNewsSectorTurn> = {}): SquadronNewsSectorTurn {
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

test('DS25 matches sector turns by mission ID and reports supported facts without double-counting crew', () => {
  const pilots: readonly SquadronNewsPilot[] = [
    ...PILOTS,
    { id: 'p5', name: 'Edward George Pearce' },
    { id: 'p6', name: 'James Albert Stewart' },
  ]
  const failedTurn = turn({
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
    emergencySerial: 'R5',
  })
  const victoryTurn = turn({
    missionId: 'mission-victory',
    mission: 'patrol',
    objective: 'completed',
    startControl: 35,
    endControl: 36,
    controlChangeRequested: 1,
    enemySupply: 'denied',
    startStage: 2,
    endStage: 1,
  })
  const ignoredFutureTurn = turn({
    missionId: 'mission-tomorrow',
    mission: 'intercept',
    objective: 'completed',
    startControl: 36,
    endControl: 41,
    controlChangeRequested: 5,
    enemySupply: 'denied',
    startStage: 1,
    endStage: 0,
  })
  const frozen = deepFreeze(input([
    row('failed-p1', {
      pilotId: 'p1', aircraftId: 'B3889', fate: 'returned', condition: 'serviceable', victories: 2,
      missionId: 'mission-failed', mission: 'defence', objective: 'failed',
    }),
    row('failed-p2', {
      pilotId: 'p2', aircraftId: 'B6289', fate: 'killed', condition: 'lost', victories: 0,
      missionId: 'mission-failed', mission: 'defence', objective: 'failed',
      replacementPilotId: 'p5',
    }),
    row('victory-p1', {
      pilotId: 'p3', aircraftId: 'B7214', fate: 'returned', condition: 'damaged', victories: 1,
      missionId: 'mission-victory', mission: 'patrol', objective: 'completed',
    }),
    row('victory-p2', {
      pilotId: 'p4', aircraftId: 'B7218', fate: 'returned', condition: 'serviceable', victories: 0,
      missionId: 'mission-victory', mission: 'patrol', objective: 'completed',
    }),
  ], {
    pilots,
    sectorTurns: [ignoredFutureTurn, failedTurn, failedTurn, victoryTurn],
  }))
  const before = JSON.stringify(frozen)
  const issue = buildSquadronNews(frozen)

  expect(JSON.stringify(frozen)).toBe(before)
  expect(buildSquadronNews(frozen)).toEqual(issue)
  expect(issue.operations).toHaveLength(2)
  const failed = issue.operations![0]!
  expect(failed).toMatchObject({
    missionId: 'mission-failed',
    mission: 'defence',
    objective: 'failed',
    title: 'Airfield Defence',
    outcomeLabel: 'Failed',
    recordState: 'recorded',
    historical: false,
    strategicState: 'recorded',
    aircraftLost: 1,
    killed: 1,
    captured: 0,
    returned: 1,
    victories: 2,
  })
  expect(failed.crew).toHaveLength(2)
  expect(failed.crew.map(entry => [entry.pilotId, entry.pilotName, entry.victories])).toEqual([
    ['p1', 'Arthur William Bigglesworth', 2],
    ['p2', 'Ren\u00e9 Paul Fonck', 0],
  ])
  expect(failed.replacements).toEqual([{
    forPilotId: 'p2',
    forPilotName: 'Ren\u00e9 Paul Fonck',
    pilotId: 'p5',
    pilotName: 'Edward George Pearce',
  }])
  expect(failed.strategic).toMatchObject({
    startControl: 50,
    endControl: 35,
    requestedChange: -15,
    actualChange: -15,
    clamped: false,
    enemySupply: { value: 'delivered', label: 'Delivered' },
    startStage: 1,
    endStage: 2,
    changeMetres: 75,
    failureReason: 'Left the 1 km defence perimeter',
    emergencySerial: 'R5',
  })
  expect(failed.account).toContain(
    'Arthur William Bigglesworth and Ren\u00e9 Paul Fonck flew an Airfield Defence. ' +
    'The objective failed. One aircraft was lost. ' +
    'One pilot was killed; no pilots were captured.',
  )
  expect(failed.account).toContain('Arthur William Bigglesworth was credited with 2 confirmed victories.')
  expect(failed.account).toContain('Edward George Pearce was posted as replacement for Ren\u00e9 Paul Fonck.')
  expect(failed.account).toContain('Failure reason: Left the 1 km defence perimeter.')
  expect(failed.account).toContain('Allied control moved from 50% to 35% (-15 pp).')
  expect(failed.account).toContain('Enemy supply was delivered.')
  expect(failed.account).toContain('75 m closer to Vert Galant')
  expect(failed.account).toContain('Emergency Camel R5 was issued.')

  const victory = issue.operations![1]!
  expect(victory).toMatchObject({
    missionId: 'mission-victory',
    mission: 'patrol',
    objective: 'completed',
    title: 'Combat Patrol',
    outcomeLabel: 'Completed',
    strategicState: 'recorded',
    aircraftLost: 0,
    killed: 0,
    captured: 0,
    returned: 2,
    victories: 1,
  })
  expect(victory.strategic).toMatchObject({
    startControl: 35,
    endControl: 36,
    actualChange: 1,
    enemySupply: { value: 'denied', label: 'Denied' },
    startStage: 2,
    endStage: 1,
    changeMetres: -75,
  })
  expect(victory.strategic?.movementText).toBe('75 m further from Vert Galant')

  // Four crew rows across two operations, one replacement who is not crew.
  expect(issue.totals).toEqual({
    pilotsLostOrCaptured: 1,
    killed: 1,
    captured: 0,
    aircraftLost: 1,
    victories: 3,
    returned: 3,
  })
  expect(issue.operations!.flatMap(operation => operation.crew).map(entry => entry.pilotId)).toEqual([
    'p1', 'p2', 'p3', 'p4',
  ])
  expect(JSON.stringify(issue)).not.toContain('James Albert Stewart')
})

test('DS25 keeps personal credits separate from conflicting mission results and trusts the recorded turn', () => {
  const issue = buildSquadronNews(input([
    row('conflict-p1', {
      pilotId: 'p1', aircraftId: 'B3889', fate: 'returned', condition: 'serviceable', victories: 3,
      missionId: 'mission-conflict', mission: 'patrol', objective: 'completed',
    }),
    row('conflict-p2', {
      pilotId: 'p2', aircraftId: 'B6289', fate: 'returned', condition: 'serviceable', victories: 0,
      missionId: 'mission-conflict', mission: 'patrol', objective: 'completed',
    }),
  ], {
    sectorTurns: [turn({
      missionId: 'mission-conflict',
      mission: 'intercept',
      objective: 'failed',
      failureReason: 'Time expired before Dr.I 1 was down',
      startControl: 50,
      endControl: 46,
      controlChangeRequested: -4,
      enemySupply: 'delivered',
      startStage: 0,
      endStage: 1,
    })],
  }))

  const operation = issue.operations![0]!
  expect(operation).toMatchObject({
    missionId: 'mission-conflict',
    mission: 'intercept',
    objective: 'failed',
    title: 'Interception',
    outcomeLabel: 'Failed',
    recordState: 'recorded',
    strategicState: 'recorded',
    victories: 3,
  })
  expect(operation.strategic?.failureReason).toBe('Time expired before Dr.I 1 was down')
  expect(operation.account).toContain('The objective failed.')
  expect(operation.account).not.toContain('The objective was completed.')
  expect(operation.account).toContain('Arthur William Bigglesworth was credited with 3 confirmed victories.')
  expect(operation.account).toContain('Enemy supply was delivered.')
  expect(operation.crew.map(entry => [entry.pilotId, entry.victories])).toEqual([['p1', 3], ['p2', 0]])
  expect(operation.recordState).toBe('recorded')
  expect(operation.outcomeLabel).toBe('Failed')
})

test('DS25 preserves historical records without turns and omits unsupported consequences', () => {
  const issue = buildSquadronNews(input([
    row('historical-p1', {
      pilotId: 'p1', aircraftId: 'B3889', fate: 'returned', condition: 'damaged', victories: 1,
      missionId: 'old-mission', mission: 'patrol', objective: 'completed',
    }),
    row('legacy-row', {
      pilotId: 'p2', aircraftId: 'B6289', fate: 'returned', condition: 'serviceable', victories: 0,
    }),
  ]))

  const operation = issue.operations![0]!
  expect(operation).toMatchObject({
    missionId: 'old-mission',
    title: 'Combat Patrol',
    outcomeLabel: 'Completed',
    historical: true,
    strategicState: 'historical',
    strategicNote: 'No strategic record was filed for this earlier sortie.',
  })
  expect(operation.strategic).toBeUndefined()
  expect(operation.replacements).toEqual([])
  expect(operation.account).toContain(operation.strategicNote!)
  expect(operation.account).not.toMatch(/Allied control|Enemy supply|forward stage|Emergency Camel/i)
  expect(issue.operations!.some(candidate => candidate.crew.some(entry => entry.id === 'legacy-row'))).toBe(false)

  const emptyTurns = buildSquadronNews(input([
    row('old-2', {
      pilotId: 'p1', missionId: 'old-mission', mission: 'patrol', objective: 'completed',
    }),
  ], { sectorTurns: [] }))
  expect(emptyTurns.operations![0]!.strategicState).toBe('historical')

  const legacyOnly = buildSquadronNews(input([row('legacy-only', { pilotId: 'p1' })]))
  expect('operations' in legacyOnly).toBe(false)
  expect(legacyOnly.totals.returned).toBe(1)
})

test('DS25 handles duplicate, malformed and conflicting turns without double counting or invention', () => {
  const same = turn({ missionId: 'm-dup', objective: 'completed', mission: 'patrol' })
  const base = input([
    row('m-dup-p1', {
      pilotId: 'p1', missionId: 'm-dup', mission: 'patrol', objective: 'completed', victories: 1,
    }),
  ], { sectorTurns: [same, same] })
  const first = buildSquadronNews(base)
  expect(first.operations).toHaveLength(1)
  expect(first.operations![0]!.strategicState).toBe('recorded')
  expect(first.operations![0]!.strategic?.actualChange).toBe(1)

  const conflicting = buildSquadronNews(input([
    row('m-conflict-p1', {
      pilotId: 'p1', missionId: 'm-conflict', mission: 'patrol', objective: 'completed', victories: 1,
    }),
  ], {
    sectorTurns: [
      turn({ missionId: 'm-conflict', objective: 'completed', startControl: 50, endControl: 51 }),
      turn({ missionId: 'm-conflict', objective: 'failed', startControl: 50, endControl: 49 }),
    ],
  }))
  const conflictOp = conflicting.operations![0]!
  expect(conflictOp.strategicState).toBe('contradictory')
  expect(conflictOp.strategic).toBeUndefined()
  expect(conflictOp.historical).toBe(false)
  expect(conflictOp.strategicNote).toBe('The strategic records for this operation disagree.')
  expect(conflictOp.account).toContain('The strategic records for this operation disagree.')
  expect(conflictOp.account).not.toMatch(/Allied control|Enemy supply|forward stage/i)
  expect(conflicting.totals.victories).toBe(1)

  const malformed = buildSquadronNews(input([
    row('m-bad-p1', { pilotId: 'p1', missionId: 'm-bad', mission: 'patrol', objective: 'completed' }),
  ], {
    sectorTurns: [{
      ...turn({ missionId: 'm-bad' }),
      endControl: 140,
    }],
  }))
  expect(malformed.operations![0]!.strategicState).toBe('contradictory')
  expect(malformed.operations![0]!.strategic).toBeUndefined()
})

test('DS25 clamps, caps and minimum stages use recorded facts in the newspaper copy', () => {
  const capped = buildSquadronNews(input([
    row('cap-p1', {
      pilotId: 'p1', missionId: 'mission-cap', mission: 'defence', objective: 'failed',
    }),
  ], {
    pilots: PILOTS,
    sectorTurns: [turn({
      missionId: 'mission-cap',
      mission: 'defence',
      objective: 'failed',
      startControl: 20,
      endControl: 5,
      controlChangeRequested: -15,
      enemySupply: 'delivered',
      startStage: 2,
      endStage: 2,
    })],
  }))
  const cappedOp = capped.operations![0]!
  expect(cappedOp.strategic).toMatchObject({
    atForwardCap: true,
    changeMetres: 0,
    movementText: 'No change \u2014 already at the forward cap (2 of 2)',
  })
  expect(cappedOp.account).toContain('Enemy supply was delivered.')
  expect(cappedOp.account).toContain('No change \u2014 already at the forward cap (2 of 2).')
  expect(cappedOp.account).not.toContain('75 m')

  const clamped = buildSquadronNews(input([
    row('clamp-p1', {
      pilotId: 'p1', missionId: 'mission-clamp', mission: 'defence', objective: 'completed',
    }),
  ], {
    sectorTurns: [turn({
      missionId: 'mission-clamp',
      mission: 'defence',
      objective: 'completed',
      startControl: 95,
      endControl: 100,
      controlChangeRequested: 15,
      enemySupply: 'denied',
      startStage: 0,
      endStage: 0,
    })],
  }))
  const clampedOp = clamped.operations![0]!
  expect(clampedOp.strategic).toMatchObject({
    startControl: 95,
    endControl: 100,
    requestedChange: 15,
    actualChange: 5,
    clamped: true,
    atMinimum: true,
    changeText: '+5 pp',
    boundNote: 'recorded request +15 pp; bounded at the 100% limit',
    movementText: 'No change \u2014 already at the minimum stage (0 of 2)',
  })
  expect(clampedOp.account).toContain('Allied control moved from 95% to 100% (+5 pp; recorded request +15 pp; bounded at the 100% limit).')
  expect(clampedOp.account).toContain('Enemy supply was denied.')
})

test('DS25 headlines are deterministic, fact-based and never invent unsupported events', () => {
  const make = (missionId: string, overrides: Partial<SquadronNewsHistoryRow> = {}) => buildSquadronNews(input([
    row(`${missionId}-row`, {
      pilotId: 'p1', victories: 1, missionId,
      mission: 'patrol', objective: 'completed', ...overrides,
    }),
  ]))

  const first = make('mission-a')
  expect(make('mission-a')).toEqual(first)
  const headlines = new Set(Array.from({ length: 12 }, (_, index) => make(`mission-${index}`).headline))
  expect(headlines.size).toBeGreaterThan(1)
  for (const headline of headlines) {
    expect(headline.length).toBeGreaterThan(0)
    expect(headline).not.toMatch(/promot|recover|rebuild|casualt/i)
  }

  const setback = make('mission-setback', {
    fate: 'captured', condition: 'lost', victories: 0, objective: 'failed',
  })
  expect([
    'Losses and captures',
    'Pilots lost and aircraft down',
    'Setback for the Squadron',
  ]).toContain(setback.headline)
  expect(setback.operations![0]!.account).not.toMatch(/promotion|recovery|rebuilt/i)

  const quiet = buildSquadronNews(input([]))
  expect(quiet.headline).toBe('No sorties recorded')
})

test('DS25 long names and literal markup-like text remain intact in the model', () => {
  const longName = `Maximilian-Constantine von-Habsburg-Lothringen-${'W'.repeat(80)}`
  const hostile = `<script>alert("x")</script> & "quoted"`
  const issue = buildSquadronNews(input([
    row('long-1', {
      pilotId: 'p1', aircraftId: `B${'3889'.repeat(20)}`, fate: 'killed', condition: 'lost',
      victories: 1, missionId: 'mission-long', mission: 'intercept', objective: 'failed',
      replacementPilotId: 'p2',
    }),
  ], {
    squadronName: hostile,
    pilots: [
      { id: 'p1', name: longName },
      { id: 'p2', name: hostile },
    ],
    sectorTurns: [turn({
      missionId: 'mission-long', mission: 'intercept', objective: 'failed',
      failureReason: hostile, startControl: 50, endControl: 46,
      controlChangeRequested: -4, enemySupply: 'delivered', startStage: 0, endStage: 1,
    })],
  }))

  expect(issue.squadronName).toBe(hostile)
  expect(issue.operations![0]!.crew[0]!.pilotName).toBe(longName)
  expect(issue.operations![0]!.replacements[0]!.pilotName).toBe(hostile)
  expect(issue.operations![0]!.account).toContain(longName)
  expect(issue.operations![0]!.account).toContain(hostile)
  expect(issue.operations![0]!.crew[0]!.aircraftId).toBe('B' + '3889'.repeat(20))
  expect(issue.operations![0]!.strategic?.failureReason).toBe(hostile)
})
