import { expect, test } from 'vitest'
import { newCampaign, type Campaign } from '../campaign'
import { recruit } from '../personnel'
import { buildCampaignSlotSummaries, shortSlotIds } from './campaign-slot'

function campaign(id: string, name: string, date = '1918-04-01'): Campaign {
  const record = newCampaign(id, 123, { ...recruit(() => 0.5), name }, 21)
  record.date = date
  return record
}

test('slot identifiers stay short and become unique when prefixes collide', () => {
  expect(shortSlotIds(['a1b2c3d4', 'a1b2c3e5', 'f9e8d7c6'])).toEqual([
    'a1b2c3d', 'a1b2c3e', 'f9e8d7',
  ])
  expect(shortSlotIds(['abcdef', 'abcdefgh'])).toEqual(['abcdef', 'abcdefg'])
  expect(shortSlotIds(['shared-1', 'shared-2', 'shared-3'])).toEqual([
    'shared-1', 'shared-2', 'shared-3',
  ])
})

test('slot summaries show pilot, squadron, date, home and last recorded sortie', () => {
  const fresh = campaign('shared-prefix-fresh', '  Arthur   Bigglesworth ')
  const veteran = campaign('shared-prefix-veteran', 'Arthur Bigglesworth', '1918-04-09')
  veteran.history.push({
    id: 'o-1', date: '1918-04-06', pilotId: 'P1', aircraftId: 'B7214',
    fate: 'returned', condition: 'damaged', victories: 1,
  })
  const frozen = Object.freeze([fresh, veteran]) as unknown as Campaign[]

  const summaries = buildCampaignSlotSummaries(frozen)
  expect(summaries.map(item => item.shortId)).toEqual([
    'shared-prefix-f', 'shared-prefix-v',
  ])
  expect(summaries[0]).toMatchObject({
    pilotName: 'Arthur Bigglesworth',
    squadronName: 'No. 43 Squadron',
    campaignDate: '1 April 1918',
    homeField: 'Vert Galant',
    lastSortie: 'No sorties yet',
    hasSorties: false,
  })
  expect(summaries[1]).toMatchObject({
    campaignDate: '9 April 1918',
    lastSortie: '6 April 1918',
    hasSorties: true,
  })
})
