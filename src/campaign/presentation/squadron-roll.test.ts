import { expect, test } from 'vitest'
import {
  buildSuccessionLinks,
  type SquadronRollHistoryEntry,
  type SquadronRollPilot,
} from './squadron-roll'

function pilot(
  id: string,
  overrides: Partial<SquadronRollPilot> = {},
): SquadronRollPilot {
  return {
    id,
    name: `Pilot ${id}`,
    role: 'wingman',
    rank: 'Second Lieutenant',
    origin: 'England',
    status: 'active',
    victories: 0,
    sorties: 0,
    medals: [],
    ...overrides,
  }
}

function history(
  pilotId: string,
  fate: SquadronRollHistoryEntry['fate'],
  replacementPilotId?: string,
  date = '1918-04-05',
): SquadronRollHistoryEntry {
  return { pilotId, date, fate, replacementPilotId }
}

test('links explicit killed and captured replacements through a chain', () => {
  const pilots = [
    pilot('P1', { name: 'Arthur Bigglesworth', status: 'killed' }),
    pilot('P2', { name: 'Arthur Bigglesworth', status: 'captured' }),
    pilot('P3', { name: 'Arthur Bigglesworth' }),
  ]
  const rows = [
    history('P1', 'killed', 'P2', '1918-04-02'),
    history('P2', 'captured', 'P3', '1918-04-04'),
  ]
  const frozen = Object.freeze([...pilots])
  const frozenRows = Object.freeze([...rows])
  expect(buildSuccessionLinks(frozen, frozenRows)).toEqual([
    { outgoingId: 'P1', incomingId: 'P2', date: '1918-04-02' },
    { outgoingId: 'P2', incomingId: 'P3', date: '1918-04-04' },
  ])
})

test('wingman replacements stay separate from returned pilots losing aircraft', () => {
  const pilots = [
    pilot('P1', { role: 'player' }),
    pilot('P2', { status: 'killed' }),
    pilot('P3', { name: 'Pilot P2', role: 'player' }),
    pilot('P4', { status: 'active' }),
  ]
  const rows = [
    history('P2', 'killed', 'P4'),
    history('P2', 'returned', 'P3', '1918-04-06'),
    history('P4', 'returned', 'P3', '1918-04-07'),
  ]
  expect(buildSuccessionLinks(pilots, rows)).toEqual([
    { outgoingId: 'P2', incomingId: 'P4', date: '1918-04-05' },
  ])
})

test('omits unproven, missing, self, role-conflicting and ambiguous links', () => {
  const pilots = [
    pilot('P1', { status: 'killed' }),
    pilot('P2', { status: 'captured' }),
    pilot('P3', { status: 'killed' }),
    pilot('P4', { status: 'killed' }),
    pilot('P5', { status: 'killed' }),
    pilot('P6', { role: 'player' }),
    pilot('P7', { status: 'killed' }),
    pilot('P8', { status: 'active' }),
    pilot('P9', { status: 'killed' }),
  ]
  const rows = [
    history('P1', 'killed'),
    history('P2', 'captured', 'P2'),
    history('P3', 'killed', 'P404'),
    history('P4', 'killed', 'P6'),
    history('P5', 'killed', 'P8'),
    history('P9', 'killed', 'P8'),
    history('P7', 'killed', 'P4'),
    history('P7', 'killed', 'P1'),
    history('P2', 'returned', 'P3'),
  ]
  expect(buildSuccessionLinks(pilots, rows)).toEqual([])
})

test('rejects status conflicts, duplicate roster IDs and succession cycles', () => {
  const pilots = [
    pilot('P1', { status: 'killed' }),
    pilot('P2', { status: 'killed' }),
    pilot('P3', { status: 'killed' }),
    pilot('P4', { status: 'killed' }),
    pilot('P4', { status: 'killed' }),
  ]
  const rows = [
    history('P1', 'killed', 'P2'),
    history('P2', 'killed', 'P1'),
    history('P3', 'killed', 'P4'),
  ]
  expect(buildSuccessionLinks(pilots, rows)).toEqual([])
})
