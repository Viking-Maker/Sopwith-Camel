import { expect, test } from 'vitest'
import {
  buildSquadronNews,
  type SquadronNewsCondition,
  type SquadronNewsFate,
  type SquadronNewsHistoryRow,
  type SquadronNewsInput,
  type SquadronNewsPilot,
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
    'One pilot was killed; no pilots were captured.',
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
    'No aircraft were lost. No pilots were killed or captured.',
  )
  expect(operation.account).not.toMatch(/victory|victories|completed|failed/i)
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
