import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { currentPilot, newCampaign, posting, resolveSortie, type Outcome } from './campaign'
import { origins, recruit, roll } from './personnel'
import { isCampaign, loadCampaigns, saveNew, saveOutcome } from './storage'

const create = (id: string) => newCampaign(id, 98, recruit(() => .25), 21)
const sortie: Outcome = {
  id: 'patrol-1', pilotId: 'P1', aircraftId: 'B7214', condition: 'damaged', fate: 'returned', victories: 2,
}

test('each die changes only its field, including after manual entry', () => {
  const person = { ...recruit(() => 0), name: 'Mary Anne' }
  for (const key of ['origin', 'name', 'portrait'] as const) {
    const next = roll(person, key, () => 0)
    expect(next[key]).not.toBe(person[key])
    expect({ ...next, [key]: person[key] }).toEqual(person)
  }
  for (const origin of origins) {
    const candidate = roll({ ...person, origin }, 'name', () => .5)
    expect(candidate.name.split(' ')).toHaveLength(2)
    expect(currentPilot(newCampaign('test', 9, candidate, 20))).toMatchObject({
      rank: posting.rank, victories: 0, sorties: 0, medals: [],
    })
  }
})

test('local slots survive a round trip and cannot overwrite a previous campaign', async () => {
  const first = create('first')
  await saveNew(first)
  await saveNew(create('other'))
  await expect(saveNew(first)).rejects.toMatchObject({ name: 'ConstraintError' })
  const { campaigns } = await loadCampaigns()
  expect(campaigns).toEqual(expect.arrayContaining([first, create('other')]))
  expect(campaigns.find(c => c.id === first.id)).not.toBe(first)
})

test.each(['killed', 'captured'] as const)('%s archives a career without losing the squadron', async fate => {
  const start = create(fate)
  start.squadron.reputation = 28
  start.battlefield.control = 41
  currentPilot(start).rank = 'Captain'
  currentPilot(start).medals.push('Military Cross')
  await saveNew(start)
  const previous = await saveOutcome(fate, 1, sortie)
  const loss = { ...sortie, id: 'patrol-2', fate, aircraftId: 'B7218', condition: 'lost' as const }
  const next = await saveOutcome(fate, 2, loss)
  expect(next).toEqual(resolveSortie(previous, loss))
  expect(next.date).toBe('1918-04-03')
  expect(next.history.map(h => h.id)).toEqual(['patrol-1', 'patrol-2'])
  expect(next.battlefield).toEqual(start.battlefield)
  expect(next.squadron.reputation).toBe(28)
  expect(next.pilots.slice(1, 4)).toEqual(start.pilots.slice(1))
  expect(next.aircraft.map(a => a.status)).toEqual(['damaged', 'lost', 'serviceable', 'serviceable'])
  expect(next.pilots[0]).toEqual({ ...currentPilot(start), status: fate, victories: 4, sorties: 2 })
  expect(currentPilot(next)).toMatchObject({
    id: 'P5', rank: posting.rank, sorties: 0, victories: 0, medals: [], status: 'active',
  })
  expect(await saveOutcome(fate, 2, loss)).toEqual(next)
  await expect(saveOutcome(fate, 3, { ...loss, id: 'again', aircraftId: 'B7225' })).rejects.toThrow()
  expect((await loadCampaigns()).campaigns.find(c => c.id === fate)).toEqual(next)
})

test('HQ replaces a wingman and rejects competing stale results atomically', async () => {
  const c = create('race')
  await saveNew(c)
  const loss = { ...sortie, pilotId: 'P2', fate: 'captured' as const }
  const [a, b] = await Promise.allSettled([
    saveOutcome(c.id, 1, loss), saveOutcome(c.id, 1, { ...loss, id: 'other' }),
  ])
  expect(a.status).toBe('fulfilled')
  expect(b.status).toBe('rejected')
  const next = (await loadCampaigns()).campaigns.find(s => s.id === c.id)!
  expect(currentPilot(next)).toEqual(currentPilot(c))
  expect(next.pilots[4]).toMatchObject({ role: 'wingman', status: 'active' })
  expect(next.history).toHaveLength(1)
  expect(() => resolveSortie(next, { ...sortie, id: 'unavailable' })).toThrow()
})

test('rejects malformed and incompatible saves without defaulting over them', () => {
  const c = create('bad')
  for (const bad of [null, {}, { ...c, version: 2 }, { ...c, pilots: [] },
    { ...c, aircraft: [...c.aircraft, c.aircraft[0]] }, { ...c, date: '1918-02-31' },
    { ...c, squadron: { ...c.squadron, playerId: 'P3' } }]) expect(isCampaign(bad)).toBe(false)
})
