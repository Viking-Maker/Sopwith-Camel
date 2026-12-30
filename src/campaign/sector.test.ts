import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { newCampaign, resolveMission, type Campaign, type MissionResult } from './campaign'
import { assignment, type Mission, type Objective } from './orders'
import { recruit } from './personnel'
import { sectorSummary } from './sector'
import { isCampaign, loadCampaigns, saveMission, saveNew } from './storage'

const create = (id: string) => newCampaign(id, 98, recruit(() => .25), 21)
const reload = async (id: string) => (await loadCampaigns()).campaigns.find(c => c.id === id)!

function report(c: Campaign, mission: Mission, objective: Objective): MissionResult {
  const id = 'mission-' + c.revision + '-' + mission
  const frames = c.aircraft.slice(0, 2)
  return { id, mission, objective, frames, crew: frames.map((a, i) => ({
    id: id + '-' + i, pilotId: c.pilots[i]!.id, aircraftId: a.id, fate: 'returned',
    health: .7, victories: objective === 'completed' ? 0 : 1, condition: a.status,
  })) }
}

test('one turn per crew follows the objective even when only the failed interception scores kills', () => {
  const start = create('sequence')
  const first = resolveMission(start, report(start, 'patrol', 'completed'))
  const failed = report(first, 'intercept', 'failed')
  const second = resolveMission(first, failed)
  expect(resolveMission(second, failed)).toBe(second)
  expect(second).toMatchObject({ revision: 3, date: '1918-04-03' })
  expect(second.history).toHaveLength(4)
  expect(second.sectorTurns).toHaveLength(2)
  expect(sectorSummary(second)).toMatchObject({ control: 47, enemyAdvanceMetres: 75,
    last: { startControl: 51, endControl: 47, enemySupply: 'delivered' } })
  const third = resolveMission(second, report(second, 'defence', 'completed'))
  expect(sectorSummary(third)).toMatchObject({ control: 62, balance: 'contested', enemyAdvanceMetres: 0 })
  expect(start.battlefield.control).toBe(50)
  expect(isCampaign(third)).toBe(true)
})

test('repeated setbacks and victories saturate independently and remain reversible', () => {
  let c = create('bounds')
  for (let i = 0; i < 4; i++) c = resolveMission(c, report(c, 'defence', 'failed'))
  expect(sectorSummary(c)).toMatchObject({ control: 0, enemyAdvanceMetres: 150, balance: 'central' })
  c = resolveMission(c, report(c, 'intercept', 'completed'))
  expect(sectorSummary(c)).toMatchObject({ control: 5, enemyAdvanceMetres: 75 })
  c = resolveMission(c, report(c, 'defence', 'withdrawn'))
  expect(sectorSummary(c)).toMatchObject({ control: 4, enemyAdvanceMetres: 75 })
  for (let i = 0; i < 7; i++) c = resolveMission(c, report(c, 'defence', 'completed'))
  expect(sectorSummary(c)).toMatchObject({ control: 100, enemyAdvanceMetres: 0, balance: 'allied' })
  expect(isCampaign(c)).toBe(true)
  expect(isCampaign({ ...c, sectorTurns: [] })).toBe(false)
  expect(isCampaign({ ...c, battlefield: { ...c.battlefield, control: 99 } })).toBe(false)
  expect(isCampaign({ ...c, sectorTurns: [{ ...c.sectorTurns![0], endStage: 99 }, ...c.sectorTurns!.slice(1)] })).toBe(false)
})

test('a v2 restart retains old control and crew without replaying pre-sector missions', async () => {
  const c = create('old-slot')
  await saveNew(c)
  const old = resolveMission(c, report(c, 'defence', 'completed'))
  old.version = 2
  delete old.sectorTurns
  old.battlefield.control = 38
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns', 1)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('slots', 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      tx.objectStore('slots').put(old)
      open.result.close()
    }
  })
  expect(await reload(c.id)).toEqual(old)
  const next = await saveMission(c.id, 2, report(old, 'patrol', 'failed'))
  expect(next.history.slice(0, 2)).toEqual(old.history)
  expect(next.sectorTurns).toHaveLength(1)
  expect(sectorSummary(await reload(c.id))).toMatchObject({ control: 37, enemyAdvanceMetres: 75 })
})

test('a late retry after recovery keeps both turns and the current checkpoint', async () => {
  const c = create('late-retry')
  await saveNew(c)
  const failure = report(c, 'intercept', 'failed')
  const failed = await saveMission(c.id, 1, failure)
  expect(isCampaign(failed)).toBe(true) // Earlier v3 records have no failure detail.
  const success = report(failed, 'defence', 'completed')
  const recovered = await saveMission(c.id, 2, success)
  expect(await saveMission(c.id, 1, failure)).toEqual(recovered)
  const saved = await reload(c.id)
  expect(saved).toMatchObject({ revision: 3, date: '1918-04-03', battlefield: { control: 61 } })
  expect(saved.sectorTurns).toMatchObject([
    { missionId: failure.id, endStage: 1 }, { missionId: success.id, startStage: 1, endStage: 0 },
  ])
  const invalid = saved.sectorTurns!.map(t => ({ ...t, failureReason: 'Aircraft lost' }))
  expect(isCampaign({ ...saved, sectorTurns: invalid })).toBe(false)
})

test('abort after queuing a write rolls back the turn and emergency issue, retry commits once', async () => {
  const c = create('abort')
  c.aircraft = c.aircraft.slice(0, 2)
  await saveNew(c)
  const result = report(c, 'defence', 'failed')
  result.frames = result.frames.map(a => ({ ...a, status: 'damaged' }))
  for (const h of result.crew) h.condition = 'damaged'
  const put = IDBObjectStore.prototype.put
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore, value) {
    const request = put.call(this, value)
    this.transaction.abort()
    return request
  })
  try {
    await expect(saveMission(c.id, 1, result)).rejects.toBeDefined()
  } finally {
    spy.mockRestore()
  }
  expect(await reload(c.id)).toEqual(c)
  const next = await saveMission(c.id, 1, result)
  expect(await saveMission(c.id, 1, result)).toEqual(next)
  await expect(saveMission(c.id, 1, report(c, 'patrol', 'completed'))).rejects.toThrow('Campaign changed')
  expect(await reload(c.id)).toEqual(next)
  expect(sectorSummary(next).last?.emergencySerial).toBe('R2')
  expect(assignment(next)?.plane.id).toBe('R2')
  expect(next.pilots[0]!.health).toBe(.7)
  expect(next.aircraft.map(a => a.status)).toEqual(['damaged', 'damaged', 'serviceable'])
})
